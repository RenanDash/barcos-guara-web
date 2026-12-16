import { handleOptions, jsonResponse, requiredEnv } from "../_shared/http.ts";
import { getCheckoutBackUrls } from "../_shared/checkout-return-url.js";
import { getMercadoPagoAccessToken } from "../_shared/mercadopago.ts";
import { getPaymentExpiration } from "../_shared/payment-expiration.js";
import type { MercadoPagoPayment } from "../_shared/payments.ts";
import {
  getMercadoPagoErrorDetails,
  reconcilePayment,
} from "../_shared/payments.ts";
import { createAdminClient } from "../_shared/supabase.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function preferenceHasExpectedBackUrls(
  preference: {
    back_urls?: {
      success?: string;
      pending?: string;
      failure?: string;
    };
  },
  expectedBackUrls: {
    success: string;
    pending: string;
    failure: string;
  },
) {
  return preference.back_urls?.success === expectedBackUrls.success
    && preference.back_urls?.pending === expectedBackUrls.pending
    && preference.back_urls?.failure === expectedBackUrls.failure;
}

function getHttpsImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function paymentResponse(
  booking: {
    id: string;
    checkout_token: string;
    payment_amount: number;
    payment_expires_at: string;
    payment_status: string;
    promotion_code_snapshot: string | null;
    promotion_subtotal: number | null;
    promotion_discount: number;
  },
  payment: MercadoPagoPayment,
) {
  const transactionData = payment.point_of_interaction?.transaction_data;
  if (
    booking.payment_status === "pending"
    && (!transactionData?.qr_code || !transactionData.qr_code_base64)
  ) {
    throw new Error("Mercado Pago did not return a Pix QR code.");
  }
  return {
    bookingId: booking.id,
    checkoutToken: booking.checkout_token,
    status: booking.payment_status,
    amount: booking.payment_amount,
    expiresAt: payment.date_of_expiration ?? booking.payment_expires_at,
    promotionCode: booking.promotion_code_snapshot,
    promotionSubtotal: booking.promotion_subtotal,
    promotionDiscount: booking.promotion_discount,
    pixCopyPaste: transactionData?.qr_code ?? null,
    qrCodeBase64: transactionData?.qr_code_base64 ?? null,
  };
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  let bookingId = "";
  try {
    const body = await request.json();
    const { clientSlug, booking, checkoutRequestId } = body ?? {};
    const paymentMethod = body?.paymentMethod ?? "pix";
    bookingId = String(checkoutRequestId ?? "");
    if (
      typeof clientSlug !== "string"
      || typeof booking !== "object"
      || booking === null
      || !uuidPattern.test(bookingId)
      || !["pix", "credit_card"].includes(paymentMethod)
    ) {
      return jsonResponse({ error: "Dados de pagamento inválidos." }, 400);
    }

    const bookingEmail = typeof booking.email === "string"
      ? booking.email.trim().toLowerCase()
      : "";
    if (bookingEmail.length > 254 || !emailPattern.test(bookingEmail)) {
      return jsonResponse({ error: "Informe um e-mail válido para registrar a reserva." }, 400);
    }
    const normalizedBooking = { ...booking, email: bookingEmail };
    const checkoutBackUrls = paymentMethod === "credit_card"
      ? getCheckoutBackUrls(request.headers.get("origin"), clientSlug)
      : null;
    if (paymentMethod === "credit_card" && !checkoutBackUrls) {
      return jsonResponse({ error: "O checkout com cartão só pode ser iniciado pelo site oficial." }, 403);
    }

    const admin = createAdminClient();
    const expiresAt = getPaymentExpiration(paymentMethod);
    const checkoutToken = crypto.randomUUID();

    const { data: hold, error: holdError } = await admin.rpc("create_pending_booking_with_method", {
      p_client_slug: clientSlug,
      p_booking: normalizedBooking,
      p_booking_id: bookingId,
      p_checkout_token: checkoutToken,
      p_expires_at: expiresAt,
      p_payment_method: paymentMethod,
    });
    if (holdError) {
      return jsonResponse({ error: holdError.message }, holdError.code === "P0001" ? 409 : 400);
    }

    if (hold.status === "promotion_changed") {
      return jsonResponse({
        code: "PROMOTION_QUOTE_CHANGED",
        status: hold.status,
        amount: hold.amount,
        promotionCode: hold.promotionCode,
        promotionSubtotal: hold.promotionSubtotal,
        promotionDiscount: hold.promotionDiscount,
        promotionDiscountType: hold.promotionDiscountType,
        promotionDiscountValue: hold.promotionDiscountValue,
      }, 409);
    }

    if (hold.status === "cancellation_policy_changed") {
      return jsonResponse({
        code: "CANCELLATION_POLICY_CHANGED",
        status: hold.status,
        cancellationPolicyVersion: hold.cancellationPolicyVersion,
        refundPercentage: hold.refundPercentage,
        minimumDays: hold.minimumDays,
        minimumHours: hold.minimumHours,
      }, 409);
    }

    if (hold.status !== "pending") {
      return jsonResponse({
        bookingId: hold.id,
        checkoutToken: hold.checkoutToken,
        status: hold.status,
        amount: hold.amount,
        expiresAt: hold.expiresAt,
        paymentMethod: hold.paymentMethod,
        promotionCode: hold.promotionCode,
        promotionSubtotal: hold.promotionSubtotal,
        promotionDiscount: hold.promotionDiscount,
      }, 200);
    }

    let accessToken: string;
    let mpUserId: string;
    try {
      ({ accessToken, mpUserId } = await getMercadoPagoAccessToken(admin, clientSlug));
    } catch (error) {
      if (!hold.providerPaymentId && !hold.providerPreferenceId) {
        const { error: releaseError } = await admin
          .from("bookings")
          .update({ payment_status: "failed" })
          .eq("id", bookingId)
          .eq("payment_status", "pending");
        if (releaseError) {
          throw new Error("Não foi possível iniciar o pagamento nem liberar a reserva pendente.");
        }
      }
      throw error;
    }

    if (checkoutBackUrls) {
      let preference: {
        id: string | number;
        init_point?: string;
        back_urls?: {
          success?: string;
          pending?: string;
          failure?: string;
        };
      };
      if (hold.providerPreferenceId) {
        const preferenceResponse = await fetch(
          `https://api.mercadopago.com/checkout/preferences/${encodeURIComponent(hold.providerPreferenceId)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!preferenceResponse.ok) {
          throw new Error("Não foi possível recuperar o checkout de cartão. Consulte o status da reserva antes de tentar novamente.");
        }
        preference = await preferenceResponse.json();
      } else {
        const { data: clientRecord, error: clientError } = await admin
          .from("clients")
          .select("data")
          .eq("slug", clientSlug)
          .single();
        if (clientError) throw new Error("Could not load the company name for checkout.");
        const companyName = clientRecord.data?.name;
        if (typeof companyName !== "string" || !companyName.trim()) {
          throw new Error("Company name is not configured for checkout.");
        }
        const imageType = normalizedBooking.kind === "tour" ? "tours" : normalizedBooking.kind;
        const { data: scheduleRecord, error: scheduleError } = await admin
          .from("schedules")
          .select("config")
          .eq("client_slug", clientSlug)
          .maybeSingle();
        if (scheduleError) {
          console.error("Could not load the trip image for Mercado Pago checkout.", {
            clientSlug,
            error: scheduleError.message,
          });
        }
        const pictureUrl = getHttpsImageUrl(
          scheduleRecord?.config?.typeImages?.[imageType]?.imageUrl,
        ) ?? getHttpsImageUrl(clientRecord.data?.image);

        const preferenceResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            "X-Idempotency-Key": bookingId,
          },
          body: JSON.stringify({
            items: [{
              id: bookingId,
              title: `Passagem náutica - ${companyName.trim()}`,
              description: `www.taxinautico.com.br | ${normalizedBooking.route} | ${normalizedBooking.date} às ${normalizedBooking.departure}`,
              quantity: 1,
              unit_price: Number(hold.amount),
              currency_id: "BRL",
              ...(pictureUrl ? { picture_url: pictureUrl } : {}),
            }],
            payer: {
              name: String(normalizedBooking.nome).trim(),
              email: normalizedBooking.email,
            },
            external_reference: bookingId,
            notification_url: `${requiredEnv("SUPABASE_URL")}/functions/v1/mercadopago-webhook?client_slug=${encodeURIComponent(clientSlug)}`,
            back_urls: checkoutBackUrls,
            auto_return: "approved",
            expires: true,
            expiration_date_from: new Date().toISOString(),
            expiration_date_to: hold.expiresAt,
          }),
        });

        if (!preferenceResponse.ok) {
          const providerError = await preferenceResponse.json().catch(() => null);
          console.error("Mercado Pago card preference request rejected.", {
            status: preferenceResponse.status,
            requestId: preferenceResponse.headers.get("x-request-id"),
            ...getMercadoPagoErrorDetails(providerError),
          });
          return jsonResponse({ error: "O Mercado Pago não conseguiu iniciar o pagamento com cartão. Confira os dados e tente novamente." }, 502);
        }
        preference = await preferenceResponse.json();
        if (!preference.id || !preference.init_point) {
          throw new Error("O Mercado Pago não retornou o link seguro do checkout.");
        }
        const { error: savePreferenceError } = await admin
          .from("bookings")
          .update({ provider_preference_id: String(preference.id) })
          .eq("id", bookingId)
          .eq("payment_status", "pending")
          .is("provider_preference_id", null);
        if (savePreferenceError) {
          return jsonResponse({ error: "O checkout foi criado; consulte o status da reserva antes de tentar novamente." }, 503);
        }

        const { data: savedBooking, error: savedBookingError } = await admin
          .from("bookings")
          .select("provider_preference_id")
          .eq("id", bookingId)
          .single();
        if (savedBookingError || !savedBooking?.provider_preference_id) {
          return jsonResponse({ error: "O checkout foi criado; consulte o status da reserva antes de tentar novamente." }, 503);
        }
        if (savedBooking.provider_preference_id !== String(preference.id)) {
          const existingPreferenceResponse = await fetch(
            `https://api.mercadopago.com/checkout/preferences/${encodeURIComponent(savedBooking.provider_preference_id)}`,
            { headers: { Authorization: `Bearer ${accessToken}` } },
          );
          if (!existingPreferenceResponse.ok) {
            throw new Error("Não foi possível recuperar o checkout de cartão. Consulte o status da reserva antes de tentar novamente.");
          }
          preference = await existingPreferenceResponse.json();
        }
      }

      if (!preferenceHasExpectedBackUrls(preference, checkoutBackUrls)) {
        const preferenceUrl = `https://api.mercadopago.com/checkout/preferences/${encodeURIComponent(String(preference.id))}`;
        const updateResponse = await fetch(preferenceUrl, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            back_urls: checkoutBackUrls,
            auto_return: "approved",
          }),
        });
        if (!updateResponse.ok) {
          const providerError = await updateResponse.json().catch(() => null);
          console.error("Mercado Pago checkout return URL update rejected.", {
            status: updateResponse.status,
            requestId: updateResponse.headers.get("x-request-id"),
            ...getMercadoPagoErrorDetails(providerError),
          });
          return jsonResponse({ error: "Não foi possível atualizar o endereço de retorno do checkout. Inicie novamente o pagamento." }, 502);
        }

        const verificationResponse = await fetch(preferenceUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!verificationResponse.ok) {
          return jsonResponse({ error: "Não foi possível confirmar o endereço de retorno do checkout. Inicie novamente o pagamento." }, 502);
        }
        preference = await verificationResponse.json();
        if (!preferenceHasExpectedBackUrls(preference, checkoutBackUrls)) {
          return jsonResponse({ error: "O Mercado Pago não confirmou o endereço de retorno do checkout." }, 502);
        }
      }

      if (!preference.init_point) {
        throw new Error("O Mercado Pago não retornou o link seguro do checkout.");
      }
      return jsonResponse({
        bookingId: hold.id,
        checkoutToken: hold.checkoutToken,
        status: hold.status,
        amount: hold.amount,
        expiresAt: hold.expiresAt,
        paymentMethod,
        promotionCode: hold.promotionCode,
        promotionSubtotal: hold.promotionSubtotal,
        promotionDiscount: hold.promotionDiscount,
        checkoutUrl: preference.init_point,
      });
    }

    let payment: MercadoPagoPayment;
    if (hold.providerPaymentId) {
      const { fetchMercadoPagoPayment } = await import("../_shared/payments.ts");
      payment = await fetchMercadoPagoPayment(accessToken, hold.providerPaymentId);
    } else {
      const mpResponse = await fetch("https://api.mercadopago.com/v1/payments", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "X-Idempotency-Key": bookingId,
        },
        body: JSON.stringify({
          transaction_amount: Number(hold.amount),
          description: `Passagem náutica - ${normalizedBooking.route}`,
          payment_method_id: "pix",
          payer: { email: normalizedBooking.email },
          external_reference: bookingId,
          date_of_expiration: hold.expiresAt,
          notification_url: `${requiredEnv("SUPABASE_URL")}/functions/v1/mercadopago-webhook`,
        }),
      });

      if (!mpResponse.ok) {
        const providerError = await mpResponse.json().catch(() => null);
        console.error("Mercado Pago Pix payment creation failed.", {
          status: mpResponse.status,
          requestId: mpResponse.headers.get("x-request-id"),
          ...getMercadoPagoErrorDetails(providerError),
        });
        await admin
          .from("bookings")
          .update({ payment_status: "failed" })
          .eq("id", bookingId)
          .eq("payment_status", "pending");
        return jsonResponse({ error: "O Mercado Pago não conseguiu gerar o Pix. Confira os dados e tente novamente." }, 502);
      }
      payment = await mpResponse.json() as MercadoPagoPayment;

      const { error: saveError } = await admin
        .from("bookings")
        .update({ provider_payment_id: String(payment.id) })
        .eq("id", bookingId)
        .eq("payment_status", "pending");
      if (saveError) {
        return jsonResponse({ error: "O Pix foi solicitado; consulte o status antes de tentar novamente." }, 503);
      }
    }

    if (
      String(payment.external_reference) !== bookingId
      || payment.payment_method_id !== "pix"
      || payment.payment_type_id !== "bank_transfer"
      || payment.currency_id !== "BRL"
      || Number(payment.transaction_amount) !== Number(hold.amount)
      || String(payment.collector_id) !== mpUserId
    ) {
      return jsonResponse({ error: "A resposta do Mercado Pago não corresponde a esta reserva." }, 502);
    }

    if (!["pending", "in_process"].includes(payment.status)) {
      const { data: savedBooking, error: bookingError } = await admin
        .from("bookings")
        .select("id, client_slug, payment_status, payment_method, payment_amount, payment_expires_at, provider_payment_id, checkout_token")
        .eq("id", bookingId)
        .single();
      if (bookingError) throw new Error("Could not load the saved reservation.");
      const result = await reconcilePayment(admin, savedBooking, String(payment.id));
      if (payment.status === "approved" && result.status !== "paid") {
        return jsonResponse({ error: "O pagamento foi recebido, mas a reserva precisa de verificação. Entre em contato com o operador." }, 409);
      }
    }

    const { data: savedBooking, error: bookingError } = await admin
      .from("bookings")
      .select("id, checkout_token, payment_amount, payment_expires_at, payment_status, promotion_code_snapshot, promotion_subtotal, promotion_discount")
      .eq("id", bookingId)
      .single();
    if (bookingError) throw new Error("Could not load the saved reservation.");

    return jsonResponse(paymentResponse(savedBooking, payment));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível iniciar o pagamento.";
    const status = message === "MERCADO_PAGO_NOT_CONNECTED" ? 409 : 400;
    return jsonResponse({ error: message }, status);
  }
});

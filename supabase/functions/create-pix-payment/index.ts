import { handleOptions, jsonResponse, requiredEnv } from "../_shared/http.ts";
import { getMercadoPagoAccessToken } from "../_shared/mercadopago.ts";
import type { MercadoPagoPayment } from "../_shared/payments.ts";
import { reconcilePayment } from "../_shared/payments.ts";
import { createAdminClient } from "../_shared/supabase.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function paymentResponse(
  booking: {
    id: string;
    checkout_token: string;
    payment_amount: number;
    payment_expires_at: string;
    payment_status: string;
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
    bookingId = String(checkoutRequestId ?? "");
    if (
      typeof clientSlug !== "string"
      || typeof booking !== "object"
      || booking === null
      || !uuidPattern.test(bookingId)
    ) {
      return jsonResponse({ error: "Dados de pagamento inválidos." }, 400);
    }

    const admin = createAdminClient();
    const { accessToken, mpUserId } = await getMercadoPagoAccessToken(admin, clientSlug);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const checkoutToken = crypto.randomUUID();

    const { data: hold, error: holdError } = await admin.rpc("create_pending_booking", {
      p_client_slug: clientSlug,
      p_booking: booking,
      p_booking_id: bookingId,
      p_checkout_token: checkoutToken,
      p_expires_at: expiresAt,
    });
    if (holdError) {
      return jsonResponse({ error: holdError.message }, holdError.code === "P0001" ? 409 : 400);
    }

    if (hold.status !== "pending") {
      return jsonResponse({
        bookingId: hold.id,
        checkoutToken: hold.checkoutToken,
        status: hold.status,
        amount: hold.amount,
        expiresAt: hold.expiresAt,
      }, 200);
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
          description: `Passagem náutica - ${booking.route}`,
          payment_method_id: "pix",
          payer: { email: String(booking.email).trim().toLowerCase() },
          external_reference: bookingId,
          date_of_expiration: hold.expiresAt,
          notification_url: `${requiredEnv("SUPABASE_URL")}/functions/v1/mercadopago-webhook`,
        }),
      });

      if (!mpResponse.ok) {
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
      || payment.currency_id !== "BRL"
      || Number(payment.transaction_amount) !== Number(hold.amount)
      || String(payment.collector_id) !== mpUserId
    ) {
      return jsonResponse({ error: "A resposta do Mercado Pago não corresponde a esta reserva." }, 502);
    }

    if (!["pending", "in_process"].includes(payment.status)) {
      const { data: savedBooking, error: bookingError } = await admin
        .from("bookings")
        .select("id, client_slug, payment_status, payment_amount, payment_expires_at, provider_payment_id, checkout_token")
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
      .select("id, checkout_token, payment_amount, payment_expires_at, payment_status")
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

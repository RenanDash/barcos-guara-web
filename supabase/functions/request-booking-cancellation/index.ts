import { handleOptions, jsonResponse } from "../_shared/http.ts";
import {
  fetchMercadoPagoRefunds,
  fetchMercadoPagoPayment,
  MercadoPagoRefundError,
  refundPayment,
} from "../_shared/payments.ts";
import { getMercadoPagoAccessToken } from "../_shared/mercadopago.ts";
import { createAdminClient } from "../_shared/supabase.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function publicCancellationResult(cancellation: Record<string, unknown>) {
  return {
    id: cancellation.id,
    status: cancellation.status,
    passengerCount: cancellation.passenger_count,
    seatNumbers: cancellation.seat_numbers,
    refundAmount: cancellation.refund_amount,
    actualRefundAmount: cancellation.actual_refund_amount,
    paymentMode: cancellation.payment_mode,
    failureReason: cancellation.failure_reason,
    source: cancellation.source,
  };
}

function getProviderRefundStatus(status: string) {
  if (status === "approved") return "approved";
  if (status === "pending") return "pending";
  if (status === "rejected") return "rejected";
  return "review_required";
}

async function loadCancellation(admin: ReturnType<typeof createAdminClient>, cancellationId: string) {
  const { data: cancellation, error: cancellationError } = await admin
    .from("booking_cancellations")
    .select("id, booking_id, client_slug, status, refund_amount, payment_mode, provider_refund_id, source")
    .eq("id", cancellationId)
    .single();
  if (cancellationError) throw new Error("Não foi possível carregar a solicitação de cancelamento.");

  const { data: booking, error: bookingError } = await admin
    .from("bookings")
    .select("id, client_slug, customer_email, payment_status, payment_method, payment_amount, provider_payment_id")
    .eq("id", cancellation.booking_id)
    .single();
  if (bookingError) throw new Error("Não foi possível carregar a reserva do cancelamento.");

  return { cancellation, booking };
}

async function settle(
  admin: ReturnType<typeof createAdminClient>,
  cancellationId: string,
  providerRefundId: string | null,
  status: string,
  actualAmount: number | null,
  failureReason: string | null = null,
) {
  const { data, error } = await admin.rpc("settle_booking_cancellation_refund", {
    p_cancellation_id: cancellationId,
    p_provider_refund_id: providerRefundId,
    p_provider_status: status,
    p_actual_amount: actualAmount,
    p_failure_reason: failureReason,
  });
  if (error) throw new Error("Não foi possível registrar a atualização do reembolso.");
  return data;
}

async function processAutomaticRefund(
  admin: ReturnType<typeof createAdminClient>,
  user: { id: string; email?: string },
  cancellationId: string,
  managerClientSlug?: string,
) {
  const { cancellation, booking } = await loadCancellation(admin, cancellationId);
  if (
    managerClientSlug
      ? booking.client_slug !== managerClientSlug
      : booking.customer_email.toLowerCase() !== user.email?.toLowerCase()
  ) {
    throw new Error("A reserva não pertence à conta autenticada.");
  }
  if (cancellation.status !== "refund_pending" || cancellation.payment_mode !== "automatic") {
    return publicCancellationResult(cancellation);
  }
  if (
    !booking.provider_payment_id
    || !cancellation.refund_amount
    || !["pix", "credit_card"].includes(booking.payment_method)
  ) {
    await settle(
      admin,
      cancellationId,
      null,
      "review_required",
      null,
      "Os dados do pagamento não permitem solicitar o reembolso automaticamente.",
    );
    const refreshed = await loadCancellation(admin, cancellationId);
    return publicCancellationResult(refreshed.cancellation);
  }

  let accessToken: string;
  let mpUserId: string;
  try {
    ({ accessToken, mpUserId } = await getMercadoPagoAccessToken(admin, booking.client_slug));
  } catch {
    await settle(
      admin,
      cancellationId,
      null,
      "review_required",
      null,
      "A conexão com o Mercado Pago precisa ser verificada pelo gerente.",
    );
    const refreshed = await loadCancellation(admin, cancellationId);
    return publicCancellationResult(refreshed.cancellation);
  }

  let payment;
  try {
    payment = await fetchMercadoPagoPayment(accessToken, booking.provider_payment_id);
  } catch {
    return {
      ...publicCancellationResult(cancellation),
      message: "O reembolso continua em processamento. Atualize o status antes de tentar novamente.",
    };
  }

  if (
    String(payment.id) !== booking.provider_payment_id
    || String(payment.collector_id) !== mpUserId
    || payment.external_reference !== booking.id
    || payment.currency_id !== "BRL"
    || Number(payment.transaction_amount) !== Number(booking.payment_amount)
    || payment.status !== "approved"
    || !(
      booking.payment_method === "pix"
        ? payment.payment_type_id === "bank_transfer" && payment.payment_method_id === "pix"
        : ["credit_card", "debit_card"].includes(payment.payment_type_id ?? "")
    )
  ) {
    await settle(
      admin,
      cancellationId,
      null,
      "review_required",
      null,
      "O pagamento precisa ser conferido pelo gerente antes do reembolso.",
    );
    const refreshed = await loadCancellation(admin, cancellationId);
    return publicCancellationResult(refreshed.cancellation);
  }

  if (cancellation.provider_refund_id) {
    try {
      const refunds = await fetchMercadoPagoRefunds(accessToken, booking.provider_payment_id);
      const existingRefund = refunds.find(
        (refund) => String(refund.id) === cancellation.provider_refund_id,
      );
      if (existingRefund) {
        const status = getProviderRefundStatus(existingRefund.status);
        await settle(
          admin,
          cancellationId,
          String(existingRefund.id),
          status,
          Number(existingRefund.amount),
          status === "rejected"
            ? "O Mercado Pago não confirmou o reembolso."
            : status === "review_required"
              ? "O status informado pelo Mercado Pago precisa ser conferido."
              : null,
        );
        const refreshed = await loadCancellation(admin, cancellationId);
        return publicCancellationResult(refreshed.cancellation);
      }
    } catch {
      return {
        ...publicCancellationResult(cancellation),
        message: "O reembolso continua em processamento. Atualize o status antes de tentar novamente.",
      };
    }
  }

  try {
    const refund = await refundPayment(
      accessToken,
      booking.provider_payment_id,
      Number(cancellation.refund_amount),
      `booking-cancel-${cancellation.id}`,
    );
    const refundId = typeof refund.id === "string" || typeof refund.id === "number"
      ? String(refund.id)
      : "";
    const refundAmount = Number(refund.amount);
    if (
      !refundId
      || String(refund.payment_id) !== booking.provider_payment_id
      || !Number.isFinite(refundAmount)
      || refundAmount !== Number(cancellation.refund_amount)
    ) {
      await settle(
        admin,
        cancellationId,
        null,
        "review_required",
        Number.isFinite(refundAmount) ? refundAmount : null,
        "O valor informado pelo Mercado Pago precisa ser conferido.",
      );
    } else if (getProviderRefundStatus(refund.status) === "approved") {
      await settle(
        admin,
        cancellationId,
        refundId,
        "approved",
        refundAmount,
      );
    } else if (getProviderRefundStatus(refund.status) === "pending") {
      await settle(
        admin,
        cancellationId,
        refundId,
        "pending",
        refundAmount,
      );
    } else if (getProviderRefundStatus(refund.status) === "rejected") {
      await settle(
        admin,
        cancellationId,
        refundId,
        "rejected",
        refundAmount,
        "O Mercado Pago não confirmou o reembolso.",
      );
    } else {
      await settle(
        admin,
        cancellationId,
        refundId,
        "review_required",
        refundAmount,
        "O status informado pelo Mercado Pago precisa ser conferido.",
      );
    }
  } catch (error) {
    if (error instanceof MercadoPagoRefundError && error.status >= 400 && error.status < 500) {
      if (error.status === 409) {
        return {
          ...publicCancellationResult(cancellation),
          message: "O reembolso continua em processamento. Atualize o status antes de tentar novamente.",
        };
      }
      if (error.status === 401 || error.status === 403) {
        await settle(
          admin,
          cancellationId,
          null,
          "review_required",
          null,
          "A autorização do Mercado Pago precisa ser verificada pelo gerente.",
        );
        const refreshed = await loadCancellation(admin, cancellationId);
        return publicCancellationResult(refreshed.cancellation);
      }

      await settle(
        admin,
        cancellationId,
        null,
        "rejected",
        null,
        "O Mercado Pago recusou o pedido de reembolso. Tente novamente ou procure o gerente.",
      );
    } else {
      return {
        ...publicCancellationResult(cancellation),
        message: "O reembolso continua em processamento. Atualize o status antes de tentar novamente.",
      };
    }
  }

  const refreshed = await loadCancellation(admin, cancellationId);
  return publicCancellationResult(refreshed.cancellation);
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Entre na sua conta para solicitar um cancelamento." }, 401);
    }

    const admin = createAdminClient();
    const { data: { user }, error: authError } = await admin.auth.getUser(
      authorization.slice("Bearer ".length),
    );
    if (authError || !user) {
      return jsonResponse({ error: "Entre na sua conta para solicitar um cancelamento." }, 401);
    }

    const body = await request.json();
    if (body?.action === "reopen-manager-trip") {
      const clientSlug = String(body.clientSlug ?? "");
      const cancellationId = String(body.cancellationId ?? "");
      const delayHours = Number(body.delayHours);
      if (
        !clientSlug
        || clientSlug.length > 80
        || !uuidPattern.test(cancellationId)
        || !Number.isInteger(delayHours)
        || delayHours < 1
        || delayHours > 6
      ) {
        return jsonResponse({ error: "Dados para reabrir a viagem inválidos." }, 400);
      }

      const { data: profile, error: profileError } = await admin
        .from("manager_profiles")
        .select("client_slug")
        .eq("user_id", user.id)
        .maybeSingle();
      if (profileError) throw new Error("Não foi possível verificar o acesso do gerente.");
      if (profile?.client_slug !== clientSlug) {
        return jsonResponse({ error: "Sua conta não pode reabrir viagens deste cliente." }, 403);
      }

      const { data: reopening, error: reopeningError } = await admin.rpc(
        "reopen_manager_trip_departure",
        {
          p_client_slug: clientSlug,
          p_cancellation_id: cancellationId,
          p_delay_hours: delayHours,
          p_manager_id: user.id,
        },
      );
      if (reopeningError) {
        return jsonResponse(
          { error: reopeningError.message },
          reopeningError.code === "42501" ? 403 : 400,
        );
      }
      return jsonResponse(reopening);
    }

    if (body?.action === "cancel-manager-trip") {
      const clientSlug = String(body.clientSlug ?? "");
      const tripId = String(body.tripId ?? "");
      const tripKind = String(body.tripKind ?? "");
      const travelDate = String(body.travelDate ?? "");
      if (
        !clientSlug
        || clientSlug.length > 80
        || !tripId
        || tripId.length > 80
        || !["weekly", "tour", "special"].includes(tripKind)
        || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)
      ) {
        return jsonResponse({ error: "Dados da viagem a cancelar inválidos." }, 400);
      }

      const { data: profile, error: profileError } = await admin
        .from("manager_profiles")
        .select("client_slug")
        .eq("user_id", user.id)
        .maybeSingle();
      if (profileError) throw new Error("Não foi possível verificar o acesso do gerente.");
      if (profile?.client_slug !== clientSlug) {
        return jsonResponse({ error: "Sua conta não pode cancelar viagens deste cliente." }, 403);
      }

      const { data: cancellation, error: cancellationError } = await admin.rpc(
        "cancel_manager_trip_departure",
        {
          p_client_slug: clientSlug,
          p_trip_id: tripId,
          p_trip_kind: tripKind,
          p_travel_date: travelDate,
          p_manager_id: user.id,
        },
      );
      if (cancellationError) {
        return jsonResponse(
          { error: cancellationError.message },
          cancellationError.code === "42501" ? 403 : cancellationError.code === "P0001" ? 409 : 400,
        );
      }

      const refunds: Array<Record<string, unknown>> = [];
      for (const request of cancellation.cancellations ?? []) {
        if (request.status !== "refund_pending" || request.paymentMode !== "automatic") continue;
        try {
          refunds.push(await processAutomaticRefund(admin, user, request.id, clientSlug));
        } catch {
          return jsonResponse({
            error: "A viagem foi cancelada, mas não foi possível confirmar todos os reembolsos. Atualize o histórico e confira as devoluções pendentes.",
            tripCancellationId: cancellation.tripCancellationId,
          }, 502);
        }
      }

      return jsonResponse({ ...cancellation, refunds });
    }

    if (!user.email || !user.email_confirmed_at) {
      return jsonResponse({ error: "Confirme o e-mail da sua conta para solicitar um cancelamento." }, 401);
    }

    if (body?.action === "resume") {
      const cancellationId = String(body.cancellationId ?? "");
      if (!uuidPattern.test(cancellationId)) {
        return jsonResponse({ error: "Solicitação de cancelamento inválida." }, 400);
      }

      const { cancellation, booking } = await loadCancellation(admin, cancellationId);
      if (booking.customer_email.toLowerCase() !== user.email.toLowerCase()) {
        return jsonResponse({ error: "A reserva não pertence à conta autenticada." }, 403);
      }
      if (cancellation.status !== "refund_pending") {
        return jsonResponse(publicCancellationResult(cancellation));
      }

      const result = await processAutomaticRefund(admin, user, cancellationId);
      return jsonResponse(result, result.status === "refund_pending" ? 202 : 200);
    }

    const bookingId = String(body?.bookingId ?? "");
    const passengerCount = Number(body?.passengerCount);
    const requestId = String(body?.requestId ?? "");
    if (
      !bookingId
      || bookingId.length > 80
      || !Number.isInteger(passengerCount)
      || passengerCount < 1
      || passengerCount > 1000
      || !uuidPattern.test(requestId)
    ) {
      return jsonResponse({ error: "Dados do cancelamento inválidos." }, 400);
    }

    const { data: cancellation, error: cancellationError } = await admin.rpc(
      "request_booking_cancellation",
      {
        p_request_id: requestId,
        p_booking_id: bookingId,
        p_passenger_count: passengerCount,
        p_customer_email: user.email,
        p_requested_by: user.id,
      },
    );
    if (cancellationError) {
      return jsonResponse(
        { error: cancellationError.message },
        cancellationError.code === "42501" ? 403 : cancellationError.code === "P0001" ? 409 : 400,
      );
    }

    if (cancellation.status !== "refund_pending") {
      return jsonResponse(cancellation);
    }

    const result = await processAutomaticRefund(admin, user, cancellation.id);
    return jsonResponse(result, result.status === "refund_pending" ? 202 : 200);
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Não foi possível processar o pedido de cancelamento.";
    return jsonResponse({ error: message }, 500);
  }
});

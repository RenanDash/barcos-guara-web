import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getMercadoPagoAccessToken } from "./mercadopago.ts";
import { requiredEnv } from "./http.ts";
import {
  getMercadoPagoCollectorFeeAmount,
  type MercadoPagoFeeDetail,
} from "./mercadoPagoFee.ts";

export interface MercadoPagoPayment {
  id: number | string;
  status: string;
  status_detail?: string;
  collector_id?: number | string;
  external_reference?: string;
  transaction_amount: number;
  currency_id: string;
  payment_method_id: string;
  payment_type_id?: string;
  preference_id?: string | null;
  fee_details?: MercadoPagoFeeDetail[] | null;
  date_of_expiration?: string;
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string;
      qr_code_base64?: string;
      ticket_url?: string;
    };
  };
}

export interface MercadoPagoRefund {
  id: number | string;
  payment_id: number | string;
  amount: number;
  status: string;
}

export class MercadoPagoRefundError extends Error {
  status: number;

  constructor(status: number) {
    super("Could not request the Mercado Pago refund.");
    this.name = "MercadoPagoRefundError";
    this.status = status;
  }
}

export interface BookingPayment {
  id: string;
  client_slug: string;
  payment_status: string;
  payment_method: "pix" | "credit_card";
  payment_amount: number;
  payment_expires_at: string;
  provider_payment_id: string | null;
  checkout_token: string;
}

export async function fetchMercadoPagoPayment(
  accessToken: string,
  paymentId: string,
): Promise<MercadoPagoPayment> {
  const response = await fetch(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) throw new Error("Could not verify Mercado Pago payment.");
  return await response.json() as MercadoPagoPayment;
}

export async function refundPayment(
  accessToken: string,
  paymentId: string,
  amount: number,
  idempotencyKey: string,
): Promise<MercadoPagoRefund> {
  if (!Number.isFinite(amount) || amount <= 0 || !idempotencyKey) {
    throw new Error("Refund amount and idempotency key are required.");
  }
  const response = await fetch(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}/refunds`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ amount }),
    },
  );
  if (!response.ok) throw new MercadoPagoRefundError(response.status);
  return await response.json() as MercadoPagoRefund;
}

export async function fetchMercadoPagoRefunds(
  accessToken: string,
  paymentId: string,
): Promise<MercadoPagoRefund[]> {
  const response = await fetch(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}/refunds`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) throw new Error("Could not load Mercado Pago refunds.");
  const refunds = await response.json();
  if (!Array.isArray(refunds)) throw new Error("Mercado Pago returned an invalid refund list.");
  return refunds as MercadoPagoRefund[];
}

export async function reconcileBookingCancellationRefunds(
  admin: SupabaseClient,
  bookingId: string,
  paymentId: string,
  accessToken: string,
): Promise<void> {
  const { data: cancellations, error } = await admin
    .from("booking_cancellations")
    .select("id, provider_refund_id")
    .eq("booking_id", bookingId)
    .eq("status", "refund_pending")
    .not("provider_refund_id", "is", null);
  if (error) throw new Error("Could not load pending booking cancellation refunds.");
  if (!cancellations?.length) return;

  const refunds = await fetchMercadoPagoRefunds(accessToken, paymentId);
  for (const cancellation of cancellations) {
    const refund = refunds.find((item) => String(item.id) === cancellation.provider_refund_id);
    if (!refund || String(refund.payment_id) !== paymentId) continue;

    const providerStatus = refund.status === "approved"
      ? "approved"
      : refund.status === "pending"
        ? "pending"
        : "rejected";
    const { error: settleError } = await admin.rpc("settle_booking_cancellation_refund", {
      p_cancellation_id: cancellation.id,
      p_provider_refund_id: String(refund.id),
      p_provider_status: providerStatus,
      p_actual_amount: Number(refund.amount),
      p_failure_reason: providerStatus === "rejected"
        ? "O Mercado Pago não confirmou o reembolso."
        : null,
    });
    if (settleError) throw new Error("Could not reconcile a booking cancellation refund.");
  }
}

export async function reconcilePayment(
  admin: SupabaseClient,
  booking: BookingPayment,
  paymentId: string,
): Promise<{
  status: string;
  expiresAt: string;
  amount: number;
  pixCopyPaste?: string | null;
  qrCodeBase64?: string | null;
}> {
  if (booking.provider_payment_id !== paymentId) {
    throw new Error("Payment reference does not match the reservation.");
  }

  const { accessToken, mpUserId } = await getMercadoPagoAccessToken(admin, booking.client_slug);
  const payment = await fetchMercadoPagoPayment(accessToken, paymentId);
  const paymentType = payment.payment_type_id === "bank_transfer"
    && payment.payment_method_id === "pix"
    ? "pix"
    : payment.payment_type_id === "credit_card" || payment.payment_type_id === "debit_card"
      ? payment.payment_type_id
      : null;
  const expectedPaymentMethod = booking.payment_method === "pix"
    ? paymentType === "pix"
    : booking.payment_method === "credit_card"
      && ["credit_card", "debit_card"].includes(paymentType ?? "");
  if (
    String(payment.id) !== paymentId
    || payment.external_reference !== booking.id
    || payment.currency_id !== "BRL"
    || !expectedPaymentMethod
    || !paymentType
    || String(payment.transaction_amount) !== String(Number(booking.payment_amount))
    || String(payment.collector_id) !== mpUserId
  ) {
    throw new Error("Mercado Pago payment data does not match the reservation.");
  }

  const { data: settled, error: settleError } = await admin.rpc("settle_pix_payment", {
    p_booking_id: booking.id,
    p_provider_payment_id: paymentId,
    p_status: payment.status,
    p_amount: payment.transaction_amount,
    p_external_reference: payment.external_reference,
    p_payment_type: paymentType,
  });
  if (settleError) throw new Error("Could not update the reservation payment status.");

  if (payment.status === "approved" && settled) {
    const feeAmount = getMercadoPagoCollectorFeeAmount(payment.fee_details);
    if (feeAmount !== null) {
      const { error: feeSaveError } = await admin
        .from("bookings")
        .update({ mercadopago_fee_amount: feeAmount })
        .eq("id", booking.id)
        .eq("client_slug", booking.client_slug)
        .eq("provider_payment_id", paymentId)
        .eq("payment_status", "paid");
      if (feeSaveError) throw new Error("Could not save the Mercado Pago payment fee.");
    }
  }

  if (payment.status === "approved" || payment.status === "refunded") {
    await reconcileBookingCancellationRefunds(admin, booking.id, paymentId, accessToken);
  }

  if (payment.status === "approved" && !settled) {
    try {
      const refund = await refundPayment(
        accessToken,
        paymentId,
        payment.transaction_amount,
        `pix-refund-${paymentId}`,
      );
      if (refund.status !== "approved") {
        const { error: refundPendingError } = await admin
          .from("bookings")
          .update({ payment_status: "refund_pending" })
          .eq("id", booking.id)
          .eq("provider_payment_id", paymentId);
        if (refundPendingError) throw new Error("Could not record the pending payment refund.");
        return {
          status: "refund_pending",
          expiresAt: booking.payment_expires_at,
          amount: booking.payment_amount,
        };
      }
      const { error: refundUpdateError } = await admin
        .from("bookings")
        .update({ payment_status: "refunded" })
        .eq("id", booking.id)
        .eq("provider_payment_id", paymentId);
      if (refundUpdateError) throw new Error("Could not record the payment refund.");
      return { status: "refunded", expiresAt: booking.payment_expires_at, amount: booking.payment_amount };
    } catch (error) {
      await admin
        .from("bookings")
        .update({ payment_status: "refund_pending" })
        .eq("id", booking.id)
        .eq("provider_payment_id", paymentId);
      throw error;
    }
  }

  if (
    new Date(booking.payment_expires_at).getTime() <= Date.now()
    && ["pending", "in_process"].includes(payment.status)
  ) {
    await admin
      .from("bookings")
      .update({ payment_status: "expired" })
      .eq("id", booking.id)
      .eq("payment_status", "pending");
    return { status: "expired", expiresAt: booking.payment_expires_at, amount: booking.payment_amount };
  }

  const { data: current, error: readError } = await admin
    .from("bookings")
    .select("payment_status")
    .eq("id", booking.id)
    .single();
  if (readError) throw new Error("Could not read the reservation payment status.");

  return {
    status: current.payment_status,
    expiresAt: booking.payment_expires_at,
    amount: booking.payment_amount,
    pixCopyPaste: current.payment_status === "pending"
      ? payment.point_of_interaction?.transaction_data?.qr_code ?? null
      : null,
    qrCodeBase64: current.payment_status === "pending"
      ? payment.point_of_interaction?.transaction_data?.qr_code_base64 ?? null
      : null,
  };
}

export async function verifyMercadoPagoSignature(
  request: Request,
  paymentId: string,
): Promise<boolean> {
  const secret = requiredEnv("MP_WEBHOOK_SECRET");
  const signature = request.headers.get("x-signature");
  const requestId = request.headers.get("x-request-id");
  if (!signature || !requestId) return false;

  const parts = Object.fromEntries(
    signature.split(",").map((part) => {
      const [key, ...valueParts] = part.trim().split("=");
      return [key, valueParts.join("=")];
    }),
  );
  if (!parts.ts || !parts.v1) return false;

  const manifest = `id:${paymentId};request-id:${requestId};ts:${parts.ts};`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)),
  );
  const expected = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(expected, parts.v1.toLowerCase());
}

function timingSafeEqual(first: string, second: string): boolean {
  if (first.length !== second.length) return false;
  let difference = 0;
  for (let index = 0; index < first.length; index += 1) {
    difference |= first.charCodeAt(index) ^ second.charCodeAt(index);
  }
  return difference === 0;
}

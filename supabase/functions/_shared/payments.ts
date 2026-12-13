import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getMercadoPagoAccessToken } from "./mercadopago.ts";
import { requiredEnv } from "./http.ts";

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
  date_of_expiration?: string;
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string;
      qr_code_base64?: string;
      ticket_url?: string;
    };
  };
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
): Promise<void> {
  const response = await fetch(
    `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}/refunds`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": `pix-refund-${paymentId}`,
      },
      body: "{}",
    },
  );
  if (!response.ok) throw new Error("Could not refund the payment.");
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

  if (payment.status === "approved" && !settled) {
    try {
      await refundPayment(accessToken, paymentId);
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

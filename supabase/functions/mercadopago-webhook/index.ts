import { jsonResponse } from "../_shared/http.ts";
import {
  fetchMercadoPagoPayment,
  refundPayment,
  reconcilePayment,
  verifyMercadoPagoSignature,
  type BookingPayment,
} from "../_shared/payments.ts";
import { getMercadoPagoAccessToken } from "../_shared/mercadopago.ts";
import { createAdminClient } from "../_shared/supabase.ts";

Deno.serve(async (request) => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const paymentId = url.searchParams.get("data.id")
      ?? body?.data?.id?.toString()
      ?? "";
    if (!paymentId) return jsonResponse({ error: "Missing payment ID." }, 400);

    if (!await verifyMercadoPagoSignature(request, paymentId)) {
      return jsonResponse({ error: "Invalid webhook signature." }, 401);
    }

    const admin = createAdminClient();
    const clientSlug = url.searchParams.get("client_slug");
    if (clientSlug) {
      const { accessToken, mpUserId } = await getMercadoPagoAccessToken(admin, clientSlug);
      const payment = await fetchMercadoPagoPayment(accessToken, paymentId);
      if (
        String(payment.id) !== paymentId
        || String(payment.collector_id) !== mpUserId
        || !payment.external_reference
        || !payment.payment_type_id
        || !["credit_card", "debit_card"].includes(payment.payment_type_id)
      ) {
        return jsonResponse({ error: "Mercado Pago payment data does not match the card checkout." }, 400);
      }

      const { data: booking, error: bookingError } = await admin
        .from("bookings")
        .select("id, client_slug, payment_status, payment_method, payment_amount, payment_expires_at, provider_payment_id, provider_preference_id, checkout_token")
        .eq("id", payment.external_reference)
        .eq("client_slug", clientSlug)
        .maybeSingle();
      if (bookingError) throw new Error("Could not find the reservation for this card payment.");
      if (!booking || booking.payment_method !== "credit_card") {
        return jsonResponse({ error: "Reservation for card payment is not available." }, 503);
      }
      if (
        payment.currency_id !== "BRL"
        || Number(payment.transaction_amount) !== Number(booking.payment_amount)
        || (
          payment.preference_id
          && booking.provider_preference_id
          && String(payment.preference_id) !== booking.provider_preference_id
        )
      ) {
        return jsonResponse({ error: "Card payment amount does not match the reservation." }, 400);
      }
      if (booking.provider_payment_id && booking.provider_payment_id !== paymentId) {
        if (payment.status === "approved") {
          await refundPayment(
            accessToken,
            paymentId,
            payment.transaction_amount,
            `orphan-payment-refund-${paymentId}`,
          );
        }
        return jsonResponse({ received: true });
      }

      if (!booking.provider_payment_id) {
        const { error: savePaymentError } = await admin
          .from("bookings")
          .update({ provider_payment_id: paymentId })
          .eq("id", booking.id)
          .eq("client_slug", clientSlug)
          .is("provider_payment_id", null);
        if (savePaymentError) throw new Error("Could not link the card payment to the reservation.");
      }

      const { data: linkedBooking, error: linkedBookingError } = await admin
        .from("bookings")
        .select("id, client_slug, payment_status, payment_method, payment_amount, payment_expires_at, provider_payment_id, checkout_token")
        .eq("id", booking.id)
        .single();
      if (linkedBookingError) throw new Error("Could not reload the reservation for this card payment.");
      if (linkedBooking.provider_payment_id !== paymentId) {
        return jsonResponse({ error: "A different payment is already linked to this reservation." }, 409);
      }

      await reconcilePayment(admin, linkedBooking as BookingPayment, paymentId);
      return jsonResponse({ received: true });
    }

    const { data: booking, error } = await admin
      .from("bookings")
      .select("id, client_slug, payment_status, payment_method, payment_amount, payment_expires_at, provider_payment_id, checkout_token")
      .eq("provider_payment_id", paymentId)
      .maybeSingle();
    if (error) throw new Error("Could not find the reservation for this payment.");
    if (!booking) return jsonResponse({ error: "Reservation for payment is not available yet." }, 503);

    await reconcilePayment(admin, booking as BookingPayment, paymentId);
    return jsonResponse({ received: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not process Mercado Pago notification.";
    console.error("Mercado Pago webhook processing failed.", {
      requestId: request.headers.get("x-request-id"),
      message: message.slice(0, 300),
    });
    return jsonResponse({ error: message }, 500);
  }
});

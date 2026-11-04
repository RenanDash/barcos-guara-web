import { jsonResponse } from "../_shared/http.ts";
import {
  reconcilePayment,
  verifyMercadoPagoSignature,
  type BookingPayment,
} from "../_shared/payments.ts";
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
    const { data: booking, error } = await admin
      .from("bookings")
      .select("id, client_slug, payment_status, payment_amount, payment_expires_at, provider_payment_id, checkout_token")
      .eq("provider_payment_id", paymentId)
      .maybeSingle();
    if (error) throw new Error("Could not find the reservation for this payment.");
    if (!booking) return jsonResponse({ error: "Reservation for payment is not available yet." }, 503);

    await reconcilePayment(admin, booking as BookingPayment, paymentId);
    return jsonResponse({ received: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not process Mercado Pago notification.";
    return jsonResponse({ error: message }, 500);
  }
});

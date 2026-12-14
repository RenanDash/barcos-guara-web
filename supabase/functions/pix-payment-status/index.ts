import { handleOptions, jsonResponse } from "../_shared/http.ts";
import type { BookingPayment } from "../_shared/payments.ts";
import { reconcilePayment, reconcilePendingCardPayment } from "../_shared/payments.ts";
import { createAdminClient } from "../_shared/supabase.ts";

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const { bookingId, checkoutToken } = await request.json();
    if (typeof bookingId !== "string" || typeof checkoutToken !== "string") {
      return jsonResponse({ error: "Dados de consulta inválidos." }, 400);
    }

    const admin = createAdminClient();
    const { data: booking, error } = await admin
      .from("bookings")
      .select("id, client_slug, payment_status, payment_method, payment_amount, payment_expires_at, provider_payment_id, provider_preference_id, checkout_token")
      .eq("id", bookingId)
      .eq("checkout_token", checkoutToken)
      .maybeSingle();
    if (error) throw new Error("Could not read payment status.");
    if (!booking) return jsonResponse({ error: "Pagamento não encontrado." }, 404);

    let status = booking.payment_status;
    if (status === "pending" && booking.payment_method === "credit_card") {
      status = await reconcilePendingCardPayment(admin, booking as BookingPayment);
    } else if (status === "pending" && booking.provider_payment_id) {
      const result = await reconcilePayment(
        admin,
        booking as BookingPayment,
        booking.provider_payment_id,
      );
      status = result.status;
    }

    if (
      status === "pending"
      && new Date(booking.payment_expires_at).getTime() <= Date.now()
    ) {
      const { error: expireError } = await admin
        .from("bookings")
        .update({ payment_status: "expired" })
        .eq("id", booking.id)
        .eq("payment_status", "pending");
      if (expireError) throw new Error("Could not expire the pending reservation.");
      status = "expired";
    }

    return jsonResponse({
      status,
      amount: booking.payment_amount,
      expiresAt: booking.payment_expires_at,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível consultar o pagamento.";
    return jsonResponse({ error: message }, 400);
  }
});

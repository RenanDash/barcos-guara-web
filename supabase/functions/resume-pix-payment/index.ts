import { handleOptions, jsonResponse } from "../_shared/http.ts";
import type { BookingPayment } from "../_shared/payments.ts";
import {
  expirePendingPaymentIfDue,
  reconcilePayment,
  reconcilePendingCardPayment,
} from "../_shared/payments.ts";
import { createAdminClient } from "../_shared/supabase.ts";

const bookingIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Entre na sua conta para consultar o Pix." }, 401);
    }

    const admin = createAdminClient();
    const { data: { user }, error: authError } = await admin.auth.getUser(
      authorization.slice("Bearer ".length),
    );
    if (authError || !user?.email || !user.email_confirmed_at) {
      return jsonResponse({ error: "Entre com uma conta de e-mail confirmada." }, 401);
    }

    const body = await request.json();
    const bookingId = typeof body?.bookingId === "string" ? body.bookingId : "";
    if (!bookingIdPattern.test(bookingId)) {
      return jsonResponse({ error: "Identificador de passagem inválido." }, 400);
    }

    const { data: booking, error: bookingError } = await admin
      .from("bookings")
      .select("id, client_slug, customer_email, payment_status, payment_method, payment_amount, payment_expires_at, provider_payment_id, provider_preference_id, checkout_token")
      .eq("id", bookingId)
      .maybeSingle();
    if (bookingError) throw new Error("Could not load the customer reservation.");
    if (!booking || booking.customer_email?.toLowerCase() !== user.email.toLowerCase()) {
      return jsonResponse({ error: "Passagem não encontrada para esta conta." }, 404);
    }
    if (!["pix", "credit_card"].includes(booking.payment_method)) {
      return jsonResponse({ error: "Esta passagem não possui pagamento pendente suportado." }, 409);
    }
    if (booking.payment_status !== "pending") {
      return jsonResponse({
        status: booking.payment_status,
        amount: booking.payment_amount,
        expiresAt: booking.payment_expires_at,
      });
    }
    if (booking.payment_method === "credit_card") {
      let status = await reconcilePendingCardPayment(admin, booking as BookingPayment);
      if (status === "pending") {
        status = await expirePendingPaymentIfDue(admin, {
          ...(booking as BookingPayment),
          payment_status: status,
        });
      }
      return jsonResponse({
        status,
        amount: booking.payment_amount,
        expiresAt: booking.payment_expires_at,
      });
    }
    if (!booking.provider_payment_id) {
      return jsonResponse({ error: "O Pix desta passagem ainda não está disponível." }, 409);
    }

    const payment = await reconcilePayment(
      admin,
      booking as BookingPayment,
      booking.provider_payment_id,
    );
    if (payment.status !== "pending") {
      return jsonResponse({
        status: payment.status,
        amount: payment.amount,
        expiresAt: payment.expiresAt,
      });
    }
    if (!payment.pixCopyPaste || !payment.qrCodeBase64) {
      return jsonResponse({ error: "Não foi possível recuperar o Pix pendente." }, 503);
    }

    return jsonResponse({
      status: payment.status,
      amount: payment.amount,
      expiresAt: payment.expiresAt,
      pixCopyPaste: payment.pixCopyPaste,
      qrCodeBase64: payment.qrCodeBase64,
    });
  } catch (error) {
    console.error(
      "Could not reconcile pending customer payment:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return jsonResponse({ error: "Não foi possível atualizar o pagamento pendente." }, 500);
  }
});

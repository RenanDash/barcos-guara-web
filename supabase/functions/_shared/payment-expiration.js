const PIX_PAYMENT_EXPIRATION_MS = 15 * 60 * 1000;
const CARD_PAYMENT_EXPIRATION_MS = 15 * 60 * 1000;

export function getPaymentExpiration(paymentMethod, now = Date.now()) {
  const duration = paymentMethod === "pix"
    ? PIX_PAYMENT_EXPIRATION_MS
    : CARD_PAYMENT_EXPIRATION_MS;
  return new Date(now + duration).toISOString();
}

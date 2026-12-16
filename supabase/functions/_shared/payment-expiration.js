const PIX_PAYMENT_EXPIRATION_MS = 15 * 60 * 1000;
const CARD_PAYMENT_EXPIRATION_MS = 15 * 60 * 1000;

export function isPaymentExpired(expiresAt, now = Date.now()) {
  const expiration = Date.parse(expiresAt);
  return Number.isFinite(expiration) && expiration <= now;
}

export function getPaymentExpiration(paymentMethod, now = Date.now()) {
  const duration = paymentMethod === "pix"
    ? PIX_PAYMENT_EXPIRATION_MS
    : CARD_PAYMENT_EXPIRATION_MS;
  return new Date(now + duration).toISOString();
}

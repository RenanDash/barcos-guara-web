export function getEffectivePaymentStatus(paymentStatus, paymentExpiresAt, now = Date.now()) {
  if (paymentStatus !== 'pending' || !paymentExpiresAt) return paymentStatus;

  const expiration = Date.parse(paymentExpiresAt);
  return Number.isFinite(expiration) && expiration <= now
    ? 'expired'
    : paymentStatus;
}

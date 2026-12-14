const allowedCheckoutOrigins = new Set([
  "https://taxi-nautico-teste.web.app",
  "https://taxinautico.com.br",
]);

export function getCheckoutBackUrls(origin, clientSlug) {
  if (!allowedCheckoutOrigins.has(origin)) return null;

  const returnUrl = `${origin}/${encodeURIComponent(clientSlug)}?payment_return=1`;
  return {
    success: `${returnUrl}&checkout_result=success`,
    pending: `${returnUrl}&checkout_result=pending`,
    failure: `${returnUrl}&checkout_result=failure`,
  };
}

const passwordFlowTypes = new Set(['invite', 'recovery']);

export function isPasswordRecoveryLocation(search = '', hash = '', isMasterOAuthPending = false) {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  return passwordFlowTypes.has(searchParams.get('type'))
    || passwordFlowTypes.has(hashParams.get('type'))
    || searchParams.get('password_reset') === '1'
    || (searchParams.has('code') && !isMasterOAuthPending);
}

export function getPasswordRecoveryRedirectUrl(origin) {
  const redirectUrl = new URL('/login', origin);
  redirectUrl.searchParams.set('password_reset', '1');
  return redirectUrl.toString();
}

export function shouldRedirectToManagement(managerSlug, clients, isRecovery) {
  return !isRecovery
    && Boolean(managerSlug)
    && clients.some((client) => client.slug === managerSlug);
}

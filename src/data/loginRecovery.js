export function shouldRedirectToManagement(managerSlug, clients, isRecovery) {
  return !isRecovery
    && Boolean(managerSlug)
    && clients.some((client) => client.slug === managerSlug);
}

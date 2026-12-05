export function createAuditService(repository) {
  return {
    async record({ request, userId = null, eventType, outcome = 'success', metadata = {} }) {
      if (!repository?.recordAuthenticationAudit) return null;
      const headers = request?.headers ?? {};
      return repository.recordAuthenticationAudit({
        userId,
        eventType,
        outcome,
        ipAddress: request?.socket?.remoteAddress ?? null,
        userAgent: typeof headers['user-agent'] === 'string' ? headers['user-agent'].slice(0, 512) : null,
        requestId: typeof headers['x-request-id'] === 'string' ? headers['x-request-id'].slice(0, 128) : null,
        metadata,
      });
    },
    list(criteria) {
      if (!repository?.listAuthenticationAudit) return Promise.resolve([]);
      return repository.listAuthenticationAudit(criteria);
    },
  };
}

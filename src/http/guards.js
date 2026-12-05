import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function requireUser(request, secret, repository) {
  const authorization = request.headers.authorization;
  const match = typeof authorization === 'string' && /^Bearer ([^\s]+)$/i.exec(authorization);
  if (!match) throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
  const payload = verifyToken(match[1], { secret });
  if (repository?.getUserById) {
    if (typeof repository.getUserAuthVersionSync === 'function') {
      const currentVersion = repository.getUserAuthVersionSync(payload.sub);
      if (currentVersion === null
        || (!Number.isSafeInteger(payload.authVersion) && currentVersion > 0)
        || (Number.isSafeInteger(payload.authVersion) && payload.authVersion !== currentVersion)) {
        throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
      }
    }
  }
  return payload;
}

export function requireRole(user, ...roles) {
  if (!user || !roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'Your account is not allowed to perform this action');
  }
  return user;
}

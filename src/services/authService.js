import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CREDENTIALS = 'Email or password is incorrect';
const PASSWORD_RESET_MS = 30 * 60 * 1000;

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

function normalizeEmail(email) {
  if (typeof email !== 'string') throw new DomainError('VALIDATION', 'email must be a valid email address');
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    throw new DomainError('VALIDATION', 'email must be a valid email address');
  }
  return normalized;
}

function validEmail(value) {
  return typeof value === 'string'
    && value.trim().length <= 254
    && EMAIL_PATTERN.test(value.trim().toLowerCase());
}

export function createAuthService(repository, {
  tokenSecret = process.env.AUTH_TOKEN_SECRET,
  bootstrapToken = process.env.ADMIN_SETUP_TOKEN,
  clock = { now: () => new Date() },
} = {}) {
  if (typeof tokenSecret !== 'string' || Buffer.byteLength(tokenSecret) < 32) {
    throw new Error('AUTH_TOKEN_SECRET must contain at least 32 bytes');
  }
  const dummyHash = hashPassword(randomBytes(32).toString('base64url'));

  return {
    async signup({ email, password, role = 'attendee' } = {}) {
      const normalizedEmail = normalizeEmail(email);
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw new DomainError('VALIDATION', 'password must contain between 8 and 1024 characters');
      }
      const user = await repository.createUser({
        id: randomBytes(16).toString('hex'),
        email: normalizedEmail,
        passwordHash: await hashPassword(password),
        role: 'attendee',
        status: 'active',
      });
      return {
        user: publicUser(user),
        token: signToken({ sub: user.id, role: user.role, authVersion: user.authVersion ?? 0 }, { secret: tokenSecret }),
      };
    },

    async login({ email, password } = {}) {
      const normalizedEmail = validEmail(email) ? email.trim().toLowerCase() : '';
      const user = normalizedEmail ? await repository.getUserByEmail(normalizedEmail) : null;
      const storedHash = user?.passwordHash ?? await dummyHash;
      const passwordMatches = await verifyPassword(typeof password === 'string' ? password : '\0', storedHash);
      if (!user || !passwordMatches) {
        throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS);
      }
      return {
        user: publicUser(user),
        token: signToken({ sub: user.id, role: user.role, authVersion: user.authVersion ?? 0 }, { secret: tokenSecret }),
      };
    },

    async getCurrentUser(id) {
      const user = await repository.getUserById(id);
      if (!user) throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
      return publicUser(user);
    },

    async bootstrapAdmin({ email, password, name, setupToken } = {}) {
      if (typeof bootstrapToken !== 'string' || bootstrapToken.length < 32) {
        throw new DomainError('FORBIDDEN', 'Administrator bootstrap is not configured');
      }
      if (typeof setupToken !== 'string') {
        throw new DomainError('UNAUTHENTICATED', 'A valid administrator setup token is required');
      }
      const supplied = Buffer.from(setupToken);
      const configured = Buffer.from(bootstrapToken);
      if (supplied.length !== configured.length || !timingSafeEqual(supplied, configured)) {
        throw new DomainError('UNAUTHENTICATED', 'A valid administrator setup token is required');
      }
      if (typeof repository.countUsersByRole === 'function'
        && await repository.countUsersByRole('admin') > 0) {
        throw new DomainError('CONFLICT', 'An administrator account already exists');
      }
      const normalizedEmail = normalizeEmail(email);
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw new DomainError('VALIDATION', 'password must contain between 8 and 1024 characters');
      }
      const user = await repository.createUser({
        id: randomBytes(16).toString('hex'),
        email: normalizedEmail,
        name: typeof name === 'string' && name.trim() ? name.trim() : null,
        passwordHash: await hashPassword(password),
        role: 'admin',
        status: 'active',
      });
      return {
        user: publicUser(user),
        token: signToken({ sub: user.id, role: user.role, authVersion: user.authVersion ?? 0 }, { secret: tokenSecret }),
      };
    },

    async provisionOrganizer({ email, password, name } = {}, adminId) {
      const admin = await repository.getUserById(adminId);
      if (!admin || admin.role !== 'admin' || admin.status !== 'active') {
        throw new DomainError('FORBIDDEN', 'An active administrator account is required');
      }
      const normalizedEmail = normalizeEmail(email);
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw new DomainError('VALIDATION', 'password must contain between 8 and 1024 characters');
      }
      const user = await repository.createUser({
        id: randomBytes(16).toString('hex'),
        email: normalizedEmail,
        name: typeof name === 'string' && name.trim() ? name.trim() : null,
        passwordHash: await hashPassword(password),
        role: 'organizer',
        status: 'active',
      });
      return { user: publicUser(user) };
    },

    async forgotPassword({ email } = {}) {
      if (typeof email === 'string') {
        const normalizedEmail = email.trim().toLowerCase();
        const user = await repository.getUserByEmail(normalizedEmail);
        if (user) {
          const resetToken = randomBytes(32).toString('base64url');
          const tokenHash = createHash('sha256').update(resetToken).digest('hex');
          const now = clock.now();
          await repository.createPasswordResetToken({
            id: randomBytes(16).toString('hex'),
            userId: user.id,
            tokenHash,
            expiresAt: new Date(now.getTime() + PASSWORD_RESET_MS).toISOString(),
            usedAt: null,
            createdAt: now.toISOString(),
          });
          return {
            message: 'If an account exists for that email, password-reset instructions have been prepared.',
            resetToken,
          };
        }
      }
      return { message: 'If an account exists for that email, password-reset instructions have been prepared.' };
    },

    async resetPassword({ token, password } = {}) {
      if (typeof token !== 'string' || !token) {
        throw new DomainError('VALIDATION', 'Reset token is required');
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw new DomainError('VALIDATION', 'password must contain between 8 and 1024 characters');
      }
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const reset = await repository.getPasswordResetToken(tokenHash);
      if (!reset || reset.usedAt) {
        throw new DomainError('RESET_TOKEN_USED', 'Password reset link is invalid or has already been used');
      }
      if (Date.parse(reset.expiresAt) <= clock.now().getTime()) {
        throw new DomainError('RESET_TOKEN_EXPIRED', 'Password reset link has expired');
      }
      const passwordHash = await hashPassword(password);
      const consumed = await repository.consumePasswordResetToken(tokenHash, passwordHash, clock.now().toISOString());
      if (!consumed) {
        throw new DomainError('RESET_TOKEN_USED', 'Password reset link is invalid or has already been used');
      }
      return { user: publicUser(consumed) };
    },
  };
}

import { createHash, randomBytes } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { hashPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITATION_MS = 24 * 60 * 60 * 1000;

const requiredText = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new DomainError('VALIDATION', `${name} must be a non-empty string`);
  return value.trim();
};

export function createOrganizerInvitationService(repository, { emailService, auditService, tokenSecret, clock = { now: () => new Date() } }) {
  return {
    async list(adminId) {
      const admin = await repository.getUserById(adminId);
      if (!admin || admin.role !== 'admin' || admin.status !== 'active') {
        throw new DomainError('FORBIDDEN', 'An active administrator account is required');
      }
      return repository.listOrganizerInvitations();
    },

    async create({ name, email }, adminId, request) {
      const admin = await repository.getUserById(adminId);
      if (!admin || admin.role !== 'admin' || admin.status !== 'active') {
        await auditService.record({ request, userId: adminId, eventType: 'organizer_invitation_create', outcome: 'failure', metadata: { reason: 'unauthorized_admin' } });
        throw new DomainError('FORBIDDEN', 'An active administrator account is required');
      }
      name = requiredText(name, 'name');
      if (typeof email !== 'string') throw new DomainError('VALIDATION', 'email must be a valid email address');
      email = email.trim().toLowerCase();
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) throw new DomainError('VALIDATION', 'email must be a valid email address');
      if (await repository.getUserByEmail(email)) throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');

      const rawToken = randomBytes(32).toString('base64url');
      const now = clock.now();
      const invitation = {
        id: randomBytes(16).toString('hex'),
        name,
        email,
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
        expiresAt: new Date(now.getTime() + INVITATION_MS).toISOString(),
        acceptedAt: null,
        revokedAt: null,
        createdBy: adminId,
        createdAt: now.toISOString(),
      };
      await repository.createOrganizerInvitation(invitation);
      await auditService.record({ request, userId: adminId, eventType: 'organizer_invitation_created', outcome: 'success', metadata: { invitationId: invitation.id, recipientDomain: email.split('@')[1] } });
      const delivery = await emailService.send({
        workflow: 'organizer_invitation',
        to: email,
        name,
        kind: 'organizer_invitation',
        actionPath: `/organizer-setup.html?token=${encodeURIComponent(rawToken)}`,
        expiresAt: invitation.expiresAt,
      });
      return {
        id: invitation.id,
        name,
        email,
        expiresAt: invitation.expiresAt,
        deliveryStatus: delivery.status,
        setupToken: process.env.NODE_ENV === 'test' ? rawToken : undefined,
        setupLink: process.env.NODE_ENV === 'test'
          ? `/organizer-setup.html?token=${encodeURIComponent(rawToken)}`
          : undefined,
      };
    },

    async validate(token) {
      if (typeof token !== 'string' || !token) throw new DomainError('INVALID', 'Organizer invitation is invalid');
      const invitation = await repository.getOrganizerInvitationByTokenHash(createHash('sha256').update(token).digest('hex'));
      if (!invitation || invitation.revokedAt) throw new DomainError('INVALID', 'Organizer invitation is invalid');
      if (invitation.acceptedAt) throw new DomainError('INVITATION_USED', 'Organizer invitation has already been used');
      if (Date.parse(invitation.expiresAt) <= clock.now().getTime()) throw new DomainError('INVITATION_EXPIRED', 'Organizer invitation has expired');
      return { name: invitation.name, email: invitation.email, expiresAt: invitation.expiresAt };
    },

    async accept({ token, password }, request) {
      await this.validate(token);
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw new DomainError('VALIDATION', 'password must contain between 8 and 1024 characters');
      }
      const passwordHash = await hashPassword(password);
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const user = await repository.acceptOrganizerInvitation(tokenHash, passwordHash, clock.now().toISOString());
      if (!user) throw new DomainError('INVITATION_USED', 'Organizer invitation is invalid or has already been used');
      await auditService.record({ request, userId: user.id, eventType: 'organizer_invitation_accepted', outcome: 'success', metadata: {} });
      await emailService.send({
        workflow: 'organizer_confirmation',
        to: user.email,
        name: user.name,
        kind: 'organizer_confirmation',
        actionPath: '/organizer.html',
      });
      return {
        user: { id: user.id, email: user.email, role: user.role },
        token: signToken({ sub: user.id, role: 'organizer', authVersion: user.authVersion ?? 0 }, { secret: tokenSecret }),
      };
    },

    async revoke(id, adminId, request) {
      const admin = await repository.getUserById(adminId);
      if (!admin || admin.role !== 'admin' || admin.status !== 'active') throw new DomainError('FORBIDDEN', 'An active administrator account is required');
      const revoked = await repository.revokeOrganizerInvitation(id, clock.now().toISOString());
      if (!revoked) throw new DomainError('NOT_FOUND', 'Pending invitation not found');
      await auditService.record({ request, userId: adminId, eventType: 'organizer_invitation_revoked', outcome: 'success', metadata: { invitationId: id } });
      return revoked;
    },

    async resend(id, adminId, request) {
      const admin = await repository.getUserById(adminId);
      if (!admin || admin.role !== 'admin' || admin.status !== 'active') throw new DomainError('FORBIDDEN', 'An active administrator account is required');
      const current = await repository.getOrganizerInvitation(id);
      if (!current || current.acceptedAt || current.revokedAt) throw new DomainError('NOT_FOUND', 'Pending invitation not found');
      const rawToken = randomBytes(32).toString('base64url');
      const now = clock.now();
      const replacement = {
        id: randomBytes(16).toString('hex'),
        name: current.name,
        email: current.email,
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
        expiresAt: new Date(now.getTime() + INVITATION_MS).toISOString(),
        acceptedAt: null,
        revokedAt: null,
        createdBy: adminId,
        createdAt: now.toISOString(),
      };
      const rotated = await repository.rotateOrganizerInvitation(id, replacement, now.toISOString());
      if (!rotated) throw new DomainError('NOT_FOUND', 'Pending invitation not found');
      await auditService.record({ request, userId: adminId, eventType: 'organizer_invitation_resend', outcome: 'success', metadata: { invitationId: id, replacementId: replacement.id } });
      await emailService.send({
        workflow: 'organizer_invitation',
        to: replacement.email,
        name: replacement.name,
        kind: 'organizer_invitation',
        actionPath: `/organizer-setup.html?token=${encodeURIComponent(rawToken)}`,
        expiresAt: replacement.expiresAt,
      });
      return replacement;
    },
  };
}

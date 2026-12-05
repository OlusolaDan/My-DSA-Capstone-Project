import { createHash, randomBytes } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { hashPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITATION_MS = 24 * 60 * 60 * 1000;

function requiredText(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new DomainError('VALIDATION', `${name} must be a non-empty string`);
  }
  return value.trim();
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function createStaffProvisioningService(repository, { tokenSecret, clock = { now: () => new Date() }, emailService, auditService } = {}) {
  return {
    async createInvitation({ name, email }, organizerId, request) {
      name = requiredText(name, 'name');
      if (typeof email !== 'string') throw new DomainError('VALIDATION', 'email must be a valid email address');
      email = email.trim().toLowerCase();
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
        throw new DomainError('VALIDATION', 'email must be a valid email address');
      }
      const setupToken = randomBytes(32).toString('base64url');
      const now = clock.now();
      const user = {
        id: randomBytes(16).toString('hex'),
        name,
        email,
        passwordHash: null,
        role: 'staff',
        status: 'pending',
      };
      const invitation = {
        id: randomBytes(16).toString('hex'),
        staffUserId: user.id,
        email,
        name,
        tokenHash: hashToken(setupToken),
        expiresAt: new Date(now.getTime() + INVITATION_MS).toISOString(),
        usedAt: null,
        revokedAt: null,
        createdBy: organizerId,
        createdAt: now.toISOString(),
      };
      await repository.createStaffInvitation(user, invitation);
      if (auditService) await auditService.record({ request, userId: organizerId, eventType: 'staff_invitation_created', outcome: 'success', metadata: { staffUserId: user.id, recipientDomain: email.split('@')[1] } });
      let deliveryStatus = 'not_configured';
      if (emailService) {
        const delivery = await emailService.send({
          workflow: 'staff_invitation',
          to: email,
          name,
          kind: 'staff_invitation',
          actionPath: `/staff-setup.html?token=${encodeURIComponent(setupToken)}`,
          expiresAt: invitation.expiresAt,
        });
        deliveryStatus = delivery.status;
      }
      return {
        id: invitation.id,
        staffUserId: user.id,
        name,
        email,
        expiresAt: invitation.expiresAt,
        setupToken,
        setupLink: `/staff-setup.html?token=${encodeURIComponent(setupToken)}`,
        deliveryStatus,
      };
    },

    async validateSetupToken(token) {
      if (typeof token !== 'string' || !token) throw new DomainError('INVALID', 'Setup token is invalid');
      const invitation = await repository.getStaffInvitationByTokenHash(hashToken(token));
      if (!invitation || invitation.revokedAt) throw new DomainError('INVALID', 'Setup token is invalid');
      if (invitation.usedAt) throw new DomainError('INVITATION_USED', 'Setup token has already been used');
      if (Date.parse(invitation.expiresAt) <= clock.now().getTime()) {
        throw new DomainError('INVITATION_EXPIRED', 'Setup token has expired');
      }
      return { staffUserId: invitation.staffUserId, name: invitation.name, email: invitation.email, expiresAt: invitation.expiresAt };
    },

    async completeSetup({ token, password }, request) {
      await this.validateSetupToken(token);
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw new DomainError('VALIDATION', 'password must contain between 8 and 1024 characters');
      }
      const passwordHash = await hashPassword(password);
      const completed = await repository.consumeStaffInvitation(hashToken(token), passwordHash, clock.now().toISOString());
      if (!completed) throw new DomainError('INVITATION_USED', 'Setup token has already been used');
      if (auditService) await auditService.record({ request, userId: completed.id, eventType: 'staff_account_activated', outcome: 'success', metadata: {} });
      return {
        user: {
          id: completed.id,
          email: completed.email,
          role: 'staff',
        },
        token: signToken({ sub: completed.id, role: 'staff', authVersion: completed.authVersion ?? 0 }, { secret: tokenSecret }),
      };
    },

    async listStaff(organizerId) {
      return repository.listStaffForOrganizer(organizerId);
    },

    async createAssignment({ staffUserId, eventId }, organizerId) {
      staffUserId = requiredText(staffUserId, 'staffUserId');
      eventId = requiredText(eventId, 'eventId');
      const event = await repository.getEvent(eventId);
      if (event.organizerId !== organizerId) throw new DomainError('FORBIDDEN', 'Only the event organizer can assign staff');
      const staff = await repository.getUserById(staffUserId);
      if (!staff || staff.role !== 'staff' || staff.status !== 'active') {
        throw new DomainError('NOT_FOUND', 'Active staff account not found');
      }
      return repository.createStaffAssignment({
        id: randomBytes(16).toString('hex'),
        staffUserId,
        eventId,
        assignedBy: organizerId,
        status: 'active',
        assignedAt: clock.now().toISOString(),
      });
    },

    async revokeAssignment(assignmentId, organizerId) {
      assignmentId = requiredText(assignmentId, 'assignmentId');
      const assignment = await repository.getStaffAssignment(assignmentId);
      if (!assignment) throw new DomainError('NOT_FOUND', 'Assignment not found');
      const event = await repository.getEvent(assignment.eventId);
      if (event.organizerId !== organizerId) throw new DomainError('FORBIDDEN', 'Only the event organizer can revoke assignments');
      return repository.revokeStaffAssignment(assignmentId, clock.now().toISOString());
    },

    async listAssignments(organizerId) {
      return repository.listStaffAssignmentsForOrganizer(organizerId);
    },

    async listAssignedEvents(staffUserId) {
      return repository.listAssignedEventsForStaff(staffUserId);
    },
  };
}

import { DomainError } from '../domain/errors.js';
import { createConnection } from '../db/connection.js';
import { randomBytes } from 'node:crypto';

const eventFromRow = (row) => ({
  id: row.id,
  organizerId: row.organizer_id,
  title: row.title,
  city: row.city,
  venue: row.venue,
  date: row.date,
  status: row.status,
});

const tierFromRow = (row) => ({
  id: row.id,
  eventId: row.event_id,
  name: row.name,
  priceCents: row.price_cents,
  capacity: row.capacity,
  sold: row.sold,
  seatsLeft: row.capacity - row.sold,
});

const bookingFromRow = (row) => ({
  id: row.id,
  reference: row.reference,
  eventId: row.event_id,
  tierId: row.tier_id,
  userId: row.user_id,
  quantity: row.quantity,
  totalCents: row.total_cents,
  status: row.status,
  createdAt: row.created_at,
  holdExpiresAt: row.hold_expires_at,
  expiredAt: row.expired_at,
  ...(row.checked_in_at ? { checkedInAt: row.checked_in_at } : {}),
});

const waitlistEntryFromRow = (row) => ({
  id: row.id,
  tierId: row.tier_id,
  userId: row.user_id,
  quantity: row.quantity,
  status: row.status,
  joinedAt: row.joined_at,
  offerQuantity: row.offer_quantity,
  offerExpiresAt: row.offer_expires_at,
});

function throwConstraint(error) {
  if ((error.errcode & 0xff) !== 19) throw error;
  if (error.errcode === 787) {
    throw new DomainError('NOT_FOUND', 'A related record was not found');
  }
  throw new DomainError('CONFLICT', 'A record violates a database constraint');
}

export function createSqliteRepository(database = createConnection()) {
  const missing = (name) => { throw new DomainError('NOT_FOUND', `${name} not found`); };
  const transaction = (callback) => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  };
  const statements = {
    insertEventAudit: database.prepare(
      'INSERT INTO event_audit_log (id, event_id, organizer_id, action, details) VALUES (?, ?, ?, ?, ?)',
    ),
    insertUser: database.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)'),
    insertAuthUser: database.prepare('INSERT INTO users (id, email, name, password_hash, role, status) VALUES (?, ?, ?, ?, ?, ?)'),
    getUserByEmail: database.prepare('SELECT id, email, name, password_hash, role, status, auth_version FROM users WHERE email = ?'),
    getUserById: database.prepare('SELECT id, email, name, password_hash, role, status, auth_version FROM users WHERE id = ?'),
    countUsersByRole: database.prepare("SELECT count(*) AS count FROM users WHERE role = ? AND status = 'active'"),
    insertPasswordResetToken: database.prepare(
      'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    getPasswordResetToken: database.prepare(
      'SELECT id, user_id, token_hash, expires_at, used_at, created_at FROM password_reset_tokens WHERE token_hash = ?',
    ),
    consumePasswordResetToken: database.prepare(
      'UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL',
    ),
    insertEvent: database.prepare(
      'INSERT INTO events (id, organizer_id, title, city, venue, date, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    getEvent: database.prepare(
      'SELECT id, organizer_id, title, city, venue, date, status FROM events WHERE id = ?',
    ),
    listEvents: database.prepare(
      'SELECT id, organizer_id, title, city, venue, date, status FROM events',
    ),
    updateEvent: database.prepare(
      'UPDATE events SET organizer_id = ?, title = ?, city = ?, venue = ?, date = ?, status = ? WHERE id = ?',
    ),
    insertTier: database.prepare(
      'INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    getTier: database.prepare(
      'SELECT id, event_id, name, price_cents, capacity, sold FROM ticket_tiers WHERE id = ?',
    ),
    listTiersForEvent: database.prepare(
      'SELECT id, event_id, name, price_cents, capacity, sold FROM ticket_tiers WHERE event_id = ?',
    ),
    updateTier: database.prepare(
      'UPDATE ticket_tiers SET event_id = ?, name = ?, price_cents = ?, capacity = ?, sold = ? WHERE id = ?',
    ),
    reserveTierSeats: database.prepare(
      'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
    ),
    insertBooking: database.prepare(
      'INSERT INTO bookings (id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, hold_expires_at, expired_at, checked_in_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    getBookingByReference: database.prepare(
      'SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, hold_expires_at, expired_at, checked_in_at FROM bookings WHERE reference = ?',
    ),
    listBookingsForUser: database.prepare(
      'SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, hold_expires_at, expired_at, checked_in_at FROM bookings WHERE user_id = ? ORDER BY rowid DESC',
    ),
    updateBooking: database.prepare(
      'UPDATE bookings SET reference = ?, event_id = ?, tier_id = ?, user_id = ?, quantity = ?, total_cents = ?, status = ? WHERE id = ?',
    ),
    checkInBooking: database.prepare(
      `UPDATE bookings SET status = 'checked_in', checked_in_at = ?
       WHERE reference = ? AND event_id = ? AND status = 'paid'
       RETURNING id, reference, event_id, tier_id, user_id, quantity, total_cents, status,
         created_at, hold_expires_at, expired_at, checked_in_at`,
    ),
  };
  const ensureUser = (id) => statements.insertUser.run(id);
  const userFromRow = (row) => row ? ({
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    role: row.role,
    status: row.status,
    authVersion: row.auth_version ?? 0,
  }) : null;
  const insertBooking = (booking) => {
    ensureUser(booking.userId);
    statements.insertBooking.run(booking.id, booking.reference, booking.eventId, booking.tierId,
      booking.userId, booking.quantity, booking.totalCents, booking.status,
      booking.createdAt, booking.holdExpiresAt, booking.expiredAt ?? null, booking.checkedInAt ?? null);
  };

  return {
    async recordEventAudit(entry) {
      const id = `${entry.eventId}:${entry.action}:${Date.now()}:${randomBytes(8).toString('hex')}`;
      try {
        statements.insertEventAudit.run(id, entry.eventId, entry.organizerId, entry.action, entry.details);
      } catch (error) {
        throwConstraint(error);
      }
      return { id, createdAt: new Date().toISOString(), ...entry };
    },
    async createUser(user) {
      if (statements.getUserByEmail.get(user.email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      try {
        statements.insertAuthUser.run(
          user.id,
          user.email,
          user.name ?? null,
          user.passwordHash,
          user.role,
          user.status ?? 'active',
        );
      } catch (error) {
        if (error.message?.includes('users.email')) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throwConstraint(error);
      }
      return user;
    },

    async getUserByEmail(email) {
      return userFromRow(statements.getUserByEmail.get(email));
    },

    async getUserById(id) {
      return userFromRow(statements.getUserById.get(id));
    },

    getUserAuthVersionSync(id) {
      const row = statements.getUserById.get(id);
      return row ? (row.auth_version ?? 0) : null;
    },

    async updateUserRole(id, role) {
      const updated = database.prepare(
        "UPDATE users SET role = ?, status = 'active' WHERE id = ?",
      ).run(role, id);
      if (updated.changes === 0) missing('User');
      return userFromRow(statements.getUserById.get(id));
    },

    async countUsersByRole(role) {
      return statements.countUsersByRole.get(role).count;
    },

    async createPasswordResetToken(reset) {
      try {
        statements.insertPasswordResetToken.run(
          reset.id,
          reset.userId,
          reset.tokenHash,
          reset.expiresAt,
          reset.usedAt,
          reset.createdAt,
        );
      } catch (error) {
        throwConstraint(error);
      }
      return reset;
    },

    async getPasswordResetToken(tokenHash) {
      const row = statements.getPasswordResetToken.get(tokenHash);
      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        tokenHash: row.token_hash,
        expiresAt: row.expires_at,
        usedAt: row.used_at,
        createdAt: row.created_at,
      };
    },

    async consumePasswordResetToken(tokenHash, passwordHash, usedAt) {
      return transaction(() => {
        const reset = statements.getPasswordResetToken.get(tokenHash);
        if (!reset || reset.used_at || Date.parse(reset.expires_at) <= Date.parse(usedAt)) return null;
        const claimed = statements.consumePasswordResetToken.run(usedAt, tokenHash);
        if (claimed.changes === 0) return null;
        const updated = database.prepare(
          'UPDATE users SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?',
        ).run(passwordHash, reset.user_id);
        if (updated.changes === 0) return null;
        return userFromRow(statements.getUserById.get(reset.user_id));
      });
    },

    async recordAuthenticationAudit(entry) {
      const id = entry.id ?? `auth-audit:${randomBytes(12).toString('hex')}`;
      const createdAt = entry.createdAt ?? new Date().toISOString();
      database.prepare(
        `INSERT INTO authentication_audit_logs
         (id, user_id, event_type, outcome, ip_address, user_agent, request_id, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        entry.userId ?? null,
        entry.eventType,
        entry.outcome,
        entry.ipAddress ?? null,
        entry.userAgent ?? null,
        entry.requestId ?? null,
        JSON.stringify(entry.metadata ?? {}),
        createdAt,
      );
      return { id, createdAt, ...entry };
    },
    async listAuthenticationAudit({ eventType, userId, from, limit = 100 } = {}) {
      const where = [];
      const params = [];
      if (eventType) { where.push('event_type = ?'); params.push(eventType); }
      if (userId) { where.push('user_id = ?'); params.push(userId); }
      if (from) { where.push('created_at >= ?'); params.push(from); }
      const sql = `SELECT id, user_id, event_type, outcome, ip_address, user_agent, request_id, metadata, created_at
        FROM authentication_audit_logs
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY created_at DESC
        LIMIT ?`;
      params.push(Math.max(1, Math.min(1000, limit)));
      return database.prepare(sql).all(...params).map((row) => ({
        id: row.id,
        userId: row.user_id,
        eventType: row.event_type,
        outcome: row.outcome,
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
        requestId: row.request_id,
        metadata: JSON.parse(row.metadata),
        createdAt: row.created_at,
      }));
    },
    async recordEmailDelivery(entry) {
      const id = entry.id ?? `email:${randomBytes(12).toString('hex')}`;
      const now = new Date().toISOString();
      database.prepare(
        `INSERT INTO email_delivery_logs
         (id, workflow, recipient_hash, provider, status, provider_message_id, attempt_count, error_code, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        entry.workflow,
        entry.recipientHash,
        entry.provider,
        entry.status,
        entry.providerMessageId ?? null,
        entry.attemptCount ?? 0,
        entry.errorCode ?? null,
        entry.createdAt ?? now,
        now,
      );
      return { id, createdAt: entry.createdAt ?? now, updatedAt: now, ...entry };
    },
    async updateEmailDelivery(id, update) {
      const now = new Date().toISOString();
      const existing = database.prepare('SELECT * FROM email_delivery_logs WHERE id = ?').get(id);
      if (!existing) return null;
      database.prepare(
        `UPDATE email_delivery_logs
         SET status = ?, provider_message_id = ?, attempt_count = ?, error_code = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        update.status ?? existing.status,
        update.providerMessageId ?? existing.provider_message_id,
        update.attemptCount ?? existing.attempt_count,
        update.errorCode ?? existing.error_code,
        now,
        id,
      );
      return { id, status: update.status ?? existing.status, updatedAt: now };
    },

    async createStaffInvitation(user, invitation) {
      return transaction(() => {
        if (statements.getUserByEmail.get(user.email)) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        try {
          statements.insertAuthUser.run(
            user.id,
            user.email,
            user.name,
            user.passwordHash,
            user.role,
            user.status,
          );
          database.prepare(
            `INSERT INTO staff_invitations
             (id, staff_user_id, email, name, token_hash, expires_at, used_at, revoked_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            invitation.id,
            invitation.staffUserId,
            invitation.email,
            invitation.name,
            invitation.tokenHash,
            invitation.expiresAt,
            invitation.usedAt,
            invitation.revokedAt,
            invitation.createdBy,
          );
        } catch (error) {
          throwConstraint(error);
        }
        return invitation;
      });
    },

    async getStaffInvitationByTokenHash(tokenHash) {
      const row = database.prepare(
        'SELECT * FROM staff_invitations WHERE token_hash = ?',
      ).get(tokenHash);
      if (!row) return null;
      return {
        id: row.id,
        staffUserId: row.staff_user_id,
        email: row.email,
        name: row.name,
        tokenHash: row.token_hash,
        expiresAt: row.expires_at,
        usedAt: row.used_at,
        revokedAt: row.revoked_at,
        createdBy: row.created_by,
        createdAt: row.created_at,
      };
    },

    async consumeStaffInvitation(tokenHash, passwordHash, usedAt) {
      return transaction(() => {
        const invitation = database.prepare(
          'SELECT * FROM staff_invitations WHERE token_hash = ?',
        ).get(tokenHash);
        if (!invitation || invitation.used_at || invitation.revoked_at
          || invitation.expires_at <= usedAt) return null;
        const changed = database.prepare(
          'UPDATE staff_invitations SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL',
        ).run(usedAt, tokenHash);
        if (changed.changes === 0) return null;
        const updated = database.prepare(
          "UPDATE users SET password_hash = ?, status = 'active', role = 'staff' WHERE id = ?",
        ).run(passwordHash, invitation.staff_user_id);
        if (updated.changes === 0) return null;
        return userFromRow(statements.getUserById.get(invitation.staff_user_id));
      });
    },

    async listStaffForOrganizer(organizerId) {
      return database.prepare(
        `SELECT u.id, u.name, u.email, u.role, u.status
         FROM users u
         JOIN staff_invitations i ON i.staff_user_id = u.id
         WHERE i.created_by = ? AND u.role = 'staff'
         GROUP BY u.id`,
      ).all(organizerId).map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        status: row.status,
      }));
    },

    async createStaffAssignment(assignment) {
      try {
        database.prepare(
          `INSERT INTO staff_event_assignments
           (id, staff_user_id, event_id, assigned_by, status, assigned_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          assignment.id,
          assignment.staffUserId,
          assignment.eventId,
          assignment.assignedBy,
          assignment.status,
          assignment.assignedAt,
        );
      } catch (error) {
        if (error.message?.includes('staff_event_active_unique')) {
          throw new DomainError('CONFLICT', 'Staff is already assigned to this event');
        }
        throwConstraint(error);
      }
      return assignment;
    },

    async getStaffAssignment(id) {
      const row = database.prepare(
        'SELECT * FROM staff_event_assignments WHERE id = ?',
      ).get(id);
      if (!row) return null;
      return {
        id: row.id,
        staffUserId: row.staff_user_id,
        eventId: row.event_id,
        assignedBy: row.assigned_by,
        status: row.status,
        assignedAt: row.assigned_at,
        revokedAt: row.revoked_at,
      };
    },

    async revokeStaffAssignment(id, revokedAt) {
      const changed = database.prepare(
        `UPDATE staff_event_assignments
         SET status = 'revoked', revoked_at = ?, updated_at = ?
         WHERE id = ? AND status = 'active'`,
      ).run(revokedAt, revokedAt, id);
      if (changed.changes === 0) return null;
      return this.getStaffAssignment(id);
    },

    async hasActiveStaffAssignment(staffUserId, eventId) {
      return Boolean(database.prepare(
        `SELECT 1 FROM staff_event_assignments
         WHERE staff_user_id = ? AND event_id = ? AND status = 'active'`,
      ).get(staffUserId, eventId));
    },

    async listAssignedEventsForStaff(staffUserId) {
      return database.prepare(
        `SELECT e.id, e.organizer_id, e.title, e.city, e.venue, e.date, e.status
         FROM staff_event_assignments a
         JOIN events e ON e.id = a.event_id
         WHERE a.staff_user_id = ? AND a.status = 'active'
         ORDER BY e.date`,
      ).all(staffUserId).map(eventFromRow);
    },

    async listStaffAssignmentsForOrganizer(organizerId) {
      return database.prepare(
        `SELECT a.id, a.staff_user_id, a.event_id, a.assigned_by, a.status,
                a.assigned_at, a.revoked_at, u.name AS staff_name, u.email AS staff_email,
                e.title AS event_title
         FROM staff_event_assignments a
         JOIN events e ON e.id = a.event_id
         JOIN users u ON u.id = a.staff_user_id
         WHERE e.organizer_id = ?
         ORDER BY a.assigned_at DESC`,
      ).all(organizerId).map((row) => ({
        id: row.id,
        staffUserId: row.staff_user_id,
        eventId: row.event_id,
        assignedBy: row.assigned_by,
        status: row.status,
        assignedAt: row.assigned_at,
        revokedAt: row.revoked_at,
        staffName: row.staff_name,
        staffEmail: row.staff_email,
        eventTitle: row.event_title,
      }));
    },

    async recordCheckinAudit(entry) {
      const id = `checkin:${entry.bookingReference}:${Date.now()}:${randomBytes(4).toString('hex')}`;
      database.prepare(
        `INSERT INTO checkin_audit_log
         (id, booking_reference, event_id, staff_user_id, result, reason)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, entry.bookingReference, entry.eventId, entry.staffUserId, entry.result, entry.reason ?? null);
      return { id, createdAt: new Date().toISOString(), ...entry };
    },

    async createOrganizerInvitation(invitation) {
      try {
        database.prepare(
          `INSERT INTO organizer_invitations
           (id, name, email, token_hash, expires_at, accepted_at, revoked_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          invitation.id,
          invitation.name,
          invitation.email,
          invitation.tokenHash,
          invitation.expiresAt,
          invitation.acceptedAt ?? null,
          invitation.revokedAt ?? null,
          invitation.createdBy,
        );
      } catch (error) {
        throwConstraint(error);
      }
      return invitation;
    },
    async getOrganizerInvitationByTokenHash(tokenHash) {
      const row = database.prepare(
        `SELECT id, name, email, token_hash, expires_at, accepted_at, revoked_at, created_by, created_at
         FROM organizer_invitations WHERE token_hash = ?`,
      ).get(tokenHash);
      return row ? {
        id: row.id,
        name: row.name,
        email: row.email,
        tokenHash: row.token_hash,
        expiresAt: row.expires_at,
        acceptedAt: row.accepted_at,
        revokedAt: row.revoked_at,
        createdBy: row.created_by,
        createdAt: row.created_at,
      } : null;
    },
    async getOrganizerInvitation(id) {
      const row = database.prepare(
        `SELECT id, name, email, token_hash, expires_at, accepted_at, revoked_at, created_by, created_at
         FROM organizer_invitations WHERE id = ?`,
      ).get(id);
      return row ? {
        id: row.id,
        name: row.name,
        email: row.email,
        tokenHash: row.token_hash,
        expiresAt: row.expires_at,
        acceptedAt: row.accepted_at,
        revokedAt: row.revoked_at,
        createdBy: row.created_by,
        createdAt: row.created_at,
      } : null;
    },
    async listOrganizerInvitations() {
      return database.prepare(
        `SELECT id, name, email, expires_at, accepted_at, revoked_at, created_by, created_at
         FROM organizer_invitations ORDER BY created_at DESC`,
      ).all().map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        expiresAt: row.expires_at,
        acceptedAt: row.accepted_at,
        revokedAt: row.revoked_at,
        createdBy: row.created_by,
        createdAt: row.created_at,
      }));
    },
    async acceptOrganizerInvitation(tokenHash, passwordHash, acceptedAt) {
      return transaction(() => {
        const row = database.prepare(
          `SELECT id, name, email, expires_at, accepted_at, revoked_at
           FROM organizer_invitations WHERE token_hash = ?`,
        ).get(tokenHash);
        if (!row || row.accepted_at || row.revoked_at || Date.parse(row.expires_at) <= Date.parse(acceptedAt)) return null;
        if (database.prepare('SELECT id FROM users WHERE email = ?').get(row.email)) return null;
        const userId = `organizer:${row.id}`;
        try {
          statements.insertAuthUser.run(
            userId,
            row.email,
            row.name,
            passwordHash,
            'organizer',
            'active',
          );
          database.prepare(
            'UPDATE organizer_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL',
          ).run(acceptedAt, row.id);
        } catch (error) {
          throwConstraint(error);
        }
        return userFromRow(statements.getUserById.get(userId));
      });
    },
    async revokeOrganizerInvitation(id, revokedAt) {
      const result = database.prepare(
        `UPDATE organizer_invitations
         SET revoked_at = ?
         WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
      ).run(revokedAt, id);
      return result.changes ? this.getOrganizerInvitation(id) : null;
    },
    async rotateOrganizerInvitation(id, invitation, revokedAt) {
      return transaction(() => {
        const revoked = database.prepare(
          `UPDATE organizer_invitations
           SET revoked_at = ?
           WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        ).run(revokedAt, id);
        if (!revoked.changes) return null;
        return this.createOrganizerInvitation(invitation);
      });
    },

    async createEvent(event) {
      try {
        ensureUser(event.organizerId);
        statements.insertEvent.run(event.id, event.organizerId, event.title, event.city, event.venue, event.date, event.status);
      } catch (error) {
        throwConstraint(error);
      }
      return event;
    },

    async getEvent(id) {
      const row = statements.getEvent.get(id);
      if (!row) missing('Event');
      return eventFromRow(row);
    },

    async listEvents() {
      return statements.listEvents.all().map(eventFromRow);
    },

    async updateEvent(event) {
      let result;
      try {
        ensureUser(event.organizerId);
        result = statements.updateEvent.run(event.organizerId, event.title, event.city, event.venue, event.date, event.status, event.id);
      } catch (error) {
        throwConstraint(error);
      }
      if (result.changes === 0) missing('Event');
      return event;
    },

    async createTier(tier) {
      try {
        statements.insertTier.run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold);
      } catch (error) {
        throwConstraint(error);
      }
      return tier;
    },

    async getTier(id) {
      const row = statements.getTier.get(id);
      if (!row) missing('Tier');
      return tierFromRow(row);
    },

    async listTiersForEvent(eventId) {
      return statements.listTiersForEvent.all(eventId).map(tierFromRow);
    },

    async updateTier(tier) {
      let result;
      try {
        result = statements.updateTier.run(tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id);
      } catch (error) {
        throwConstraint(error);
      }
      if (result.changes === 0) missing('Tier');
      return { ...tier, seatsLeft: tier.capacity - tier.sold };
    },

    async reserveTierSeats(tierId, quantity) {
      const result = statements.reserveTierSeats.run(quantity, tierId, quantity);
      if (result.changes === 0) throw new DomainError('SOLD_OUT', 'Not enough seats remain');
      return tierFromRow(statements.getTier.get(tierId));
    },

    async createBooking(booking) {
      const saved = { createdAt: new Date().toISOString(), holdExpiresAt: null, ...booking };
      try {
        insertBooking(saved);
      } catch (error) {
        throwConstraint(error);
      }
      return saved;
    },

    async getBookingByReference(reference) {
      const row = statements.getBookingByReference.get(reference);
      if (!row) missing('Booking');
      return bookingFromRow(row);
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const row = statements.checkInBooking.get(checkedInAt, reference, eventId);
      return row ? bookingFromRow(row) : null;
    },

    async listBookingsForUser(userId) {
      return statements.listBookingsForUser.all(userId).map(bookingFromRow);
    },

    async listOrganizerBookings(organizerId, criteria = {}) {
      const conditions = ['e.organizer_id = ?'];
      const parameters = [organizerId];
      if (criteria.eventId) {
        conditions.push('b.event_id = ?');
        parameters.push(criteria.eventId);
      }
      if (criteria.status) {
        conditions.push('b.status = ?');
        parameters.push(criteria.status);
      }
      if (criteria.paymentStatus) {
        if (criteria.paymentStatus === 'paid') {
          conditions.push("b.status IN ('paid', 'checked_in')");
        } else if (criteria.paymentStatus === 'refunded') {
          conditions.push("b.status = 'refunded'");
        } else if (criteria.paymentStatus === 'cancelled') {
          conditions.push("b.status = 'cancelled'");
        } else {
          conditions.push("b.status = 'pending'");
        }
      }
      if (criteria.search) {
        conditions.push('(b.reference LIKE ? OR u.email LIKE ? OR e.title LIKE ? OR t.name LIKE ?)');
        const search = `%${criteria.search}%`;
        parameters.push(search, search, search, search);
      }
      const where = conditions.join(' AND ');
      const count = database.prepare(
        `SELECT COUNT(*) AS total
         FROM bookings b
         JOIN events e ON e.id = b.event_id
         JOIN ticket_tiers t ON t.id = b.tier_id
         LEFT JOIN users u ON u.id = b.user_id
         WHERE ${where}`,
      ).get(...parameters).total;
      const orderBy = criteria.sortBy === 'reference'
        ? 'b.reference ASC'
        : criteria.sortBy === 'totalCents'
          ? 'b.total_cents DESC'
          : 'b.created_at DESC';
      const offset = (criteria.page - 1) * criteria.pageSize;
      const rows = database.prepare(
        `SELECT b.id, b.reference, b.event_id, e.title AS event_title,
                b.tier_id, t.name AS tier_name, b.user_id, u.email AS attendee_email,
                b.quantity, b.total_cents, b.status, b.created_at, b.checked_in_at
         FROM bookings b
         JOIN events e ON e.id = b.event_id
         JOIN ticket_tiers t ON t.id = b.tier_id
         LEFT JOIN users u ON u.id = b.user_id
         WHERE ${where}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      ).all(...parameters, criteria.pageSize, offset);
      const items = rows.map((row) => {
        const paymentStatus = ['paid', 'checked_in'].includes(row.status)
          ? 'paid'
          : row.status === 'refunded'
            ? 'refunded'
            : row.status;
        return {
          id: row.id,
          reference: row.reference,
          eventId: row.event_id,
          eventTitle: row.event_title,
          tierId: row.tier_id,
          tierName: row.tier_name,
          userId: row.user_id,
          attendeeEmail: row.attendee_email,
          quantity: row.quantity,
          totalCents: row.total_cents,
          status: row.status,
          paymentStatus,
          createdAt: row.created_at,
          checkedInAt: row.checked_in_at,
        };
      });
      return {
        items,
        pagination: {
          page: criteria.page,
          pageSize: criteria.pageSize,
          total: count,
          totalPages: Math.max(1, Math.ceil(count / criteria.pageSize)),
        },
        events: database.prepare(
          'SELECT id, title FROM events WHERE organizer_id = ? ORDER BY title',
        ).all(organizerId).map((row) => ({ id: row.id, title: row.title })),
      };
    },

    async updateBooking(booking) {
      let result;
      try {
        result = statements.updateBooking.run(booking.reference, booking.eventId, booking.tierId,
          booking.userId, booking.quantity, booking.totalCents, booking.status, booking.id);
      } catch (error) {
        throwConstraint(error);
      }
      if (result.changes === 0) missing('Booking');
      return booking;
    },

    async listExpiredPendingBookings(cutoff, now) {
      return database.prepare(
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, hold_expires_at, expired_at
         FROM bookings WHERE status = 'pending'
         AND (hold_expires_at <= ? OR (hold_expires_at IS NULL AND created_at <= ?))
         ORDER BY created_at`,
      ).all(now, cutoff).map(bookingFromRow);
    },

    async cancelBookingAndReleaseSeats(bookingId, expectedStatus, nextStatus, { expiredAt } = {}) {
      return transaction(() => {
        const row = database.prepare(
          'SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, hold_expires_at, expired_at FROM bookings WHERE id = ?',
        ).get(bookingId);
        if (!row || row.status !== expectedStatus) return null;
        const changed = database.prepare(
          'UPDATE bookings SET status = ?, expired_at = COALESCE(?, expired_at) WHERE id = ? AND status = ?',
        ).run(nextStatus, expiredAt ?? null, bookingId, expectedStatus);
        if (changed.changes === 0) return null;
        const released = database.prepare(
          'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
        ).run(row.quantity, row.tier_id, row.quantity);
        if (released.changes === 0) {
          throw new DomainError('INVALID_STATE', 'Booking seats are not present in inventory');
        }
        return bookingFromRow({ ...row, status: nextStatus, expired_at: expiredAt ?? row.expired_at });
      });
    },

    async releaseTierSeats(tierId, quantity) {
      const released = database.prepare(
        'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
      ).run(quantity, tierId, quantity);
      if (released.changes === 0) {
        if (!statements.getTier.get(tierId)) missing('Tier');
        throw new DomainError('INVALID_STATE', 'Cannot release more seats than are currently held');
      }
      return tierFromRow(statements.getTier.get(tierId));
    },

    async createWaitlistEntry(entry) {
      try {
        const inserted = transaction(() => {
          const tier = statements.getTier.get(entry.tierId);
          if (!tier) missing('Tier');
          if (tier.capacity - tier.sold > 0) {
            throw new DomainError('NOT_SOLD_OUT', 'Waitlist is only available when the tier is sold out');
          }
          return database.prepare(
            `INSERT INTO waitlist_entries
             (id, tier_id, user_id, quantity, status, joined_at) VALUES (?, ?, ?, ?, 'waiting', ?)`,
          ).run(entry.id, entry.tierId, entry.userId, entry.quantity, entry.joinedAt);
        });
        if (inserted.changes === 0) throw new DomainError('INVALID_STATE', 'Waitlist entry was not created');
      } catch (error) {
        if (error.message?.includes('waitlist_entries.tier_id, waitlist_entries.user_id')) {
          throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
        }
        throwConstraint(error);
      }
      return entry;
    },

    async getWaitlistEntry(id) {
      const row = database.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(id);
      if (!row) missing('Waitlist entry');
      return waitlistEntryFromRow(row);
    },

    async listWaitingWaitlistEntries(tierId) {
      return database.prepare(
        `SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting'
         ORDER BY joined_at, rowid`,
      ).all(tierId).map(waitlistEntryFromRow);
    },

    async listWaitlistOffersForUser(userId) {
      return database.prepare(
        `SELECT * FROM waitlist_entries WHERE user_id = ? AND status = 'offered'
         ORDER BY offer_expires_at`,
      ).all(userId).map(waitlistEntryFromRow);
    },

    async listExpiredWaitlistOffers(now) {
      return database.prepare(
        `SELECT * FROM waitlist_entries WHERE status = 'offered' AND offer_expires_at <= ?`,
      ).all(now).map(waitlistEntryFromRow);
    },

    async claimWaitlistOffer(entryId, quantity, expiresAt) {
      return transaction(() => {
        const row = database.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entryId);
        if (!row || row.status !== 'waiting' || quantity < 1 || quantity > row.quantity) return null;
        const reserved = statements.reserveTierSeats.run(quantity, row.tier_id, quantity);
        if (reserved.changes === 0) return null;
        const updated = database.prepare(
          `UPDATE waitlist_entries SET status = 'offered', offer_quantity = ?, offer_expires_at = ?
           WHERE id = ? AND status = 'waiting'`,
        ).run(quantity, expiresAt, entryId);
        if (updated.changes === 0) throw new DomainError('INVALID_STATE', 'Waitlist entry changed while offering seats');
        return waitlistEntryFromRow(database.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entryId));
      });
    },

    async expireWaitlistOffer(entryId, now) {
      return transaction(() => {
        const row = database.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entryId);
        if (!row || row.status !== 'offered' || row.offer_expires_at > now) return null;
        const updated = database.prepare(
          `UPDATE waitlist_entries SET status = 'expired'
           WHERE id = ? AND status = 'offered' AND offer_expires_at <= ?`,
        ).run(entryId, now);
        if (updated.changes === 0) return null;
        const released = database.prepare(
          'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
        ).run(row.offer_quantity, row.tier_id, row.offer_quantity);
        if (released.changes === 0) {
          throw new DomainError('INVALID_STATE', 'Waitlist offer seats are not present in inventory');
        }
        return { entry: waitlistEntryFromRow({ ...row, status: 'expired' }), releasedQuantity: row.offer_quantity };
      });
    },

    async acceptWaitlistOffer(entryId, userId, now, booking) {
      return transaction(() => {
        const row = database.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(entryId);
        if (!row || row.user_id !== userId || row.status !== 'offered' || row.offer_expires_at <= now) return null;
        const updated = database.prepare(
          `UPDATE waitlist_entries SET status = 'accepted'
           WHERE id = ? AND user_id = ? AND status = 'offered' AND offer_expires_at > ?`,
        ).run(entryId, userId, now);
        if (updated.changes === 0) return null;
        try {
          insertBooking({ ...booking, quantity: row.offer_quantity });
        } catch (error) {
          throwConstraint(error);
        }
        return { ...booking, quantity: row.offer_quantity };
      });
    },
  };
}

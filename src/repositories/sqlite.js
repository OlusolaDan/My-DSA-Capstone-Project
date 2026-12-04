import { DomainError } from '../domain/errors.js';
import { createConnection } from '../db/connection.js';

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
    insertUser: database.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)'),
    insertAuthUser: database.prepare('INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)'),
    getUserByEmail: database.prepare('SELECT id, email, password_hash, role FROM users WHERE email = ?'),
    getUserById: database.prepare('SELECT id, email, password_hash, role FROM users WHERE id = ?'),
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
    passwordHash: row.password_hash,
    role: row.role,
  }) : null;
  const insertBooking = (booking) => {
    ensureUser(booking.userId);
    statements.insertBooking.run(booking.id, booking.reference, booking.eventId, booking.tierId,
      booking.userId, booking.quantity, booking.totalCents, booking.status,
      booking.createdAt, booking.holdExpiresAt, booking.expiredAt ?? null, booking.checkedInAt ?? null);
  };

  return {
    async createUser(user) {
      if (statements.getUserByEmail.get(user.email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      try {
        statements.insertAuthUser.run(user.id, user.email, user.passwordHash, user.role);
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

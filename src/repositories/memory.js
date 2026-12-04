import { DomainError } from '../domain/errors.js';

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();
  const users = new Map();
  const usersByEmail = new Map();
  const waitlistEntries = new Map();
  const missing = (name) => { throw new DomainError('NOT_FOUND', `${name} not found`); };
  return {
    async createUser(user) {
      if (usersByEmail.has(user.email)) throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      users.set(user.id, user);
      usersByEmail.set(user.email, user.id);
      return user;
    },
    async getUserByEmail(email) {
      const id = usersByEmail.get(email);
      return id ? users.get(id) : null;
    },
    async getUserById(id) {
      return users.get(id) ?? null;
    },
    async createEvent(event) {
      events.set(event.id, event);
      return event;
    },
    async getEvent(id) {
      const value = events.get(id);
      if (!value) missing('Event');
      return value;
    },

    async listEvents() {
      return [...events.values()];
    },

    async updateEvent(event) {
      if (!events.has(event.id)) missing('Event');
      events.set(event.id, event);
      return event;
    },

    async createTier(tier) {
      tiers.set(tier.id, tier);
      return tier;
    },

    async getTier(id) {
      const value = tiers.get(id);
      if (!value) missing('Tier');
      return value;
    },

    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId);
    },

    async updateTier(tier) {
      if (!tiers.has(tier.id)) missing('Tier'); tiers.set(tier.id, tier);
      return tier;
    },

    async reserveTierSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) missing('Tier');
      if (tier.sold + quantity > tier.capacity) throw new DomainError('SOLD_OUT', 'Not enough seats remain');
      tier.sold += quantity;
      tier.seatsLeft = tier.capacity - tier.sold;
      return tier;
    },

    async createBooking(booking) {
      if (bookingsByReference.has(booking.reference)) throw new DomainError('CONFLICT', 'Booking reference already exists');
      const saved = {
        createdAt: new Date().toISOString(),
        holdExpiresAt: null,
        expiredAt: null,
        ...booking,
      };
      bookings.set(saved.id, saved); bookingsByReference.set(saved.reference, saved.id); return saved;
    },

    async getBookingByReference(reference) {
      const id = bookingsByReference.get(reference); const value = bookings.get(id);
      if (!value) missing('Booking'); return value;
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const id = bookingsByReference.get(reference);
      const booking = bookings.get(id);
      if (!booking || booking.eventId !== eventId || booking.status !== 'paid') return null;
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      return booking;
    },

    async listBookingsForUser(userId) {
      return [...bookings.values()].filter((booking) => booking.userId === userId);
    },

    async updateBooking(booking) { if (!bookings.has(booking.id)) missing('Booking');
      bookings.set(booking.id, booking);
      return booking;
    },

    async listExpiredPendingBookings(cutoff, now) {
      return [...bookings.values()].filter((booking) => booking.status === 'pending'
        && (booking.holdExpiresAt ? booking.holdExpiresAt <= now : booking.createdAt <= cutoff));
    },

    async cancelBookingAndReleaseSeats(bookingId, expectedStatus, nextStatus, { expiredAt } = {}) {
      const booking = bookings.get(bookingId);
      if (!booking || booking.status !== expectedStatus) return null;
      const tier = tiers.get(booking.tierId);
      if (!tier) missing('Tier');
      if (tier.sold < booking.quantity) throw new DomainError('INVALID_STATE', 'Booking seats are not present in inventory');
      tier.sold -= booking.quantity;
      tier.seatsLeft = tier.capacity - tier.sold;
      booking.status = nextStatus;
      if (expiredAt) booking.expiredAt = expiredAt;
      return booking;
    },

    async releaseTierSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier) missing('Tier');
      if (!Number.isSafeInteger(quantity) || quantity < 1 || tier.sold < quantity) {
        throw new DomainError('INVALID_STATE', 'Cannot release more seats than are currently held');
      }
      tier.sold -= quantity;
      tier.seatsLeft = tier.capacity - tier.sold;
      return tier;
    },

    async createWaitlistEntry(entry) {
      const tier = tiers.get(entry.tierId);
      if (!tier) missing('Tier');
      if (tier.seatsLeft > 0) throw new DomainError('NOT_SOLD_OUT', 'Waitlist is only available when the tier is sold out');
      const duplicate = [...waitlistEntries.values()].some((saved) =>
        saved.tierId === entry.tierId && saved.userId === entry.userId
        && ['waiting', 'offered'].includes(saved.status));
      if (duplicate) throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
      waitlistEntries.set(entry.id, entry);
      return entry;
    },

    async getWaitlistEntry(id) {
      const entry = waitlistEntries.get(id);
      if (!entry) missing('Waitlist entry');
      return entry;
    },

    async listWaitingWaitlistEntries(tierId) {
      return [...waitlistEntries.values()]
        .filter((entry) => entry.tierId === tierId && entry.status === 'waiting')
        .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
    },

    async listWaitlistOffersForUser(userId) {
      return [...waitlistEntries.values()].filter((entry) => entry.userId === userId && entry.status === 'offered');
    },

    async listExpiredWaitlistOffers(now) {
      return [...waitlistEntries.values()].filter((entry) =>
        entry.status === 'offered' && entry.offerExpiresAt <= now);
    },

    async claimWaitlistOffer(entryId, quantity, expiresAt) {
      const entry = waitlistEntries.get(entryId);
      if (!entry || entry.status !== 'waiting') return null;
      const tier = tiers.get(entry.tierId);
      if (!tier || quantity < 1 || quantity > entry.quantity || tier.seatsLeft < quantity) return null;
      tier.sold += quantity;
      tier.seatsLeft = tier.capacity - tier.sold;
      entry.status = 'offered';
      entry.offerQuantity = quantity;
      entry.offerExpiresAt = expiresAt;
      return entry;
    },

    async expireWaitlistOffer(entryId, now) {
      const entry = waitlistEntries.get(entryId);
      if (!entry || entry.status !== 'offered' || entry.offerExpiresAt > now) return null;
      const tier = tiers.get(entry.tierId);
      if (!tier || tier.sold < entry.offerQuantity) {
        throw new DomainError('INVALID_STATE', 'Waitlist offer seats are not present in inventory');
      }
      tier.sold -= entry.offerQuantity;
      tier.seatsLeft = tier.capacity - tier.sold;
      entry.status = 'expired';
      return { entry, releasedQuantity: entry.offerQuantity };
    },

    async acceptWaitlistOffer(entryId, userId, now, booking) {
      const entry = waitlistEntries.get(entryId);
      if (!entry || entry.userId !== userId || entry.status !== 'offered' || entry.offerExpiresAt <= now) return null;
      const saved = { createdAt: new Date().toISOString(), holdExpiresAt: null, ...booking };
      if (bookingsByReference.has(saved.reference)) throw new DomainError('CONFLICT', 'Booking reference already exists');
      entry.status = 'accepted';
      bookings.set(saved.id, saved);
      bookingsByReference.set(saved.reference, saved.id);
      return saved;
    },
  };
}

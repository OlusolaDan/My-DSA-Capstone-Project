import { DomainError } from '../domain/errors.js';

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const bookingsByReference = new Map();
  const users = new Map();
  const usersByEmail = new Map();
  const waitlistEntries = new Map();
  const eventAudit = new Map();
  const staffInvitations = new Map();
  const staffAssignments = new Map();
  const checkinAudit = new Map();
  const passwordResetTokens = new Map();
  const authenticationAudit = new Map();
  const emailDeliveries = new Map();
  const organizerInvitations = new Map();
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
    async updateUserRole(id, role) {
      const user = users.get(id);
      if (!user) missing('User');
      user.role = role;
      user.status = 'active';
      return user;
    },
    getUserAuthVersionSync(id) {
      const user = users.get(id);
      return user ? (user.authVersion ?? 0) : null;
    },
    async countUsersByRole(role) {
      return [...users.values()].filter((user) => user.role === role && user.status === 'active').length;
    },
    async createPasswordResetToken(reset) {
      passwordResetTokens.set(reset.tokenHash, reset);
      return reset;
    },
    async getPasswordResetToken(tokenHash) {
      return passwordResetTokens.get(tokenHash) ?? null;
    },
    async consumePasswordResetToken(tokenHash, passwordHash, usedAt) {
      const reset = passwordResetTokens.get(tokenHash);
      if (!reset || reset.usedAt) return null;
      if (Date.parse(reset.expiresAt) <= Date.parse(usedAt)) return null;
      reset.usedAt = usedAt;
      const user = users.get(reset.userId);
      if (!user) return null;
      user.passwordHash = passwordHash;
      user.authVersion = (user.authVersion ?? 0) + 1;
      return user;
    },
    async createStaffInvitation(user, invitation) {
      if (usersByEmail.has(user.email)) throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      users.set(user.id, user);
      usersByEmail.set(user.email, user.id);
      staffInvitations.set(invitation.tokenHash, invitation);
      return invitation;
    },
    async getStaffInvitationByTokenHash(tokenHash) {
      return staffInvitations.get(tokenHash) ?? null;
    },
    async consumeStaffInvitation(tokenHash, passwordHash, usedAt) {
      const invitation = staffInvitations.get(tokenHash);
      if (!invitation || invitation.usedAt || invitation.revokedAt) return null;
      if (Date.parse(invitation.expiresAt) <= Date.parse(usedAt)) return null;
      const user = users.get(invitation.staffUserId);
      if (!user) return null;
      invitation.usedAt = usedAt;
      user.passwordHash = passwordHash;
      user.status = 'active';
      return user;
    },
    async listStaffForOrganizer(organizerId) {
      const staffIds = new Set(
        [...staffInvitations.values()]
          .filter((invitation) => invitation.createdBy === organizerId)
          .map((invitation) => invitation.staffUserId),
      );
      return [...users.values()].filter((user) => staffIds.has(user.id) && user.role === 'staff')
        .map((user) => ({ id: user.id, name: user.name ?? null, email: user.email, status: user.status, role: user.role }));
    },
    async createStaffAssignment(assignment) {
      const duplicate = [...staffAssignments.values()].some((saved) =>
        saved.staffUserId === assignment.staffUserId
        && saved.eventId === assignment.eventId
        && saved.status === 'active');
      if (duplicate) throw new DomainError('CONFLICT', 'Staff is already assigned to this event');
      staffAssignments.set(assignment.id, assignment);
      return assignment;
    },
    async getStaffAssignment(id) {
      return staffAssignments.get(id) ?? null;
    },
    async revokeStaffAssignment(id, revokedAt) {
      const assignment = staffAssignments.get(id);
      if (!assignment || assignment.status === 'revoked') return null;
      assignment.status = 'revoked';
      assignment.revokedAt = revokedAt;
      assignment.updatedAt = revokedAt;
      return assignment;
    },
    async hasActiveStaffAssignment(staffUserId, eventId) {
      return [...staffAssignments.values()].some((assignment) =>
        assignment.staffUserId === staffUserId
        && assignment.eventId === eventId
        && assignment.status === 'active');
    },
    async listAssignedEventsForStaff(staffUserId) {
      const eventIds = new Set([...staffAssignments.values()]
        .filter((assignment) => assignment.staffUserId === staffUserId && assignment.status === 'active')
        .map((assignment) => assignment.eventId));
      return [...events.values()].filter((event) => eventIds.has(event.id));
    },
    async listStaffAssignmentsForOrganizer(organizerId) {
      return [...staffAssignments.values()]
        .filter((assignment) => events.get(assignment.eventId)?.organizerId === organizerId)
        .map((assignment) => ({
          ...assignment,
          staffName: users.get(assignment.staffUserId)?.name ?? null,
          staffEmail: users.get(assignment.staffUserId)?.email ?? null,
          eventTitle: events.get(assignment.eventId)?.title ?? null,
        }));
    },
    async recordCheckinAudit(entry) {
      const id = `checkin:${entry.bookingReference}:${Date.now()}:${checkinAudit.size}`;
      const saved = { id, createdAt: new Date().toISOString(), ...entry };
      checkinAudit.set(id, saved);
      return saved;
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

    async recordEventAudit(entry) {
      const id = `${entry.eventId}:${entry.action}:${Date.now()}:${eventAudit.size}`;
      const saved = { id, createdAt: new Date().toISOString(), ...entry };
      eventAudit.set(id, saved);
      return saved;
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

    async listOrganizerBookings(organizerId, criteria = {}) {
      const ownedEventIds = new Set(
        [...events.values()].filter((event) => event.organizerId === organizerId).map((event) => event.id),
      );
      let items = [...bookings.values()].filter((booking) => ownedEventIds.has(booking.eventId));
      if (criteria.eventId) items = items.filter((booking) => booking.eventId === criteria.eventId);
      if (criteria.status) items = items.filter((booking) => booking.status === criteria.status);
      if (criteria.paymentStatus) {
        items = items.filter((booking) => {
          const paymentStatus = ['paid', 'checked_in', 'refunded'].includes(booking.status)
            ? (booking.status === 'refunded' ? 'refunded' : 'paid')
            : booking.status;
          return paymentStatus === criteria.paymentStatus;
        });
      }
      if (criteria.search) {
        const query = criteria.search.toLowerCase();
        items = items.filter((booking) => {
          const user = users.get(booking.userId);
          const event = events.get(booking.eventId);
          const tier = tiers.get(booking.tierId);
          return [booking.reference, user?.email, event?.title, tier?.name]
            .some((value) => typeof value === 'string' && value.toLowerCase().includes(query));
        });
      }
      items.sort((a, b) => {
        if (criteria.sortBy === 'reference') return a.reference.localeCompare(b.reference);
        if (criteria.sortBy === 'totalCents') return b.totalCents - a.totalCents;
        return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
      });
      const total = items.length;
      const offset = (criteria.page - 1) * criteria.pageSize;
      items = items.slice(offset, offset + criteria.pageSize);
      return {
        items: items.map((booking) => {
          const event = events.get(booking.eventId);
          const tier = tiers.get(booking.tierId);
          const user = users.get(booking.userId);
          const paymentStatus = ['paid', 'checked_in', 'refunded'].includes(booking.status)
            ? (booking.status === 'refunded' ? 'refunded' : 'paid')
            : booking.status;
          return {
            id: booking.id,
            reference: booking.reference,
            eventId: booking.eventId,
            eventTitle: event?.title ?? null,
            tierId: booking.tierId,
            tierName: tier?.name ?? null,
            userId: booking.userId,
            attendeeEmail: user?.email ?? null,
            quantity: booking.quantity,
            totalCents: booking.totalCents,
            status: booking.status,
            paymentStatus,
            createdAt: booking.createdAt,
            checkedInAt: booking.checkedInAt ?? null,
          };
        }),
        pagination: {
          page: criteria.page,
          pageSize: criteria.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / criteria.pageSize)),
        },
        events: [...ownedEventIds].map((eventId) => {
          const event = events.get(eventId);
          return { id: eventId, title: event?.title ?? eventId };
        }),
      };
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

    async recordAuthenticationAudit(entry) {
      const saved = { id: `auth-audit:${authenticationAudit.size}:${Date.now()}`, createdAt: new Date().toISOString(), ...entry };
      authenticationAudit.set(saved.id, saved);
      return saved;
    },
    async listAuthenticationAudit({ eventType, userId, from, limit = 100 } = {}) {
      return [...authenticationAudit.values()]
        .filter((entry) => (!eventType || entry.eventType === eventType)
          && (!userId || entry.userId === userId)
          && (!from || entry.createdAt >= from))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    },
    async recordEmailDelivery(entry) {
      const saved = { id: `email:${emailDeliveries.size}:${Date.now()}`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...entry };
      emailDeliveries.set(saved.id, saved);
      return saved;
    },
    async updateEmailDelivery(id, update) {
      const existing = emailDeliveries.get(id);
      if (!existing) return null;
      const saved = { ...existing, ...update, updatedAt: new Date().toISOString() };
      emailDeliveries.set(id, saved);
      return saved;
    },
    async createOrganizerInvitation(invitation) {
      const duplicate = [...organizerInvitations.values()].some((saved) =>
        saved.email.toLowerCase() === invitation.email.toLowerCase()
        && saved.acceptedAt == null && saved.revokedAt == null);
      if (duplicate) throw new DomainError('CONFLICT', 'A pending organizer invitation already exists');
      organizerInvitations.set(invitation.id, invitation);
      return invitation;
    },
    async getOrganizerInvitationByTokenHash(tokenHash) {
      return [...organizerInvitations.values()].find((invitation) => invitation.tokenHash === tokenHash) ?? null;
    },
    async getOrganizerInvitation(id) {
      return organizerInvitations.get(id) ?? null;
    },
    async listOrganizerInvitations() {
      return [...organizerInvitations.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async acceptOrganizerInvitation(tokenHash, passwordHash, usedAt) {
      const invitation = await this.getOrganizerInvitationByTokenHash(tokenHash);
      if (!invitation || invitation.acceptedAt || invitation.revokedAt
        || Date.parse(invitation.expiresAt) <= Date.parse(usedAt)) return null;
      const existing = usersByEmail.get(invitation.email);
      if (existing) return null;
      const user = {
        id: `organizer:${invitation.id}`,
        email: invitation.email,
        name: invitation.name,
        passwordHash,
        role: 'organizer',
        status: 'active',
        authVersion: 0,
      };
      users.set(user.id, user);
      usersByEmail.set(user.email, user.id);
      invitation.acceptedAt = usedAt;
      invitation.acceptedUserId = user.id;
      return user;
    },
    async revokeOrganizerInvitation(id, revokedAt) {
      const invitation = organizerInvitations.get(id);
      if (!invitation || invitation.acceptedAt || invitation.revokedAt) return null;
      invitation.revokedAt = revokedAt;
      return invitation;
    },
    async rotateOrganizerInvitation(id, invitation, revokedAt) {
      const current = organizerInvitations.get(id);
      if (!current || current.acceptedAt || current.revokedAt) return null;
      current.revokedAt = revokedAt;
      organizerInvitations.set(invitation.id, invitation);
      return invitation;
    },
  };
}

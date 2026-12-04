import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { PENDING_HOLD_MS, WAITLIST_OFFER_MS } from '../config.js';
import { systemClock } from '../lib/clock.js';

const requiredText = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new DomainError('VALIDATION', `${name} must be a non-empty string`);
  return value.trim();
};

function nowIso(clock) {
  return clock.now().toISOString();
}

export function createWaitlistService(repository, {
  clock = systemClock,
  offerDurationMs = WAITLIST_OFFER_MS,
  holdDurationMs = PENDING_HOLD_MS,
} = {}) {
  async function offerAvailableSeats(tierId, quantity) {
    const waiting = await repository.listWaitingWaitlistEntries(tierId);
    let remaining = quantity;
    for (const entry of waiting) {
      if (remaining === 0) break;
      const offeredQuantity = Math.min(entry.quantity, remaining);
      const expiresAt = new Date(clock.now().getTime() + offerDurationMs).toISOString();
      const offer = await repository.claimWaitlistOffer(entry.id, offeredQuantity, expiresAt);
      if (offer) remaining -= offeredQuantity;
    }
  }

  async function expireOffer(entryId) {
    const expired = await repository.expireWaitlistOffer(entryId, nowIso(clock));
    if (expired) await offerAvailableSeats(expired.entry.tierId, expired.releasedQuantity);
    return expired;
  }

  async function expireDueOffers() {
    const expiredOffers = await repository.listExpiredWaitlistOffers(nowIso(clock));
    for (const entry of expiredOffers) await expireOffer(entry.id);
  }

  return {
    async join({ tierId, quantity = 1 } = {}, userId) {
      userId = requiredText(userId, 'userId');
      tierId = requiredText(tierId, 'tierId');
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
        throw new DomainError('VALIDATION', 'quantity must be a whole number from 1 to 10');
      }
      const tier = await repository.getTier(tierId);
      if (tier.seatsLeft > 0) throw new DomainError('NOT_SOLD_OUT', 'Waitlist is only available when the tier is sold out');
      return repository.createWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        joinedAt: nowIso(clock),
      });
    },

    async listOffers(userId) {
      userId = requiredText(userId, 'userId');
      await expireDueOffers();
      const entries = await repository.listWaitlistOffersForUser(userId);
      return Promise.all(entries.map(async (entry) => {
        const tier = await repository.getTier(entry.tierId);
        const event = await repository.getEvent(tier.eventId);
        return { ...entry, tierName: tier.name, eventTitle: event.title };
      }));
    },

    async accept(entryId, userId) {
      entryId = requiredText(entryId, 'entryId');
      userId = requiredText(userId, 'userId');
      const entry = await repository.getWaitlistEntry(entryId);
      if (entry.userId !== userId) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
      if (entry.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'Waitlist offer has expired');
      if (entry.status !== 'offered') throw new DomainError('INVALID_TRANSITION', 'Waitlist offer is no longer available');

      const now = clock.now();
      if (Date.parse(entry.offerExpiresAt) <= now.getTime()) {
        await expireOffer(entry.id);
        throw new DomainError('OFFER_EXPIRED', 'Waitlist offer has expired');
      }

      const tier = await repository.getTier(entry.tierId);
      const event = await repository.getEvent(tier.eventId);
      const totalCents = tier.priceCents * entry.offerQuantity;
      if (!Number.isSafeInteger(totalCents)) {
        throw new DomainError('VALIDATION', 'Booking total exceeds the supported whole-cent range');
      }
      let reference = newReference();
      let booking;
      do {
        booking = {
          id: newId(),
          reference,
          eventId: event.id,
          tierId: tier.id,
          userId,
          quantity: entry.offerQuantity,
          totalCents,
          status: 'pending',
          createdAt: now.toISOString(),
          holdExpiresAt: new Date(now.getTime() + holdDurationMs).toISOString(),
        };
        try {
          const accepted = await repository.acceptWaitlistOffer(entry.id, userId, now.toISOString(), booking);
          if (accepted) return accepted;
          const refreshed = await repository.getWaitlistEntry(entry.id);
          if (refreshed.status === 'expired'
            || (refreshed.status === 'offered' && Date.parse(refreshed.offerExpiresAt) <= clock.now().getTime())) {
            await expireOffer(entry.id);
            throw new DomainError('OFFER_EXPIRED', 'Waitlist offer has expired');
          }
          throw new DomainError('INVALID_TRANSITION', 'Waitlist offer is no longer available');
        } catch (error) {
          if (error.code !== 'CONFLICT') throw error;
          reference = newReference();
        }
      } while (true);
    },

    offerAvailableSeats,
    expireOffer,
    expireDueOffers,
  };
}

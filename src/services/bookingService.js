import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { PENDING_HOLD_MS } from '../config.js';
import { systemClock } from '../lib/clock.js';
import { createSeatService } from './seatService.js';

const requiredText = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new DomainError('VALIDATION', `${name} must be a non-empty string`);
  return value.trim();
};

export function createBookingService(repository, paymentGateway, {
  clock = systemClock,
  seatService,
  holdDurationMs = PENDING_HOLD_MS,
} = {}) {
  const seats = seatService ?? createSeatService(repository, { clock });

  return {
    async book({ tierId, quantity }, userId) {
      userId = requiredText(userId, 'userId');
      requiredText(tierId, 'tierId');
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) throw new DomainError('VALIDATION', 'quantity must be a whole number from 1 to 10');
      const tier = await repository.getTier(tierId);
      const event = await repository.getEvent(tier.eventId);
      if (event.status !== 'published') throw new DomainError('INVALID_STATE', 'Tickets can only be booked for a published event');
      const totalCents = tier.priceCents * quantity;
      if (!Number.isSafeInteger(totalCents)) throw new DomainError('VALIDATION', 'Booking total exceeds the supported whole-cent range');
      await repository.reserveTierSeats(tierId, quantity);
      const now = clock.now();
      return repository.createBooking({
        id: newId(),
        reference: newReference(),
        eventId: event.id,
        tierId,
        userId,
        quantity,
        totalCents,
        status: 'pending',
        createdAt: now.toISOString(),
        holdExpiresAt: new Date(now.getTime() + holdDurationMs).toISOString(),
      });
    },
    async pay(reference, userId, { decline = false } = {}) {
      userId = requiredText(userId, 'userId');
      const booking = await repository.getBookingByReference(requiredText(reference, 'reference'));
      if (booking.userId !== userId) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.expiredAt) throw new DomainError('BOOKING_EXPIRED', 'Booking hold has expired');
      if (booking.status === 'pending' && booking.holdExpiresAt
        && Date.parse(booking.holdExpiresAt) <= clock.now().getTime()) {
        const expiredAt = clock.now().toISOString();
        const expired = await repository.cancelBookingAndReleaseSeats(booking.id, 'pending', 'cancelled', { expiredAt });
        if (expired) await seats.offerReleasedSeats(booking.tierId, booking.quantity);
        throw new DomainError('BOOKING_EXPIRED', 'Booking hold has expired');
      }
      assertTransition(booking.status, 'paid');
      const result = await paymentGateway.charge({ amountCents: booking.totalCents, decline: Boolean(decline) });
      if (!result.success) throw new DomainError('PAYMENT_DECLINED', 'Mock payment was declined');
      booking.status = 'paid';
      return repository.updateBooking(booking);
    },
    async cancel(reference, userId) {
      userId = requiredText(userId, 'userId');
      const booking = await repository.getBookingByReference(requiredText(reference, 'reference'));
      if (booking.userId !== userId) throw new DomainError('NOT_FOUND', 'Booking not found');
      const expectedStatus = booking.status;
      const refundAmountCents = expectedStatus === 'paid'
        ? calculateRefund({
          amountCents: booking.totalCents,
          startsAt: (await repository.getEvent(booking.eventId)).date,
          now: clock.now(),
        })
        : 0;
      const nextStatus = expectedStatus === 'paid' && refundAmountCents > 0 ? 'refunded' : 'cancelled';
      assertTransition(expectedStatus, nextStatus);
      const cancelled = await repository.cancelBookingAndReleaseSeats(booking.id, expectedStatus, nextStatus);
      if (!cancelled) throw new DomainError('INVALID_TRANSITION', 'Booking has already changed state');
      if (expectedStatus === 'paid') {
        const result = await paymentGateway.refund({ amountCents: refundAmountCents, bookingReference: booking.reference });
        if (!result.success) throw new DomainError('REFUND_FAILED', 'Mock refund was declined');
      }
      await seats.offerReleasedSeats(booking.tierId, booking.quantity);
      return { ...cancelled, refundAmountCents };
    },
    async previewRefund(reference, userId) {
      userId = requiredText(userId, 'userId');
      const booking = await repository.getBookingByReference(requiredText(reference, 'reference'));
      if (booking.userId !== userId) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.status === 'paid') {
        return {
          refundAmountCents: calculateRefund({
            amountCents: booking.totalCents,
            startsAt: (await repository.getEvent(booking.eventId)).date,
            now: clock.now(),
          }),
        };
      }
      if (booking.status === 'pending') return { refundAmountCents: 0 };
      throw new DomainError('INVALID_TRANSITION', 'Booking cannot be cancelled in its current state');
    },
    async getForUser(reference, userId) {
      const booking = await repository.getBookingByReference(requiredText(reference, 'reference'));
      if (booking.userId !== userId) throw new DomainError('NOT_FOUND', 'Booking not found');
      return booking;
    },
    async listForUser(userId) {
      return repository.listBookingsForUser(userId);
    },
  };
}

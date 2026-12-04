import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

function invalidCode() {
  throw new DomainError('INVALID', 'Ticket code is invalid');
}

function inactiveBooking() {
  throw new DomainError('INVALID_STATE', 'Cancelled, refunded, or unpaid tickets cannot be checked in');
}

export function createCheckinService(repository, {
  ticketTokenSecret,
  clock = systemClock,
} = {}) {
  return {
    async checkIn({ code, eventId } = {}) {
      if (typeof eventId !== 'string' || !eventId.trim()) {
        throw new DomainError('VALIDATION', 'eventId is required');
      }
      const ticket = verifyTicketToken(code, { secret: ticketTokenSecret });
      const checkedInAt = clock.now().toISOString();
      const admitted = await repository.checkInBooking(
        ticket.bookingReference,
        eventId,
        checkedInAt,
      );
      if (admitted) {
        return {
          bookingReference: admitted.reference,
          status: admitted.status,
          checkedInAt: admitted.checkedInAt,
        };
      }

      let current;
      try {
        current = await repository.getBookingByReference(ticket.bookingReference);
      } catch (error) {
        if (error.code === 'NOT_FOUND') invalidCode();
        throw error;
      }
      if (current.eventId !== eventId) invalidCode();
      if (current.status === 'checked_in') {
        const firstUsedAt = current.checkedInAt;
        throw new DomainError(
          'DUPLICATE_SCAN',
          `Ticket was already used at ${firstUsedAt}.`,
        );
      }
      inactiveBooking();
    },
  };
}

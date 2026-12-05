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
  async function recordAudit(staffUserId, eventId, bookingReference, result, reason) {
    if (typeof repository.recordCheckinAudit === 'function') {
      await repository.recordCheckinAudit({
        bookingReference,
        eventId,
        staffUserId,
        result,
        reason,
      });
    }
  }

  return {
    async checkIn({ code, eventId, staffUserId } = {}) {
      if (typeof eventId !== 'string' || !eventId.trim()) {
        throw new DomainError('VALIDATION', 'eventId is required');
      }
      if (typeof staffUserId !== 'string' || !staffUserId.trim()) {
        throw new DomainError('FORBIDDEN', 'A staff account is required');
      }
      if (typeof repository.hasActiveStaffAssignment === 'function'
        && !(await repository.hasActiveStaffAssignment(staffUserId, eventId))) {
        await recordAudit(staffUserId, eventId, 'unknown', 'rejected', 'staff_not_assigned');
        throw new DomainError('FORBIDDEN', 'Staff is not assigned to this event');
      }
      const ticket = verifyTicketToken(code, { secret: ticketTokenSecret });
      const checkedInAt = clock.now().toISOString();
      const admitted = await repository.checkInBooking(
        ticket.bookingReference,
        eventId,
        checkedInAt,
      );
      if (admitted) {
        await recordAudit(staffUserId, eventId, admitted.reference, 'admitted', null);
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

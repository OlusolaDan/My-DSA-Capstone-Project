import { PENDING_HOLD_MS } from '../config.js';
import { systemClock } from '../lib/clock.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';

export function createMaintenanceJob({ repository, seatService, waitlistService, clock = systemClock } = {}) {
  const waitlist = waitlistService ?? createWaitlistService(repository, { clock });
  const seats = seatService ?? createSeatService(repository, { waitlistService: waitlist, clock });

  return {
    async run() {
      const now = clock.now();
      const nowIso = now.toISOString();
      const cutoff = new Date(now.getTime() - PENDING_HOLD_MS).toISOString();
      const expiredBookings = await repository.listExpiredPendingBookings(cutoff, nowIso);
      let bookingsExpired = 0;

      for (const booking of expiredBookings) {
        const expired = await repository.cancelBookingAndReleaseSeats(booking.id, 'pending', 'cancelled', { expiredAt: nowIso });
        if (!expired) continue;
        bookingsExpired += 1;
        await seats.offerReleasedSeats(booking.tierId, booking.quantity);
      }

      await waitlist.expireDueOffers();
      return { bookingsExpired };
    },
  };
}

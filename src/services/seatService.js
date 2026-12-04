import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { createWaitlistService } from './waitlistService.js';

export function createSeatService(repository, { waitlistService, clock = systemClock } = {}) {
  const waitlist = waitlistService ?? createWaitlistService(repository, { clock });

  async function offerReleasedSeats(tierId, quantity) {
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      throw new DomainError('VALIDATION', 'Released seat quantity must be a positive whole number');
    }
    await waitlist.offerAvailableSeats(tierId, quantity);
    return repository.getTier(tierId);
  }

  return {
    offerReleasedSeats,

    async releaseSeats(tierId, quantity) {
      await repository.releaseTierSeats(tierId, quantity);
      return offerReleasedSeats(tierId, quantity);
    },
  };
}

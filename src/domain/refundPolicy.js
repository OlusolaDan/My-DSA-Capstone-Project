import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, name) {
  const result = value instanceof Date ? value.getTime()
    : typeof value === 'number' ? value
      : typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(result)) throw new DomainError('VALIDATION', `${name} must be a valid date`);
  return result;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a whole non-negative number');
  }
  const startsAtMs = timestamp(startsAt, 'startsAt');
  const nowMs = timestamp(now, 'now');
  const timeUntilStart = startsAtMs - nowMs;

  if (timeUntilStart <= 0) throw new DomainError('EVENT_STARTED', 'An event that has started cannot be cancelled');
  if (timeUntilStart >= 7 * DAY_MS) return amountCents;
  if (timeUntilStart >= 2 * DAY_MS) return Math.floor(amountCents * 0.5);
  return 0;
}

import { DomainError } from '../domain/errors.js';

const VALID_STATUSES = new Set(['pending', 'paid', 'cancelled', 'refunded', 'checked_in']);
const VALID_PAYMENT_STATUSES = new Set(['pending', 'paid', 'cancelled', 'refunded']);
const VALID_SORTS = new Set(['createdAt', 'reference', 'totalCents']);

function positiveInteger(value, name, maximum) {
  if (!/^\d+$/.test(String(value ?? ''))) {
    throw new DomainError('VALIDATION', `${name} must be a positive whole number`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || (maximum && number > maximum)) {
    throw new DomainError('VALIDATION', `${name} must be a positive whole number${maximum ? ` no greater than ${maximum}` : ''}`);
  }
  return number;
}

export function createOrganizerBookingService(repository) {
  return {
    async listForOrganizer(organizerId, criteria = {}) {
      if (typeof organizerId !== 'string' || !organizerId.trim()) {
        throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
      }
      const page = criteria.page === undefined ? 1 : positiveInteger(criteria.page, 'page');
      const pageSize = criteria.pageSize === undefined ? 20 : positiveInteger(criteria.pageSize, 'pageSize', 100);
      if (criteria.status !== undefined && !VALID_STATUSES.has(criteria.status)) {
        throw new DomainError('VALIDATION', 'status must be a valid booking status');
      }
      if (criteria.paymentStatus !== undefined && !VALID_PAYMENT_STATUSES.has(criteria.paymentStatus)) {
        throw new DomainError('VALIDATION', 'paymentStatus must be pending, paid, cancelled, or refunded');
      }
      const sortBy = criteria.sortBy === undefined ? 'createdAt' : criteria.sortBy;
      if (!VALID_SORTS.has(sortBy)) {
        throw new DomainError('VALIDATION', 'sortBy must be createdAt, reference, or totalCents');
      }
      const normalized = {
        ...criteria,
        page,
        pageSize,
        sortBy,
      };
      return repository.listOrganizerBookings(organizerId, normalized);
    },
  };
}

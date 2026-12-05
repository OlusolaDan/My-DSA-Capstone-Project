import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { filterEvents, sortEvents } from '../domain/eventSearch.js';

const validation = (message) => { throw new DomainError('VALIDATION', message); };
const requiredText = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) validation(`${name} must be a non-empty string`);
  return value.trim();
};

const validateDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) || Number.isNaN(Date.parse(value))) validation('date must be a valid date string');
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) validation('date must be a real calendar date');
  return value;
};

async function recordAudit(repository, details) {
  if (typeof repository.recordEventAudit === 'function') {
    await repository.recordEventAudit(details);
  }
}

export function createEventService(repository) {
  return {
    async create(details, userId) {
      requiredText(userId, 'userId');
      if (!details || typeof details !== 'object' || Array.isArray(details)) validation('Event details are required');
      const title = requiredText(details.title, 'title');
      const city = requiredText(details.city, 'city');
      const venue = requiredText(details.venue, 'venue');
      const date = validateDate(details.date);
      return repository.createEvent({ id: newId(), organizerId: userId, title, city, venue, date, status: 'draft' });
    },
    async addTier(eventId, details, userId) {
      requiredText(userId, 'userId');
      const event = await repository.getEvent(eventId);
      if (event.organizerId !== userId) throw new DomainError('FORBIDDEN', 'Only the event organizer can add tiers');
      if (!details || typeof details !== 'object' || Array.isArray(details)) validation('Tier details are required');
      const name = requiredText(details.name, 'name');
      if (!Number.isSafeInteger(details.priceCents) || details.priceCents < 0) validation('priceCents must be a whole non-negative number');
      if (!Number.isSafeInteger(details.capacity) || details.capacity < 1) validation('capacity must be a positive whole number');
      return repository.createTier({ id: newId(), eventId, name, priceCents: details.priceCents, capacity: details.capacity, sold: 0, seatsLeft: details.capacity });
    },
    async publish(eventId, userId) {
      requiredText(userId, 'userId');
      const event = await repository.getEvent(eventId);
      if (event.organizerId !== userId) throw new DomainError('FORBIDDEN', 'Only the event organizer can publish it');
      if ((await repository.listTiersForEvent(eventId)).length === 0) throw new DomainError('INVALID_STATE', 'An event must have at least one ticket tier before publishing');
      event.status = 'published'; return repository.updateEvent(event);
    },
    async update(eventId, details, userId) {
      requiredText(userId, 'userId');
      if (!details || typeof details !== 'object' || Array.isArray(details)) validation('Event details are required');
      const event = await repository.getEvent(eventId);
      if (event.organizerId !== userId) throw new DomainError('FORBIDDEN', 'Only the event organizer can update it');

      if (Object.hasOwn(details, 'title')) event.title = requiredText(details.title, 'title');
      if (Object.hasOwn(details, 'city')) event.city = requiredText(details.city, 'city');
      if (Object.hasOwn(details, 'venue')) event.venue = requiredText(details.venue, 'venue');
      if (Object.hasOwn(details, 'date')) event.date = validateDate(details.date);

      const updated = await repository.updateEvent(event);
      await recordAudit(repository, {
        eventId: event.id,
        organizerId: userId,
        action: 'event_updated',
        details: JSON.stringify(details),
      });
      return updated;
    },
    async updateTier(eventId, tierId, details, userId) {
      requiredText(userId, 'userId');
      if (!details || typeof details !== 'object' || Array.isArray(details)) validation('Tier details are required');
      const event = await repository.getEvent(eventId);
      if (event.organizerId !== userId) throw new DomainError('FORBIDDEN', 'Only the event organizer can update tiers');
      const tier = await repository.getTier(tierId);
      if (tier.eventId !== eventId) throw new DomainError('NOT_FOUND', 'Tier not found');

      if (Object.hasOwn(details, 'name')) tier.name = requiredText(details.name, 'name');
      if (Object.hasOwn(details, 'priceCents')) {
        if (!Number.isSafeInteger(details.priceCents) || details.priceCents < 0) validation('priceCents must be a whole non-negative number');
        tier.priceCents = details.priceCents;
      }
      if (Object.hasOwn(details, 'capacity')) {
        if (!Number.isSafeInteger(details.capacity) || details.capacity < 1) validation('capacity must be a positive whole number');
        if (details.capacity < tier.sold) throw new DomainError('INVALID_STATE', 'Capacity cannot be lower than the number of tickets already sold');
        tier.capacity = details.capacity;
      }

      tier.seatsLeft = tier.capacity - tier.sold;
      const updated = await repository.updateTier(tier);
      await recordAudit(repository, {
        eventId,
        organizerId: userId,
        action: 'tier_updated',
        details: JSON.stringify({ tierId, ...details }),
      });
      return updated;
    },
    async unpublish(eventId, userId) {
      requiredText(userId, 'userId');
      const event = await repository.getEvent(eventId);
      if (event.organizerId !== userId) throw new DomainError('FORBIDDEN', 'Only the event organizer can unpublish it');
      if (event.status !== 'published') throw new DomainError('INVALID_STATE', 'Event is already in draft status');
      event.status = 'draft';
      const updated = await repository.updateEvent(event);
      await recordAudit(repository, {
        eventId,
        organizerId: userId,
        action: 'event_unpublished',
        details: '{}',
      });
      return updated;
    },
    async search(criteria = {}, sortBy = 'date') {
      const events = (await repository.listEvents()).filter((event) => event.status === 'published');
      const summaries = await Promise.all(events.map(async (event) => ({ ...event, tiers: await repository.listTiersForEvent(event.id) })));
      return sortEvents(filterEvents(summaries, criteria), sortBy);
    },
    async getPublic(eventId) {
      const event = await repository.getEvent(eventId);
      if (event.status !== 'published') throw new DomainError('NOT_FOUND', 'Event not found');
      return { ...event, tiers: await repository.listTiersForEvent(event.id) };
    },
  };
}

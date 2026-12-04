import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createMaintenanceJob } from '../src/jobs/maintenance.js';
import { createApplication } from '../src/server.js';
import { signToken } from '../src/lib/token.js';

const DAY = 24 * 60 * 60 * 1000;
const INITIAL_NOW = Date.parse('2030-01-01T00:00:00.000Z');
const TOKEN_SECRET = 'build-8-test-secret-0123456789abcdef';

function mutableClock(initial = INITIAL_NOW) {
  let time = initial;
  return {
    clock: createClock(() => new Date(time)),
    advance(milliseconds) { time += milliseconds; },
  };
}

async function setup({ capacity = 1, now = INITIAL_NOW } = {}) {
  const { clock, advance } = mutableClock(now);
  const repository = createMemoryRepository();
  const event = {
    id: 'event-build-8',
    organizerId: 'organizer-build-8',
    title: 'Build 8 Event',
    city: 'Lagos',
    venue: 'Test Hall',
    date: '2030-03-01T12:00:00.000Z',
    status: 'published',
  };
  await repository.createEvent(event);
  const tier = {
    id: 'tier-build-8',
    eventId: event.id,
    name: 'General',
    priceCents: 101,
    capacity,
    sold: 0,
    seatsLeft: capacity,
  };
  await repository.createTier(tier);
  const waitlistService = createWaitlistService(repository, { clock });
  const seatService = createSeatService(repository, { waitlistService });
  const paymentGateway = createMockPaymentGateway();
  const bookingService = createBookingService(repository, paymentGateway, { clock, seatService });
  const maintenance = createMaintenanceJob({ repository, seatService, waitlistService, clock });
  return { repository, event, tier, clock, advance, paymentGateway, bookingService, waitlistService, maintenance };
}

function errorCode(code) {
  return (error) => error?.code === code;
}

test('refund thresholds include exact boundaries and floor half-cents', () => {
  const startsAt = Date.parse('2030-02-01T00:00:00.000Z');
  const cases = [
    { offset: 7 * DAY, refund: 101 },
    { offset: 6 * DAY + 23 * 60 * 60 * 1000, refund: 50 },
    { offset: 2 * DAY, refund: 50 },
    { offset: 1 * DAY + 23 * 60 * 60 * 1000, refund: 0 },
  ];
  for (const { offset, refund } of cases) {
    assert.equal(calculateRefund({ amountCents: 101, startsAt, now: startsAt - offset }), refund);
  }
  assert.throws(
    () => calculateRefund({ amountCents: 101, startsAt, now: startsAt }),
    errorCode('EVENT_STARTED'),
  );
});

test('clock reads a controllable current time and returns independent Date values', () => {
  const time = new Date(INITIAL_NOW);
  const clock = createClock(() => time);
  const read = clock.now();
  read.setFullYear(2000);
  assert.equal(clock.now().getTime(), INITIAL_NOW);
});

test('paid cancellation refunds and releases once when cancellation races', async () => {
  const fixture = await setup();
  const { repository, tier, bookingService, paymentGateway } = fixture;
  const refunds = [];
  paymentGateway.refund = async (refund) => { refunds.push(refund); return { success: true }; };
  const booking = await bookingService.book({ tierId: tier.id, quantity: 1 }, 'attendee-a');
  await bookingService.pay(booking.reference, 'attendee-a');

  const results = await Promise.allSettled([
    bookingService.cancel(booking.reference, 'attendee-a'),
    bookingService.cancel(booking.reference, 'attendee-a'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'INVALID_TRANSITION');
  await assert.rejects(bookingService.cancel(booking.reference, 'attendee-a'), errorCode('INVALID_TRANSITION'));
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amountCents, 101);
  assert.equal((await repository.getTier(tier.id)).sold, 0);
});

test('waitlist offers seats in FIFO order and expires to the next attendee', async () => {
  const fixture = await setup();
  const { tier, bookingService, waitlistService, advance, maintenance, repository } = fixture;
  const booking = await bookingService.book({ tierId: tier.id, quantity: 1 }, 'buyer');
  const first = await waitlistService.join({ tierId: tier.id }, 'attendee-a');
  const second = await waitlistService.join({ tierId: tier.id }, 'attendee-b');
  await waitlistService.join({ tierId: tier.id }, 'attendee-c');

  await bookingService.cancel(booking.reference, 'buyer');
  assert.equal((await repository.getWaitlistEntry(first.id)).status, 'offered');
  assert.equal((await repository.getWaitlistEntry(second.id)).status, 'waiting');
  assert.equal((await repository.getTier(tier.id)).sold, 1);

  advance(60 * 60 * 1000);
  await maintenance.run();
  assert.equal((await repository.getWaitlistEntry(first.id)).status, 'expired');
  assert.equal((await repository.getWaitlistEntry(second.id)).status, 'offered');
  assert.equal((await repository.getTier(tier.id)).sold, 1);
  await assert.rejects(waitlistService.accept(first.id, 'attendee-a'), errorCode('OFFER_EXPIRED'));
  const accepted = await waitlistService.accept(second.id, 'attendee-b');
  assert.equal(accepted.status, 'pending');
  assert.equal(accepted.quantity, 1);
  assert.equal((await repository.getTier(tier.id)).sold, 1);
});

test('waitlist rejects available tiers and duplicate active entries', async () => {
  const fixture = await setup();
  const { tier, waitlistService, bookingService } = fixture;
  await assert.rejects(
    waitlistService.join({ tierId: tier.id }, 'attendee-a'),
    errorCode('NOT_SOLD_OUT'),
  );
  await bookingService.book({ tierId: tier.id, quantity: 1 }, 'buyer');
  await waitlistService.join({ tierId: tier.id }, 'attendee-a');
  await assert.rejects(
    waitlistService.join({ tierId: tier.id }, 'attendee-a'),
    errorCode('ALREADY_ON_WAITLIST'),
  );
});

test('maintenance expires old unpaid holds, offers freed seats, and leaves paid bookings alone', async () => {
  const fixture = await setup({ capacity: 2 });
  const { tier, bookingService, waitlistService, advance, maintenance, repository } = fixture;
  const unpaid = await bookingService.book({ tierId: tier.id, quantity: 1 }, 'unpaid-user');
  const paid = await bookingService.book({ tierId: tier.id, quantity: 1 }, 'paid-user');
  await bookingService.pay(paid.reference, 'paid-user');
  const entry = await waitlistService.join({ tierId: tier.id }, 'waitlisted-user');
  advance(31 * 60 * 1000);

  const result = await maintenance.run();
  assert.equal(result.bookingsExpired, 1);
  assert.equal((await repository.getBookingByReference(unpaid.reference)).status, 'cancelled');
  assert.ok((await repository.getBookingByReference(unpaid.reference)).expiredAt);
  assert.equal((await repository.getBookingByReference(paid.reference)).status, 'paid');
  assert.equal((await repository.getWaitlistEntry(entry.id)).status, 'offered');
  assert.equal((await repository.getTier(tier.id)).sold, 2);
  await assert.rejects(bookingService.pay(unpaid.reference, 'unpaid-user'), errorCode('BOOKING_EXPIRED'));
  assert.equal((await repository.getTier(tier.id)).sold, 2);
});

test('waitlist API accepts entries and offers, and reports sold-out/duplicate errors', async () => {
  const fixture = await setup();
  const { repository, event, tier, clock } = fixture;
  tier.sold = 1;
  tier.seatsLeft = 0;
  await repository.updateTier(tier);
  const freeTier = {
    id: 'free-tier',
    eventId: event.id,
    name: 'Balcony',
    priceCents: 50,
    capacity: 1,
    sold: 0,
    seatsLeft: 1,
  };
  await repository.createTier(freeTier);
  await repository.createUser({
    id: 'api-attendee',
    email: 'api-attendee@example.test',
    passwordHash: 'unused',
    role: 'attendee',
  });
  const token = signToken({ sub: 'api-attendee', role: 'attendee' }, { secret: TOKEN_SECRET });
  const app = createApplication({ repository, tokenSecret: TOKEN_SECRET, clock });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (url, body = {}) => fetch(`${base}${url}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  try {
    const soldOutBooking = await repository.createBooking({
      id: 'api-booking',
      reference: 'ET-API1-2345',
      eventId: event.id,
      tierId: tier.id,
      userId: 'api-attendee',
      quantity: 1,
      totalCents: 101,
      status: 'paid',
      createdAt: clock.now().toISOString(),
      holdExpiresAt: null,
    });
    const joined = await post('/api/waitlist', { tierId: tier.id, quantity: 1 });
    assert.equal(joined.status, 201);
    const entry = await joined.json();
    const duplicate = await post('/api/waitlist', { tierId: tier.id, quantity: 1 });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, 'ALREADY_ON_WAITLIST');
    const notSoldOut = await post('/api/waitlist', { tierId: freeTier.id, quantity: 1 });
    assert.equal(notSoldOut.status, 409);
    assert.equal((await notSoldOut.json()).error.code, 'NOT_SOLD_OUT');

    const preview = await fetch(`${base}/api/bookings/${soldOutBooking.reference}/refund-preview`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(preview.status, 200);
    assert.deepEqual(await preview.json(), { refundAmountCents: 101 });
    const cancel = await post(`/api/bookings/${soldOutBooking.reference}/cancel`);
    assert.equal(cancel.status, 200);
    assert.equal((await cancel.json()).status, 'refunded');
    const offersResponse = await fetch(`${base}/api/waitlist/offers`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const offers = await offersResponse.json();
    assert.equal(offers.length, 1);
    const accepted = await post(`/api/waitlist/${entry.id}/accept`);
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).status, 'pending');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('SQLite holds offered inventory and atomically transfers an expired offer', async () => {
  const database = createConnection(':memory:');
  try {
    const repository = createSqliteRepository(database);
    const event = {
      id: 'sqlite-event',
      organizerId: 'sqlite-organizer',
      title: 'SQLite Event',
      city: 'Lagos',
      venue: 'Test Hall',
      date: '2030-03-01T12:00:00.000Z',
      status: 'published',
    };
    const tier = {
      id: 'sqlite-tier',
      eventId: event.id,
      name: 'General',
      priceCents: 500,
      capacity: 1,
      sold: 1,
      seatsLeft: 0,
    };
    await repository.createEvent(event);
    await repository.createTier(tier);
    for (const id of ['buyer', 'attendee-a', 'attendee-b']) {
      await repository.createUser({ id, email: `${id}@example.test`, passwordHash: 'unused', role: 'attendee' });
    }

    const { clock, advance } = mutableClock();
    const waitlistService = createWaitlistService(repository, { clock });
    const seatService = createSeatService(repository, { waitlistService });
    const bookingService = createBookingService(repository, createMockPaymentGateway(), { clock, seatService });
    const first = await waitlistService.join({ tierId: tier.id }, 'attendee-a');
    const second = await waitlistService.join({ tierId: tier.id }, 'attendee-b');
    const booking = await repository.createBooking({
      id: 'sqlite-booking',
      reference: 'ET-SQLI-2345',
      eventId: event.id,
      tierId: tier.id,
      userId: 'buyer',
      quantity: 1,
      totalCents: 500,
      status: 'paid',
      createdAt: clock.now().toISOString(),
      holdExpiresAt: null,
    });

    await bookingService.cancel(booking.reference, 'buyer');
    assert.equal((await repository.getWaitlistEntry(first.id)).status, 'offered');
    assert.equal((await repository.getTier(tier.id)).sold, 1);
    advance(60 * 60 * 1000);
    await assert.rejects(waitlistService.accept(first.id, 'attendee-a'), errorCode('OFFER_EXPIRED'));
    assert.equal((await repository.getWaitlistEntry(second.id)).status, 'offered');
    assert.equal((await repository.getTier(tier.id)).sold, 1);
    const accepted = await waitlistService.accept(second.id, 'attendee-b');
    assert.equal(accepted.status, 'pending');
    assert.equal((await repository.getTier(tier.id)).sold, 1);
  } finally {
    database.close();
  }
});

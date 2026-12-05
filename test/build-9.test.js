import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from '../src/db/connection.js';
import { createClock } from '../src/lib/clock.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { signToken } from '../src/lib/token.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createApplication } from '../src/server.js';

const AUTH_SECRET = 'build-9-login-secret-0123456789abcdef';
const TICKET_SECRET = 'build-9-ticket-secret-abcdef0123456789';
const CHECKED_IN_AT = '2031-06-01T10:15:30.000Z';

async function seed(repository, { status = 'paid' } = {}) {
  const event = {
    id: 'build-9-event',
    organizerId: 'build-9-organizer',
    title: 'Build 9 Event',
    city: 'Lagos',
    venue: 'Test Hall',
    date: '2031-06-01T12:00:00.000Z',
    status: 'published',
  };
  await repository.createEvent(event);
  await repository.createTier({
    id: 'build-9-tier',
    eventId: event.id,
    name: 'General',
    priceCents: 500,
    capacity: 2,
    sold: 1,
    seatsLeft: 1,
  });
  for (const [id, role] of [['staff-1', 'staff'], ['attendee-1', 'attendee']]) {
    await repository.createUser({
      id,
      email: `${id}@example.test`,
      passwordHash: 'unused',
      role,
    });
  }
  if (typeof repository.createStaffAssignment === 'function') {
    await repository.createStaffAssignment({
      id: 'build-9-assignment',
      staffUserId: 'staff-1',
      eventId: event.id,
      assignedBy: 'build-9-organizer',
      status: 'active',
      assignedAt: '2031-05-01T10:00:00.000Z',
    });
  }
  const booking = await repository.createBooking({
    id: 'build-9-booking',
    reference: 'ET-B9AA-1234',
    eventId: event.id,
    tierId: 'build-9-tier',
    userId: 'attendee-1',
    quantity: 1,
    totalCents: 500,
    status,
    createdAt: '2031-05-01T10:00:00.000Z',
    holdExpiresAt: null,
  });
  return { event, booking };
}

async function start(repository, now = Date.parse(CHECKED_IN_AT)) {
  const app = createApplication({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
    clock: createClock(() => new Date(now)),
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  const staffToken = signToken({ sub: 'staff-1', role: 'staff' }, { secret: AUTH_SECRET });
  const attendeeToken = signToken({ sub: 'attendee-1', role: 'attendee' }, { secret: AUTH_SECRET });
  return { app, base, staffToken, attendeeToken };
}

function post(base, token, body) {
  return fetch(`${base}/api/checkin`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

test('ticket codes sign only a booking reference and issue time, and reject forged payloads', () => {
  const token = signTicketToken('ET-B9AA-1234', {
    secret: TICKET_SECRET,
    now: Date.parse(CHECKED_IN_AT),
  });
  const [encodedPayload, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')), {
    bookingReference: 'ET-B9AA-1234',
    iat: Math.floor(Date.parse(CHECKED_IN_AT) / 1000),
  });
  assert.deepEqual(verifyTicketToken(token, { secret: TICKET_SECRET }), {
    bookingReference: 'ET-B9AA-1234',
    iat: Math.floor(Date.parse(CHECKED_IN_AT) / 1000),
  });

  const forgedPayload = Buffer.from(JSON.stringify({
    bookingReference: 'ET-B9AA-1234',
    iat: 1,
  })).toString('base64url');
  assert.throws(
    () => verifyTicketToken(`${forgedPayload}.${signature}`, { secret: TICKET_SECRET }),
    { code: 'INVALID' },
  );
  assert.throws(() => createApplication({
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: AUTH_SECRET,
  }), /different from AUTH_TOKEN_SECRET/);
});

test('check-in rejects forged ticket codes as INVALID', async () => {
  const repository = createMemoryRepository();
  const { event } = await seed(repository);
  const { app, base, staffToken } = await start(repository);
  const valid = signTicketToken('ET-B9AA-1234', { secret: TICKET_SECRET });
  const [, signature] = valid.split('.');
  const edited = `${Buffer.from(JSON.stringify({
    bookingReference: 'ET-B9AA-1234',
    iat: 0,
  })).toString('base64url')}.${signature}`;

  try {
    const response = await post(base, staffToken, { code: edited, eventId: event.id });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'INVALID');
    assert.equal((await repository.getBookingByReference('ET-B9AA-1234')).status, 'paid');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('check-in rejects a valid ticket presented for another event', async () => {
  const repository = createMemoryRepository();
  await seed(repository);
  const { app, base, staffToken } = await start(repository);
  const code = signTicketToken('ET-B9AA-1234', { secret: TICKET_SECRET });
  try {
    const response = await post(base, staffToken, { code, eventId: 'another-event' });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'FORBIDDEN');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('check-in rejects cancelled bookings and users without the staff role', async () => {
  const repository = createMemoryRepository();
  const { event } = await seed(repository, { status: 'cancelled' });
  const { app, base, staffToken, attendeeToken } = await start(repository);
  const code = signTicketToken('ET-B9AA-1234', { secret: TICKET_SECRET });

  try {
    const cancelled = await post(base, staffToken, { code, eventId: event.id });
    assert.equal(cancelled.status, 409);
    assert.equal((await cancelled.json()).error.code, 'INVALID_STATE');

    const forbidden = await post(base, attendeeToken, { code, eventId: event.id });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('a repeated scan reports when the ticket was first used', async () => {
  const repository = createMemoryRepository();
  const { event } = await seed(repository);
  const { app, base, staffToken } = await start(repository);
  const code = signTicketToken('ET-B9AA-1234', { secret: TICKET_SECRET });

  try {
    const first = await post(base, staffToken, { code, eventId: event.id });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), {
      bookingReference: 'ET-B9AA-1234',
      status: 'checked_in',
      checkedInAt: CHECKED_IN_AT,
    });

    const duplicate = await post(base, staffToken, { code, eventId: event.id });
    assert.equal(duplicate.status, 409);
    const error = (await duplicate.json()).error;
    assert.equal(error.code, 'DUPLICATE_SCAN');
    assert.match(error.message, new RegExp(CHECKED_IN_AT.replaceAll('.', '\\.')));
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('two simultaneous SQLite scans admit exactly one staff request', async () => {
  const database = createConnection(':memory:');
  try {
    const repository = createSqliteRepository(database);
    const { event } = await seed(repository);
    const { app, base, staffToken } = await start(repository);
    const code = signTicketToken('ET-B9AA-1234', { secret: TICKET_SECRET });
    try {
      const responses = await Promise.all([
        post(base, staffToken, { code, eventId: event.id }),
        post(base, staffToken, { code, eventId: event.id }),
      ]);
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
      const duplicate = await responses.find((response) => response.status === 409).json();
      assert.equal(duplicate.error.code, 'DUPLICATE_SCAN');
      assert.match(duplicate.error.message, new RegExp(CHECKED_IN_AT.replaceAll('.', '\\.')));
      const booking = await repository.getBookingByReference('ET-B9AA-1234');
      assert.equal(booking.status, 'checked_in');
      assert.equal(booking.checkedInAt, CHECKED_IN_AT);
    } finally {
      app.close();
      await once(app, 'close');
    }
  } finally {
    database.close();
  }
});

test('paid booking lists include a private ticket token and security headers', async () => {
  const repository = createMemoryRepository();
  await seed(repository);
  const { app, base } = await start(repository);
  const attendeeToken = signToken({ sub: 'attendee-1', role: 'attendee' }, { secret: AUTH_SECRET });
  try {
    const response = await fetch(`${base}/api/bookings`, {
      headers: { authorization: `Bearer ${attendeeToken}` },
    });
    assert.equal(response.status, 200);
    const [booking] = await response.json();
    assert.equal(verifyTicketToken(booking.ticketToken, { secret: TICKET_SECRET }).bookingReference, booking.reference);
    assert.equal(JSON.stringify(booking.ticketToken).includes('example.test'), false);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.doesNotMatch(response.headers.get('content-security-policy'), /unsafe-inline/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('rate limiter isolates client keys and resets after the window', () => {
  let now = 1000;
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.equal(limiter.consume('ip-a').allowed, true);
  assert.equal(limiter.consume('ip-a').allowed, true);
  assert.deepEqual(limiter.consume('ip-a'), { allowed: false, retryAfterSeconds: 1 });
  assert.equal(limiter.consume('ip-b').allowed, true);
  now += 1000;
  assert.equal(limiter.consume('ip-a').allowed, true);
});

test('login and check-in routes return 429 after the per-IP attempt limit', async () => {
  const repository = createMemoryRepository();
  const { event } = await seed(repository);
  const { app, base, staffToken } = await start(repository);
  const code = signTicketToken('ET-B9AA-1234', { secret: TICKET_SECRET });

  try {
    const scans = await Promise.all(Array.from({ length: 21 }, () =>
      post(base, staffToken, { code, eventId: event.id })));
    const scanStatuses = scans.map((response) => response.status);
    assert.equal(scanStatuses.filter((status) => status === 200).length, 1);
    assert.equal(scanStatuses.filter((status) => status === 409).length, 19);
    const limitedScan = scans.find((response) => response.status === 429);
    assert.ok(limitedScan);
    assert.match(limitedScan.headers.get('retry-after'), /^\d+$/);

    const login = () => fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'staff-1@example.test', password: 'wrong-password' }),
    });
    const attempts = await Promise.all(Array.from({ length: 11 }, login));
    assert.equal(attempts.filter((response) => response.status === 401).length, 10);
    const limitedLogin = attempts.find((response) => response.status === 429);
    assert.ok(limitedLogin);
    assert.match(limitedLogin.headers.get('retry-after'), /^\d+$/);
  } finally {
    app.close();
    await once(app, 'close');
  }
});

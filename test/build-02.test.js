import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createApplication } from '../src/server.js';
import { signToken } from '../src/lib/token.js';

const AUTH_SECRET = 'build-02-login-secret-0123456789abcdef';
const TICKET_SECRET = 'build-02-ticket-secret-abcdef0123456789';

async function seed() {
  const database = createConnection(':memory:');
  const repository = createSqliteRepository(database);

  await repository.createUser({
    id: 'organizer-a',
    email: 'owner-a@example.test',
    passwordHash: 'unused',
    role: 'organizer',
  });
  await repository.createUser({
    id: 'organizer-b',
    email: 'owner-b@example.test',
    passwordHash: 'unused',
    role: 'organizer',
  });
  await repository.createUser({
    id: 'attendee-a',
    email: 'ada@example.test',
    passwordHash: 'unused',
    role: 'attendee',
  });
  await repository.createUser({
    id: 'attendee-b',
    email: 'bayo@example.test',
    passwordHash: 'unused',
    role: 'attendee',
  });

  const eventA = {
    id: 'event-a',
    organizerId: 'organizer-a',
    title: 'Lagos Tech Night',
    city: 'Lagos',
    venue: 'Civic Hall',
    date: '2027-12-05T17:00:00Z',
    status: 'published',
  };
  const eventB = {
    id: 'event-b',
    organizerId: 'organizer-b',
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Jazz Hall',
    date: '2027-12-07T19:00:00Z',
    status: 'published',
  };
  await repository.createEvent(eventA);
  await repository.createEvent(eventB);

  await repository.createTier({
    id: 'tier-a',
    eventId: 'event-a',
    name: 'General',
    priceCents: 5000,
    capacity: 20,
    sold: 2,
    seatsLeft: 18,
  });
  await repository.createTier({
    id: 'tier-b',
    eventId: 'event-b',
    name: 'VIP',
    priceCents: 9000,
    capacity: 10,
    sold: 1,
    seatsLeft: 9,
  });

  await repository.createBooking({
    id: 'booking-a',
    reference: 'ET-AAAA-1111',
    eventId: 'event-a',
    tierId: 'tier-a',
    userId: 'attendee-a',
    quantity: 2,
    totalCents: 10000,
    status: 'paid',
    createdAt: '2027-01-01T10:00:00Z',
    holdExpiresAt: null,
  });
  await repository.createBooking({
    id: 'booking-a2',
    reference: 'ET-AAAA-2222',
    eventId: 'event-a',
    tierId: 'tier-a',
    userId: 'attendee-b',
    quantity: 1,
    totalCents: 5000,
    status: 'pending',
    createdAt: '2027-01-02T10:00:00Z',
    holdExpiresAt: '2027-01-02T10:30:00Z',
  });
  await repository.createBooking({
    id: 'booking-b',
    reference: 'ET-BBBB-3333',
    eventId: 'event-b',
    tierId: 'tier-b',
    userId: 'attendee-b',
    quantity: 1,
    totalCents: 9000,
    status: 'paid',
    createdAt: '2027-01-03T10:00:00Z',
    holdExpiresAt: null,
  });

  return { database, repository };
}

async function start(repository) {
  const app = createApplication({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  return { app, base: `http://127.0.0.1:${app.address().port}` };
}

const token = (sub, role) => signToken({ sub, role }, { secret: AUTH_SECRET });

test('organizer bookings are owner-scoped at the database API and support filters and pagination', async () => {
  const { database, repository } = await seed();
  const { app, base } = await start(repository);
  try {
    const ownerAToken = token('organizer-a', 'organizer');
    const ownerBToken = token('organizer-b', 'organizer');
    const attendeeToken = token('attendee-a', 'attendee');

    const own = await fetch(`${base}/api/organizer/bookings?page=1&pageSize=1`, {
      headers: { authorization: `Bearer ${ownerAToken}` },
    });
    assert.equal(own.status, 200);
    const ownResult = await own.json();
    assert.equal(ownResult.items.length, 1);
    assert.equal(ownResult.pagination.total, 2);
    assert.equal(ownResult.pagination.page, 1);
    assert.equal(ownResult.pagination.pageSize, 1);
    assert.equal(ownResult.items[0].eventId, 'event-a');
    assert.equal(ownResult.items[0].attendeeEmail, 'bayo@example.test');
    assert.equal(ownResult.items.some((item) => item.eventId === 'event-b'), false);

    const filtered = await fetch(
      `${base}/api/organizer/bookings?eventId=event-a&status=pending&search=AAAA-2222&page=1&pageSize=10`,
      { headers: { authorization: `Bearer ${ownerAToken}` } },
    );
    assert.equal(filtered.status, 200);
    const filteredResult = await filtered.json();
    assert.equal(filteredResult.items.length, 1);
    assert.equal(filteredResult.items[0].reference, 'ET-AAAA-2222');

    const noForeignEvents = await fetch(`${base}/api/organizer/bookings?eventId=event-b`, {
      headers: { authorization: `Bearer ${ownerAToken}` },
    });
    assert.equal(noForeignEvents.status, 200);
    assert.equal((await noForeignEvents.json()).items.length, 0);

    const ownerB = await fetch(`${base}/api/organizer/bookings`, {
      headers: { authorization: `Bearer ${ownerBToken}` },
    });
    const ownerBResult = await ownerB.json();
    assert.equal(ownerBResult.items.length, 1);
    assert.equal(ownerBResult.items[0].eventId, 'event-b');

    const wrongRole = await fetch(`${base}/api/organizer/bookings`, {
      headers: { authorization: `Bearer ${attendeeToken}` },
    });
    assert.equal(wrongRole.status, 403);

    const attendeeList = await fetch(`${base}/api/bookings`, {
      headers: { authorization: `Bearer ${attendeeToken}` },
    });
    assert.equal(attendeeList.status, 200);
    assert.deepEqual((await attendeeList.json()).map((item) => item.reference), ['ET-AAAA-1111']);
  } finally {
    app.close();
    await once(app, 'close');
    database.close();
  }
});

test('organizer booking filters reject invalid pagination and sorting inputs', async () => {
  const { database, repository } = await seed();
  const { app, base } = await start(repository);
  try {
    const organizerToken = token('organizer-a', 'organizer');
    for (const query of [
      'page=0',
      'pageSize=101',
      'status=unknown',
      'paymentStatus=unknown',
      'sortBy=unknown',
    ]) {
      const response = await fetch(`${base}/api/organizer/bookings?${query}`, {
        headers: { authorization: `Bearer ${organizerToken}` },
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, 'VALIDATION');
    }
  } finally {
    app.close();
    await once(app, 'close');
    database.close();
  }
});

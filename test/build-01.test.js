import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApplication } from '../src/server.js';
import { signToken } from '../src/lib/token.js';

const TOKEN_SECRET = 'build-01-login-secret-0123456789abcdef';

async function start() {
  const app = createApplication({ tokenSecret: TOKEN_SECRET });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  return { app, base: `http://127.0.0.1:${app.address().port}` };
}

async function signup(base, email, role) {
  const response = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'valid-pass-123', role }),
  });
  const result = await response.json();
  if (role !== 'attendee') {
    result.token = signToken({ sub: result.user.id, role }, { secret: TOKEN_SECRET });
  }
  return { token: result.token, user: result.user };
}

function request(token, method = 'POST', body = {}) {
  return {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function createPublishedEvent(base, organizerToken) {
  const created = await fetch(`${base}/api/events`,
    request(organizerToken, 'POST', { title: 'Original Show', city: 'Lagos', venue: 'Old Hall', date: '2027-12-05T17:00:00Z' }));
  assert.equal(created.status, 201);
  const event = await created.json();
  const tierResponse = await fetch(`${base}/api/events/${event.id}/tiers`,
    request(organizerToken, 'POST', { name: 'General', priceCents: 5000, capacity: 5 }));
  assert.equal(tierResponse.status, 201);
  const tier = await tierResponse.json();
  const publish = await fetch(`${base}/api/events/${event.id}/publish`,
    request(organizerToken));
  assert.equal(publish.status, 200);
  return { event: await publish.json(), tier };
}

test('organizer can update owned event fields and cannot update another organizer event', async () => {
  const { app, base } = await start();
  try {
    const organizer = await signup(base, 'owner@example.test', 'organizer');
    const other = await signup(base, 'other@example.test', 'organizer');
    const { event } = await createPublishedEvent(base, organizer.token);

    const updated = await fetch(`${base}/api/events/${event.id}`, request(organizer.token, 'PUT', {
      title: 'Updated Show',
      city: 'Abuja',
      venue: 'New Hall',
      date: '2027-12-06T18:30:00Z',
    }));
    assert.equal(updated.status, 200);
    const result = await updated.json();
    assert.equal(result.id, event.id);
    assert.equal(result.organizerId, organizer.user.id);
    assert.equal(result.title, 'Updated Show');
    assert.equal(result.city, 'Abuja');
    assert.equal(result.venue, 'New Hall');
    assert.equal(result.status, 'published');

    const forbidden = await fetch(`${base}/api/events/${event.id}`, request(other.token, 'PUT', {
      title: 'Stolen Show',
    }));
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'FORBIDDEN');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('organizer can update ticket tiers without changing historical booking prices', async () => {
  const { app, base } = await start();
  try {
    const organizer = await signup(base, 'tier-owner@example.test', 'organizer');
    const attendee = await signup(base, 'tier-attendee@example.test', 'attendee');
    const { event, tier } = await createPublishedEvent(base, organizer.token);

    const bookingResponse = await fetch(`${base}/api/bookings`,
      request(attendee.token, 'POST', { tierId: tier.id, quantity: 2 }));
    assert.equal(bookingResponse.status, 201);
    const booking = await bookingResponse.json();
    assert.equal(booking.totalCents, 10000);

    const updated = await fetch(`${base}/api/events/${event.id}/tiers/${tier.id}`,
      request(organizer.token, 'PUT', { name: 'Premium', priceCents: 7500, capacity: 5 }));
    assert.equal(updated.status, 200);
    const tierResult = await updated.json();
    assert.equal(tierResult.name, 'Premium');
    assert.equal(tierResult.priceCents, 7500);
    assert.equal(tierResult.sold, 2);

    const bookingRead = await fetch(`${base}/api/bookings/${booking.reference}`,
      { headers: { authorization: `Bearer ${attendee.token}` } });
    assert.equal((await bookingRead.json()).totalCents, 10000);

    const tooSmall = await fetch(`${base}/api/events/${event.id}/tiers/${tier.id}`,
      request(organizer.token, 'PUT', { capacity: 1 }));
    assert.equal(tooSmall.status, 409);
    assert.equal((await tooSmall.json()).error.code, 'INVALID_STATE');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('unpublish hides the event but preserves existing bookings', async () => {
  const { app, base } = await start();
  try {
    const organizer = await signup(base, 'publish-owner@example.test', 'organizer');
    const attendee = await signup(base, 'publish-attendee@example.test', 'attendee');
    const { event, tier } = await createPublishedEvent(base, organizer.token);

    const bookingResponse = await fetch(`${base}/api/bookings`,
      request(attendee.token, 'POST', { tierId: tier.id, quantity: 1 }));
    assert.equal(bookingResponse.status, 201);
    const booking = await bookingResponse.json();

    const unpublished = await fetch(`${base}/api/events/${event.id}/unpublish`,
      request(organizer.token));
    assert.equal(unpublished.status, 200);
    assert.equal((await unpublished.json()).status, 'draft');

    const publicRead = await fetch(`${base}/api/events/${event.id}`);
    assert.equal(publicRead.status, 404);

    const newBooking = await fetch(`${base}/api/bookings`,
      request(attendee.token, 'POST', { tierId: tier.id, quantity: 1 }));
    assert.equal(newBooking.status, 409);
    assert.equal((await newBooking.json()).error.code, 'INVALID_STATE');

    const bookingRead = await fetch(`${base}/api/bookings/${booking.reference}`,
      { headers: { authorization: `Bearer ${attendee.token}` } });
    assert.equal(bookingRead.status, 200);
    assert.equal((await bookingRead.json()).reference, booking.reference);

    const republish = await fetch(`${base}/api/events/${event.id}/publish`,
      request(organizer.token));
    assert.equal(republish.status, 200);
    assert.equal((await republish.json()).status, 'published');
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('event and tier updates reject invalid values and wrong roles', async () => {
  const { app, base } = await start();
  try {
    const organizer = await signup(base, 'validation-owner@example.test', 'organizer');
    const attendee = await signup(base, 'validation-attendee@example.test', 'attendee');
    const { event, tier } = await createPublishedEvent(base, organizer.token);

    const badEvent = await fetch(`${base}/api/events/${event.id}`, request(organizer.token, 'PUT', {
      date: '2027-02-30T12:00:00Z',
    }));
    assert.equal(badEvent.status, 400);
    assert.equal((await badEvent.json()).error.code, 'VALIDATION');

    const badTier = await fetch(`${base}/api/events/${event.id}/tiers/${tier.id}`,
      request(organizer.token, 'PUT', { priceCents: 1.5 }));
    assert.equal(badTier.status, 400);
    assert.equal((await badTier.json()).error.code, 'VALIDATION');

    const forbiddenEvent = await fetch(`${base}/api/events/${event.id}`, request(attendee.token, 'PUT', {
      title: 'No',
    }));
    assert.equal(forbiddenEvent.status, 403);

    const forbiddenTier = await fetch(`${base}/api/events/${event.id}/tiers/${tier.id}`,
      request(attendee.token, 'PUT', { name: 'No' }));
    assert.equal(forbiddenTier.status, 403);
  } finally {
    app.close();
    await once(app, 'close');
  }
});

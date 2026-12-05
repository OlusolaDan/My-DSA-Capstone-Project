import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createApplication } from '../src/server.js';
import { signTicketToken } from '../src/lib/ticketToken.js';

const AUTH_SECRET = 'build-05-auth-secret-0123456789abcdef';
const TICKET_SECRET = 'build-05-ticket-secret-abcdef0123456789';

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

async function signup(base, email, password = 'valid-pass-123') {
  const response = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, role: 'organizer' }),
  });
  return { response, result: await response.json() };
}

async function login(base, email, password) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { response, result: await response.json() };
}

function auth(token, method = 'POST', body) {
  return {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

test('Build 05 complete organizer, attendee, staff and check-in workflow', async () => {
  const database = createConnection(':memory:');
  const repository = createSqliteRepository(database);
  const { app, base } = await start(repository);

  try {
    const organizerSignup = await signup(base, 'build05-owner@example.test');
    assert.equal(organizerSignup.response.status, 201);
    assert.equal(organizerSignup.result.user.role, 'attendee');
    await repository.updateUserRole(organizerSignup.result.user.id, 'organizer');
    const organizerLogin = await login(base, 'build05-owner@example.test', 'valid-pass-123');
    assert.equal(organizerLogin.response.status, 200);
    const organizerToken = organizerLogin.result.token;

    const attendeeSignup = await signup(base, 'build05-attendee@example.test');
    assert.equal(attendeeSignup.response.status, 201);
    const attendeeToken = attendeeSignup.result.token;

    const createEvent = await fetch(`${base}/api/events`, auth(organizerToken, 'POST', {
      title: 'Integration Expo',
      city: 'Lagos',
      venue: 'Main Hall',
      date: '2027-12-05T17:00:00Z',
    }));
    assert.equal(createEvent.status, 201);
    const event = await createEvent.json();

    const createTier = await fetch(`${base}/api/events/${event.id}/tiers`, auth(organizerToken, 'POST', {
      name: 'General',
      priceCents: 5000,
      capacity: 10,
    }));
    assert.equal(createTier.status, 201);
    const tier = await createTier.json();

    const publish = await fetch(`${base}/api/events/${event.id}/publish`, auth(organizerToken));
    assert.equal(publish.status, 200);

    const updateEvent = await fetch(`${base}/api/events/${event.id}`, auth(organizerToken, 'PUT', {
      title: 'Updated Integration Expo',
      city: 'Abuja',
      venue: 'Convention Centre',
    }));
    assert.equal(updateEvent.status, 200);

    const updateTier = await fetch(`${base}/api/events/${event.id}/tiers/${tier.id}`,
      auth(organizerToken, 'PUT', { name: 'Standard', priceCents: 6000, capacity: 10 }));
    assert.equal(updateTier.status, 200);

    const book = await fetch(`${base}/api/bookings`, auth(attendeeToken, 'POST', {
      tierId: tier.id,
      quantity: 2,
    }));
    assert.equal(book.status, 201);
    const booking = await book.json();

    const pay = await fetch(`${base}/api/bookings/${booking.reference}/pay`, auth(attendeeToken, 'POST', {}));
    assert.equal(pay.status, 200);

    const organizerBookings = await fetch(`${base}/api/organizer/bookings?eventId=${event.id}`, {
      headers: { authorization: `Bearer ${organizerToken}` },
    });
    assert.equal(organizerBookings.status, 200);
    const bookingList = await organizerBookings.json();
    assert.equal(bookingList.items.length, 1);
    assert.equal(bookingList.items[0].reference, booking.reference);

    const invitation = await fetch(`${base}/api/organizer/staff/invitations`,
      auth(organizerToken, 'POST', { name: 'Integration Staff', email: 'build05-staff@example.test' }));
    assert.equal(invitation.status, 201);
    const invitationResult = await invitation.json();

    const setup = await fetch(`${base}/api/auth/staff/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: invitationResult.setupToken, password: 'staff-password-123' }),
    });
    assert.equal(setup.status, 200);
    const staffLogin = await login(base, 'build05-staff@example.test', 'staff-password-123');
    assert.equal(staffLogin.response.status, 200);
    const staffToken = staffLogin.result.token;

    const assignment = await fetch(`${base}/api/organizer/staff/assignments`,
      auth(organizerToken, 'POST', { staffUserId: invitationResult.staffUserId, eventId: event.id }));
    assert.equal(assignment.status, 201);

    const assignedEvents = await fetch(`${base}/api/staff/events`, {
      headers: { authorization: `Bearer ${staffToken}` },
    });
    assert.equal(assignedEvents.status, 200);
    assert.equal((await assignedEvents.json()).some((item) => item.id === event.id), true);

    const attendeeBookings = await fetch(`${base}/api/bookings`, {
      headers: { authorization: `Bearer ${attendeeToken}` },
    });
    assert.equal(attendeeBookings.status, 200);
    const [paidBooking] = await attendeeBookings.json();
    assert.equal(typeof paidBooking.ticketToken, 'string');

    const checkin = await fetch(`${base}/api/checkin`, auth(staffToken, 'POST', {
      code: paidBooking.ticketToken,
      eventId: event.id,
    }));
    assert.equal(checkin.status, 200);

    const repeat = await fetch(`${base}/api/checkin`, auth(staffToken, 'POST', {
      code: paidBooking.ticketToken,
      eventId: event.id,
    }));
    assert.equal(repeat.status, 409);
    assert.equal((await repeat.json()).error.code, 'DUPLICATE_SCAN');

    const unpublish = await fetch(`${base}/api/events/${event.id}/unpublish`, auth(organizerToken));
    assert.equal(unpublish.status, 200);
    assert.equal((await unpublish.json()).status, 'draft');

    const publicEvent = await fetch(`${base}/api/events/${event.id}`);
    assert.equal(publicEvent.status, 404);

    const existingBooking = await fetch(`${base}/api/bookings/${booking.reference}`, {
      headers: { authorization: `Bearer ${attendeeToken}` },
    });
    assert.equal(existingBooking.status, 200);
  } finally {
    app.close();
    await once(app, 'close');
    database.close();
  }
});

test('Build 05 cross-role authorization prevents IDOR and unassigned staff access', async () => {
  const database = createConnection(':memory:');
  const repository = createSqliteRepository(database);
  const { app, base } = await start(repository);

  try {
    const ownerA = await signup(base, 'build05-owner-a@example.test');
    await repository.updateUserRole(ownerA.result.user.id, 'organizer');
    const ownerALogin = await login(base, 'build05-owner-a@example.test', 'valid-pass-123');

    const ownerB = await signup(base, 'build05-owner-b@example.test');
    await repository.updateUserRole(ownerB.result.user.id, 'organizer');
    const ownerBLogin = await login(base, 'build05-owner-b@example.test', 'valid-pass-123');

    const attendee = await signup(base, 'build05-unprivileged@example.test');
    const ownerAToken = ownerALogin.result.token;
    const ownerBToken = ownerBLogin.result.token;

    const eventA = await (await fetch(`${base}/api/events`, auth(ownerAToken, 'POST', {
      title: 'Owner A Event',
      city: 'Lagos',
      venue: 'A Hall',
      date: '2027-12-05T17:00:00Z',
    }))).json();
    const eventB = await (await fetch(`${base}/api/events`, auth(ownerBToken, 'POST', {
      title: 'Owner B Event',
      city: 'Abuja',
      venue: 'B Hall',
      date: '2027-12-06T17:00:00Z',
    }))).json();

    const forbiddenEdit = await fetch(`${base}/api/events/${eventA.id}`,
      auth(ownerBToken, 'PUT', { title: 'Stolen Event' }));
    assert.equal(forbiddenEdit.status, 403);

    const foreignBookings = await fetch(`${base}/api/organizer/bookings?eventId=${eventA.id}`, {
      headers: { authorization: `Bearer ${ownerBToken}` },
    });
    assert.equal(foreignBookings.status, 200);
    assert.equal((await foreignBookings.json()).items.length, 0);

    const attendeeCreate = await fetch(`${base}/api/events`, auth(attendee.result.token, 'POST', {
      title: 'Forbidden Event',
      city: 'Lagos',
      venue: 'No Hall',
      date: '2027-12-08T17:00:00Z',
    }));
    assert.equal(attendeeCreate.status, 403);

    const unassignedStaffSetup = await signup(base, 'build05-unassigned@example.test');
    await repository.updateUserRole(unassignedStaffSetup.result.user.id, 'staff');
    const staffToken = signTicketToken(unassignedStaffSetup.result.user.id, { secret: TICKET_SECRET });
    const staffLogin = await login(base, 'build05-unassigned@example.test', 'valid-pass-123');
    assert.equal(staffLogin.response.status, 200);

    const staffEvents = await fetch(`${base}/api/staff/events`, {
      headers: { authorization: `Bearer ${staffLogin.result.token}` },
    });
    assert.equal(staffEvents.status, 200);
    assert.equal((await staffEvents.json()).length, 0);

    const foreignAssignment = await fetch(`${base}/api/organizer/staff/assignments`,
      auth(ownerAToken, 'POST', { staffUserId: unassignedStaffSetup.result.user.id, eventId: eventB.id }));
    assert.equal(foreignAssignment.status, 403);

    const staffCheckin = await fetch(`${base}/api/checkin`, auth(staffLogin.result.token, 'POST', {
      code: staffToken,
      eventId: eventA.id,
    }));
    assert.equal(staffCheckin.status, 403);
  } finally {
    app.close();
    await once(app, 'close');
    database.close();
  }
});

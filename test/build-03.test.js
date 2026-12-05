import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApplication } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { signToken } from '../src/lib/token.js';
import { createStaffProvisioningService } from '../src/services/staffProvisioningService.js';

const AUTH_SECRET = 'build-03-login-secret-0123456789abcdef';
const TICKET_SECRET = 'build-03-ticket-secret-abcdef0123456789';

async function start(repository = createMemoryRepository()) {
  const app = createApplication({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  return { app, base: `http://127.0.0.1:${app.address().port}` };
}

async function signup(base, email, role = 'attendee') {
  const response = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'valid-pass-123', role }),
  });
  return { response, result: await response.json() };
}

function auth(token, body) {
  return {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

test('public signup cannot create organizer or staff accounts', async () => {
  const { app, base } = await start();
  try {
    for (const role of ['organizer', 'staff', 'attendee']) {
      const { response, result } = await signup(base, `${role}@example.test`, role);
      assert.equal(response.status, 201);
      assert.equal(result.user.role, 'attendee');
    }
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('staff invitation setup accepts a strong password once and rejects reuse and expiry', async () => {
  const repository = createMemoryRepository();
  const { app, base } = await start(repository);
  try {
    const organizerSignup = await signup(base, 'staff-owner@example.test', 'organizer');
    await repository.updateUserRole(organizerSignup.result.user.id, 'organizer');
    const organizerToken = signToken({ sub: organizerSignup.result.user.id, role: 'organizer' }, { secret: AUTH_SECRET });
    const invitationResponse = await fetch(`${base}/api/organizer/staff/invitations`,
      auth(organizerToken, { name: 'Grace Staff', email: 'grace@example.test' }));
    assert.equal(invitationResponse.status, 201);
    const invitation = await invitationResponse.json();
    assert.equal(typeof invitation.setupToken, 'string');
    assert.equal(invitation.setupLink.includes(invitation.setupToken), true);

    const weak = await fetch(`${base}/api/auth/staff/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: invitation.setupToken, password: 'short' }),
    });
    assert.equal(weak.status, 400);

    const setup = await fetch(`${base}/api/auth/staff/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: invitation.setupToken, password: 'secure-staff-pass' }),
    });
    assert.equal(setup.status, 200);
    assert.equal((await setup.json()).user.role, 'staff');

    const reused = await fetch(`${base}/api/auth/staff/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: invitation.setupToken, password: 'another-valid-pass' }),
    });
    assert.equal(reused.status, 409);
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('organizers can assign staff only to owned events and staff see only active assignments', async () => {
  const repository = createMemoryRepository();
  const { app, base } = await start(repository);
  try {
    const ownerA = (await signup(base, 'owner-a@example.test', 'organizer')).result;
    const ownerB = (await signup(base, 'owner-b@example.test', 'organizer')).result;
    const staffSignup = await signup(base, 'provisioned-staff@example.test', 'attendee');
    await repository.updateUserRole(ownerA.user.id, 'organizer');
    await repository.updateUserRole(ownerB.user.id, 'organizer');
    const ownerAToken = signToken({ sub: ownerA.user.id, role: 'organizer' }, { secret: AUTH_SECRET });
    const ownerBToken = signToken({ sub: ownerB.user.id, role: 'organizer' }, { secret: AUTH_SECRET });

    const eventAResponse = await fetch(`${base}/api/events`, auth(ownerAToken, {
      title: 'Owned Event',
      city: 'Lagos',
      venue: 'Hall A',
      date: '2027-12-05T17:00:00Z',
    }));
    const eventA = await eventAResponse.json();
    const eventBResponse = await fetch(`${base}/api/events`, auth(ownerBToken, {
      title: 'Other Event',
      city: 'Abuja',
      venue: 'Hall B',
      date: '2027-12-06T17:00:00Z',
    }));
    const eventB = await eventBResponse.json();

    const staff = staffSignup.result.user;
    await repository.updateUserRole(staff.id, 'staff');

    const foreign = await fetch(`${base}/api/organizer/staff/assignments`,
      auth(ownerAToken, { staffUserId: staff.id, eventId: eventB.id }));
    assert.equal(foreign.status, 403);

    const assigned = await fetch(`${base}/api/organizer/staff/assignments`,
      auth(ownerAToken, { staffUserId: staff.id, eventId: eventA.id }));
    assert.equal(assigned.status, 201);
    const assignment = await assigned.json();

    const duplicate = await fetch(`${base}/api/organizer/staff/assignments`,
      auth(ownerAToken, { staffUserId: staff.id, eventId: eventA.id }));
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, 'CONFLICT');

    const staffToken = signTokenForTest(staff.id, 'staff');
    const assignedEvents = await fetch(`${base}/api/staff/events`, {
      headers: { authorization: `Bearer ${staffToken}` },
    });
    assert.equal(assignedEvents.status, 200);
    assert.deepEqual((await assignedEvents.json()).map((event) => event.id), [eventA.id]);

    const revoke = await fetch(`${base}/api/organizer/staff/assignments/${assignment.id}/revoke`,
      auth(ownerAToken, {}));
    assert.equal(revoke.status, 200);
    const afterRevoke = await fetch(`${base}/api/staff/events`, {
      headers: { authorization: `Bearer ${staffToken}` },
    });
    assert.deepEqual((await afterRevoke.json()), []);
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('expired staff setup links are rejected', async () => {
  const repository = createMemoryRepository();
  await repository.createUser({
    id: 'expiry-organizer',
    email: 'expiry-organizer@example.test',
    passwordHash: 'unused',
    role: 'organizer',
    status: 'active',
  });
  let now = new Date('2030-01-01T00:00:00Z');
  const clock = { now: () => new Date(now) };
  const service = createStaffProvisioningService(repository, {
    tokenSecret: AUTH_SECRET,
    clock,
  });
  const invitation = await service.createInvitation({
    name: 'Expired Staff',
    email: 'expired-staff@example.test',
  }, 'expiry-organizer');
  now = new Date(Date.parse(now.toISOString()) + 25 * 60 * 60 * 1000);
  await assert.rejects(
    service.validateSetupToken(invitation.setupToken),
    (error) => error.code === 'INVITATION_EXPIRED',
  );
});

const signTokenForTest = (sub, role) => signToken({ sub, role }, { secret: AUTH_SECRET });

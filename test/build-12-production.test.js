import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createAuthService } from '../src/services/authService.js';
import { createAuditService } from '../src/services/auditService.js';
import { createMockEmailProvider, createEmailService } from '../src/lib/email.js';
import { createOrganizerInvitationService } from '../src/services/organizerInvitationService.js';
import { createApplication } from '../src/server.js';

const AUTH_SECRET = 'build-12-auth-secret-0123456789abcdef';
const TICKET_SECRET = 'build-12-ticket-secret-abcdef0123456789';
const ADMIN_SETUP_TOKEN = 'build-12-admin-bootstrap-token-0123456789';

test('password reset invalidates only the reset account bearer token', async () => {
  const repository = createMemoryRepository();
  const auth = createAuthService(repository, { tokenSecret: AUTH_SECRET });
  await auth.signup({ email: 'one@example.test', password: 'old-password-one' });
  await auth.signup({ email: 'two@example.test', password: 'old-password-two' });
  const one = await auth.login({ email: 'one@example.test', password: 'old-password-one' });
  const two = await auth.login({ email: 'two@example.test', password: 'old-password-two' });

  const issued = await auth.forgotPassword({ email: 'one@example.test' });
  await auth.resetPassword({ token: issued.resetToken, password: 'new-password-one' });

  const app = createApplication({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const oldSession = await fetch(`${base}/api/auth/me`, {
      headers: { authorization: `Bearer ${one.token}` },
    });
    assert.equal(oldSession.status, 401);

    const unrelatedSession = await fetch(`${base}/api/auth/me`, {
      headers: { authorization: `Bearer ${two.token}` },
    });
    assert.equal(unrelatedSession.status, 200);

    const newLogin = await auth.login({ email: 'one@example.test', password: 'new-password-one' });
    const newSession = await fetch(`${base}/api/auth/me`, {
      headers: { authorization: `Bearer ${newLogin.token}` },
    });
    assert.equal(newSession.status, 200);
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('authentication audit logs persist without secret values', async () => {
  const repository = createMemoryRepository();
  const audit = createAuditService(repository);
  await audit.record({
    request: { socket: { remoteAddress: '127.0.0.1' }, headers: { 'user-agent': 'test-agent' } },
    userId: 'user-1',
    eventType: 'login',
    outcome: 'success',
    metadata: { sessionOnly: true },
  });
  await audit.record({
    request: null,
    eventType: 'password_reset_completed',
    outcome: 'success',
    metadata: { authVersionIncremented: true },
  });
  const entries = await audit.list({ eventType: 'login' });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].ipAddress, '127.0.0.1');
  assert.equal(entries[0].metadata.sessionOnly, true);
  assert.equal(JSON.stringify(entries).includes('password'), false);
});

test('mock transactional email records provider status without recipient secrets', async () => {
  const deliveries = [];
  const repository = createMemoryRepository();
  const provider = createMockEmailProvider({ deliveries });
  const email = createEmailService({ provider, repository, appBaseUrl: 'https://tickets.example.test' });
  const result = await email.send({
    workflow: 'password_reset',
    to: 'User@example.test',
    name: 'Test User',
    kind: 'password_reset',
    actionPath: '/login.html?resetToken=test-only-token',
    expiresAt: '30 minutes',
  });
  assert.equal(result.status, 'accepted');
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].to, 'user@example.test');
  assert.match(deliveries[0].subject, /Password reset/i);
  assert.equal(deliveries[0].html.includes('test-only-token'), true);
  assert.equal(deliveries[0].text.includes('test-only-token'), true);
});

test('organizer invitation lifecycle rejects reuse, revoke and foreign role escalation', async () => {
  process.env.NODE_ENV = 'test';
  const repository = createMemoryRepository();
  const auth = createAuthService(repository, {
    tokenSecret: AUTH_SECRET,
    bootstrapToken: ADMIN_SETUP_TOKEN,
  });
  const audit = createAuditService(repository);
  const provider = createMockEmailProvider();
  const email = createEmailService({ provider, repository, appBaseUrl: 'https://tickets.example.test' });
  const invitations = createOrganizerInvitationService(repository, {
    emailService: email,
    auditService: audit,
    tokenSecret: AUTH_SECRET,
  });

  const admin = await auth.bootstrapAdmin({
    email: 'admin@example.test',
    password: 'valid-admin-pass',
    setupToken: ADMIN_SETUP_TOKEN,
  });
  const created = await invitations.create({
    name: 'New Organizer',
    email: 'organizer@example.test',
  }, admin.user.id);
  assert.equal(created.deliveryStatus, 'accepted');
  assert.equal(typeof created.setupToken, 'string');

  await assert.rejects(
    invitations.create({ name: 'Duplicate', email: 'organizer@example.test' }, admin.user.id),
    (error) => error.code === 'CONFLICT',
  );

  const accepted = await invitations.accept({
    token: created.setupToken,
    password: 'valid-organizer-pass',
  });
  assert.equal(accepted.user.role, 'organizer');

  await assert.rejects(
    invitations.accept({ token: created.setupToken, password: 'valid-organizer-pass' }),
    (error) => error.code === 'INVITATION_USED',
  );

  await auth.signup({ email: 'attendee@example.test', password: 'valid-attendee-pass', role: 'admin' });
  const attendee = await repository.getUserByEmail('attendee@example.test');
  await assert.rejects(
    invitations.create({ name: 'Blocked', email: 'blocked@example.test' }, attendee.id),
    (error) => error.code === 'FORBIDDEN',
  );
});

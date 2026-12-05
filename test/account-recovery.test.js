import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createAuthService } from '../src/services/authService.js';
import { createApplication } from '../src/server.js';
import { createConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const AUTH_SECRET = 'account-recovery-auth-secret-0123456789';
const TICKET_SECRET = 'account-recovery-ticket-secret-abcdef';
const ADMIN_SETUP_TOKEN = 'account-recovery-admin-bootstrap-token';

test('administrator bootstrap and organizer provisioning are controlled', async () => {
  const repository = createMemoryRepository();
  const auth = createAuthService(repository, {
    tokenSecret: AUTH_SECRET,
    bootstrapToken: ADMIN_SETUP_TOKEN,
  });

  await assert.rejects(
    auth.bootstrapAdmin({
      email: 'wrong-token-admin@example.test',
      password: 'valid-admin-pass',
      setupToken: 'wrong-token',
    }),
    (error) => error.code === 'UNAUTHENTICATED',
  );

  const bootstrap = await auth.bootstrapAdmin({
    email: 'admin@example.test',
    password: 'valid-admin-pass',
    name: 'System Admin',
    setupToken: ADMIN_SETUP_TOKEN,
  });
  assert.equal(bootstrap.user.role, 'admin');

  await assert.rejects(
    auth.bootstrapAdmin({
      email: 'second-admin@example.test',
      password: 'valid-admin-pass',
      setupToken: ADMIN_SETUP_TOKEN,
    }),
    (error) => error.code === 'CONFLICT',
  );

  const provisioned = await auth.provisionOrganizer({
    email: 'owner@example.test',
    password: 'valid-owner-pass',
    name: 'Event Owner',
  }, bootstrap.user.id);
  assert.equal(provisioned.user.role, 'organizer');

  await assert.rejects(
    auth.provisionOrganizer({
      email: 'attacker-owner@example.test',
      password: 'valid-owner-pass',
    }, 'not-an-admin'),
    (error) => error.code === 'FORBIDDEN',
  );

  const publicSignup = await auth.signup({
    email: 'public-attendee@example.test',
    password: 'valid-attendee-pass',
    role: 'admin',
  });
  assert.equal(publicSignup.user.role, 'attendee');
});

test('password reset tokens are hashed, expire, and cannot be reused', async () => {
  const repository = createMemoryRepository();
  let now = new Date('2030-01-01T00:00:00Z');
  const auth = createAuthService(repository, {
    tokenSecret: AUTH_SECRET,
    clock: { now: () => new Date(now) },
  });
  await auth.signup({
    email: 'reset@example.test',
    password: 'old-password',
  });

  const unknown = await auth.forgotPassword({ email: 'unknown@example.test' });
  assert.equal(typeof unknown.resetToken, 'undefined');
  assert.match(unknown.message, /If an account exists/);

  const issued = await auth.forgotPassword({ email: 'reset@example.test' });
  assert.equal(typeof issued.resetToken, 'string');
  assert.ok(issued.resetToken.length >= 32);

  const reset = await auth.resetPassword({
    token: issued.resetToken,
    password: 'new-password',
  });
  assert.equal(reset.user.email, 'reset@example.test');

  await assert.rejects(
    auth.resetPassword({
      token: issued.resetToken,
      password: 'another-password',
    }),
    (error) => error.code === 'RESET_TOKEN_USED',
  );

  const expiredAuth = createAuthService(repository, {
    tokenSecret: AUTH_SECRET,
    clock: { now: () => new Date(now) },
  });
  const secondIssue = await expiredAuth.forgotPassword({ email: 'reset@example.test' });
  now = new Date(Date.parse(now.toISOString()) + 31 * 60 * 1000);
  await assert.rejects(
    expiredAuth.resetPassword({
      token: secondIssue.resetToken,
      password: 'expired-password',
    }),
    (error) => error.code === 'RESET_TOKEN_EXPIRED',
  );
});

test('administrator and password recovery API routes enforce role and enumeration-safe responses', async () => {
  process.env.NODE_ENV = 'test';
  const repository = createMemoryRepository();
  const app = createApplication({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
    bootstrapToken: ADMIN_SETUP_TOKEN,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const bootstrap = await fetch(`${base}/api/auth/admin/bootstrap`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'api-admin@example.test',
        password: 'valid-admin-pass',
        setupToken: ADMIN_SETUP_TOKEN,
      }),
    });
    assert.equal(bootstrap.status, 201);
    const adminResult = await bootstrap.json();

    const invite = await fetch(`${base}/api/admin/organizer-invitations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminResult.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ name: 'API Owner', email: 'api-owner@example.test' }),
    });
    assert.equal(invite.status, 201);
    const invitation = await invite.json();
    assert.equal(invitation.deliveryStatus, 'accepted');

    const setup = await fetch(`${base}/api/auth/organizer/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: invitation.setupToken, password: 'valid-owner-pass' }),
    });
    assert.equal(setup.status, 200);
    assert.equal((await setup.json()).user.role, 'organizer');

    const attendee = await (await fetch(`${base}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'api-attendee@example.test',
        password: 'valid-attendee-pass',
        role: 'admin',
      }),
    })).json();
    const blockedInvitation = await fetch(`${base}/api/admin/organizer-invitations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${attendee.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ name: 'Blocked Owner', email: 'blocked-owner@example.test' }),
    });
    assert.equal(blockedInvitation.status, 403);

    const directProvision = await fetch(`${base}/api/admin/organizers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminResult.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: 'direct-owner@example.test', password: 'valid-owner-pass' }),
    });
    assert.equal(directProvision.status, 404);

    const known = await fetch(`${base}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'api-owner@example.test' }),
    });
    const unknown = await fetch(`${base}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-found@example.test' }),
    });
    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(await known.json(), await unknown.json());
  } finally {
    app.close();
    await once(app, 'close');
  }
});

test('SQLite supports administrator and reset-token persistence', async () => {
  const database = createConnection(':memory:');
  try {
    const repository = createSqliteRepository(database);
    const auth = createAuthService(repository, {
      tokenSecret: AUTH_SECRET,
      bootstrapToken: ADMIN_SETUP_TOKEN,
    });
    const admin = await auth.bootstrapAdmin({
      email: 'sqlite-admin@example.test',
      password: 'valid-admin-pass',
      setupToken: ADMIN_SETUP_TOKEN,
    });
    assert.equal(admin.user.role, 'admin');
    await auth.signup({ email: 'sqlite-reset@example.test', password: 'old-password' });
    const issued = await auth.forgotPassword({ email: 'sqlite-reset@example.test' });
    assert.equal(typeof issued.resetToken, 'string');
    const reset = await auth.resetPassword({ token: issued.resetToken, password: 'new-sqlite-password' });
    assert.equal(reset.user.email, 'sqlite-reset@example.test');
    await assert.rejects(
      auth.resetPassword({ token: issued.resetToken, password: 'reused-password' }),
      (error) => error.code === 'RESET_TOKEN_USED',
    );
  } finally {
    database.close();
  }
});

test('SQLite migration preserves existing users and allows the admin role', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ticket-admin-migration-'));
  const databasePath = path.join(directory, 'ticketing.sqlite');
  const DatabaseSync = (await import('node:sqlite')).DatabaseSync;
  const raw = new DatabaseSync(databasePath);
  raw.exec(`CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT,
    name TEXT,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'attendee'
      CHECK (role IN ('attendee', 'organizer', 'staff')),
    status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('pending', 'active', 'revoked')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`);
  raw.exec("INSERT INTO users (id, email, name, password_hash, role, status) VALUES ('preserved-user', 'preserved@example.test', 'Preserved', 'hash', 'organizer', 'active')");
  raw.close();
  const database = createConnection(databasePath);
  try {
    const repository = createSqliteRepository(database);
    assert.equal((await repository.getUserByEmail('preserved@example.test')).role, 'organizer');
    await repository.createUser({
      id: 'migrated-admin',
      email: 'migrated-admin@example.test',
      passwordHash: 'hash',
      role: 'admin',
      status: 'active',
    });
    assert.equal((await repository.getUserByEmail('migrated-admin@example.test')).role, 'admin');
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

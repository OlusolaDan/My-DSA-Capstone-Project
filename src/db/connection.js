import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));
const defaultDatabasePath = fileURLToPath(new URL('../../data/ticketing.sqlite', import.meta.url));

export function createConnection(databasePath = process.env.DATABASE_PATH ?? defaultDatabasePath) {
  if (databasePath !== ':memory:') mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });

  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(readFileSync(schemaPath, 'utf8'));
  const bookingColumns = new Set(database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name));
  if (!bookingColumns.has('created_at')) {
    database.exec("ALTER TABLE bookings ADD COLUMN created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))");
  }
  if (!bookingColumns.has('hold_expires_at')) database.exec('ALTER TABLE bookings ADD COLUMN hold_expires_at TEXT');
  if (!bookingColumns.has('expired_at')) database.exec('ALTER TABLE bookings ADD COLUMN expired_at TEXT');
  if (!bookingColumns.has('checked_in_at')) database.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT');
  database.exec('CREATE INDEX IF NOT EXISTS bookings_pending_expiry ON bookings(status, hold_expires_at)');
  const userColumns = new Set(database.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
  if (!userColumns.has('created_at')) {
    database.exec("ALTER TABLE users ADD COLUMN created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))");
  }
  if (!userColumns.has('email')) database.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!userColumns.has('password_hash')) database.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  if (!userColumns.has('role')) {
    database.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'attendee' CHECK (role IN ('attendee', 'organizer', 'staff'))");
  }
  if (!userColumns.has('name')) database.exec('ALTER TABLE users ADD COLUMN name TEXT');
  if (!userColumns.has('status')) {
    database.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'revoked'))");
  }
  if (!userColumns.has('auth_version')) {
    database.exec('ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0 CHECK (auth_version >= 0)');
  }
  const userSchema = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql ?? '';
  if (!userSchema.includes("'admin'")) {
    database.exec('PRAGMA foreign_keys = OFF');
    database.exec('BEGIN');
    try {
      database.exec(`CREATE TABLE users_admin_migration (
        id TEXT PRIMARY KEY,
        email TEXT,
        name TEXT,
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'attendee'
          CHECK (role IN ('attendee', 'organizer', 'staff', 'admin')),
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('pending', 'active', 'revoked')),
        auth_version INTEGER NOT NULL DEFAULT 0 CHECK (auth_version >= 0),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`);
      database.exec(`INSERT INTO users_admin_migration (id, email, name, password_hash, role, status, auth_version, created_at)
        SELECT id, email, name, password_hash, role, status,
          COALESCE(auth_version, 0), created_at FROM users`);
      database.exec('DROP TABLE users');
      database.exec('ALTER TABLE users_admin_migration RENAME TO users');
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    } finally {
      database.exec('PRAGMA foreign_keys = ON');
    }
  }
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL');
  return database;
}

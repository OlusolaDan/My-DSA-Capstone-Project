# Database Migration Report

## Schema Changes

- The fresh `users.role` constraint now allows `attendee`, `organizer`, `staff`, and `admin`.
- Added `password_reset_tokens` with token hash, user foreign key, expiry, usage and creation fields.
- Added unique token-hash storage and no raw reset-token column.

## Existing-Database Compatibility

Existing SQLite databases are migrated by `src/db/connection.js`:

1. Detect whether the existing `users` table role constraint contains `admin`.
2. If it is missing, create a replacement users table with the new role constraint.
3. Copy existing users, preserving IDs, email, name, password hash, role, status and creation time.
4. Drop and rename the replacement table while foreign-key enforcement is temporarily disabled.
5. Restore foreign-key enforcement and recreate the email uniqueness index.

This migration is additive and does not delete bookings, events, tiers or waitlist rows.

## Verification

- Fresh SQLite repository test passed.
- Existing old-role-schema migration test passed.
- Existing user identity and organizer role survived migration.
- An admin account was inserted successfully after migration.
- Password reset tokens persisted and were consumed once.

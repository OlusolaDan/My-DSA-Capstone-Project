# Build 12 Security Verification Report

## Verified Controls

- Public signup always creates an attendee.
- Event updates and tier updates require organizer ownership.
- Organizer booking SQL filters by `event.organizer_id`.
- Staff assignment creation and revocation require owned events.
- Check-in requires staff role and active assignment.
- QR tickets are HMAC signed and personal data is excluded.
- Duplicate check-in is atomic.
- Password hashes use scrypt.
- Reset tokens use 32 random bytes and SHA-256 hashes.
- Reset tokens expire and are single-use.
- Login and check-in are rate-limited.
- Security headers are applied.

## Security Gaps

1. Resetting a password does not invalidate already-issued bearer sessions.
2. Password reset and administrator bootstrap actions have no dedicated auth audit table.
3. Staff invitation and password-reset delivery depend on external configuration.
4. The organizer provisioning API creates a password directly rather than using a one-time organizer invitation/acceptance flow.

## Required Hardening

- Implement password-change/session invalidation or token versioning.
- Add auth audit events for login, reset, admin bootstrap and organizer provisioning.
- Add a secure organizer invitation workflow.
- Use a production email provider for staff, organizer and reset messages.

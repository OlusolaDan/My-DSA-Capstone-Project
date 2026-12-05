# API Modification Report

## Administrator APIs

- `POST /api/auth/admin/bootstrap`
  - Bootstraps the first admin using `ADMIN_SETUP_TOKEN`.
  - Requires a setup token of at least 32 characters.
  - Rejects a second administrator.
- `POST /api/admin/organizers`
  - Requires an authenticated active `admin` role.
  - Creates an organizer account.
  - Public signup remains attendee-only.

## Password Recovery APIs

- `POST /api/auth/forgot-password`
  - Returns the same response for known and unknown emails.
  - Creates a 30-minute hashed reset token for known accounts.
  - Optionally sends `resetToken` and `email` to `PASSWORD_RESET_DELIVERY_URL`.
- `POST /api/auth/reset-password`
  - Requires a strong password and valid unused unexpired token.
  - Updates the password hash and marks the token used.

## Existing API Contracts

Existing authentication, event, booking, payment, waitlist, staff, assignment and check-in routes remain unchanged.

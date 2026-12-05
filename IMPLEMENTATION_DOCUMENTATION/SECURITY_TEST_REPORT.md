# Security Test Report

## Automated Evidence

The security-sensitive tests cover:

- Public role escalation attempts
- Admin setup-token verification
- Admin-only organizer provisioning
- Known/unknown password-recovery enumeration equivalence
- Reset-token expiry and reuse
- Raw reset-token storage avoidance
- Existing ownership checks for events and bookings
- Staff assignment and check-in authorization
- Forged, duplicate and cross-event QR checks
- Overselling and concurrent check-in
- Rate limiting and security headers

## Password Security

- Passwords use scrypt with random salts.
- Login and reset passwords require 8–1024 characters.
- Reset tokens use 32 random bytes and are stored only as SHA-256 hashes.
- Reset tokens expire after 30 minutes and are single-use.
- The forgot-password response does not reveal whether an account exists.

## Delivery Limitation

No mail transport credentials or provider endpoint were available in the existing repository. `PASSWORD_RESET_DELIVERY_URL` provides an explicit provider webhook integration; with no URL configured, no delivery is falsely claimed.

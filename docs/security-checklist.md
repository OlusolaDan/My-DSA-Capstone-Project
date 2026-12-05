# Security checklist

- [ ] Keep `AUTH_TOKEN_SECRET` and `TICKET_TOKEN_SECRET` private, random, at least 32 bytes, and different. Keep `.env` out of Git.
- [ ] Ticket QR codes contain only a signed booking reference and issue time; no name or email. Verify signatures with HMAC-SHA256 and constant-time comparison.
- [ ] Require a staff role for check-in. Accept only paid tickets for the selected event, and atomically mark a booking checked in once.
- [ ] Reject forged, cancelled, refunded, and already-used ticket codes; show the original check-in time for duplicates.
- [ ] Apply login and check-in attempt limits per client IP.
- [ ] Send a restrictive CSP with no inline scripts, `X-Content-Type-Options: nosniff`, and a `Referrer-Policy`.
- [ ] Run `npm test` on every push and pull request.
- [ ] Bootstrap the first administrator only with `ADMIN_SETUP_TOKEN`; rotate it after bootstrap.
- [ ] Provision organizers only through an authenticated administrator route.
- [ ] Send password-reset tokens only through configured `PASSWORD_RESET_DELIVERY_URL`; keep reset tokens out of logs and API responses.
- [ ] Require reset tokens to be hashed, unused and unexpired.

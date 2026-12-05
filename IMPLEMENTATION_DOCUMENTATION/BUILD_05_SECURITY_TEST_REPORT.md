# Build 05 Security Test Report

## Scope

Build 05 security validation covers broken access control, IDOR, privilege escalation, staff assignment, invitation misuse, SQL placeholders, duplicate check-in and sensitive response exposure.

## Authorization Checks

- Public signup ignores submitted privileged roles and creates attendees.
- Event edit, tier edit and unpublish require organizer ownership.
- Organizer booking queries are owner-filtered in SQL.
- Foreign event filtering returns no cross-organizer items.
- Staff assignment requires active staff and owned-event authorization.
- Check-in requires staff role and an active staff-event assignment.
- Attendee booking reads remain owner-scoped.
- Unassigned staff see no assigned events.

## Token and Ticket Checks

- Staff setup tokens are cryptographically random and stored as hashes.
- Setup tokens reject reuse and expiry.
- Password hashes use scrypt.
- QR tickets are signed separately from login tokens.
- Forged ticket codes are rejected.
- Cross-event and duplicate scans are rejected.

## Concurrency and Integrity Checks

- 50 simultaneous last-seat bookings produce exactly one success.
- SQLite sold capacity remains within `sold >= 0 AND sold <= capacity`.
- Two simultaneous check-in scans admit exactly one request.
- Payment, cancellation and waitlist operations retain existing concurrency protections.

## Input and Network Security Checks

- SQLite repository operations use placeholders rather than joined SQL values.
- Static path traversal is rejected.
- Security headers are present on responses.
- Login and check-in attempt limits return 429 where applicable.
- Invalid dates, quantities, prices and pagination are rejected.

## Test Evidence

- `test/build-05.test.js`
- `test/build-01.test.js`
- `test/build-02.test.js`
- `test/build-03.test.js`
- `test/build-09.test.js`
- `test/oversell.test.js`
- `npm test`

## Exit Gate

**PASSED for automated authorization, integrity and security coverage.** No production secret or credential is committed.

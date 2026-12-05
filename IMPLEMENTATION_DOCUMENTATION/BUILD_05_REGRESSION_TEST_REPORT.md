# Build 05 Regression Test Report

## Scope

Build 05 reran the complete project suite after adding integrated cross-role coverage. Existing domain, repository, HTTP, authentication, booking, refund, waitlist, QR and camera tests were included.

## Command

`npm test`

## Result

- Tests: 70
- Passed: 70
- Failed: 0

## Regression Areas Covered

- Event creation, editing, publishing and unpublishing
- Ticket tier creation and editing
- Attendee signup, login and booking history
- Organizer-owned event and booking access
- Staff invitation setup and event assignment
- Payment, cancellation, refund and waitlist behavior
- QR ticket signing and validation
- Atomic duplicate check-in
- SQLite persistence and capacity constraints
- Overselling prevention
- Security headers and rate limiting
- Manual/paste and camera scanner integration

## Build 05 Addition

`test/build-05.test.js` adds:

- A complete SQLite-backed organizer-attendee-staff-check-in workflow
- Cross-organizer IDOR protection
- Attendee privilege escalation protection
- Unassigned staff event visibility protection
- Foreign staff assignment protection
- Unassigned staff check-in rejection

## Exit Gate

**PASSED.** No previously working module regressed.

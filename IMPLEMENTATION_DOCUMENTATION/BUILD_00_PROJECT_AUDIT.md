# Build 00 - Project Audit

## Audit Scope

This audit covers the project structure, frontend, backend, SQLite schema, authentication, authorization, API routes, booking and payment flows, waitlists, refunds, QR check-in, tests, CI, environment configuration, documentation, PDF requirements, and Git state.

## Repository State

- Current branch: `build-9`
- Remote tracking branch: `origin/build-9`
- Working tree: clean
- Latest commit: `a7e4d9d Build 9 ticket QR and check-in`
- Remote: `https://github.com/OlusolaDan/My-DSA-Capstone-Project.git`
- Build 9 has been pushed to GitHub.
- Existing local branches: `build-8`, `build-9`, `main`

## Architecture

The application is a plain JavaScript ES module system using Node's built-in HTTP server and `node:sqlite`.

- Domain rules: `src/domain/`
- Application coordination: `src/services/`
- HTTP routing and authorization: `src/http/` and `src/routes/`
- Persistence: `src/repositories/sqlite.js` and `src/db/`
- Browser UI: `public/`
- Automated tests: `test/`
- Build scripts and demonstrations: `scripts/`
- CI: `.github/workflows/ci.yml`

The separation generally follows routes -> services -> domain/repositories. Static files are constrained to `public/`, and HTTP errors use a common JSON shape.

## Database

The SQLite schema currently contains:

- `users`
- `events`
- `ticket_tiers`
- `bookings`
- `waitlist_entries`

Relevant relationships and constraints include foreign keys, unique references, role checks, ticket-tier capacity checks, booking quantity checks, and waitlist uniqueness for active entries.

No staff-event assignment table currently exists. No explicit migration framework is present; `src/db/connection.js` applies schema creation and additive runtime compatibility changes directly.

## Implemented Features

- Event creation, public search/filter/sort, tier creation and publishing
- Organizer ownership checks for event and tier operations
- Attendee signup and login
- Password hashing with scrypt
- HS256 bearer login tokens
- Attendee-only booking and cancellation operations
- Mock payment success and decline handling
- Atomic last-seat reservation in SQLite
- Refund thresholds and once-only seat release
- Timed unpaid-booking expiry
- FIFO waitlists and timed seat offers
- Signed HMAC-SHA256 ticket QR codes without personal data
- Staff-only check-in
- Atomic paid booking check-in
- Forged, duplicate, cancelled/refunded and cross-event rejection
- Login and check-in IP rate limiting
- Security headers and static path traversal protection
- GitHub Actions test workflow

## Partial or Missing Features

| Area | Status | Finding |
|---|---|---|
| Event editing | Missing | There is no update event route or UI |
| Ticket tier editing | Missing | Tiers can be created but not edited |
| Event unpublishing | Missing | Publishing exists, but there is no unpublish operation |
| Organizer booking visibility | Missing | No owner-scoped organizer booking API or dashboard |
| Staff provisioning | Missing | Staff is selectable during public signup; no invitation workflow exists |
| Staff-event assignments | Missing | No assignment table or assignment API |
| Staff event restrictions | Missing | Staff can check in only if staff role is valid, but no assignment is checked |
| Privileged registration | Insecure | Public signup forwards a role and the backend accepts organizer/staff roles |
| Camera QR scanning | Missing | Check-in supports paste/manual code only |
| Email infrastructure | Missing | No email transport or setup-link delivery implementation exists |
| Check-in audit trail | Partial | Check-in timestamp is stored on the booking, but no separate staff/action audit entity exists |
| Migration framework | Missing | Schema is created directly, with runtime `ALTER TABLE` compatibility checks |

## Security Findings

1. Public signup is capable of creating organizer or staff accounts because `role` is accepted by `src/services/authService.js` and `public/login.html`.
2. Staff role alone authorizes check-in; it is not restricted to assigned events.
3. The current staff UI loads public events rather than staff assignments.
4. Ticket tokens contain only the booking reference and issued-at time, with no personal data.
5. Login and ticket secrets are separated and startup checks require distinct 32-byte secrets.
6. The QR check-in update is conditional on `status = 'paid'` and is atomic in SQLite.
7. The API repository returns no raw database or stack-trace details to clients.
8. Event and tier management verifies ownership, and attendee booking reads/cancellations verify the authenticated user.
9. No payment credentials are persisted or exposed.
10. A separate check-in audit record should be added to preserve staff identity and event context.

## Principal Implementation Risks

1. Schema compatibility must preserve existing SQLite data and booking/payment records.
2. Privileged registration restriction can break demo flows that currently create staff or organizer accounts through signup; a migration to invite/admin provisioning is required.
3. Tier capacity edits must remain at or above sold quantity and must not alter historical booking prices or ticket references.
4. Unpublishing must hide public event access while preserving existing paid and pending bookings.
5. Assignment checks must use database queries and not rely on hidden UI controls.
6. Revoked assignments must immediately fail at check-in, requiring no cached authorization state.
7. Camera scanning introduces browser permission, secure-context and stream lifecycle concerns.
8. Email invitation delivery cannot be honestly marked complete without a configured provider or an explicitly limited demo implementation.

## Proposed Execution Sequence

1. Build 01: event and tier editing plus unpublishing.
2. Build 02: owner-scoped organizer booking management.
3. Build 03: staff invitations, assignments, privileged provisioning restrictions and assigned-event check-in.
4. Build 04: in-page camera QR scanning with manual entry preserved.
5. Build 05: end-to-end integration, regression and security verification.
6. Build 06: documentation, CI verification, branch/PR/release preparation.

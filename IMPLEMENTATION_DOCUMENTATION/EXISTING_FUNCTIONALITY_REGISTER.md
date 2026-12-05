# Existing Functionality Register

| ID | Feature | Source | Status | Notes |
|---|---|---|---|---|
| EF-01 | Event search, filter and sort | `src/domain/eventSearch.js`, `src/services/eventService.js`, `public/js/pages/home.js` | Implemented | Stable merge sort and validation |
| EF-02 | Event creation | `src/services/eventService.js`, `src/http/apiRoutes.js`, organizer UI | Implemented | Owner is stored as organizer |
| EF-03 | Ticket tier creation | `src/services/eventService.js`, organizer UI | Implemented | Positive capacity and whole-cent prices |
| EF-04 | Event publishing | `src/services/eventService.js`, `src/http/apiRoutes.js` | Implemented | Requires at least one tier |
| EF-05 | Organizer ownership checks | `src/services/eventService.js`, `src/http/guards.js` | Implemented | Owner checks on add-tier and publish |
| EF-06 | Signup and login | `src/services/authService.js`, `src/routes/auth.js` | Implemented | Scrypt password storage and HS256 tokens |
| EF-07 | Attendee booking | `src/services/bookingService.js` | Implemented | Quantity, ownership and inventory rules |
| EF-08 | Mock payment | `src/lib/mockPaymentGateway.js`, booking service | Implemented | Paid status and decline handling |
| EF-09 | Booking ownership privacy | `src/services/bookingService.js`, API routes | Implemented | Other attendees receive NOT_FOUND |
| EF-10 | Atomic oversell protection | `src/repositories/sqlite.js` | Implemented | Conditional single SQL update |
| EF-11 | Refund policy | `src/domain/refundPolicy.js`, booking service | Implemented | Exact tested boundaries |
| EF-12 | Once-only cancellation | `src/repositories/sqlite.js`, booking service | Implemented | Compare-and-set plus one inventory release |
| EF-13 | Unpaid hold expiry | `src/jobs/maintenance.js` | Implemented | 30-minute hold |
| EF-14 | FIFO waitlist | `src/services/waitlistService.js`, SQLite waitlist methods | Implemented | Active-entry uniqueness |
| EF-15 | Timed waitlist offers | `src/services/waitlistService.js` | Implemented | 60-minute configured offer period |
| EF-16 | Signed ticket QR code | `src/lib/ticketToken.js`, `public/js/pages/tickets.js` | Implemented | Only booking reference and iat |
| EF-17 | Staff check-in API | `src/services/checkinService.js`, `src/http/apiRoutes.js` | Implemented | Role and ticket status checks |
| EF-18 | Atomic duplicate prevention | `src/repositories/sqlite.js` | Implemented | Paid-to-checked-in conditional UPDATE |
| EF-19 | Manual/paste check-in | `public/checkin.html`, `public/js/pages/checkin.js` | Implemented | Uses the secure common API |
| EF-20 | Security headers | `src/http/securityHeaders.js`, `src/http/app.js` | Implemented | CSP, nosniff and referrer policy |
| EF-21 | Login/check-in rate limits | `src/lib/rateLimit.js`, API routes | Implemented | In-memory per-IP limits |
| EF-22 | Automated tests | `test/*.test.js` | Implemented | 56 passing baseline tests |
| EF-23 | CI workflow | `.github/workflows/ci.yml` | Implemented | Push and PR tests on Node 22 |
| EF-24 | SQLite persistence | `src/db/connection.js`, `src/repositories/sqlite.js` | Implemented | Data survives restart |

## Known Gaps

- Event and tier editing
- Event unpublishing
- Organizer booking management
- Staff provisioning/invitations
- Staff-event assignments
- Assignment-based check-in authorization
- Privileged public registration restrictions
- Camera QR scanning
- Email delivery integration
- Separate check-in audit trail

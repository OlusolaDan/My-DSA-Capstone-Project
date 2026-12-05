# Build 12 Requirements Traceability Matrix

| Requirement ID | Original Requirement | Implementation Location | API Evidence | Frontend Evidence | Database Evidence | Test Evidence | Status | Outstanding Dependency |
|---|---|---|---|---|---|---|---|---|
| R-01 | Organizer edits owned event | `src/services/eventService.js`, `src/http/apiRoutes.js` | `PUT /api/events/:id` | Organizer edit dialog | `events` | `test/build-01.test.js` | VERIFIED | None |
| R-02 | Organizer edits tier | `src/services/eventService.js`, `src/repositories/sqlite.js` | `PUT /api/events/:id/tiers/:tierId` | Tier edit dialog | `ticket_tiers` | `test/build-01.test.js` | VERIFIED | None |
| R-03 | Publish/unpublish event | `src/services/eventService.js` | Publish and unpublish routes | Organizer controls | `events.status` | `test/build-01.test.js` | VERIFIED | None |
| R-04 | Unpublish preserves records | Event unpublish implementation | Unpublish route | Confirmation dialog | No booking deletion | Preservation assertion | VERIFIED | None |
| R-05 | Organizer views owned bookings | `src/services/organizerBookingService.js`, SQLite query | `GET /api/organizer/bookings` | Organizer booking table | `bookings JOIN events` ownership filter | `test/build-02.test.js` | VERIFIED | None |
| R-06 | Organizer cannot view foreign bookings | Owner filter and role guard | Foreign eventId query | Table/API | SQL `e.organizer_id = ?` | Cross-organizer assertions | VERIFIED | None |
| R-07 | Authorized staff provisioning | `src/services/staffProvisioningService.js` | Staff invitation route | Invite form | `staff_invitations`, `users` | `test/build-03.test.js` | VERIFIED | Email provider |
| R-08 | Staff secure activation | Staff provisioning service | Staff setup routes | Staff setup page | Hashed setup token, expiry, usage | Setup reuse/expiry tests | PARTIALLY VERIFIED | Email delivery |
| R-09 | Staff assignment ownership/revoke | Staff provisioning service/repository | Assignment and revoke routes | Assignment controls | `staff_event_assignments` | `test/build-03.test.js` | VERIFIED | None |
| R-10 | Staff only sees assigned events | Staff provisioning/repository | `GET /api/staff/events` | Assigned-event check-in selector | Active assignment join | Assigned/unassigned tests | VERIFIED | None |
| R-11 | Check-in assignment enforcement | `src/services/checkinService.js` | `POST /api/checkin` | Staff check-in page | Assignment lookup and audit | Assignment/check-in tests | VERIFIED | None |
| R-12 | Public signup privileged-role prevention | `src/services/authService.js` | Signup ignores role | Attendee-only signup selector | User role defaults to attendee | Public signup tests | VERIFIED | None |
| R-13 | Camera QR scanning | `public/js/pages/checkin.js` | Shared check-in API | Scan and preview controls | No camera data persisted | Static camera tests | PARTIALLY VERIFIED | Physical device/browser test |
| R-14 | Manual/pasted QR entry | Check-in form and API module | Shared `checkInTicket` | Textarea and submit | Check-in audit/booking status | Manual-entry static regression | VERIFIED | None |
| R-15 | Controlled admin provisioning | `src/services/authService.js` | Bootstrap and organizer APIs | No complete admin UI | `admin` role and reset/audit gap | `test/account-recovery.test.js` | VERIFIED | Admin UI optional |
| R-16 | Password reset security | Auth service/routes/repository | Forgot/reset routes | Reset forms | Hashed reset token table | Recovery and reuse tests | PARTIALLY VERIFIED | Session invalidation and email delivery |
| R-17 | Email integration | Webhook delivery seam | Reset delivery route | No provider UI | No delivery status table | Enumeration tests only | BLOCKED | Credentials/provider contract |
| R-18 | Git Build 11 delivery | Local branch and changes | No PR | None | None | No branch CI | BLOCKED | Commit, push, PR, approval, merge |
| R-19 | Oversell prevention | SQLite conditional update | Booking route | Checkout | Sold/capacity constraints | Oversell test | VERIFIED | None |
| R-20 | Duplicate check-in prevention | SQLite conditional update | Check-in route | Camera/manual UI | Paid-to-checked-in update | Concurrent scan test | VERIFIED | None |
| R-21 | CI test execution | `.github/workflows/ci.yml` | Push/PR workflow | None | None | Workflow configuration | PARTIALLY VERIFIED | Build 11 remote run and PR |

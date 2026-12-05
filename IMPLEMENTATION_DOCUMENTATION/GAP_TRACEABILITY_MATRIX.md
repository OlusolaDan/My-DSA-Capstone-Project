# Gap Traceability Matrix

| Requirement | Existing Status | Required Modification | Affected Components | Verification |
|---|---|---|---|---|
| Organizer event editing | Missing | Add owner-authenticated update API and dashboard edit form | Event service, API routes, SQLite, organizer UI | Ownership and validation tests; UI/API integration |
| Event unpublishing | Missing | Add unpublish transition and dashboard confirmation | Event service, API routes, SQLite, organizer UI | Status transition, public visibility and booking-preservation tests |
| Ticket tier editing | Missing | Add tier update API/UI with sold-quantity constraints | Event/booking services, SQLite, organizer UI | Capacity, price, relationship and historical-price tests |
| Organizer booking visibility | Missing | Add paginated owner-scoped booking API and dashboard section | API routes, SQLite repository, organizer UI | Cross-organizer authorization, filters, pagination and regression tests |
| Staff account provisioning | Missing | Add controlled staff setup/invitation workflow | Auth service, users schema, organizer UI, email provider/gap | Account setup, expiry, reuse and enumeration tests |
| Staff-event assignments | Missing | Add assignment table, organizer assignment API and assignment UI | SQLite, API routes, services, organizer/staff UI | Assignment, revoke, duplicate and ownership tests |
| Staff event restrictions | Missing | Replace public-event staff source and enforce active assignments | Check-in API/service, staff UI | Assigned/unassigned/revoked event security tests |
| Privileged account provisioning | Insecure | Remove public organizer/staff role selection; force attendee public signup | Auth service, signup route, login UI | Direct API privilege escalation and signup tests |
| Check-in audit trail | Partial | Persist staff ID, event ID, booking reference and check-in action/result | SQLite schema/repository, check-in service | Audit creation and cross-role tests |
| Camera QR scanning | Missing | Add maintained browser scanner, permissions and resource cleanup | Check-in HTML/JS, camera browser APIs | Camera, detection, invalid/duplicate and cleanup tests |
| Manual/paste QR entry | Implemented | Preserve alongside camera workflow | Check-in HTML/JS/API | Manual-entry regression tests |
| Atomic duplicate check-in | Implemented | Preserve and add assignment/audit checks around it | Check-in service/repository | Existing and expanded concurrency tests |
| Existing booking/payment workflows | Implemented | Retain APIs, state transitions and UI behaviour | Booking, payment, waitlist and frontend modules | Full regression suite |
| Database migrations | Partial | Add safe controlled migrations and rollback documentation | SQLite connection/schema and migration tooling | Fresh-database and restart/preserved-data tests |
| CI | Implemented | Retain tests and add migration/build/lint checks where applicable | `.github/workflows/ci.yml`, package scripts | Push and pull-request workflow tests |
| Controlled organizer provisioning | Verified | Administrator bootstrap and organizer-provisioning APIs; public signup cannot select privileged roles | Users schema, auth/repository services, API routes and tests | Admin-only bootstrap/provisioning and public escalation tests |
| Password recovery | Partially Verified | Hashed reset tokens, expiry, single use, generic forgot response, reset API/UI and optional delivery webhook | Users schema, auth service/repository/routes/login UI and delivery configuration | Forgot/reset, expiry, reuse, enumeration and SQLite migration tests; external delivery provider not configured |

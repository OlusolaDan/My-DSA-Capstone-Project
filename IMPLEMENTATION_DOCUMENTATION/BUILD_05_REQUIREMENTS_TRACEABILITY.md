# Build 05 Requirements Traceability

| Requirement | Existing Status | Required Modification | Affected Components | Verification |
|---|---|---|---|---|
| Complete organizer workflow | Implemented across Builds 01-03 | Add integration evidence | Event, tier, booking and auth services | Build 05 workflow test |
| Complete attendee workflow | Implemented | Preserve through integration | Booking, payment and attendee API | Booking and payment assertions |
| Staff invitation and setup | Implemented in Build 03 | Include in full workflow | Staff provisioning service, auth API | Invitation, setup and login assertions |
| Staff event assignment | Implemented in Build 03 | Include assignment enforcement | Assignment repository and staff API | Assigned-event and foreign-assignment assertions |
| QR check-in | Implemented in Build 09 | Use real assigned staff workflow | Ticket token, check-in service and repository | Admitted and duplicate-scan assertions |
| Manual and pasted QR entry | Implemented in Build 04 | Preserve existing UI/API path | Check-in page and API | Existing Build 04 tests |
| Cross-role authorization | Implemented | Add explicit integration coverage | Guards, API routes, services | Cross-role Build 05 test |
| Organizer booking ownership | Implemented | No code change; verify in workflow | SQLite query and organizer API | Owned booking and foreign event assertions |
| Public privilege escalation protection | Implemented | Preserve and regression-test | Auth service and signup route | Public signup and attendee create assertions |
| Unpublish preserves history | Implemented | Verify after integrated workflow | Event service and booking repository | Public 404 and existing booking read |
| Overselling prevention | Implemented in Build 05 SQLite milestone | Retain in regression suite | Ticket tier update and booking service | 50-request oversell test |
| Duplicate check-in prevention | Implemented | Retain in integration suite | SQLite check-in update and audit | Duplicate check-in assertion |
| Database persistence | Implemented | Verify through SQLite test | SQLite connection and repository | Close/reopen persistence test |
| Full regression suite | Passing | Add Build 05 test file | All project tests | `npm test` |

## Exit Gate

**PASSED:** Build 05 integration, regression and security acceptance criteria are demonstrated by automated tests.

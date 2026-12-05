# Baseline Test Report

## Test Date

2026-12-04

## Command

```powershell
npm test
```

## Result

- Tests: 56
- Passed: 56
- Failed: 0
- Skipped/Cancelled: 0

## Baseline Coverage

The baseline suite covers:

- Event creation and publication rules
- Search, filtering and stable sorting
- Ticket booking quantity validation
- 50-request last-seat oversell protection
- HTTP router and `/health`
- Static path traversal
- REST API workflows
- Password hashing
- Token validation and expiry
- Attendee and organizer authorization
- Refund boundaries
- Controllable clock behavior
- Paid cancellation races
- Waitlist FIFO behavior and expiry
- Unpaid hold expiry
- Forged QR codes
- Cancelled/refunded check-in rejection
- Wrong check-in role
- Duplicate check-in
- Concurrent SQLite check-in
- Security headers
- Login and check-in rate limiting
- SQLite persistence

## Baseline Exit Gate

**PASSED.** The application has a clean Git worktree and a green baseline test suite. No source code was changed during Build 00.

## Git Baseline

- Branch: `build-9`
- Pushed: Yes
- Tracking remote: `origin/build-9`
- Working tree: clean
- Commit: `a7e4d9d Build 9 ticket QR and check-in`

## Audit Limitations

- Browser interaction was not used to run a full manual baseline in this audit session.
- No email infrastructure is available to test staff invitation delivery.
- Camera hardware and browser camera permission behavior are not yet implemented and cannot be baselined beyond absence in the current code.

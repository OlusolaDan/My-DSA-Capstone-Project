# Regression Test Report

## Command

`npm test`

## Result

- Total tests: 75
- Passed: 75
- Failed: 0
- Cancelled: 0

## Coverage

The suite includes all prior 70 tests plus:

- Admin bootstrap and wrong-token rejection
- Admin-only organizer provisioning
- Public signup role escalation prevention
- Password reset issue, expiry and reuse
- Password recovery API enumeration behavior
- SQLite reset persistence
- Existing-role SQLite migration and admin insertion

No existing test was removed or weakened.

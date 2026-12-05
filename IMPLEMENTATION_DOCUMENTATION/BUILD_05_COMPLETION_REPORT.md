# Build 05 Completion Report

## Objective

Move the capstone booking data to SQLite and prove that concurrent requests cannot oversell the final ticket.

## Requirements Addressed

- `node:sqlite` schema with primary, foreign, unique and check constraints
- SQLite repository with the same service-facing methods as the memory repository
- Parameterized SQL queries
- Persistent event, tier and booking data across database connections
- Atomic last-seat reservation
- 50-request oversell regression test
- Reproducible oversell demo and package script

## Implementation Approach

The ticket inventory is reserved with one conditional database update:

`UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`

The repository returns `SOLD_OUT` when the update changes no rows. This makes the availability check and inventory write one atomic SQLite operation. A JavaScript lock or a separate read-then-write sequence would not be sufficient because lock variables are process-local and non-atomic read/write sequences leave a race.

## Files Inspected

- `src/db/schema.sql`
- `src/db/connection.js`
- `src/repositories/sqlite.js`
- `src/services/bookingService.js`
- `scripts/seed.js`
- `scripts/oversell-demo.js`
- `test/oversell.test.js`
- `test/sqlite-repository.test.js`
- `package.json`
- `docs/build-5.md`

## Files Verified

- `src/db/schema.sql`
- `src/db/connection.js`
- `src/repositories/sqlite.js`
- `scripts/seed.js`
- `scripts/oversell-demo.js`
- `test/oversell.test.js`
- `test/sqlite-repository.test.js`
- `package.json`

## Database and Persistence

The default database is `data/ticketing.sqlite`. `DATABASE_PATH` can select another database file. The schema initializes foreign keys and required tables. The ticket tier check constraint keeps `sold` between zero and `capacity`, and the repository test closes and reopens a file-backed database before confirming event, tier and booking state persist.

## Tests Executed

- `npm run oversell`
- `node --test test/oversell.test.js test/sqlite-repository.test.js`
- Node runtime check with `node --version`

## Test Results

- Oversell demo: 1 successful concurrent booking, 49 `SOLD_OUT` results, 2/2 seats sold
- Oversell test: 1 passed, 0 failed
- SQLite persistence and constraint test: 1 passed, 0 failed
- Node runtime: v24.21.0

## Concurrency Verification

The demo and focused test both use 50 concurrent requests against a tier with exactly one seat remaining. Only one request succeeds, every other request receives `SOLD_OUT`, and final sold quantity never exceeds capacity.

## Exit Gate

**PASSED for SQLite persistence, parameterized repository operations, capacity constraints and atomic oversell prevention.**

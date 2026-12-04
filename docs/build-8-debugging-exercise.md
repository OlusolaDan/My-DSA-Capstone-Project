# Build 8 debugging exercise

The instructor-provided exercise file was not present, so this write-up records
two real failures found while testing the Build 8 implementation.

## Refund boundary inputs

- **Symptom:** A refund test using epoch-millisecond timestamps failed with
  `VALIDATION`, even though the same instant worked as a `Date`.
- **Reproduction:** Call `calculateRefund` with numeric `startsAt` and `now`
  values around the exact seven-day and two-day boundaries.
- **Cause:** `Date.parse` coerces numbers to strings instead of treating them as
  epoch milliseconds.
- **Fix:** Accept finite numeric timestamps directly, while continuing to
  validate `Date` and ISO string inputs.
- **Regression check:** The four refund boundary cases and the started-event
  error are covered in `test/build-8.test.js`.

## Concurrent paid cancellation

- **Symptom:** Two concurrent cancellation requests released inventory once,
  but the mock gateway was not called for the refund.
- **Reproduction:** Pay a booking, then run two cancellation requests together
  and assert that exactly one refund occurs and the tier inventory is released
  once.
- **Cause:** The in-memory repository returns the same mutable booking object.
  The compare-and-set changed its status before the successful request checked
  whether it had been paid.
- **Fix:** Capture the original status before awaiting repository operations;
  the repository performs the status compare-and-set and inventory release
  atomically.
- **Regression check:** The Build 8 service test asserts one successful
  cancellation, one rejected duplicate, one refund, and one seat release.

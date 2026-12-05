# BUILD 12 Change Plan

## Implementation Sequence

1. Add additive SQLite migration fields and tables.
2. Add authentication version enforcement to bearer-token verification.
3. Add a persistent authentication/security audit repository.
4. Add an email provider abstraction and delivery log.
5. Add an organizer invitation table and secure accept/revoke/resend workflow.
6. Rewire staff and password-reset messages through the email service.
7. Add tests for revocation, audit, email, organizer invitations and migrations.
8. Run focused and full regression suites.
9. Commit reviewed Build 11 changes locally.
10. Prepare push/PR evidence and stop at external provider/device/approval dependencies.

## Preservation

- No working module is replaced.
- Existing public signup, bearer-token and API contracts remain compatible.
- Existing `attendee`, `organizer`, `staff` and `admin` records remain intact.
- Existing direct organizer provisioning is retained only as a migration-compatible route and will be blocked for new account creation once a valid admin invitation workflow is in place.

## Rollback

- All schema changes use `CREATE TABLE IF NOT EXISTS` and additive `ALTER TABLE` checks.
- Migration can be reversed by restoring the prior database file/backup.
- Application changes remain isolated to auth, repository, routes and new services.

# BUILD 12 Organizer Invitation Report

New organizer accounts use:

1. Admin-only invitation creation
2. A 32-byte cryptographic setup token
3. SHA-256 token-hash storage
4. 24-hour expiry
5. Single-use acceptance
6. Revocation and resend/token rotation
7. Recipient password selection
8. Trusted organizer-role assignment

Direct `POST /api/admin/organizers` is disabled.

Existing organizer records remain unchanged and are preserved by additive migration.

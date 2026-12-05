# BUILD 12 Authentication Security Report

## Session Revocation

Users have an additive `auth_version` field. Login tokens include the current version. Password reset increments it atomically with the password hash and reset-token consumption.

The authentication guard rejects:

- Missing or mismatched auth versions for upgraded accounts
- Expired or tampered tokens
- Accounts that no longer exist

An unrelated user's token remains valid.

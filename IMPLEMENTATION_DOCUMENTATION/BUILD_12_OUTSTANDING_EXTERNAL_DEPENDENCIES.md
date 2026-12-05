# Build 12 Outstanding External Dependencies

| ID | Dependency | Status | Required Action |
|---|---|---|---|
| EXT-01 | Transactional email provider | BLOCKED | Configure endpoints and secrets; verify deliver/failure/retry behavior |
| EXT-02 | Password-reset email delivery | BLOCKED | Configure reset delivery endpoint and test delivered single-use links |
| EXT-03 | Staff invitation email delivery | BLOCKED | Configure staff invitation delivery endpoint |
| EXT-04 | Organizer invitation delivery | BLOCKED | Implement and configure secure organizer invitation acceptance |
| EXT-05 | Physical camera verification | BLOCKED | Test supported browsers and devices with real QR codes |
| EXT-06 | Build 11 PR/CI/approval | BLOCKED | Commit, push, open PR, pass CI and obtain approval |
| EXT-07 | Session invalidation after password reset | NOT STARTED | Implement token version or password-change timestamp |
| EXT-08 | Authentication audit trail | NOT STARTED | Persist admin, organizer, reset and login security events |

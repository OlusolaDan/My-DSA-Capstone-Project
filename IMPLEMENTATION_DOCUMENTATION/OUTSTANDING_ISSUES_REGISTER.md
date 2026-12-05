# Outstanding Issues Register

| ID | Issue | Status | Evidence | Required Resolution |
|---|---|---|---|---|
| OI-01 | Email/password-reset delivery provider not configured | BLOCKED | No mail transport credentials or provider endpoint were present | Configure `PASSWORD_RESET_DELIVERY_URL` with an authorized provider and verify delivered links |
| OI-02 | Staff invitation email delivery provider not configured | BLOCKED | Staff setup uses manual setup-link delivery | Configure and verify an email or invitation delivery provider |
| OI-03 | Physical camera hardware not verified | PARTIALLY VERIFIED | Browser APIs and static tests pass | Test on HTTPS or localhost with target mobile/desktop devices |
| OI-04 | Final corrective PR not yet created | BLOCKED | Remote access was available for read verification, but no merge approval was requested | Create PR `build-11-corrective-closure` and merge through repository approval |
| OI-05 | Local `main` was stale during audit | RESOLVED | `origin/main` refreshed to include Build 8/9 merges | Update local `main` from `origin/main` only after preserving corrective branch work |

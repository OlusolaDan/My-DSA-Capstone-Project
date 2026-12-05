# BUILD 12 Initial Audit

## Repository State

- Current branch: `build-11-corrective-closure`
- Branch head: `a7e4d9d` (Build 9 commit)
- Working tree: existing Build 10/11 gap-closure modifications are uncommitted
- Build 8/9 remote PRs are already merged
- No Build 11 PR or remote branch exists
- Live server: tested on port 3000 before implementation

## Existing Authentication

- Password login uses scrypt
- Bearer tokens are self-contained HS256 tokens
- Tokens expire after one hour
- `requireUser()` verifies signature and expiry
- Password reset updates the password hash but has no token-version revocation
- Login, signup and reset routes use the existing rate limiter

## Existing Email Architecture

- No SMTP client or transactional provider adapter exists
- No email template service or delivery log exists
- Staff invitations return an in-app setup link
- Password reset can call an optional generic webhook
- `PASSWORD_RESET_DELIVERY_URL` is not a real provider integration

## Existing Audit and Invitation Architecture

- Staff invitations, event audit and check-in audit tables exist
- No dedicated authentication/security audit table exists
- No organizer invitation table exists
- Direct administrator organizer provisioning currently exists

## Existing Camera Architecture

- Browser `getUserMedia`, `BarcodeDetector`, and `<video>` preview exist
- Manual/paste entry remains in `checkin.html`
- Successful detection calls the shared `checkInTicket` API
- Tracks stop on explicit stop, `pagehide`, and `beforeunload`

## Change Protection

The dirty work addresses event management, organizer booking management, staff provisioning, staff assignments and camera scanning. It is preserved and will be included only after it is reviewed and tested.

No reset, clean, force-push or discard operation was performed.

# Build 12 Email Integration Report

## Existing Email Architecture

No SMTP, transactional email SDK or email provider integration exists.

The staff workflow exposes an in-app setup link for manual delivery. Password recovery sends reset token data to `PASSWORD_RESET_DELIVERY_URL` when configured, but no provider or delivery credential is installed.

## Required Environment Variables

- `STAFF_INVITATION_DELIVERY_URL`
- `ORGANIZER_INVITATION_DELIVERY_URL`
- `PASSWORD_RESET_DELIVERY_URL`
- `EMAIL_DELIVERY_API_KEY`
- `EMAIL_FROM_ADDRESS`
- `EMAIL_FROM_NAME`

Provider secrets must be environment-provided and never committed.

## Integration Requirements

- Delivery should not expose reset or setup tokens in HTTP responses or application logs.
- Delivery endpoints should fail safely and return generic account responses.
- Retry transient failures with bounded exponential backoff.
- Do not retry permanent validation/authentication failures.
- Store delivery status and provider message ID without secret values.
- Use short-lived, hashed, single-use invitation/reset tokens.
- Support staff, organizer and password-reset templates.
- Configure TLS and provider allowlisting.
- Add provider success/failure tests with fake HTTP delivery endpoints.

## Status

**BLOCKED** until provider credentials and endpoint contracts are available.

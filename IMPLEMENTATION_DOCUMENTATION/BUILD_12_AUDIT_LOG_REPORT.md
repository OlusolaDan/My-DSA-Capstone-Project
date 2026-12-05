# BUILD 12 Audit Log Report

The `authentication_audit_logs` table records authentication, provisioning and security events with:

- User ID
- Event type
- Outcome
- IP address
- User agent
- Request ID
- Safe metadata
- Timestamp

Raw tokens, passwords, API keys and authentication headers are not stored.

Admin-only `GET /api/admin/auth-audit` supports event, user and date filtering.

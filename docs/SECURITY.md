# Security and privacy

## Implemented safeguards

- Passwords are bcrypt-hashed; registration always assigns the citizen role.
- Development sessions use the in-memory session store, use HTTP-only same-site cookies, rotate at authentication, and use secure cookies in production. Production must configure a persistent, replicated session store.
- Mutating requests require a session-bound CSRF token. Authentication and public report endpoints are rate-limited.
- Database operations use prepared statements and foreign-key constraints.
- Evidence is stored outside the static web root, limited by count and size, checked by file signature, assigned an opaque storage name, and SHA-256 hashed.
- Evidence downloads require report-owner or staff authorization. Download and status-change actions are audited.
- Public pages do not expose reporter identity, evidence, or exact coordinates. The authenticated map API rounds coordinates and returns only verified/partially verified records.
- Templates use escaped EJS output. Security headers are enabled by Helmet.

## Before production

This foundation is not yet a production security certification. Before collecting real sensitive reports:

1. Perform an independent security and privacy review, including tenant/organization isolation and authorization tests.
2. Deploy behind HTTPS with a strong random `SESSION_SECRET`, explicit trusted hosts, secure proxy configuration, and a persistent protected database/session store.
3. Use private managed evidence storage, malware scanning, encryption at rest, access monitoring, retention controls, and tested backup/restore procedures.
4. Define lawful purpose, consent, data retention/deletion, breach response, reviewer training, and access policies with Kenyan legal and civil-society stakeholders.
5. Add operational monitoring, alerting, 2FA for staff, password recovery, account lockout policy, and a reviewed incident-response plan.
6. Never use development demo records as real incidents, publish unverified allegations, or treat a platform status as a legal finding.

Do not put secrets in frontend assets, audit details, application logs, or source control. The application is not an emergency dispatch service.

# Security and privacy

## Implemented safeguards

- Passwords are bcrypt-hashed; registration always assigns the citizen role.
- Development sessions use Express's in-memory store; production sessions are persisted in SQLite on the durable volume. Cookies are HTTP-only and same-site, rotate at authentication, and are secure in production. The SQLite store is single-instance only.
- Mutating requests require a session-bound CSRF token. Authentication and public report endpoints are rate-limited.
- Database operations use prepared statements and foreign-key constraints.
- Evidence is stored outside the static web root, limited by count and size, checked by file signature, assigned an opaque storage name, and SHA-256 hashed.
- Evidence downloads require report-owner or staff authorization. Download and status-change actions are audited.
- Report access, dashboards, reviewer queues, evidence downloads, map results, audit views, and privacy request queues are organization-scoped. Superadmins have cross-organization access.
- The incident map is available to authorized reviewers only. It uses rounded coordinates, limits county summaries to groups of at least three reviewed reports, and excludes unreviewed reports.
- Production uses a SQLite-backed session store and refuses to start unless the database and uploads are configured inside a mounted `DURABLE_DATA_DIR`. This storage mode supports one application instance only.
- Production evidence uploads require a configured ClamAV scan. Uploads are scanned before being moved into private storage.
- Signed-in users can submit access, correction, or deletion requests. Admins record a response; these requests are not automatic deletion operations.
- Templates use escaped EJS output. Security headers are enabled by Helmet.

## Before production

This foundation is not yet a production security certification. Before collecting real sensitive reports:

1. Perform an independent security and privacy review, including tenant/organization isolation and authorization tests.
2. Set a strong random `SESSION_SECRET`, a mounted persistent `DURABLE_DATA_DIR`, trusted `ALLOWED_HOSTS`, `TRUST_PROXY=1` when behind a trusted proxy, and `EVIDENCE_SCANNER=clamscan` with ClamAV installed. Keep the app to one instance while using SQLite.
3. Encrypt the persistent volume and backups at rest using the hosting provider’s controls, restrict access, copy backups off-host, and rehearse recovery. The current app does not yet provide managed PostgreSQL or object-storage adapters.
4. Agree a lawful purpose, privacy notice, retention/deletion schedule, breach response, reviewer training, and data-sharing policy with Kenyan privacy and civil-society stakeholders before accepting real reports. The app records data-subject requests but does not itself decide legal outcomes.
5. Add operational monitoring and alerting, staff 2FA, account recovery/lockout controls, and a reviewed incident-response plan. Review the organization bootstrap and reviewer provisioning process regularly.
6. Never use development demo records as real incidents, publish unverified allegations, or treat a platform status as a legal finding. Do not present report density as an incident rate or safety score.

Do not put secrets in frontend assets, audit details, application logs, or source control. The application is not an emergency dispatch service.

# CivicWatch Kenya

**Document. Verify. Report.**

CivicWatch is a neutral incident documentation foundation. It separates individual reports from verified findings, keeps report evidence private, and requires a human reviewer to record verification outcomes. It does not assign responsibility to communities or automatically decide whether a report is true.

## Project layout

```text
frontend/       Public pages, EJS templates, browser JavaScript, styles, and images
backend/        Express app, server entry point, database, translations, and admin scripts
security/       Shared CSRF, session, authorization, upload, and audit helpers
test/           Automated application tests
docs/
  technical/    API, security, and photo credit references
  business/     Business proposals and budgets
  project/      Platform and presentation documents
```

Requests start in `backend/app.js`. It renders pages from `frontend/views/`, serves assets from `frontend/public/`, uses shared controls from `security/security.js`, and stores application data through `backend/db.js`.

Start with this README for setup, then use [docs/README.md](./docs/README.md) to find the technical, business, and project documents.

## Current working foundation

- Express application with server-rendered, mobile-friendly accessible pages.
- SQLite relational schema with indexes, database-enforced impact and coordinate constraints, and seeded incident categories.
- Citizen registration, password hashing, persistent sessions, CSRF protection, and role-based reviewer/admin gates.
- Anonymous report submission, unique report references, report status tracking for signed-in reporters, and a basic verification queue.
- Private evidence upload with file-signature validation, size/type limits, SHA-256 integrity hashes, and authorization-checked downloads.
- Human verification history, separate incident identifiers for verified/partially verified reports, and audit records for key actions.
- Authenticated JSON API, database-backed dashboard statistics, and approximate-coordinate markers for verified reports.
- Focused automated tests for auth, CSRF, reporting, authorization, validation, verification, and evidence.

This is a development foundation, not a claim that every feature in the master specification is complete. Production media storage/antivirus scanning, public approved-data publishing, complete GIS/analytics and PDF/DOCX/XLSX situation reports, broader notification workflows, AI assistance, backup automation, 2FA, and operational security review still require implementation before a real election deployment. Do not use this build as an emergency dispatch system.

## Requirements

- Node.js 20 or later
- npm

## Run locally

```powershell
npm install
Copy-Item .env.example .env
npm test
npm start
```

Open `http://localhost:3000`. Data and private uploads are stored under `data/` by default and are excluded from version control.

## Create the first administrator

Set `ADMIN_NAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` (at least 12 characters) in the local environment, then run:

```powershell
npm run create-admin
```

Registration always creates a `citizen` account; it does not accept a client-selected role. The bootstrap command is the only initial super-admin creation path. Keep the `.env` file private.

Superadmins and staff sign in at `/admin/login`. For each report, the protected review page provides evidence access, a required reviewer observation, a required decision rationale, and a history of prior outcomes. Reviewer observations, reporter messages, and decisions are retained separately in the verification history.

## Organizations and reviewer accounts

Create an organization and its first organization admin with `ORG_NAME`, `ORG_ADMIN_NAME`, `ORG_ADMIN_EMAIL`, and `ORG_ADMIN_PASSWORD` in the private root `.env`, then run `npm run create-org-admin`. To route new anonymous/public reports into that organization, set the printed organization ID as `PUBLIC_REPORT_ORGANIZATION_ID`. Without that setting, anonymous reports are visible only to a superadmin.

Organization admins can manage staff at `/admin/staff`: invite field officers and analysts, and deactivate or reactivate accounts. Field officers review reports and record observations; analysts have read-only report access; organization admins manage their team and can review. Superadmins can also invite organization admins and manage staff across organizations. Invitations are one-time links that expire after 48 hours; email them automatically by configuring `RESEND_API_KEY` and `EMAIL_FROM`, or share the generated link privately. Deactivated accounts lose access on their next request.

Organization staff can access only reports in their organization; superadmins retain cross-organization access. Admins can assign reports to active reviewers in the same organization. High/critical-severity and violence-category reports require a different reviewer to mark them `under_verification` before a final outcome can be recorded. Reviewers can add a separate message for the reporter; internal observations and decision notes stay private.

Reporters with accounts can open their own report reference from **My reports** to see the status timeline and any message addressed to them. Anonymous reports remain unlinked and cannot use this follow-up page. In account **Preferences**, a reporter can opt into status email; email contains only the report reference and new status. Resend delivery requires a verified sender and `RESEND_API_KEY` / `EMAIL_FROM`. It uses Resend's `POST /emails` API; see the [official API example](https://resend.com/features/email-api).

English and Kiswahili can be selected in the footer or account preferences. **Use less data** hides community photos and skips map scripts and tiles while keeping report forms and text pages available. Staff invitations use `APP_URL` when set; otherwise the app uses the current host.

## Database and API

SQLite schema is initialized and migrated by `backend/db.js` at startup. Production startup requires `DURABLE_DATA_DIR` to point to a mounted persistent volume; the database, uploads, and SQLite-backed session store must remain on that volume. Install ClamAV and set `EVIDENCE_SCANNER=clamscan` before accepting production uploads. This is a single-instance SQLite deployment; do not run multiple app instances against a shared SQLite file. A managed PostgreSQL and private object-storage adapter are not implemented yet.

Create a checked SQLite backup with `npm run backup-db` and set `BACKUP_DIR` to a separate, protected destination. Copy backups off the application host and rehearse restore. After approving a retention period, set `REPORT_RETENTION_DAYS` and run `npm run retention-review` to list eligible record counts; it never deletes data. Privacy access/correction/deletion requests can be filed at `/privacy/request`; org admins handle requests from their organization and superadmins can review all requests. The app records requests and responses but does not automatically delete reports; set an approved retention schedule before enabling real reporting.

API endpoints and session/CSRF behavior are documented in [docs/technical/API.md](./docs/technical/API.md). Security assumptions and the pre-deployment checklist are in [docs/technical/SECURITY.md](./docs/technical/SECURITY.md).

## Verify

```powershell
npm test
```

Test reports and names are fictional. Avoid importing personal or sensitive real-world incident data into development environments.

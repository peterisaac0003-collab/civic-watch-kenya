# CivicWatch Kenya

**Document. Verify. Report.**

CivicWatch is a neutral incident documentation foundation. It separates individual reports from verified findings, keeps report evidence private, and requires a human reviewer to record verification outcomes. It does not assign responsibility to communities or automatically decide whether a report is true.

## Current working foundation

- Express application with server-rendered, mobile-friendly accessible pages.
- SQLite relational schema with indexes, database-enforced impact and coordinate constraints, and seeded incident categories.
- Citizen registration, password hashing, persistent sessions, CSRF protection, and role-based reviewer/admin gates.
- Anonymous report submission, unique report references, report status tracking for signed-in reporters, and a basic verification queue.
- Private evidence upload with file-signature validation, size/type limits, SHA-256 integrity hashes, and authorization-checked downloads.
- Human verification history, separate incident identifiers for verified/partially verified reports, and audit records for key actions.
- Authenticated JSON API, database-backed dashboard statistics, and approximate-coordinate markers for verified reports.
- Focused automated tests for auth, CSRF, reporting, authorization, validation, verification, and evidence.

This is the initial deployable development foundation, not a claim that every feature in the master specification is complete. Tenant isolation, production media storage/antivirus scanning, public approved-data publishing, complete GIS/analytics and PDF/DOCX/XLSX situation reports, notifications, AI assistance, backup automation, 2FA, and operational security review still require implementation before a real election deployment. Do not use this build as an emergency dispatch system.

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

## Database and API

SQLite schema is initialized by `src/db.js` at application startup. For production, configure a durable, backed-up database path on a private persistent volume; move to a managed PostgreSQL deployment before multi-instance operation.

API endpoints and session/CSRF behavior are documented in [docs/API.md](./docs/API.md). Security assumptions and the pre-deployment checklist are in [docs/SECURITY.md](./docs/SECURITY.md).

## Verify

```powershell
npm test
```

Test reports and names are fictional. Avoid importing personal or sensitive real-world incident data into development environments.

# API

All API routes use same-origin session cookies. Mutating requests require a CSRF token in the `x-csrf-token` header. Fetch one from `GET /api/v1/csrf`; after registration or login, fetch a fresh token because the session is rotated.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/csrf` | Public | Get the session CSRF token |
| GET | `/api/v1/categories` | Public | List active categories |
| POST | `/api/v1/auth/register` | Public | Create a citizen account |
| POST | `/api/v1/auth/login` | Public | Authenticate |
| POST | `/api/v1/auth/logout` | Authenticated | End the session |
| GET | `/api/v1/me` | Authenticated | Current user |
| POST | `/api/v1/reports` | Public | Submit a report; multipart uploads may include up to five evidence files |
| GET | `/api/v1/reports` | Authenticated | List the caller's reports, or all reports for staff roles |
| GET | `/api/v1/reports/{reportId}` | Owner or staff | Read report detail and evidence metadata |
| POST | `/api/v1/reports/{reportId}/verify` | Field officer / admin | Record a human review outcome and notes |
| GET | `/api/v1/dashboard/statistics` | Authenticated | Return database-derived report statistics |
| GET | `/api/v1/dashboard/map` | Field officer / organization admin / superadmin | Return organization-scoped reviewed records with rounded coordinates and county counts thresholded at three reports |
| GET | `/api/v1/audit-logs` | Organization admin | Read the latest audit events |

`POST /api/v1/reports` accepts JSON or `multipart/form-data`. Required fields: `categoryId`, `description` (20–10,000 characters), `incidentDate` (not in the future), `timeCertainty`, `county`, and `severity`. GPS coordinates must be supplied together. Impact counts are optional, non-negative integers.

Verification accepts one of `under_verification`, `verified`, `partially_verified`, `unverified`, `rejected`, or `duplicate`, a decision `notes` value of at least 10 characters, and an optional `observation` value of at least 10 characters. The authenticated web review form requires both an observation and decision rationale. Both are saved in the review history; omitting `observation` in existing API clients records the notes as the observation for backward compatibility. High/critical-severity or violence-category reports require an independent reviewer to record `under_verification` before any final outcome. `verified` and `partially_verified` create a distinct incident ID. AI or automated processing does not set verification status.

Superadmins and authorized staff sign in through `/admin/login` and open the protected `/review` queue from their dashboard. Reporters sign in through `/login`. Public registration cannot grant staff privileges; create the initial superadmin with the `npm run create-admin` bootstrap command. Report and evidence access is restricted to the owner, a superadmin, or staff belonging to the report’s organization; reviewer assignment is enforced on the review UI and verification action.

Errors use JSON with an `error` field. Authentication failures return `401`; role failures return `403`; invalid data returns `400`.

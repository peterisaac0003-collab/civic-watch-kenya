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
| GET | `/api/v1/dashboard/map` | Authenticated | Return verified/partially verified records with rounded coordinates |
| GET | `/api/v1/audit-logs` | Organization admin | Read the latest audit events |

`POST /api/v1/reports` accepts JSON or `multipart/form-data`. Required fields: `categoryId`, `description` (20–10,000 characters), `incidentDate` (not in the future), `timeCertainty`, `county`, and `severity`. GPS coordinates must be supplied together. Impact counts are optional, non-negative integers.

Verification accepts one of `under_verification`, `verified`, `partially_verified`, `unverified`, `rejected`, or `duplicate` plus a required note of at least 10 characters. `verified` and `partially_verified` create a distinct incident ID. AI or automated processing does not set verification status.

Errors use JSON with an `error` field. Authentication failures return `401`; role failures return `403`; invalid data returns `400`.

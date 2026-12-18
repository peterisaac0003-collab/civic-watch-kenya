# CivicWatch Kenya

## Startup Business Proposal and Budget

**A neutral, human-reviewed incident documentation service**  
**Prepared:** 2 December 2026  
**Proposed pilot:** Nairobi County  
**Initial startup funding request:** **KSh 256,789 exactly**

> **Planning draft:** This is a startup tranche for the current web-platform foundation and a limited Nairobi pilot. It is not the complete cost of the full application or the full first-year program. The separate full-year proposal uses KSh 9,000,000 as its working target; this KSh 256,789 is intended to be the first tranche within that amount, not an additional budget. Costs are planning allowances, not supplier quotations or legal advice.

## 1. Executive summary

CivicWatch Kenya is a web-based service for recording community incident observations, keeping supporting evidence private, and giving authorized staff a traceable way to review reports. A submission remains an allegation or observation until an authorized human reviewer records an outcome. CivicWatch is not an emergency dispatch service, a law-enforcement system, or an automated fact-finding tool.

This proposal requests **KSh 256,789** to prepare the existing web application for a controlled Nairobi pilot, put it online, cover essential infrastructure for the first 12 months, and support a 90-day operating pilot. The initial outreach areas proposed in the existing platform materials are **Kibra, Kawangware, and Kangemi**. The pilot would test safe reporting, reviewer capacity, data protection operations, and community understanding before any expansion.

The budget covers the currently built web system at single-instance pilot scale. It does not fund every item in the longer-term product vision: a companion mobile app, national-scale infrastructure, a formal penetration test or certification, public incident-data publishing, SMS, AI features, or advanced reporting exports require separate scoping and funding. The system must not accept real sensitive reports until the privacy, security, storage, and operational launch conditions in this proposal are met.

## 2. The service and the need it addresses

People may have difficulty submitting a structured account of an incident, keeping a record of what was reported, and seeing whether anyone has reviewed it. Organizations also need a consistent way to separate a person's direct observation from hearsay, protect evidence, assign a reviewer, and document why a status changed.

CivicWatch is designed to provide that workflow:

1. A community member submits an observation, with an option to submit anonymously.
2. The form captures the reported event, location and time, optional impact estimates, and optional supporting files.
3. An authorized reviewer examines the material and records an observation and rationale.
4. A signed-in reporter can follow their own report's status and receive an optional status email.
5. Authorized staff can see activity within their organization, subject to their role.

The expected value is a more consistent, accountable record of reports and review activity. The pilot should measure whether the process is useful; this proposal makes no claim that the platform will prevent incidents, establish legal findings, or improve safety outcomes by itself.

## 3. Current product foundation

The repository describes a working web application with these features:

- Mobile-friendly web pages in English and Kiswahili, with a data-saving preference.
- Citizen registration, anonymous report submission, report references, and a private status timeline for signed-in reporters.
- Structured incident forms with category, description, date and location, reported urgency, optional impact counts, and optional evidence uploads.
- A protected staff review queue. Reviewers record a human observation, decision rationale, and optional reporter message.
- Organization-scoped staff roles, staff invitations, reviewer assignment, and a second-review rule for high/critical-severity or violence-category reports.
- Private evidence access, file validation, file hashes, audit events, privacy-request workflows, dashboard statistics, and a reviewer-only map with approximate locations.
- A same-origin JSON API, password hashing, role checks, CSRF protection, rate limits, and secure production configuration checks.

The present production design uses SQLite and a single application instance. The deployment must use a durable volume for the database, sessions, and uploads; production uploads require ClamAV. The codebase does not yet include managed PostgreSQL or private cloud object-storage adapters. Backups must be copied to a separate protected destination and recovery rehearsed. Privacy requests are recorded for staff action; the application does not automatically delete reports. Optional transactional email requires a verified sender and provider credentials.

## 4. Pilot proposal

### Purpose

Put the existing CivicWatch web platform online in a controlled way, then assess whether local residents and trained reviewers can use it safely and consistently.

### Pilot coverage and users

- **Proposed service area:** Kibra, Kawangware, and Kangemi, subject to named local partners and sufficient review capacity.
- **Community reporters:** submit observations anonymously or through an account.
- **Field officers/reviewers:** inspect reports and evidence, document observations, and record review outcomes.
- **Analysts:** read organization-scoped reports and review patterns.
- **Organization administrators:** manage team access and reviewer assignments.
- **CivicWatch superadministrator:** provide limited cross-organization administration.

### Pilot outputs

- A production URL, configured domain, and secure transport.
- A single-instance, persistent deployment with production configuration, scanned uploads, access controls, and tested backup recovery.
- A published privacy notice, contact route, retention schedule, staff procedures, and incident-response steps approved by the responsible operating organization.
- Trained reviewers and a small number of local orientation sessions in the proposed pilot communities.
- A 90-day pilot report covering usage, review timeliness, user feedback, security/privacy events, support load, and recommended next steps.

### Proposed success measures

Set baselines with local partners before launch, then track:

- At least 80% of in-scope reports assigned to an active reviewer within two working days.
- 100% of verification decisions include the required reviewer observation and rationale.
- 100% of high/critical-severity or violence-category reports that proceed to a final outcome satisfy the independent-review rule.
- One successful backup restore rehearsal before public reporting begins, then a quarterly recovery check.
- Monthly uptime and incident logs reviewed by the named operations lead; a 99% monthly availability target may be used for the pilot, with planned maintenance reported separately. This is a target, not a service-level guarantee.
- Community and reviewer feedback collected in each pilot area and summarized without publishing personal or unverified report details.

Report totals must not be presented as confirmed incident rates or neighborhood safety rankings. During this pilot, report records and evidence remain restricted; there is no public case-level data feed.

## 5. Delivery plan

| Stage | Timing | Main work and exit condition |
|---|---|---|
| 1. Governance and readiness | Weeks 1–2 | Name the operating organization and data controller; confirm data purposes, eligible ODPC registration category, retention, reporting boundaries, support contact, and pilot partners. Complete privacy/DPIA screening. Do not accept real sensitive reports yet. |
| 2. Production deployment | Weeks 2–3 | Procure hosting and domain; configure durable storage, production secrets, approved hostnames, TLS, ClamAV, email sender, access logging, monitoring, and off-host encrypted backups. |
| 3. Review and onboarding | Weeks 3–5 | Conduct the scoped security/privacy readiness review, fix launch-blocking findings, rehearse backup recovery, publish approved operating materials, train reviewers, and test the launch workflow with fictional records. |
| 4. Controlled launch and pilot | Weeks 6–19 (about 90 days) | Open reporting only in the agreed pilot scope; check the review queue and service weekly; respond to support requests and incidents; gather feedback; produce a 90-day evaluation. |

The timing is an estimate. Any unresolved high-risk security or privacy issue, missing legal basis, or inadequate reviewer coverage delays public reporting until it is addressed.

## 6. Operating and sustainability model

The proposed operating model is a neutral, public-benefit service governed by a Kenyan civil-society organization or a clearly documented consortium. The responsible entity must be named before data collection and must decide who controls the data, who processes it, and which partners may access it.

Suggested sustainability sources are time-limited grants, institutional partnerships, and cost-recovery agreements for hosting, configuration, or staff training. Community members should not pay to submit a report. CivicWatch should not sell report data, provide unverified records for targeting, or present its verification labels as court or government findings. Partner agreements should preserve editorial independence, define access and retention, and prohibit secondary use without a lawful basis and notice.

This proposal assumes the founding/operating team contributes some governance and management time in kind. The budget does not include full-time salaries for founders, reviewers, a data protection officer, or a 24/7 response team.

## 7. Data protection, safety, and trust

CivicWatch may receive identifying details, precise locations, allegations, and images or documents that reveal people who did not submit a report. The operating organization must minimize collection, restrict access, set a lawful retention period, train staff, protect backups, and establish a response process for suspected breaches. Uploaded files may contain faces, number plates, or location metadata; the current application does not automatically redact these details.

Before launch, the operating organization should:

- Confirm its controller/processor roles and whether it must register with the Office of the Data Protection Commissioner (ODPC). Registration fees depend on category and role; the budget includes a limited allowance, not a guarantee that every required fee is covered.
- Complete a documented DPIA screening. Kenyan law requires a DPIA before processing where the nature, scope, context, and purpose make the processing likely to create high risk to people's rights and freedoms. If the assessment indicates high risk, complete the required DPIA and address it before collecting real reports.
- Approve the privacy notice, lawful purpose, data-sharing agreements, retention/deletion schedule, access controls, breach procedure, and user support channel.
- Select a hosting and backup arrangement after reviewing storage location, cross-border transfer obligations, encryption, access controls, and recovery options.
- Train reviewers to distinguish direct observation, hearsay, and corroboration; avoid unnecessary personal details; and use respectful, consistent review standards.
- State prominently that CivicWatch is not for immediate emergencies. A report is not proof, a legal finding, or an instruction to take action against a person or community.

The Data Protection Act and ODPC registration and DPIA guidance provide the applicable starting points; qualified Kenyan privacy counsel should confirm the operating organization's duties and the final launch documents. ([ODPC laws and regulations](https://www.odpc.go.ke/data-protection-laws-kenya/), [ODPC registration FAQ and fee categories](https://www.odpc.go.ke/faqs/), [ODPC DPIA guidance](https://www.odpc.go.ke/wp-content/uploads/2024/02/ODPC-Guidance-Note-on-Data-Protection-Impact-Assessment-1.pdf))

## 8. Exact startup budget request

All amounts are in Kenyan shillings. These are fixed planning allowances; procure actual quotes before spending. Provider charges and foreign-currency conversion can change. The cost plan funds the first 12 months of basic infrastructure and a 90-day pilot operation.

| # | Budget item | Coverage | Amount (KSh) |
|---:|---|---|---:|
| 1 | Production release engineering | Production setup, secrets and host configuration, persistent single-instance deployment, ClamAV and upload configuration, email setup, release notes, and resolution of launch-blocking deployment issues | 64,000 |
| 2 | Independent security/privacy readiness review | Scoped review of authentication, organization access boundaries, evidence handling, session/configuration risks, and launch controls; limited remediation time. Not a formal penetration test or certification. | 28,000 |
| 3 | Cloud hosting and durable storage | One production application instance and persistent storage for 12 months at pilot scale | 30,000 |
| 4 | Domain, DNS, and TLS allowance | Domain registration/renewal and DNS configuration for 12 months; TLS certificate allowance | 4,500 |
| 5 | Off-site backups and monitoring | Protected off-host backup destination, basic uptime/error monitoring, and a recovery rehearsal for 12 months | 12,000 |
| 6 | Transactional email allowance | Verified sender setup and low-volume status/invitation email delivery for 12 months; excludes SMS and bulk campaigns | 5,000 |
| 7 | Privacy and regulatory readiness | Data mapping, policy/retention review, DPIA screening, registration-category advice/application preparation, and limited ODPC fee allowance | 22,000 |
| 8 | Reviewer onboarding | Two small training sessions, reviewer guide, and basic training materials | 18,000 |
| 9 | Community pilot engagement | Three modest orientation sessions for Kibra, Kawangware, and Kangemi, including local coordination, transport, and accessible English/Kiswahili materials | 30,000 |
| 10 | Project coordination and pilot support | Launch coordination and limited operational follow-up during the 90-day pilot | 23,000 |
| 11 | Contingency reserve | Price changes, required small fixes, or fee differences; release only with documented approval | 20,289 |
|  | **TOTAL STARTUP REQUEST — EXACT** |  | **256,789** |

**Arithmetic check:** KSh 64,000 + 28,000 + 30,000 + 4,500 + 12,000 + 5,000 + 22,000 + 18,000 + 30,000 + 23,000 + 20,289 = **KSh 256,789**.

### Specific startup cost build-up

The amounts below explain how each allowance would be used. They are working estimates for a limited web launch. Confirm actual quotations and the eligible ODPC fee category before contracting or paying fees.

| Budget item | Specific use | Basis | Amount (KSh) |
|---|---|---:|---:|
| Production release engineering | Configure production environment, secrets, hostname and single-instance deployment | One setup allowance | 22,000 |
|  | Configure persistent database/upload volume and production storage paths | One setup allowance | 16,000 |
|  | Configure upload scanning and transactional email sender | One setup allowance | 14,000 |
|  | Resolve launch-blocking deployment issues; prepare rollback and release notes | One capped allowance | 12,000 |
|  | **Production release engineering subtotal** |  | **64,000** |
| Security/privacy readiness review | Review staff roles, organization boundaries, and report/evidence permissions | One scoped review | 10,000 |
|  | Review session, CSRF, host, and production configuration controls | One scoped review | 8,000 |
|  | Allowance for priority fixes and a focused re-check | Capped remediation | 10,000 |
|  | **Security/privacy review subtotal** |  | **28,000** |
| Cloud hosting and durable storage | One small production server and persistent volume | 12 months × KSh 2,500 | **30,000** |
| Domain, DNS, and TLS | Domain registration/renewal and DNS/TLS setup allowance | 12 months | **4,500** |
| Off-site backups and monitoring | Protected off-host backup destination | 12 months × KSh 500 | 6,000 |
|  | Basic uptime/error monitoring and log allowance | 12 months × KSh 500 | 6,000 |
|  | **Backups and monitoring subtotal** |  | **12,000** |
| Transactional email | Low-volume status and staff-invitation email delivery allowance | 12-month allowance | **5,000** |
| Privacy and regulatory readiness | Data map, retention and privacy-notice review | One limited consultation | 10,000 |
|  | DPIA screening and registration-category/application guidance | One limited consultation | 8,000 |
|  | ODPC filing fee allowance for one eligible small/charitable registration | Provisional allowance; confirm category | 4,000 |
|  | **Privacy/regulatory readiness subtotal** |  | **22,000** |
| Reviewer onboarding | Two small reviewer training sessions | 2 × KSh 5,000 | 10,000 |
|  | Reviewer guides and basic materials | One print/materials allowance | 4,000 |
|  | Venue/connectivity allowance | One allowance | 4,000 |
|  | **Reviewer onboarding subtotal** |  | **18,000** |
| Community pilot engagement | Three modest local orientation sessions | 3 × KSh 7,000 | 21,000 |
|  | Local coordination and transport | One allowance | 6,000 |
|  | English/Kiswahili information materials | One allowance | 3,000 |
|  | **Community engagement subtotal** |  | **30,000** |
| Project coordination and pilot support | Startup coordination, vendor follow-up, and launch checklist | One capped allowance | 10,000 |
|  | Limited weekly operational follow-up during the 90-day pilot | One capped allowance | 13,000 |
|  | **Coordination/support subtotal** |  | **23,000** |
| Contingency reserve | Price differences, small fixes, or a higher-than-assumed filing cost | Held reserve; approval required | **20,289** |
|  | **TOTAL STARTUP TRANCHE** |  | **256,789** |

This startup tranche brings the **current web application** to a limited online pilot configuration and funds basic infrastructure for 12 months. It does not build the planned mobile app or all future features, nor does it pay a full-time team. In the KSh 9,000,000 full-year base case, the remaining planning balance after this first tranche would be **KSh 8,743,211**, subject to final scope and quotations.

The recurring infrastructure allowances total approximately **KSh 51,500 per year** after the first year (hosting/storage, domain, backup/monitoring, and email). This is a planning estimate only. If the operating entity must register in more than one capacity, falls into a higher fee category, or needs a full DPIA or extensive legal work, the organization must reallocate contingency or raise a revised budget before launch. ODPC materials list registration fees by category and note that registration obligations depend on the entity and processing purpose; confirm the current fee and status directly with ODPC before payment.

## 9. Risks and controls

| Risk | Proposed control |
|---|---|
| Exposure of a reporter or person named in a report | Minimize collection, use role and organization access controls, restrict evidence, encrypt data and backups, limit staff access, and train reviewers. |
| False, duplicated, or malicious submissions | Preserve report/verified-status distinction; use human review, duplicate handling, reviewer notes, audit history, and clear public guidance. |
| Inconsistent or biased verification | Train reviewers, use written decision criteria, require recorded reasons, apply the second-review rule for high-risk categories, and sample review histories. |
| Service or data loss | Keep the app to one SQLite-backed instance, use a durable volume, copy encrypted backups off-host, monitor availability, and rehearse restoration. |
| Low reviewer capacity or delayed follow-up | Limit pilot geography, assign named reviewers, track queue age, and pause outreach if the queue exceeds safe capacity. |
| Misinterpretation of map or counts | Keep the map staff-only, use approximate locations and minimum-count suppression, label report counts as reports rather than incident rates, and avoid public risk rankings. |
| Costs exceed this fixed request | Obtain quotes before procurement, prioritize launch gates, draw contingency only with approval, and defer expansion features. |

## 10. Outside this budget / next phase

The following should be scoped and costed separately before national or high-volume deployment:

- Native Android/iOS mobile applications.
- Managed PostgreSQL, private object storage, multi-instance deployment, high availability, and larger-scale media retention.
- Formal third-party penetration testing, security certification, or a full external legal/DPIA engagement if the initial screening requires one.
- SMS/USSD, WhatsApp, emergency-service integration, or 24/7 human response.
- Public approved-data publishing, advanced GIS and analytics, and PDF/DOCX/XLSX reporting exports.
- AI-assisted workflows, staff 2FA, advanced account recovery, and new notification channels.
- National expansion, additional field offices, paid full-time staffing, and extended community engagement.

These features should be prioritized only after the pilot demonstrates safe operations, partner demand, sustainable review capacity, and a funded security and privacy plan.

## 11. Funding decision requested

Approve a capped pilot allocation of **KSh 256,789 exactly** for production preparation, first-year basic online infrastructure, privacy/security readiness, reviewer onboarding, and a 90-day Nairobi pilot. Release public reporting only after the operating organization, applicable ODPC requirements, privacy documents, security review, backup recovery, and trained reviewer coverage are in place.

### Reference links

- [CivicWatch Kenya project README and current scope](README.md)
- [CivicWatch API documentation](../technical/API.md)
- [CivicWatch security notes and pre-production checklist](../technical/SECURITY.md)
- [ODPC Data Protection Act and related regulations](https://www.odpc.go.ke/data-protection-laws-kenya/)
- [ODPC registration FAQ and registration-fee categories](https://www.odpc.go.ke/faqs/)
- [ODPC Data Protection Impact Assessment guidance](https://www.odpc.go.ke/wp-content/uploads/2024/02/ODPC-Guidance-Note-on-Data-Protection-Impact-Assessment-1.pdf)
- [Amazon Lightsail pricing example](https://aws.amazon.com/lightsail/pricing/) (illustrative only; price varies by region and selected service)
- [Resend transactional email pricing](https://resend.com/pricing) (provider prices and limits can change)

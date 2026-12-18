# CivicWatch Kenya

## Full-Year Business Proposal and Budget

**A neutral, human-reviewed civic incident documentation platform**  
**Prepared:** 2 December 2026  
**Proposed first-year service area:** Nairobi County pilot  
**Working first-year budget:** **KSh 9,000,000**  
**Planning range:** **KSh 6,000,000–12,000,000**

> **Planning estimate, not a supplier quote.** This proposal is based on the existing CivicWatch Kenya code and project documentation. It assumes the team builds on that foundation rather than starting over. Confirm the scope, vendor prices, taxes, data-protection obligations, and staffing plan before procurement. The KSh 9,000,000 budget is a reasoned midpoint; the final cost may fall within the KSh 6–12 million range as scope and supplier quotes are confirmed.

## 1. Executive summary

CivicWatch Kenya is a web application for recording community incident observations, keeping supporting evidence private, and giving authorized staff a traceable way to review reports. A submission remains an observation until an authorized human reviewer records an outcome. CivicWatch is not an emergency dispatch service, a law-enforcement system, or an automated fact-finding tool.

This proposal seeks funding to complete the current platform into a secure, usable first-year service. It covers production engineering, unfinished web features, a companion cross-platform mobile app, security and privacy readiness, hosting and technical services for 12 months, staff preparation, and a controlled pilot. The proposed initial outreach areas are Kibra, Kawangware, and Kangemi, subject to local partner and reviewer capacity.

The recommended planning figure is **KSh 9,000,000**. A tightly scoped build with substantial in-kind team time could be closer to **KSh 6,000,000**. Higher supplier costs, major findings during security review, or a broader mobile and field program could take the first-year amount toward **KSh 12,000,000**.

The first year covers both development and operation: prepare and test the product, launch it in a limited area, then support and evaluate a small pilot. It does not fund national operations, a 24/7 response center, a large full-time moderation team, or a full commercial-grade service-level guarantee.

## 2. The service opportunity

Community members and organizations need a careful way to record what someone says they observed, preserve relevant supporting material, and follow a documented review process. CivicWatch is designed to put those steps in one place while separating reports from verified findings.

The service journey is:

1. A person submits a structured incident observation, with an anonymous option.
2. The reporter adds time, place, description, optional impact estimates, and optional evidence.
3. An authorized reviewer examines the material and records a separate observation and decision rationale.
4. A signed-in reporter can follow their report's status and receive optional status notifications.
5. Authorized staff can see activity within their assigned organization and role.

The value proposition is a consistent, reviewable record of submissions and human review activity. The pilot will test whether people and partner organizations find the process useful. The platform itself cannot establish that an allegation is true, guarantee safety, or replace emergency, legal, or public services.

## 3. Existing foundation and remaining work

The project already includes a mobile-friendly web foundation, English and Kiswahili pages, citizen accounts, anonymous reporting, report references, private evidence handling, staff roles, organization boundaries, reviewer assignment, human review history, privacy request records, dashboard statistics, a reviewer-only approximate map, and an authenticated JSON API.

The codebase also identifies important production limitations: it currently uses a single-instance SQLite design; production requires persistent storage and ClamAV scanning for uploads; managed PostgreSQL and private object storage are not implemented; backup copying and recovery need operationalization; and the broader specification still includes work such as the planned mobile app, broader notification workflows, full GIS and report exports, approved public-data publishing, AI assistance, 2FA, and operational security review.

This proposal treats the current code as a foundation. It budgets for finishing selected features and strengthening the live service without promising that every future feature or national-scale requirement will fit the base case.

## 4. First-year objectives and deliverables

### Product and infrastructure

- Complete and stabilize the existing web reporting, reviewer, staff-management, and privacy request flows.
- Move production data to a supported managed database and private evidence storage, with encrypted backups and a rehearsed restore process.
- Add staff 2FA and strengthen account recovery, monitoring, alerting, and deployment/rollback procedures.
- Deliver a cross-platform companion mobile app for report submission and status follow-up, with Android and iOS builds from a shared codebase where practical.
- Complete the agreed GIS and dashboard improvements, downloadable PDF/XLSX/DOCX reports, and status/invitation notification workflows.
- Add only limited, clearly labeled AI assistance for administrative tasks such as draft summarization or categorization, if privacy/security review approves it. AI will not decide whether an incident occurred or set verification status.
- Provide an approved, privacy-screened aggregate publication option only after data governance and disclosure review. Individual reports and evidence will remain private by default.

### People and operations

- Identify the operating organization, data controller, service owner, security contact, privacy contact, and escalation process.
- Train reviewers and administrators in role access, evidence handling, neutral review, observation versus hearsay, and escalation.
- Run a limited Nairobi pilot with local partners and provide practical reporter guidance in English and Kiswahili.
- Monitor service availability, review queue age, privacy requests, support load, and security incidents. Produce a pilot evaluation and year-two recommendations.

### Proposed success measures

Agree baselines and targets with the pilot partners before launch. Suggested first-year measures:

- At least 80% of in-scope reports assigned to an active reviewer within two working days during the staffed pilot.
- 100% of verification decisions include the required reviewer observation and rationale.
- 100% of high/critical-severity or violence-category reports that proceed to a final outcome meet the independent-review rule.
- A successful backup restore before real reporting opens and a recovery rehearsal at least once each quarter.
- Monthly monitoring and operations review; report uptime against a 99% pilot target, without presenting it as a guaranteed service-level agreement.
- Feedback gathered from reporters and reviewers in each pilot area, with personal details excluded from public summaries.

Counts of submissions must not be presented as confirmed incident rates or neighborhood safety rankings. No public case-level data feed is included in the pilot.

## 5. Delivery schedule

| Phase | Months | Main activities and exit condition |
|---|---:|---|
| 1. Scope, governance, and architecture | 1–2 | Confirm pilot service boundaries and partners; map data; confirm controller/processor roles; complete DPIA screening; agree data retention and access rules; approve architecture, procurement, and detailed requirements. No real sensitive reports are accepted. |
| 2. Production platform and feature completion | 2–5 | Complete web gaps; migrate to managed database and private evidence storage; add 2FA, recovery, notifications, reporting, and agreed GIS work; configure backups, monitoring, environments, and secure deployment. |
| 3. Mobile app and integrations | 4–7 | Build the cross-platform companion app; connect to the existing API; implement submission and status features; complete integration, device, and accessibility checks. |
| 4. Security, privacy, and acceptance | 7–8 | Conduct independent security testing, privacy and disclosure review, fix critical findings, confirm supplier/data-transfer controls, test restore and incident playbooks, and train reviewers. |
| 5. Controlled launch | 9 | Open the web service and mobile app to the agreed pilot cohort once launch gates are met. Start with limited outreach and review capacity. |
| 6. Pilot operations and evaluation | 10–12 | Monitor uptime, review capacity, support, and safety; address defects; gather feedback; evaluate outcomes and produce a year-two plan. |

Timing depends on procurement, security findings, registration requirements, app-store review, and partner readiness. Any unresolved high-risk privacy or security issue delays live reporting until it is addressed.

## 6. Operating and sustainability model

The proposed model is a neutral public-benefit service operated by a clearly identified Kenyan civil-society organization or documented consortium. The responsible organization must decide who controls the data, who processes it, and which partners are authorized to see it.

Potential sustainability sources include grants, institutional partnerships, and cost-recovery agreements for hosting, configuration, and staff training. Community members should not pay to submit a report. CivicWatch should not sell report data, provide unverified material for targeting, or present its verification labels as government or court findings. Partner agreements should define access, data retention, permitted purposes, and incident notification responsibilities.

The base budget assumes a modest pilot team and limited part-time operational coverage. It does not fund a permanent national field network or round-the-clock response. Reviewers should work within a clear safeguarding and escalation process, especially when reports contain distressing content or expose identifiable people.

## 7. Privacy, security, and launch gates

CivicWatch may receive identifying details, precise locations, allegations, and files that reveal people who did not submit the report. The operating organization must minimize collection, restrict access, set a lawful retention period, train staff, protect backups, and prepare a breach response before collecting real data.

Before the public launch, the organization should:

- Confirm its data-controller and processor roles, ODPC registration obligations, applicable fee category, and any necessary partner registrations.
- Complete a documented DPIA screening. Under Kenya's Data Protection Act, a DPIA is required before processing when the nature, scope, context, and purpose are likely to create high risk to people's rights and freedoms. Complete the DPIA and address high risks before live processing where required.
- Approve lawful purposes, a privacy notice, a data-sharing policy, retention/deletion schedule, access-control rules, privacy contact, and breach response.
- Assess hosting location, cross-border transfers, encryption, storage access, backup location, and vendor contracts.
- Verify ClamAV or another approved upload-scanning approach, private evidence access, staff 2FA, backup recovery, monitoring, and security findings.
- Train reviewers to separate direct observation from hearsay, avoid unnecessary personal details, explain status labels, and handle evidence carefully.
- State that CivicWatch is not for immediate emergencies. A report is not proof, a legal finding, or an instruction to act against a person or community.

Kenyan privacy counsel should confirm the final obligations and launch documents. The ODPC publishes registration guidance and fee categories, and its DPIA guidance explains when an assessment is required. ([ODPC registration FAQ](https://www.odpc.go.ke/faqs/), [ODPC DPIA guidance](https://www.odpc.go.ke/wp-content/uploads/2024/02/ODPC-Guidance-Note-on-Data-Protection-Impact-Assessment-1.pdf), [Data Protection Act and related regulations](https://www.odpc.go.ke/data-protection-laws-kenya/)).

## 8. First-year budget

All figures are in Kenyan shillings and are planning allowances. The target budget totals exactly **KSh 9,000,000**. Obtain detailed quotations and a written scope of work before contracting. Include applicable taxes and transaction charges in procurement quotes.

| # | Budget line | Included work | Target (KSh) |
|---:|---|---|---:|
| 1 | Web platform and production backend | Complete current web workflows; PostgreSQL and private evidence-storage migration; production configuration; role and organization access; 2FA/recovery; backups and release/rollback setup | 2,250,000 |
| 2 | Companion mobile app | Cross-platform Android/iOS reporter app for registration or anonymous reporting, report submission, status follow-up, and API integration | 1,050,000 |
| 3 | Product features and integrations | Agreed GIS/dashboard upgrades, PDF/XLSX/DOCX report exports, email/SMS workflow, privacy-screened aggregate publishing, and limited non-decision AI assistance | 750,000 |
| 4 | UX, Kiswahili, accessibility, and QA | Form and staff-flow refinements, language review, accessibility checks, device/browser testing, release acceptance and defect triage | 650,000 |
| 5 | Security and privacy readiness | Independent application security assessment, penetration-test scope, remediation allowance, privacy review/DPIA work, ODPC and contract consultation | 750,000 |
| 6 | Hosting and technical services, 12 months | Production compute, managed database, private evidence storage, off-site backups, monitoring, domain/DNS, email and low-volume SMS allowance | 600,000 |
| 7 | Pilot operations and community readiness | Limited pilot coordination/reviewer support, training, English/Kiswahili materials, and modest orientation in Kibra, Kawangware, and Kangemi | 1,300,000 |
| 8 | Product management and delivery coordination | Requirements, partner coordination, vendor management, milestone tracking, documentation, and launch governance | 750,000 |
| 9 | Contingency | Supplier variation, remediation beyond baseline, app-store or integration issues, and fee differences; release against documented approval | 900,000 |
|  | **TOTAL FIRST-YEAR REQUEST** |  | **9,000,000** |

**Arithmetic:** KSh 2,250,000 + 1,050,000 + 750,000 + 650,000 + 750,000 + 600,000 + 1,300,000 + 750,000 + 900,000 = **KSh 9,000,000**.

The separate **KSh 256,789 startup budget** is the initial tranche within this first-year plan, not an extra amount. It covers initial go-live preparation for the current web platform, 12 months of basic pilot-scale infrastructure, and limited kickoff activity. The remaining amount against the KSh 9,000,000 base case is **KSh 8,743,211**. The KSh 6–12 million planning range also includes the startup tranche.

### What the planning range means

- **KSh 6 million — lean case:** reuse the current code with tightly limited features, defer AI and advanced public publishing, require substantial in-kind management time, and keep the pilot small.
- **KSh 9 million — recommended base case:** complete the defined web and mobile scope, carry out independent security/privacy work, fund first-year infrastructure, and operate a limited Nairobi pilot.
- **KSh 12 million — higher-cost case:** cover more remediation after security review, broaden mobile and integration work, increase local support, and allow for higher vendor or regulatory costs. It still does not fund nationwide operations or 24/7 coverage.

The cloud line is an allowance rather than a supplier commitment. For context, AWS publishes low-cost instance examples while managed database, storage, transfer, and backups add separate charges that vary by region and service. ([AWS Lightsail pricing](https://aws.amazon.com/lightsail/pricing/), [Lightsail managed database pricing information](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html)). Local salary and app-development references also vary considerably and should be treated as directional rather than audited rates. ([Kenya developer salary guide](https://outsourcing.ke/insights/kenya-developer-salary/), [Kenya mobile-app cost guide](https://zareya.co.ke/mobile-app-development-cost-kenya/)).

## 9. Key risks and controls

| Risk | Control |
|---|---|
| Exposure of a reporter or a person named in a report | Minimize collection, scope access by organization and role, protect media and backups, use 2FA, log access, and train staff. |
| False, duplicated, or malicious submissions | Keep report and verified statuses distinct; use human review, duplicate handling, audit history, and clear service guidance. |
| Inconsistent or biased review | Train reviewers, document criteria, require observations and rationales, apply independent review rules, and periodically sample decisions. |
| Data loss or extended outage | Use durable managed data services, encrypted off-site backups, monitoring, a recovery plan, and regular restore rehearsals. |
| AI output is treated as verified fact | Restrict AI to assistance, label generated content, require human review, and prohibit AI from changing a report's verification status. |
| Review queue outgrows capacity | Limit pilot geography, assign named reviewers, monitor queue age, and pause outreach if safe review capacity is exceeded. |
| Reports or maps are misrepresented publicly | Publish only approved aggregates after disclosure review; label counts as reports, not confirmed incident rates; do not rank neighborhoods by risk. |
| Budget or schedule overrun | Approve milestone-based statements of work, track contingency use, and defer non-essential features before reducing safety controls. |

## 10. Outside the first-year base budget

The KSh 9 million target does not include:

- Countrywide field operations, a large permanent moderation/reviewer workforce, or 24/7 emergency response.
- Guaranteed high-availability infrastructure or national-scale media volumes.
- Full commercial certification, extensive forensic response, or major legal litigation support.
- Large public awareness campaigns or paid mass-media outreach.
- AI that makes verification decisions or automatically labels people or communities.
- New integrations not specified in the first-year requirements.

These should be considered after the pilot demonstrates safe operations, partner demand, reviewer capacity, and a funded privacy/security plan. Budget year two separately once actual usage, infrastructure consumption, support load, and staffing needs are known.

## 11. Funding decision requested

Approve **KSh 9,000,000** as the target first-year allocation, with a planning range of **KSh 6,000,000–12,000,000** pending quotations and final scope. The allocation supports completion and launch of CivicWatch at pilot scale, including a companion mobile app, production infrastructure, independent security/privacy readiness, and one year of limited Nairobi pilot operation.

Open public reporting only after the responsible organization, lawful purposes, ODPC requirements, privacy documents, security findings, backup recovery, incident procedures, and trained reviewer coverage have been confirmed.

### Project references

- [CivicWatch current product scope](README.md)
- [CivicWatch API documentation](../technical/API.md)
- [CivicWatch security notes and pre-production checklist](../technical/SECURITY.md)
- [ODPC registration FAQ](https://www.odpc.go.ke/faqs/)
- [ODPC DPIA guidance](https://www.odpc.go.ke/wp-content/uploads/2024/02/ODPC-Guidance-Note-on-Data-Protection-Impact-Assessment-1.pdf)
- [AWS Lightsail pricing](https://aws.amazon.com/lightsail/pricing/)
- [Kenya developer salary guide](https://outsourcing.ke/insights/kenya-developer-salary/)
- [Kenya mobile-app development cost guide](https://zareya.co.ke/mobile-app-development-cost-kenya/)

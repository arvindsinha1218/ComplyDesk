# ComplyDesk — AI Compliance & Audit Automation

B2B SaaS that helps **fintechs, NBFCs and IT companies** manage audit evidence for **PCI DSS, ISO 27001, VAPT, CERT-In and DPDP** in one place.

| Module | What it does |
|---|---|
| **Frameworks** | Catalog of 80+ requirements across PCI DSS v4.0.1, ISO/IEC 27001:2022, a VAPT programme, CERT-In Directions (2022) and DPDP Act 2023 / Rules 2025 (`backend/src/lib/frameworks.ts`). Enable the ones you're audited on, set audit dates, assign owners, mark N/A. |
| **Evidence vault** | Upload documents and certificates (PDF, images, text, Office; 25 MB max), with category, issue date, expiry date and owner. Map one document to requirements in several frameworks. |
| **Missing-evidence tracking** | Each requirement is *compliant* (approved and current), *in review*, *expired/stale* (past its expiry date, or older than its review frequency when it has no expiry date) or *missing*. Readiness % per framework, and an overall score. |
| **Auditor workflow** | An Auditor role has read-only access and can approve or reject evidence with comments, so you can invite your QSA or lead auditor directly. |
| **Remediation tasks** | Manual tasks, one-click tasks for every gap, **VAPT CSV import** (findings → tasks with severity SLAs, duplicates skipped) and auto-created renewal tasks for expiring documents. CSV export. |
| **Expiry reminders** | A scheduled job (every `REMINDER_INTERVAL_HOURS`) creates in-app notifications 30 and 7 days before expiry, on expiry, and for overdue tasks. Email delivery is a stub: see `deliver()` in `services/reminders.ts`. |
| **Reports** | Per-framework compliance report (print to PDF or export CSV) plus an **AI executive summary** (Claude) covering top risks, a 30-day plan and what the auditor will ask for. |
| **AI document analysis** | After upload, Claude reads the document (PDF, image or text) to detect the category and issue/expiry dates, suggest requirement mappings and flag auditor concerns. |

## Plans
Defined in `backend/src/lib/plans.ts`, enforced server-side (HTTP 402 opens the upgrade dialog).

| | Starter ₹5,000/mo | Growth ₹12,000/mo | Enterprise ₹25,000/mo |
|---|---|---|---|
| Frameworks | 2 | 5 | 5 |
| Team members | 5 | 15 | 100 |
| Auditor role | — | ✓ | ✓ |
| AI analysis + summaries | — | 100/mo | 500/mo |

Payments are not connected yet. Switching plans in Settings takes effect immediately, which is fine for a demo. Wire Razorpay Subscriptions into `POST /api/billing/plan` before launch (see AuditReady for a working integration).

## Stack
- `backend/`: Node, Express 5, Prisma (SQLite locally), Zod, JWT, Multer, `@anthropic-ai/sdk` (`claude-opus-5-5`)
- `web/`: React 19, Vite, Tailwind 4, TanStack Query

## Run locally
```powershell
cd backend; npm install; copy .env.example .env; npm run setup; npm run dev
```
```powershell
cd web; npm install; npm run dev
```
Open http://localhost:5210 (API on :4400). The demo logins created by the seed (local dev only) are listed at the top of `backend/prisma/seed.ts`: admin, member and auditor.

### AI features
Run `ant auth login` (Claude Console sign-in) before starting the backend, or set `ANTHROPIC_API_KEY` in `backend/.env`. Without credentials, everything except the AI buttons works, and those show a "not configured" message (no quota is used).

## Production notes
- Switch `provider` in `prisma/schema.prisma` to `postgresql` and point `DATABASE_URL` at Neon/Postgres.
- Uploaded files go to `backend/uploads/`. Move them to object storage (S3/R2) for multi-instance deploys.
- Set a strong `JWT_SECRET`, `CORS_ORIGIN` and `TRUST_PROXY=1` behind a load balancer.
- The framework catalog is a practical evidence checklist, not legal advice. Have applicability confirmed by your auditor or counsel.

## Roadmap
Email/Slack/WhatsApp reminders · Razorpay billing · signed evidence pack export (ZIP + index PDF) · RBI IT framework / SEBI CSCRF / SOC 2 catalogs · custom frameworks · AWS/Azure evidence connectors.

# ComplyDesk — AI Compliance & Audit Automation

B2B SaaS that helps **fintechs, NBFCs and IT companies** manage audit evidence for **PCI DSS, ISO 27001, VAPT, CERT-In and DPDP** in one place.

| Module | What it does |
|---|---|
| **Frameworks** | Catalog of 80+ requirements across PCI DSS v4.0.1, ISO/IEC 27001:2022, a VAPT programme, CERT-In Directions (2022) and DPDP Act 2023 / Rules 2025 (`backend/src/lib/frameworks.ts`). Enable the ones you're audited on, set audit dates, assign owners, mark N/A. |
| **Evidence vault** | Upload documents and certificates (PDF, images, text, Office; 25 MB max), with category, issue date, expiry date and owner. Map one document to requirements in several frameworks. |
| **Missing-evidence tracking** | Each requirement is *compliant* (approved and current), *in review*, *expired/stale* (past its expiry date, or older than its review frequency when it has no expiry date) or *missing*. Readiness % per framework, and an overall score. |
| **Auditor workflow** | An Auditor role has read-only access and can approve or reject evidence with comments, so you can invite your QSA or lead auditor directly. A Viewer role is read-only. |
| **Remediation tasks** | Manual tasks, one-click tasks for every gap, **VAPT CSV import** (findings → tasks with severity SLAs, duplicates skipped) and auto-created renewal tasks for expiring documents. CSV export. |
| **Expiry reminders** | A scheduled job (every `REMINDER_INTERVAL_HOURS`) creates in-app notifications 30 and 7 days before expiry, on expiry, and for overdue tasks. Email delivery is a stub: see `deliver()` in `services/reminders.ts`. |
| **Reports** | Per-framework compliance report (print to PDF or export CSV) plus an **AI executive summary** (Claude) covering top risks, a 30-day plan and what the auditor will ask for. |
| **AI document analysis** | After upload, Claude reads the document (PDF, image or text) to detect the category and issue/expiry dates, suggest requirement mappings and flag auditor concerns. |
| **Domain monitoring** | Add your websites, API and payment domains. Every `SCAN_INTERVAL_HOURS` (default 24) ComplyDesk checks them and tracks findings (open → resolved/accepted, one-click remediation task). Details below. |
| **Security scan** | On-demand external scan of any domain (a vendor, an acquisition), nothing stored. 30 per hour per org. Also available as a CLI. |
| **Alerts & integrations** | Email, Slack, Microsoft Teams, Discord, signed webhooks and Splunk HEC; REST API with scoped keys; findings export as CSV, JSON lines or CEF for a SIEM; embeddable security-score badge. |

## Public website and free tools
Visitors who aren't signed in see a marketing site at `/` (home, features, compliance), `/tools`, `/tools/<slug>` and `/pricing`. Signed-in users go to `/dashboard`.

There are 15 free tools that work without login, and nothing is stored: website security scan (all 9 checks with a score), SSL checker, domain expiry checker, DNS lookup, DNSSEC checker, SPF/DKIM/DMARC checker, security headers checker, open port checker, IP blacklist checker, uptime checker, mixed content checker, subdomain finder, certificate decoder, SPF record generator and DMARC record generator. Each tool's **Monitor this daily** button goes to signup, and that domain is added to monitoring as soon as the account is created.

Public endpoints (`backend/src/routes/publicTools.ts`):
- `POST /api/public/tools/scan` `{tool, target}`
- `POST /api/public/tools/decode-cert` `{pem}`
- `GET /api/public/plans`

Abuse controls:
- Per-IP budget of `PUBLIC_TOOL_BUDGET` cost units per 15 minutes (default 30; a full scan costs 4, subdomains 3, ports and mixed content 2, everything else 1).
- At most `PUBLIC_TOOL_CONCURRENCY` scans running at once (default 8).
- The same SSRF guard as authenticated scans.

Behind a proxy or load balancer, set `TRUST_PROXY` so limits apply to the real client IP. In production, put a CDN or WAF rate limit in front as well; the in-process limiter resets on restart and is per instance.

## Domain monitoring
| Check | What it looks at |
|---|---|
| SSL/TLS | Expiry (warn ≤30 days, critical ≤7), chain trust, hostname match, issuer, TLS version, legacy TLS 1.0/1.1 acceptance, grade A+–F |
| Domain registration | Expiry via RDAP (IANA bootstrap), registrar, transfer lock, WHOIS privacy |
| DNS / DNSSEC | A, AAAA, MX, NS, TXT, CNAME, SOA, PTR; DS/DNSKEY presence and validation |
| Email security | SPF (qualifier, 10-lookup limit), DMARC policy and reporting, DKIM across common selectors |
| Security headers | HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, COOP/CORP/COEP, server banner |
| Open ports | TCP connect to 15 high-risk services (RDP, SMB, databases, Redis, Docker API…) |
| Blocklists | Spamhaus ZEN, SpamCop, Barracuda, SORBS |
| Uptime | HTTPS/HTTP response, status, response time, redirects |
| DNS change monitor | Diffs records against the previous scan; A/AAAA/NS/MX changes are critical (hijack indicator) |
| Defacement monitor | Fingerprint of title, meta description, headings and text; alerts on structural changes |
| WHOIS privacy monitor | Alerts when registrant privacy is switched off |
| Mixed content | Insecure resources on the homepage and up to 5 linked/sitemap pages |
| Subdomains | Certificate Transparency (crt.sh, CertSpotter fallback) plus common names; alerts on new subdomains |

**Security score** (0–100) is a weighted average of the checks. **Risk score** is 100 for an expired/untrusted certificate or expired domain, otherwise the sum of open finding weights (critical 40, high 20, medium 8, low 2, capped at 95). Expiry reminders repeat daily inside the domain's lead time.

**Save as evidence** turns the latest scan into a document linked to PCI DSS 4.2.1, ISO 27001 A.8.24 / A.8.8 and DPDP D6 (whichever frameworks are enabled), pending review.

Scanning refuses private and reserved addresses, and re-checks every redirect hop (SSRF guard). Set `ALLOW_PRIVATE_SCAN=1` only for local testing. Only scan domains you own or are authorised to assess.

### CLI
```powershell
cd backend; npm run scan -- example.com
```
```powershell
cd backend; npm run scan -- example.com --only ssl,headers --json --fail-on 70
```
`--fail-on N` exits with code 1 when the security score is below N, for CI pipelines.

### REST API (`/api/v1`, Growth and Enterprise)
Create a key in **Settings → API keys** (read-only, or read + write). Send it as `Authorization: Bearer cd_live_…` or `X-API-Key`. 120 requests per minute per key. Errors look like `{"error":{"code":"insufficient_scope","message":"…"}}`.

| Method | Path | Scope |
|---|---|---|
| GET | `/api/v1/me` | read |
| GET | `/api/v1/domains?limit=50&offset=0` | read |
| GET | `/api/v1/domains/:id` (with open findings) | read |
| POST | `/api/v1/domains` `{"domain":"pay.example.in","leadDays":30}` | write |
| POST | `/api/v1/domains/:id/scan` | write |
| DELETE | `/api/v1/domains/:id` | write |
| GET | `/api/v1/findings?status=open&severity=high` | read |

Webhook alerts are signed: `x-complydesk-signature: sha256=<HMAC of the raw body with the channel secret>`.

## Plans
Defined in `backend/src/lib/plans.ts`, enforced server-side (HTTP 402 opens the upgrade dialog).

| | Starter ₹5,000/mo | Growth ₹12,000/mo | Enterprise ₹25,000/mo |
|---|---|---|---|
| Frameworks | 2 | 5 | 5 |
| Team members | 5 | 15 | 100 |
| Auditor role | — | ✓ | ✓ |
| AI analysis + summaries | — | 100/mo | 500/mo |
| Monitored domains | 5 | 50 | 500 |
| Subdomains per domain | 25 | 500 | 2,000 |
| Expiry lead times (days) | 30 | 7/14/30/60 | 7/14/30/60/90 |
| Scan history | 7 days | 90 days | 2 years |
| Slack/Teams/Discord/webhook alerts, REST API | — | ✓ | ✓ |
| Splunk HEC, JSON/CEF SIEM export | — | — | ✓ |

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
- The monitoring scheduler runs in the API process. On a multi-instance deploy, run it on one instance only (or move it to a queue/cron worker).
- Email alerts are logged to the console: plug an SMTP/SES provider into `sendOne()` in `services/alerts.ts`.
- The framework catalog is a practical evidence checklist, not legal advice. Have applicability confirmed by your auditor or counsel.

## Roadmap
Not yet built: source-code / IaC / secrets scanning of GitHub, GitLab and Bitbucket repos · vendor risk portal · lookalike-domain and subdomain-takeover detection · white-label PDF reports · SSO/SAML.

The domain-monitoring feature set was modelled on the public feature list of CertNotify (https://www.certnotify.com/). CertNotify Community is AGPL-3.0; no code was copied — ComplyDesk's implementation is written from scratch.

Also: email/WhatsApp reminders · Razorpay billing · signed evidence pack export (ZIP + index PDF) · RBI IT framework / SEBI CSCRF / SOC 2 catalogs · custom frameworks · AWS/Azure evidence connectors.

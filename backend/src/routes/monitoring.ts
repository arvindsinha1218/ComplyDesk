import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma, logActivity } from "../lib/db";
import { requireAdmin, requireWrite } from "../lib/auth";
import { PlanError, planOf } from "../lib/plans";
import { DAY, SLA_DAYS, toCsv } from "../lib/util";
import { CHECK_LABELS, STATEFUL_CHECKS, STATELESS_CHECKS, normalizeHost, ScanRefused, type CheckId } from "../scanners";
import { assertPublicHost } from "../scanners/net";
import { textReport } from "../scanners/report";
import type { ScanResults } from "../scanners/score";
import { quickScan, scanDomain } from "../services/monitor";
import { ALERT_EVENTS, CHANNEL_TYPES, dispatch } from "../services/alerts";
import { UPLOAD_DIR } from "./documents";

const r = Router();

async function ownDomain(orgId: string, id: string) {
  const d = await prisma.domain.findFirst({ where: { id, orgId } });
  if (!d) throw Object.assign(new Error("Domain not found"), { status: 404 });
  return d;
}

/** Validates a hostname and refuses private targets; used by the UI and the public API. */
export async function addDomain(orgId: string, actor: string, input: string, leadDays?: number) {
  const hostname = normalizeHost(input);
  if (!hostname) throw Object.assign(new Error("Enter a valid domain name, e.g. example.com"), { status: 400, code: "invalid_request" });
  const { plan } = await planOf(orgId);
  if ((await prisma.domain.count({ where: { orgId } })) >= plan.domains) throw new PlanError(`The ${plan.name} plan monitors up to ${plan.domains} domains.`);
  if (await prisma.domain.findUnique({ where: { orgId_hostname: { orgId, hostname } } })) throw Object.assign(new Error(`${hostname} is already monitored`), { status: 409, code: "already_exists" });
  try { await assertPublicHost(hostname); } catch (e) {
    throw Object.assign(new Error(e instanceof ScanRefused ? e.message : `${hostname} does not resolve`), { status: 400, code: "invalid_request" });
  }
  const lead = leadDays && plan.leadTimes.includes(leadDays) ? leadDays : plan.leadTimes.includes(30) ? 30 : plan.leadTimes[0];
  const d = await prisma.domain.create({ data: { orgId, hostname, leadDays: lead } });
  await logActivity(orgId, actor, "domain.added", hostname);
  scanDomain(d.id, "manual").catch(() => {}); // first scan runs in the background
  return d;
}

// ---------- Domains ----------

r.get("/domains", async (req, res) => {
  const orgId = req.user!.orgId;
  const [domains, counts] = await Promise.all([
    prisma.domain.findMany({ where: { orgId }, orderBy: [{ riskScore: "desc" }, { hostname: "asc" }] }),
    prisma.finding.groupBy({ by: ["domainId", "severity"], where: { orgId, status: "open" }, _count: true }),
  ]);
  const { plan } = await planOf(orgId);
  res.json({
    plan: { domains: plan.domains, leadTimes: plan.leadTimes, historyDays: plan.historyDays, subdomains: plan.subdomains },
    domains: domains.map((d) => ({
      ...d,
      openFindings: Object.fromEntries(counts.filter((c) => c.domainId === d.id).map((c) => [c.severity, c._count])),
    })),
  });
});

r.post("/domains", requireWrite, async (req, res) => {
  const { hostname, leadDays } = z.object({ hostname: z.string().min(3), leadDays: z.number().int().optional() }).parse(req.body);
  res.status(201).json(await addDomain(req.user!.orgId, req.user!.name, hostname, leadDays));
});

r.get("/domains/:id", async (req, res) => {
  const d = await ownDomain(req.user!.orgId, String(req.params.id));
  const [latest, history, findings] = await Promise.all([
    prisma.scanRun.findFirst({ where: { domainId: d.id }, orderBy: { createdAt: "desc" } }),
    prisma.scanRun.findMany({ where: { domainId: d.id }, orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true, score: true, riskScore: true, trigger: true } }),
    prisma.finding.findMany({ where: { domainId: d.id }, orderBy: [{ status: "asc" }, { lastSeenAt: "desc" }] }),
  ]);
  const { plan } = await planOf(d.orgId);
  res.json({
    domain: d, leadTimes: plan.leadTimes, historyDays: plan.historyDays,
    latest: latest ? { id: latest.id, createdAt: latest.createdAt, score: latest.score, riskScore: latest.riskScore, results: JSON.parse(latest.results) } : null,
    history, findings,
  });
});

r.patch("/domains/:id", requireWrite, async (req, res) => {
  const d = await ownDomain(req.user!.orgId, String(req.params.id));
  const body = z.object({ leadDays: z.number().int().optional(), monitoring: z.boolean().optional() }).parse(req.body);
  const { plan } = await planOf(d.orgId);
  if (body.leadDays !== undefined && !plan.leadTimes.includes(body.leadDays)) throw new PlanError(`Your plan offers lead times of ${plan.leadTimes.join(", ")} days.`);
  res.json(await prisma.domain.update({ where: { id: d.id }, data: body }));
});

r.delete("/domains/:id", requireWrite, async (req, res) => {
  const d = await ownDomain(req.user!.orgId, String(req.params.id));
  await prisma.domain.delete({ where: { id: d.id } });
  await logActivity(d.orgId, req.user!.name, "domain.removed", d.hostname);
  res.status(204).end();
});

r.post("/domains/:id/scan", requireWrite, async (req, res) => {
  const d = await ownDomain(req.user!.orgId, String(req.params.id));
  if (d.scanning) return res.status(409).json({ error: "A scan is already running" });
  await prisma.domain.update({ where: { id: d.id }, data: { scanning: true } });
  scanDomain(d.id, "manual").catch(() => {});
  res.status(202).json({ queued: true });
});

r.get("/runs/:runId", async (req, res) => {
  const run = await prisma.scanRun.findFirst({ where: { id: String(req.params.runId), domain: { orgId: req.user!.orgId } } });
  if (!run) return res.status(404).json({ error: "Not found" });
  res.json({ ...run, results: JSON.parse(run.results) });
});

// Requirement mapping for monitoring evidence (only frameworks the org has enabled are linked).
const EVIDENCE_REQUIREMENTS = ["pci:4.2.1", "iso27001:A.8.24", "iso27001:A.8.8", "dpdp:D6"];

/** Saves the latest scan as a text report in the evidence vault, linked to relevant requirements (pending review). */
r.post("/domains/:id/evidence", requireWrite, async (req, res) => {
  const d = await ownDomain(req.user!.orgId, String(req.params.id));
  const run = await prisma.scanRun.findFirst({ where: { domainId: d.id }, orderBy: { createdAt: "desc" } });
  if (!run) return res.status(400).json({ error: "Run a scan first" });
  const results = JSON.parse(run.results) as ScanResults;
  const findings = await prisma.finding.findMany({ where: { domainId: d.id, status: "open" } });
  const text = textReport(d.hostname, run.createdAt.toISOString(), run.score, run.riskScore, results, findings.map((f) => ({ ...f, severity: f.severity as never, detail: f.detail ?? undefined, recommendation: f.recommendation ?? undefined })));
  const storedName = `${crypto.randomUUID()}.txt`;
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), text);
  const enabled = new Set((await prisma.orgFramework.findMany({ where: { orgId: d.orgId } })).map((f) => f.frameworkId));
  const reqs = EVIDENCE_REQUIREMENTS.filter((id) => enabled.has(id.split(":")[0]));
  const date = run.createdAt.toISOString().slice(0, 10);
  const doc = await prisma.document.create({
    data: {
      orgId: d.orgId, title: `External security scan — ${d.hostname} (${date})`, category: "report", issuedAt: run.createdAt,
      fileName: `scan-${d.hostname}-${date}.txt`, storedName, mimeType: "text/plain", size: Buffer.byteLength(text), uploadedBy: req.user!.name,
      notes: `Security score ${run.score}/100, risk ${run.riskScore}/100, ${findings.length} open finding(s). Generated by ComplyDesk domain monitoring.`,
      links: { create: reqs.map((requirementId) => ({ orgId: d.orgId, requirementId })) },
    },
  });
  await logActivity(d.orgId, req.user!.name, "document.uploaded", doc.title);
  res.status(201).json({ document: doc, linked: reqs });
});

// ---------- Findings ----------

r.get("/findings", async (req, res) => {
  const { status, severity, domainId } = req.query as Record<string, string | undefined>;
  res.json(await prisma.finding.findMany({
    where: { orgId: req.user!.orgId, ...(status ? { status } : {}), ...(severity ? { severity } : {}), ...(domainId ? { domainId } : {}) },
    include: { domain: { select: { hostname: true } } },
    orderBy: [{ status: "asc" }, { lastSeenAt: "desc" }],
    take: 1000,
  }));
});

const CEF_SEV: Record<string, number> = { critical: 10, high: 8, medium: 5, low: 3, info: 1 };
const cefEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/=/g, "\\=").replace(/\r?\n/g, " ");

/** SIEM export: CSV, JSON lines or ArcSight CEF. CEF/JSON require a plan with SIEM export. */
r.get("/findings/export", async (req, res) => {
  const format = String(req.query.format ?? "csv");
  const orgId = req.user!.orgId;
  if (format !== "csv") {
    const { plan } = await planOf(orgId);
    if (!plan.siem) throw new PlanError("SIEM export (CEF / JSON) is available on the Enterprise plan.");
  }
  const rows = await prisma.finding.findMany({ where: { orgId }, include: { domain: { select: { hostname: true } } }, orderBy: { lastSeenAt: "desc" } });
  if (format === "cef") {
    res.setHeader("Content-Type", "text/plain");
    res.setHeader("Content-Disposition", `attachment; filename="complydesk-findings.cef"`);
    return res.send(rows.map((f) =>
      `CEF:0|ComplyDesk|Monitor|1.0|${f.check}|${f.title.replace(/\|/g, "/")}|${CEF_SEV[f.severity] ?? 3}|dhost=${f.domain.hostname} cs1Label=status cs1=${f.status} cs2Label=key cs2=${cefEsc(f.key)} msg=${cefEsc(f.detail ?? f.title)} start=${f.firstSeenAt.getTime()} end=${f.lastSeenAt.getTime()}`,
    ).join("\n"));
  }
  if (format === "json") {
    res.setHeader("Content-Type", "application/x-ndjson");
    res.setHeader("Content-Disposition", `attachment; filename="complydesk-findings.jsonl"`);
    return res.send(rows.map((f) => JSON.stringify({ time: f.lastSeenAt, host: f.domain.hostname, source: "complydesk", event: { ...f, domain: undefined } })).join("\n"));
  }
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="complydesk-findings.csv"`);
  res.send(toCsv(rows.map((f) => ({ domain: f.domain.hostname, check: f.check, severity: f.severity, status: f.status, title: f.title, detail: f.detail, recommendation: f.recommendation, firstSeen: f.firstSeenAt, lastSeen: f.lastSeenAt }))));
});

r.patch("/findings/:id", requireWrite, async (req, res) => {
  const { status } = z.object({ status: z.enum(["open", "resolved", "accepted"]) }).parse(req.body);
  const f = await prisma.finding.findFirst({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  if (!f) return res.status(404).json({ error: "Not found" });
  res.json(await prisma.finding.update({ where: { id: f.id }, data: { status, resolvedAt: status === "open" ? null : new Date() } }));
});

r.post("/findings/:id/task", requireWrite, async (req, res) => {
  const f = await prisma.finding.findFirst({ where: { id: String(req.params.id), orgId: req.user!.orgId }, include: { domain: true } });
  if (!f) return res.status(404).json({ error: "Not found" });
  if (f.taskId && (await prisma.task.findUnique({ where: { id: f.taskId } }))) return res.status(409).json({ error: "A task already exists for this finding" });
  const severity = (["critical", "high", "medium", "low"].includes(f.severity) ? f.severity : "low") as keyof typeof SLA_DAYS;
  const task = await prisma.task.create({
    data: {
      orgId: f.orgId, source: "monitor", severity, title: `${f.domain.hostname}: ${f.title}`,
      description: [f.detail, f.recommendation && `Recommendation: ${f.recommendation}`].filter(Boolean).join("\n\n") || null,
      dueDate: new Date(Date.now() + SLA_DAYS[severity] * DAY),
    },
  });
  await prisma.finding.update({ where: { id: f.id }, data: { taskId: task.id } });
  res.status(201).json(task);
});

// ---------- On-demand scan (any domain, nothing stored) ----------

const quickHits = new Map<string, number[]>();
r.post("/quick-scan", requireWrite, async (req, res) => {
  const body = z.object({ target: z.string().min(3), checks: z.array(z.enum([...STATELESS_CHECKS, "mixedContent", "subdomains"])).optional() }).parse(req.body);
  const host = normalizeHost(body.target);
  if (!host) return res.status(400).json({ error: "Enter a valid domain name" });
  const orgId = req.user!.orgId;
  const now = Date.now();
  const hits = (quickHits.get(orgId) ?? []).filter((t) => now - t < 3_600_000);
  if (hits.length >= 30) return res.status(429).json({ error: "On-demand scan limit reached (30 per hour). Try again later." });
  quickHits.set(orgId, [...hits, now]);
  const { plan } = await planOf(orgId);
  try {
    res.json(await quickScan(host, (body.checks?.length ? body.checks : [...STATELESS_CHECKS]) as CheckId[], plan.subdomains));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

r.get("/checks", (_req, res) => res.json({ stateless: STATELESS_CHECKS, stateful: STATEFUL_CHECKS, labels: CHECK_LABELS }));

// ---------- Summary for the dashboard ----------

r.get("/summary", async (req, res) => {
  const orgId = req.user!.orgId;
  const soon = new Date(Date.now() + 30 * DAY);
  const [domains, open] = await Promise.all([
    prisma.domain.findMany({ where: { orgId }, select: { id: true, hostname: true, riskScore: true, score: true, sslExpiresAt: true, domainExpiresAt: true, uptime: true, lastCheckedAt: true } }),
    prisma.finding.groupBy({ by: ["severity"], where: { orgId, status: "open" }, _count: true }),
  ]);
  const needsAction = domains.filter((d) => (d.riskScore ?? 0) >= 20 || d.uptime === "down");
  res.json({
    total: domains.length, healthy: domains.filter((d) => d.lastCheckedAt).length - needsAction.length, needsAction: needsAction.length,
    certsExpiring: domains.filter((d) => d.sslExpiresAt && d.sslExpiresAt < soon).length,
    domainsExpiring: domains.filter((d) => d.domainExpiresAt && d.domainExpiresAt < soon).length,
    down: domains.filter((d) => d.uptime === "down").length,
    openFindings: Object.fromEntries(open.map((o) => [o.severity, o._count])),
    worst: needsAction.sort((a, b) => (b.riskScore ?? 0) - (a.riskScore ?? 0)).slice(0, 5),
  });
});

// ---------- Alert channels ----------

r.get("/channels", async (req, res) => {
  const { plan } = await planOf(req.user!.orgId);
  const channels = await prisma.alertChannel.findMany({ where: { orgId: req.user!.orgId }, orderBy: { createdAt: "asc" } });
  res.json({ chatAlerts: plan.chatAlerts, siem: plan.siem, events: ALERT_EVENTS, channels: channels.map((c) => ({ ...c, secret: c.secret ? "••••" : null })) });
});

const ChannelBody = z.object({
  type: z.enum(CHANNEL_TYPES), name: z.string().min(1).max(60), target: z.string().min(3).max(500),
  secret: z.string().max(200).nullish(), events: z.array(z.enum(ALERT_EVENTS as [string, ...string[]])).min(1), enabled: z.boolean().default(true),
});

async function validateChannel(orgId: string, b: z.infer<typeof ChannelBody>) {
  const { plan } = await planOf(orgId);
  if (b.type !== "email" && !plan.chatAlerts) throw new PlanError("Slack, Teams, Discord and webhook alerts are available on Growth and Enterprise plans.");
  if (b.type === "splunk" && !plan.siem) throw new PlanError("Splunk HEC is available on the Enterprise plan.");
  if (b.type === "email") z.string().email().parse(b.target);
  else {
    const u = new URL(b.target);
    if (u.protocol !== "https:") throw Object.assign(new Error("Webhook URLs must use https://"), { status: 400 });
  }
}

r.post("/channels", requireAdmin, async (req, res) => {
  const b = ChannelBody.parse(req.body);
  await validateChannel(req.user!.orgId, b);
  const ch = await prisma.alertChannel.create({ data: { ...b, events: b.events.join(","), orgId: req.user!.orgId } });
  res.status(201).json({ ...ch, secret: ch.secret ? "••••" : null });
});

r.patch("/channels/:id", requireAdmin, async (req, res) => {
  const ch = await prisma.alertChannel.findFirst({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  if (!ch) return res.status(404).json({ error: "Not found" });
  const b = ChannelBody.partial().parse(req.body);
  res.json(await prisma.alertChannel.update({ where: { id: ch.id }, data: { ...b, events: b.events?.join(","), secret: b.secret === "••••" ? undefined : b.secret } }));
});

r.delete("/channels/:id", requireAdmin, async (req, res) => {
  await prisma.alertChannel.deleteMany({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  res.status(204).end();
});

r.post("/channels/:id/test", requireAdmin, async (req, res) => {
  const ch = await prisma.alertChannel.findFirst({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  if (!ch) return res.status(404).json({ error: "Not found" });
  const [result] = await dispatch(req.user!.orgId, { event: "test", title: "✅ ComplyDesk test alert", lines: [`Channel "${ch.name}" is connected.`, `Sent by ${req.user!.name}`] }, ch.id);
  if (!result) return res.status(400).json({ error: "Channel is disabled or not included in your plan" });
  res.status(result.ok ? 200 : 502).json(result.ok ? { ok: true } : { error: `Delivery failed: ${result.error}` });
});

// ---------- API keys ----------

r.get("/api-keys", requireAdmin, async (req, res) => {
  const { plan } = await planOf(req.user!.orgId);
  const keys = await prisma.apiKey.findMany({ where: { orgId: req.user!.orgId }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, prefix: true, scopes: true, createdBy: true, lastUsedAt: true, revokedAt: true, createdAt: true } });
  res.json({ apiEnabled: plan.api, keys });
});

r.post("/api-keys", requireAdmin, async (req, res) => {
  const { plan } = await planOf(req.user!.orgId);
  if (!plan.api) throw new PlanError("The REST API is available on Growth and Enterprise plans.");
  const { name, write } = z.object({ name: z.string().min(1).max(60), write: z.boolean().default(false) }).parse(req.body);
  const key = `cd_live_${crypto.randomBytes(24).toString("hex")}`;
  await prisma.apiKey.create({
    data: { orgId: req.user!.orgId, name, prefix: key.slice(0, 14), hash: crypto.createHash("sha256").update(key).digest("hex"), scopes: write ? "read,write" : "read", createdBy: req.user!.name },
  });
  await logActivity(req.user!.orgId, req.user!.name, "api_key.created", name);
  res.status(201).json({ key }); // shown once; only the hash is stored
});

r.delete("/api-keys/:id", requireAdmin, async (req, res) => {
  await prisma.apiKey.updateMany({ where: { id: String(req.params.id), orgId: req.user!.orgId, revokedAt: null }, data: { revokedAt: new Date() } });
  await logActivity(req.user!.orgId, req.user!.name, "api_key.revoked", String(req.params.id));
  res.status(204).end();
});

export default r;

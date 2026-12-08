// Public REST API (Growth / Enterprise). Auth: "Authorization: Bearer cd_live_…" or "X-API-Key: cd_live_…".
// Errors: { error: { code, message } } with codes invalid_request 400, unauthorized 401, plan_required 403,
// insufficient_scope 403, limit_reached 403, not_found 404, already_exists 409, rate_limited 429.
import crypto from "node:crypto";
import { Router, type Request, type Response, type NextFunction, type ErrorRequestHandler } from "express";
import { z, ZodError } from "zod";
import { prisma } from "../lib/db";
import { PlanError, planOf } from "../lib/plans";
import { scanDomain } from "../services/monitor";
import { addDomain } from "./monitoring";

const r = Router();
type KeyCtx = { orgId: string; keyId: string; scopes: string[]; name: string };
const ctx = (req: Request) => (req as Request & { apiKey: KeyCtx }).apiKey;

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });

const hits = new Map<string, number[]>();
const RATE = 120; // requests per minute per key

r.use(async (req, res, next) => {
  const raw = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : (req.headers["x-api-key"] as string | undefined);
  if (!raw?.startsWith("cd_live_")) return fail(res, 401, "unauthorized", "Missing or malformed API key");
  const key = await prisma.apiKey.findUnique({ where: { hash: crypto.createHash("sha256").update(raw).digest("hex") } });
  if (!key || key.revokedAt) return fail(res, 401, "unauthorized", "Invalid or revoked API key");
  const now = Date.now();
  const recent = (hits.get(key.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= RATE) {
    res.setHeader("Retry-After", "60");
    return fail(res, 429, "rate_limited", `Rate limit is ${RATE} requests per minute per key`);
  }
  hits.set(key.id, [...recent, now]);
  const { plan } = await planOf(key.orgId);
  if (!plan.api) return fail(res, 403, "plan_required", "The API requires the Growth or Enterprise plan");
  if (!key.lastUsedAt || now - key.lastUsedAt.getTime() > 60_000) await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  (req as Request & { apiKey: KeyCtx }).apiKey = { orgId: key.orgId, keyId: key.id, scopes: key.scopes.split(","), name: key.name };
  next();
});

const needWrite = (req: Request, res: Response, next: NextFunction) =>
  ctx(req).scopes.includes("write") ? next() : fail(res, 403, "insufficient_scope", "This key is read-only");

function present(d: Awaited<ReturnType<typeof prisma.domain.findFirstOrThrow>>) {
  const days = (x: Date | null) => (x ? Math.floor((x.getTime() - Date.now()) / 86_400_000) : null);
  const sslDays = days(d.sslExpiresAt), regDays = days(d.domainExpiresAt);
  return {
    id: d.id, domain: d.hostname, monitoring: d.monitoring, leadDays: d.leadDays,
    ssl: { valid: sslDays !== null ? sslDays >= 0 && d.sslGrade !== "F" : null, expiresAt: d.sslExpiresAt, daysRemaining: sslDays,
      status: sslDays === null ? null : sslDays < 0 ? "expired" : sslDays <= 7 ? "critical" : sslDays <= 30 ? "warning" : "ok", issuer: d.sslIssuer, tlsVersion: d.tlsVersion, grade: d.sslGrade },
    registration: { expiresAt: d.domainExpiresAt, daysRemaining: regDays, registrar: d.registrar,
      status: regDays === null ? null : regDays < 0 ? "expired" : regDays <= 14 ? "critical" : regDays <= 45 ? "warning" : "ok" },
    score: d.score, riskScore: d.riskScore, uptime: d.uptime ? { status: d.uptime, responseMs: d.responseMs } : null,
    scanning: d.scanning, lastCheckedAt: d.lastCheckedAt, lastError: d.lastError, createdAt: d.createdAt,
  };
}

r.get("/me", async (req, res) => {
  const { orgId, scopes, name } = ctx(req);
  const { org, plan } = await planOf(orgId);
  res.json({ organisation: org.name, plan: plan.id, key: { name, scopes }, limits: { domains: plan.domains }, usage: { domains: await prisma.domain.count({ where: { orgId } }) } });
});

r.get("/domains", async (req, res) => {
  const { limit, offset } = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
  const where = { orgId: ctx(req).orgId };
  const [total, rows] = await Promise.all([prisma.domain.count({ where }), prisma.domain.findMany({ where, orderBy: { createdAt: "asc" }, take: limit, skip: offset })]);
  res.json({ data: rows.map(present), pagination: { total, limit, offset, hasMore: offset + rows.length < total } });
});

r.get("/domains/:id", async (req, res) => {
  const d = await prisma.domain.findFirst({ where: { id: String(req.params.id), orgId: ctx(req).orgId } });
  if (!d) return fail(res, 404, "not_found", "Domain not found");
  const findings = await prisma.finding.findMany({ where: { domainId: d.id, status: "open" }, select: { id: true, check: true, severity: true, title: true, detail: true, recommendation: true, firstSeenAt: true, lastSeenAt: true } });
  res.json({ data: { ...present(d), findings } });
});

r.post("/domains", needWrite, async (req, res) => {
  const { domain, leadDays } = z.object({ domain: z.string().min(3), leadDays: z.number().int().optional() }).parse(req.body);
  res.status(201).json({ data: present(await addDomain(ctx(req).orgId, `API key ${ctx(req).name}`, domain, leadDays)) });
});

r.post("/domains/:id/scan", needWrite, async (req, res) => {
  const d = await prisma.domain.findFirst({ where: { id: String(req.params.id), orgId: ctx(req).orgId } });
  if (!d) return fail(res, 404, "not_found", "Domain not found");
  if (d.scanning) return fail(res, 409, "already_exists", "A scan is already running");
  await prisma.domain.update({ where: { id: d.id }, data: { scanning: true } });
  scanDomain(d.id, "api").catch(() => {});
  res.status(202).json({ data: { queued: true } });
});

/** Stops monitoring and deletes all history. Irreversible. */
r.delete("/domains/:id", needWrite, async (req, res) => {
  const d = await prisma.domain.findFirst({ where: { id: String(req.params.id), orgId: ctx(req).orgId } });
  if (!d) return fail(res, 404, "not_found", "Domain not found");
  await prisma.domain.delete({ where: { id: d.id } });
  res.status(204).end();
});

r.get("/findings", async (req, res) => {
  const { status, severity, limit, offset } = z.object({
    status: z.enum(["open", "resolved", "accepted"]).optional(), severity: z.enum(["critical", "high", "medium", "low", "info"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0),
  }).parse(req.query);
  const where = { orgId: ctx(req).orgId, ...(status ? { status } : {}), ...(severity ? { severity } : {}) };
  const [total, rows] = await Promise.all([
    prisma.finding.count({ where }),
    prisma.finding.findMany({ where, include: { domain: { select: { hostname: true } } }, orderBy: { lastSeenAt: "desc" }, take: limit, skip: offset }),
  ]);
  res.json({ data: rows.map(({ domain, orgId: _o, ...f }) => ({ ...f, domain: domain.hostname })), pagination: { total, limit, offset, hasMore: offset + rows.length < total } });
});

r.use((_req, res) => fail(res, 404, "not_found", "Unknown endpoint"));

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) return fail(res, 400, "invalid_request", err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  if (err instanceof PlanError) return fail(res, 403, "limit_reached", err.message);
  if (err?.status) return fail(res, err.status, err.code ?? (err.status === 409 ? "already_exists" : "invalid_request"), err.message);
  if (err instanceof SyntaxError) return fail(res, 400, "invalid_request", "Malformed JSON");
  console.error("[api]", err);
  fail(res, 500, "internal_error", "Internal server error");
};
r.use(onError);

export default r;

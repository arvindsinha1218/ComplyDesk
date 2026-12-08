import { prisma } from "../lib/db";
import { planOf } from "../lib/plans";
import { runChecks, ScanRefused, type CheckId } from "../scanners";
import { compareDns, compareFingerprint, comparePrivacy, compareMixed, compareSubdomains } from "../scanners/stateful";
import { buildFindings, riskScore, securityScore, type FindingDraft, type ScanResults } from "../scanners/score";
import type { CheckResult } from "../scanners";
import { createNotification, dispatch } from "./alerts";

const DAY = 86_400_000;

async function getBaseline<T>(domainId: string, kind: string): Promise<T | null> {
  const b = await prisma.baseline.findUnique({ where: { domainId_kind: { domainId, kind } } });
  return b ? (JSON.parse(b.data) as T) : null;
}
async function setBaseline(domainId: string, kind: string, data: unknown) {
  const json = JSON.stringify(data);
  await prisma.baseline.upsert({ where: { domainId_kind: { domainId, kind } }, update: { data: json }, create: { domainId, kind, data: json } });
}

/** Turns a raw scan plus stored baselines into full results; updates baselines for checks that succeeded. */
async function applyStateful(domainId: string, raw: Awaited<ReturnType<typeof runChecks>>): Promise<ScanResults> {
  const { mixedContent: _m, subdomains: _s, ...stateless } = raw.checks;
  const r: ScanResults = { ...stateless };
  const okc = <T>(d: T): CheckResult<T> => ({ status: "ok", ms: 0, data: d });
  const err = (e: string): CheckResult<never> => ({ status: "error", ms: 0, error: e });

  if (raw.checks.dns?.status === "ok") {
    const { result, baseline } = compareDns(await getBaseline(domainId, "dns"), raw.checks.dns.data!);
    r.dnsChanges = okc(result);
    await setBaseline(domainId, "dns", baseline);
  } else if (raw.checks.dns) r.dnsChanges = err(raw.checks.dns.error ?? "DNS lookup failed");

  if (raw.fingerprint) {
    const { result, baseline } = compareFingerprint(await getBaseline(domainId, "defacement"), raw.fingerprint);
    r.defacement = okc(result);
    await setBaseline(domainId, "defacement", baseline);
  } else r.defacement = err("Homepage could not be fetched over HTTPS");

  if (raw.checks.whois?.status === "ok") {
    const w = raw.checks.whois.data!;
    if (w.privacy !== "unknown") {
      const { result, baseline } = comparePrivacy(await getBaseline(domainId, "whoisPrivacy"), w.privacy);
      r.whoisPrivacy = okc(result);
      await setBaseline(domainId, "whoisPrivacy", baseline);
    } else r.whoisPrivacy = err("Registry does not publish registrant data");
  }

  if (raw.checks.mixedContent?.status === "ok") {
    const d = raw.checks.mixedContent.data!;
    const { result, baseline } = compareMixed(await getBaseline(domainId, "mixedContent"), d.pagesScanned, d.items);
    r.mixedContent = okc(result);
    await setBaseline(domainId, "mixedContent", baseline);
  }

  if (raw.checks.subdomains?.status === "ok") {
    const d = raw.checks.subdomains.data!;
    const cmp = compareSubdomains(await getBaseline(domainId, "subdomains"), d.subdomains.map((s) => s.name));
    r.subdomains = okc({ ...d, newSubdomains: cmp.newSubdomains });
    await setBaseline(domainId, "subdomains", cmp.baseline);
  }
  return r;
}

const running = new Set<string>();

/** Full scan of one monitored domain: checks → findings → snapshot → alerts → history pruning. */
export async function scanDomain(domainId: string, trigger: "schedule" | "manual" | "api" = "schedule") {
  if (running.has(domainId)) return null;
  running.add(domainId);
  const domain = await prisma.domain.update({ where: { id: domainId }, data: { scanning: true } });
  try {
    const { plan } = await planOf(domain.orgId);
    const raw = await runChecks(domain.hostname, { subdomainLimit: plan.subdomains });
    const results = await applyStateful(domain.id, raw);
    const drafts = buildFindings(results);
    const score = securityScore(results);
    const risk = riskScore(results, drafts);
    const ssl = results.ssl?.status === "ok" ? results.ssl.data! : null;
    const whois = results.whois?.status === "ok" ? results.whois.data! : null;
    const uptime = results.uptime?.status === "ok" ? results.uptime.data! : null;

    const run = await prisma.scanRun.create({ data: { domainId: domain.id, trigger, score, riskScore: risk, results: JSON.stringify(results) } });
    const updated = await prisma.domain.update({
      where: { id: domain.id },
      data: {
        score, riskScore: risk, lastCheckedAt: new Date(), lastError: null, scanning: false,
        sslExpiresAt: ssl?.validTo ? new Date(ssl.validTo) : null, sslIssuer: ssl?.issuer ?? null, sslGrade: ssl?.grade ?? null, tlsVersion: ssl?.protocol ?? null,
        domainExpiresAt: whois?.expiresAt ? new Date(whois.expiresAt) : domain.domainExpiresAt, registrar: whois?.registrar ?? domain.registrar,
        uptime: uptime?.status ?? null, responseMs: uptime?.responseMs ?? null,
      },
    });

    const newFindings = await syncFindings(domain.orgId, domain.id, drafts, results);
    await sendAlerts(updated, results, newFindings, run.id);
    await prisma.scanRun.deleteMany({ where: { domainId: domain.id, createdAt: { lt: new Date(Date.now() - plan.historyDays * DAY) } } });
    return run;
  } catch (e) {
    const msg = e instanceof ScanRefused ? e.message : `Scan failed: ${(e as Error).message}`;
    await prisma.domain.update({ where: { id: domain.id }, data: { scanning: false, lastError: msg, lastCheckedAt: new Date() } });
    if (!(e instanceof ScanRefused)) console.error(`[monitor] ${domain.hostname}`, e);
    return null;
  } finally {
    running.delete(domainId);
  }
}

/** Upserts findings; auto-resolves non-event findings that are no longer seen by a check that ran successfully. Returns newly opened findings. */
async function syncFindings(orgId: string, domainId: string, drafts: FindingDraft[], results: ScanResults) {
  const existing = await prisma.finding.findMany({ where: { domainId } });
  const byKey = new Map(existing.map((f) => [f.key, f]));
  const now = new Date();
  const opened: FindingDraft[] = [];
  for (const d of drafts) {
    const prev = byKey.get(d.key);
    if (!prev) {
      await prisma.finding.create({ data: { orgId, domainId, key: d.key, check: d.check, severity: d.severity, title: d.title, detail: d.detail, recommendation: d.recommendation } });
      opened.push(d);
    } else {
      const reopen = prev.status === "resolved";
      await prisma.finding.update({
        where: { id: prev.id },
        data: { severity: d.severity, title: d.title, detail: d.detail, recommendation: d.recommendation, lastSeenAt: now, ...(reopen ? { status: "open", resolvedAt: null } : {}) },
      });
      if (reopen) opened.push(d);
    }
  }
  const seen = new Set(drafts.map((d) => d.key));
  const ran = new Set(Object.entries(results).filter(([, v]) => v?.status === "ok").map(([k]) => k));
  const EVENT_CHECKS = new Set(["dnsChanges", "defacement", "whoisPrivacy", "subdomains"]);
  const toResolve = existing.filter((f) => f.status === "open" && !seen.has(f.key) && !EVENT_CHECKS.has(f.check) && (ran.has(f.check) || f.key === "ssl:error"));
  if (toResolve.length) await prisma.finding.updateMany({ where: { id: { in: toResolve.map((f) => f.id) } }, data: { status: "resolved", resolvedAt: now } });
  return opened;
}

async function sendAlerts(d: { id: string; orgId: string; hostname: string; leadDays: number; score: number | null; riskScore: number | null }, r: ScanResults, opened: FindingDraft[], runId: string) {
  const today = new Date().toISOString().slice(0, 10);
  const domain = { id: d.id, hostname: d.hostname, score: d.score, riskScore: d.riskScore };

  // Expiry reminder: one per domain per day while inside the lead window, until renewed.
  const sslDays = r.ssl?.status === "ok" ? r.ssl.data!.daysRemaining : null;
  const regDays = r.whois?.status === "ok" ? r.whois.data!.daysRemaining : null;
  const lines: string[] = [];
  if (sslDays !== null && sslDays <= d.leadDays) lines.push(sslDays < 0 ? `SSL certificate expired ${-sslDays} day(s) ago` : `SSL certificate expires in ${sslDays} day(s)`);
  if (regDays !== null && regDays <= d.leadDays) lines.push(regDays < 0 ? `Domain registration expired ${-regDays} day(s) ago` : `Domain registration expires in ${regDays} day(s)`);
  if (lines.length && (await createNotification(d.orgId, "expiry", `${d.hostname}: ${lines.join("; ")}`, `expiry:${d.id}:${today}`))) {
    await dispatch(d.orgId, { event: "expiry", title: `⏰ Expiry reminder — ${d.hostname}`, lines, domain });
  }

  const nonExpiry = opened.filter((f) => !["ssl:expiry", "whois:expiry"].includes(f.key));
  const down = nonExpiry.find((f) => f.key === "uptime:down");
  if (down && (await createNotification(d.orgId, "downtime", `${d.hostname} is not responding`, `down:${d.id}:${runId}`))) {
    await dispatch(d.orgId, { event: "downtime", title: `🔴 ${d.hostname} is down`, lines: [down.detail ?? "No response"], domain });
  }
  const dnsChanges = nonExpiry.filter((f) => f.check === "dnsChanges");
  if (dnsChanges.length) {
    await createNotification(d.orgId, "dns_change", `${d.hostname}: ${dnsChanges.map((f) => f.title).join("; ")}`, `dns:${d.id}:${runId}`);
    await dispatch(d.orgId, { event: "dns_change", title: `⚠️ DNS change detected — ${d.hostname}`, lines: dnsChanges.map((f) => `${f.title}: ${f.detail ?? ""}`), domain, findings: dnsChanges });
  }
  // Everything else new from this run: one digest.
  const digest = nonExpiry.filter((f) => f.key !== "uptime:down" && f.check !== "dnsChanges");
  if (digest.length) {
    await createNotification(d.orgId, "findings", `${d.hostname}: ${digest.length} new finding(s) — ${digest.slice(0, 3).map((f) => f.title).join("; ")}`, `findings:${d.id}:${runId}`);
    await dispatch(d.orgId, { event: "findings", title: `🛡️ ${digest.length} new finding(s) — ${d.hostname} (risk ${d.riskScore ?? "?"}/100)`, lines: digest.map((f) => `[${f.severity}] ${f.title}`), domain, findings: digest });
  }
}

// ---------- Scheduler ----------

const INTERVAL_HOURS = Number(process.env.SCAN_INTERVAL_HOURS ?? 24);

/** Scans every monitored domain not checked within the interval, two at a time. */
export async function scanDue() {
  const cutoff = new Date(Date.now() - (INTERVAL_HOURS - 0.5) * 3_600_000);
  const due = await prisma.domain.findMany({ where: { monitoring: true, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: cutoff } }] }, select: { id: true } });
  for (let i = 0; i < due.length; i += 2) await Promise.all(due.slice(i, i + 2).map((d) => scanDomain(d.id, "schedule")));
  if (due.length) console.log(`[monitor] scanned ${due.length} domain(s)`);
}

export function startScheduler() {
  // Reset flags left over from a crash mid-scan.
  prisma.domain.updateMany({ where: { scanning: true }, data: { scanning: false } }).catch(() => {});
  const tick = () => scanDue().catch((e) => console.error("[monitor]", e));
  setTimeout(tick, 20_000).unref();
  setInterval(tick, 30 * 60_000).unref(); // checks every 30 min which domains are due
}

export async function quickScan(host: string, checks: CheckId[], subdomainLimit: number) {
  const raw = await runChecks(host, { checks, subdomainLimit });
  const { mixedContent, subdomains, ...stateless } = raw.checks;
  const results: ScanResults = { ...stateless };
  if (subdomains) results.subdomains = subdomains.status === "ok" ? { ...subdomains, data: { ...subdomains.data!, newSubdomains: [] } } : { ...subdomains, data: undefined };
  if (mixedContent) {
    results.mixedContent = mixedContent.status === "ok"
      ? { ...mixedContent, data: compareMixed(null, mixedContent.data!.pagesScanned, mixedContent.data!.items).result }
      : { ...mixedContent, data: undefined };
  }
  const findings = buildFindings(results);
  return { target: host, scannedAt: raw.scannedAt, score: securityScore(results), riskScore: riskScore(results, findings), results, findings };
}

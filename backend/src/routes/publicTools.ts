import crypto from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { PLANS } from "../lib/plans";
import { normalizeHost, STATELESS_CHECKS, type CheckId } from "../scanners";
import { quickScan } from "../services/monitor";

/**
 * Free tools for anonymous visitors (marketing site). No login, nothing stored.
 * Abuse controls: per-IP rate limits (heavier tools cost more), a global concurrency cap,
 * smaller subdomain limit, and the same SSRF guard as authenticated scans.
 */
const r = Router();

// tool slug → checks it runs, and its "cost" against the per-IP budget
export const PUBLIC_TOOLS: Record<string, { checks: CheckId[]; cost: number }> = {
  "website-security-scan": { checks: [...STATELESS_CHECKS], cost: 4 },
  "ssl-checker": { checks: ["ssl"], cost: 1 },
  "domain-expiry-checker": { checks: ["whois"], cost: 1 },
  "dns-lookup": { checks: ["dns"], cost: 1 },
  "dnssec-checker": { checks: ["dnssec"], cost: 1 },
  "email-security-checker": { checks: ["email"], cost: 1 },
  "security-headers-checker": { checks: ["headers"], cost: 1 },
  "port-scanner": { checks: ["ports"], cost: 2 },
  "blacklist-checker": { checks: ["blacklist"], cost: 1 },
  "website-uptime-checker": { checks: ["uptime"], cost: 1 },
  "mixed-content-checker": { checks: ["mixedContent"], cost: 2 },
  "subdomain-finder": { checks: ["subdomains"], cost: 3 },
};

const BUDGET = Number(process.env.PUBLIC_TOOL_BUDGET ?? 30); // cost units per IP per window
const WINDOW_MS = 15 * 60_000;
const MAX_CONCURRENT = Number(process.env.PUBLIC_TOOL_CONCURRENCY ?? 8);
const usage = new Map<string, { t: number; cost: number }[]>();
let running = 0;

const ipOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? "unknown";

function spend(ip: string, cost: number): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  const hits = (usage.get(ip) ?? []).filter((h) => now - h.t < WINDOW_MS);
  const used = hits.reduce((s, h) => s + h.cost, 0);
  if (used + cost > BUDGET) return { ok: false, retryAfter: Math.ceil((hits[0].t + WINDOW_MS - now) / 1000) };
  hits.push({ t: now, cost });
  usage.set(ip, hits);
  return { ok: true };
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, hits] of usage) if (!hits.some((h) => now - h.t < WINDOW_MS)) usage.delete(ip);
}, WINDOW_MS).unref();

r.post("/tools/scan", async (req, res) => {
  const { tool, target } = z.object({ tool: z.string(), target: z.string().min(3).max(255) }).parse(req.body);
  const def = PUBLIC_TOOLS[tool];
  if (!def) return res.status(404).json({ error: "Unknown tool" });
  const host = normalizeHost(target);
  if (!host) return res.status(400).json({ error: "Enter a valid domain name, e.g. example.com" });
  if (running >= MAX_CONCURRENT) return res.status(503).json({ error: "Our free scanners are busy right now. Please try again in a minute." });
  const quota = spend(ipOf(req), def.cost);
  if (!quota.ok) {
    res.setHeader("Retry-After", String(quota.retryAfter));
    return res.status(429).json({ error: `Free scan limit reached. Try again in ${Math.ceil(quota.retryAfter / 60)} min — or sign up for daily monitoring.` });
  }
  running++;
  try {
    res.json({ tool, ...(await quickScan(host, def.checks, 50)) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  } finally {
    running--;
  }
});

/** Certificate decoder: parses a PEM certificate locally (no network). */
r.post("/tools/decode-cert", (req, res) => {
  const { pem } = z.object({ pem: z.string().min(50).max(20_000) }).parse(req.body);
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  if (!blocks) return res.status(400).json({ error: "Paste a PEM certificate (-----BEGIN CERTIFICATE----- … -----END CERTIFICATE-----)." });
  try {
    const certs = blocks.slice(0, 5).map((b) => {
      const c = new crypto.X509Certificate(b);
      const validTo = new Date(c.validTo);
      const key = c.publicKey;
      const details = key.asymmetricKeyDetails;
      return {
        subject: c.subject.split("\n"), issuer: c.issuer.split("\n"),
        validFrom: new Date(c.validFrom).toISOString(), validTo: validTo.toISOString(),
        daysRemaining: Math.floor((validTo.getTime() - Date.now()) / 86_400_000),
        serialNumber: c.serialNumber, fingerprint256: c.fingerprint256,
        subjectAltName: c.subjectAltName?.split(", ") ?? [],
        keyType: key.asymmetricKeyType, keySize: details?.modulusLength ?? null, curve: details?.namedCurve ?? null,
        isCA: c.ca, selfSigned: c.subject === c.issuer,
        keyUsage: c.keyUsage ?? [],
      };
    });
    res.json({ certificates: certs });
  } catch {
    res.status(400).json({ error: "Could not parse that certificate. Check it is complete and PEM-encoded." });
  }
});

/** Public plan list for the pricing page. */
r.get("/plans", (_req, res) => {
  res.json(Object.values(PLANS).map(({ id, name, priceInr, highlights }) => ({ id, name, priceInr, highlights })));
});

export default r;

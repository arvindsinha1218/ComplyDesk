import crypto from "node:crypto";
import { gradeFromScore, safeFetch, type FetchResult } from "./net";

// ---------- Uptime ----------

export type UptimeResult = { status: "up" | "down"; httpStatus: number | null; responseMs: number | null; performance: "Good" | "Fair" | "Slow" | null; finalUrl: string | null; redirects: number; scheme: "https" | "http" | null; error: string | null };

export async function checkUptime(host: string): Promise<UptimeResult> {
  for (const scheme of ["https", "http"] as const) {
    try {
      const r = await safeFetch(`${scheme}://${host}/`, { maxBytes: 64_000 });
      const up = r.status < 500;
      return {
        status: up ? "up" : "down", httpStatus: r.status, responseMs: r.ms, finalUrl: r.url, redirects: r.redirects.length, scheme, error: up ? null : `HTTP ${r.status}`,
        performance: r.ms < 400 ? "Good" : r.ms < 1500 ? "Fair" : "Slow",
      };
    } catch (e) {
      if (scheme === "http") return { status: "down", httpStatus: null, responseMs: null, performance: null, finalUrl: null, redirects: 0, scheme: null, error: (e as Error).message };
    }
  }
  throw new Error("unreachable");
}

// ---------- Security headers (graded, not just presence-checked) ----------

export type HeaderCheck = { header: string; status: "pass" | "partial" | "fail"; points: number; max: number; value: string | null; advice: string | null };
export type HeadersResult = { url: string; score: number; grade: string; checks: HeaderCheck[] };

export async function checkHeaders(host: string, page?: FetchResult): Promise<HeadersResult> {
  const r = page ?? (await safeFetch(`https://${host}/`, { maxBytes: 200_000 }));
  const h = (k: string) => r.headers.get(k);
  const checks: HeaderCheck[] = [];
  const add = (header: string, max: number, value: string | null, grade: (v: string) => [number, string | null], missing: string) => {
    if (!value) return checks.push({ header, status: "fail", points: 0, max, value: null, advice: missing });
    const [points, advice] = grade(value);
    checks.push({ header, status: points === max ? "pass" : points > 0 ? "partial" : "fail", points, max, value: value.slice(0, 300), advice });
  };

  add("Strict-Transport-Security", 15, h("strict-transport-security"), (v) => {
    const age = Number(/max-age=(\d+)/i.exec(v)?.[1] ?? 0);
    return age >= 15_552_000 ? [15, null] : age > 0 ? [8, "Raise max-age to at least 15552000 (180 days)"] : [0, "max-age is 0 — HSTS is disabled"];
  }, "Add HSTS so browsers never downgrade to HTTP");
  const csp = h("content-security-policy");
  add("Content-Security-Policy", 15, csp, (v) =>
    /'unsafe-inline'|'unsafe-eval'|(^|\s)\*(\s|;|$)/.test(v) ? [8, "Remove 'unsafe-inline' / 'unsafe-eval' / wildcard sources"] : [15, null],
  "Add a Content-Security-Policy to limit script sources (XSS defence)");
  add("X-Frame-Options", 10, h("x-frame-options") ?? (csp && /frame-ancestors/i.test(csp) ? "CSP frame-ancestors" : null), (v) =>
    /deny|sameorigin|frame-ancestors/i.test(v) ? [10, null] : [3, "Use DENY or SAMEORIGIN"], "Add X-Frame-Options or CSP frame-ancestors (clickjacking)");
  add("X-Content-Type-Options", 10, h("x-content-type-options"), (v) => (/nosniff/i.test(v) ? [10, null] : [0, "Value must be nosniff"]), "Add X-Content-Type-Options: nosniff");
  add("Referrer-Policy", 10, h("referrer-policy"), (v) => (/unsafe-url|no-referrer-when-downgrade/i.test(v) ? [3, "Use strict-origin-when-cross-origin or stricter"] : [10, null]), "Add Referrer-Policy: strict-origin-when-cross-origin");
  add("Permissions-Policy", 10, h("permissions-policy"), () => [10, null], "Add Permissions-Policy to disable unused browser features (camera, geolocation…)");
  add("Cross-Origin-Opener-Policy", 5, h("cross-origin-opener-policy"), (v) => (/same-origin/i.test(v) ? [5, null] : [2, "Use same-origin"]), "Add Cross-Origin-Opener-Policy: same-origin");
  add("Cross-Origin-Resource-Policy", 5, h("cross-origin-resource-policy"), () => [5, null], "Add Cross-Origin-Resource-Policy");
  add("Cross-Origin-Embedder-Policy", 5, h("cross-origin-embedder-policy"), () => [5, null], "Add Cross-Origin-Embedder-Policy where compatible");
  const leak = [h("server"), h("x-powered-by"), h("x-aspnet-version")].filter((v) => v && /\d/.test(v)).join(", ");
  checks.push(leak
    ? { header: "Server / X-Powered-By", status: "fail", points: 0, max: 15, value: leak, advice: "Remove version numbers from Server / X-Powered-By headers" }
    : { header: "Server / X-Powered-By", status: "pass", points: 15, max: 15, value: [h("server"), h("x-powered-by")].filter(Boolean).join(", ") || null, advice: null });

  const score = checks.reduce((s, c) => s + c.points, 0);
  return { url: r.url, score, grade: gradeFromScore(score), checks };
}

// ---------- Homepage fingerprint (defacement detection) ----------

export type Fingerprint = { title: string | null; description: string | null; headings: string[]; textHash: string; textLength: number };

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ");
const strip = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export function fingerprint(html: string): Fingerprint {
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<!--[\s\S]*?-->/gi, " ");
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1];
  const desc = /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(body)?.[1] ?? /<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i.exec(body)?.[1];
  const headings = [...body.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((m) => strip(m[1])).filter(Boolean).slice(0, 30);
  // Digits are removed before hashing so counters, dates and timestamps don't read as a change.
  const text = strip(body.replace(/<head[\s\S]*?<\/head>/i, " ")).replace(/\d+/g, "#");
  return {
    title: title ? strip(title) : null, description: desc ? decode(desc).trim() : null, headings,
    textHash: crypto.createHash("sha256").update(text).digest("hex").slice(0, 32), textLength: text.length,
  };
}

// ---------- Mixed content ----------

export type MixedItem = { page: string; resource: string; type: string };
export type MixedContentResult = { pagesScanned: string[]; items: MixedItem[] };

const RESOURCE_RE = /<(script|img|iframe|audio|video|source|embed|object|link|form)\b[^>]*?\s(src|href|data|action)=["'](http:\/\/[^"']+)["']/gi;

function mixedIn(page: string, html: string): MixedItem[] {
  const out: MixedItem[] = [];
  for (const m of html.matchAll(RESOURCE_RE)) {
    const [tag, , url] = [m[1].toLowerCase(), m[2], m[3]];
    if (tag === "link" && !/rel=["'][^"']*(stylesheet|icon|preload|manifest)/i.test(m[0])) continue; // only active/loaded links
    out.push({ page, resource: url, type: tag === "link" ? "stylesheet" : tag === "form" ? "form-action" : tag });
  }
  return out;
}

export async function checkMixedContent(host: string, home?: FetchResult): Promise<MixedContentResult> {
  const first = home ?? (await safeFetch(`https://${host}/`));
  const pages = new Map<string, string>([[first.url, first.body]]);
  const origin = new URL(first.url).origin;
  const candidates = new Set<string>();
  for (const m of first.body.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], first.url);
      if (u.origin === origin && !/\.(pdf|jpg|png|zip|svg)$/i.test(u.pathname)) candidates.add(u.origin + u.pathname);
    } catch { /* ignore bad links */ }
  }
  try {
    const sm = await safeFetch(`${origin}/sitemap.xml`, { maxBytes: 300_000, timeoutMs: 6_000 });
    if (sm.status === 200) for (const m of sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)) if (m[1].startsWith(origin)) candidates.add(m[1].trim());
  } catch { /* no sitemap */ }
  for (const url of [...candidates].filter((u) => !pages.has(u)).slice(0, 5)) {
    try {
      const r = await safeFetch(url, { timeoutMs: 6_000, maxBytes: 600_000 });
      if (r.url.startsWith("https://") && r.status < 400) pages.set(r.url, r.body);
    } catch { /* skip unreachable page */ }
  }
  const items = [...pages].flatMap(([p, html]) => (p.startsWith("https://") ? mixedIn(p, html) : []));
  return { pagesScanned: [...pages.keys()], items: items.slice(0, 200) };
}

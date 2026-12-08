import dns from "node:dns/promises";
import net from "node:net";

/** Thrown when a target resolves to a private/loopback/link-local/metadata address (SSRF protection). */
export class ScanRefused extends Error {}

const allowPrivate = () => process.env.ALLOW_PRIVATE_SCAN === "1";

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || /^fe[89ab]/.test(v);
}

/** Resolves the host and refuses non-public addresses. Returns the resolved addresses. */
export async function assertPublicHost(host: string): Promise<string[]> {
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!addrs.length) throw new Error(`${host} does not resolve`);
  if (!allowPrivate()) {
    const bad = addrs.find(isPrivateIp);
    if (bad) throw new ScanRefused(`${host} resolves to a private or reserved address (${bad}); scanning it is refused`);
  }
  return addrs;
}

const HOST_RE = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;

/** Accepts "https://Example.com/path", "example.com:443" etc. and returns "example.com", or null if invalid. */
export function normalizeHost(input: string): string | null {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/\.$/, "");
  return HOST_RE.test(s) ? s : null;
}

// Second-level suffixes common in India and elsewhere, so RDAP / DNSSEC / email checks use the registrable domain.
const MULTI_SUFFIXES = new Set([
  "co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in", "ac.in", "edu.in", "res.in", "gov.in", "nic.in",
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "com.br", "com.sg", "com.my", "co.za", "com.mx",
]);

export function registrableDomain(host: string): string {
  const parts = host.split(".");
  if (parts.length <= 2) return host;
  const last2 = parts.slice(-2).join(".");
  return MULTI_SUFFIXES.has(last2) ? parts.slice(-3).join(".") : last2;
}

export type FetchResult = { url: string; status: number; headers: Headers; body: string; redirects: string[]; ms: number };

/**
 * fetch() that follows redirects itself (max 5) and re-checks every hop against the SSRF guard.
 * Bodies are capped at `maxBytes`.
 */
export async function safeFetch(url: string, { timeoutMs = 10_000, maxBytes = 1_500_000, method = "GET" } = {}): Promise<FetchResult> {
  const started = Date.now();
  const redirects: string[] = [];
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    const u = new URL(current);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`Unsupported redirect to ${u.protocol}`);
    await assertPublicHost(u.hostname);
    const res = await fetch(current, {
      method, redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "ComplyDesk-Monitor/1.0 (+security scan)", accept: "text/html,application/xhtml+xml,*/*" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      redirects.push(current);
      current = new URL(res.headers.get("location")!, current).toString();
      await res.body?.cancel();
      continue;
    }
    let body = "";
    if (method !== "HEAD" && res.body) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
      }
      await reader.cancel().catch(() => {});
      body = Buffer.concat(chunks).toString("utf8");
    }
    return { url: current, status: res.status, headers: res.headers, body, redirects, ms: Date.now() - started };
  }
  throw new Error("Too many redirects");
}

export const daysBetween = (d: Date | null | undefined) => (d ? Math.floor((d.getTime() - Date.now()) / 86_400_000) : null);

export function gradeFromScore(score: number) {
  return score >= 90 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : score >= 30 ? "D" : "F";
}

export async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out`)), ms); })]).finally(() => clearTimeout(t));
}

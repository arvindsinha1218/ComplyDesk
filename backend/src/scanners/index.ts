import { assertPublicHost, safeFetch, withTimeout, type FetchResult } from "./net";
import { checkSsl, type SslResult } from "./ssl";
import { checkWhois, type WhoisResult } from "./registry";
import { checkDns, checkDnssec, checkEmail, checkBlacklist, type DnsRecords, type DnssecResult, type EmailResult, type BlacklistResult } from "./dns";
import { checkHeaders, checkUptime, checkMixedContent, fingerprint, type HeadersResult, type UptimeResult, type MixedContentResult, type Fingerprint } from "./http";
import { checkPorts, type PortsResult } from "./ports";
import { discoverSubdomains, type SubdomainResult } from "./subdomains";

export { ScanRefused, normalizeHost } from "./net";

export const STATELESS_CHECKS = ["ssl", "whois", "dns", "dnssec", "email", "headers", "ports", "blacklist", "uptime"] as const;
export const STATEFUL_CHECKS = ["dnsChanges", "defacement", "whoisPrivacy", "mixedContent", "subdomains"] as const;
export type CheckId = (typeof STATELESS_CHECKS)[number] | (typeof STATEFUL_CHECKS)[number];

export const CHECK_LABELS: Record<CheckId, string> = {
  ssl: "SSL/TLS certificate", whois: "Domain registration", dns: "DNS records", dnssec: "DNSSEC", email: "Email security (SPF/DKIM/DMARC)",
  headers: "Security headers", ports: "Open ports", blacklist: "Blocklists", uptime: "Uptime",
  dnsChanges: "DNS change monitor", defacement: "Defacement monitor", whoisPrivacy: "WHOIS privacy", mixedContent: "Mixed content", subdomains: "Subdomain discovery",
};

export type CheckResult<T = unknown> = { status: "ok" | "error"; ms: number; data?: T; error?: string };

export type RawScan = {
  target: string; scannedAt: string;
  checks: Partial<{
    ssl: CheckResult<SslResult>; whois: CheckResult<WhoisResult>; dns: CheckResult<DnsRecords>; dnssec: CheckResult<DnssecResult>;
    email: CheckResult<EmailResult>; headers: CheckResult<HeadersResult>; ports: CheckResult<PortsResult>;
    blacklist: CheckResult<BlacklistResult>; uptime: CheckResult<UptimeResult>;
    mixedContent: CheckResult<MixedContentResult>; subdomains: CheckResult<SubdomainResult>;
  }>;
  /** Inputs for stateful comparisons (not results themselves). */
  fingerprint?: Fingerprint | null;
};

async function timed<T>(fn: () => Promise<T>, timeoutMs = 45_000, label = "check"): Promise<CheckResult<T>> {
  const t = Date.now();
  try {
    const data = await withTimeout(fn(), timeoutMs, label);
    return { status: "ok", ms: Date.now() - t, data };
  } catch (e) {
    return { status: "error", ms: Date.now() - t, error: (e as Error).message || String(e) };
  }
}

/**
 * Runs the network checks for one host. Refuses private/reserved targets (throws ScanRefused).
 * `checks` limits which run; stateful checks need their inputs (`mixedContent`, `subdomains`, fingerprint) collected here.
 */
export async function runChecks(host: string, opts: { checks?: CheckId[]; subdomainLimit?: number } = {}): Promise<RawScan> {
  const want = new Set<CheckId>(opts.checks?.length ? opts.checks : [...STATELESS_CHECKS, ...STATEFUL_CHECKS]);
  const addrs = await assertPublicHost(host);
  const ipv4 = addrs.find((a) => a.includes("."));

  // One homepage fetch feeds headers, mixed content and the defacement fingerprint.
  const needPage = want.has("headers") || want.has("mixedContent") || want.has("defacement");
  let page: FetchResult | null = null;
  let pageError: string | null = null;
  if (needPage) {
    try { page = await safeFetch(`https://${host}/`); } catch (e) { pageError = (e as Error).message; }
  }
  const fromPage = <T>(fn: (p: FetchResult) => Promise<T>) => () => (page ? fn(page) : Promise.reject(new Error(pageError ?? "Homepage unavailable over HTTPS")));

  const run = <K extends keyof RawScan["checks"]>(id: K & CheckId, fn: () => Promise<NonNullable<RawScan["checks"][K]>["data"]>, timeoutMs?: number) =>
    want.has(id) ? timed(fn, timeoutMs, id) : Promise.resolve(undefined);

  const [ssl, whois, dns, dnssec, email, headers, ports, blacklist, uptime, mixedContent, subdomains] = await Promise.all([
    run("ssl", () => checkSsl(host)),
    want.has("whois") || want.has("whoisPrivacy") ? timed(() => checkWhois(host)) : undefined,
    want.has("dns") || want.has("dnsChanges") ? timed(() => checkDns(host)) : undefined,
    run("dnssec", () => checkDnssec(host)),
    run("email", () => checkEmail(host)),
    run("headers", fromPage((p) => checkHeaders(host, p))),
    run("ports", () => (ipv4 ? checkPorts(ipv4) : Promise.reject(new Error("No IPv4 address")))),
    run("blacklist", () => checkBlacklist(host)),
    run("uptime", () => checkUptime(host)),
    run("mixedContent", fromPage((p) => checkMixedContent(host, p)), 60_000),
    run("subdomains", () => discoverSubdomains(host, opts.subdomainLimit ?? 50), 90_000),
  ]);
  // whois / dns also feed the whoisPrivacy / dnsChanges comparisons, so they're collected whenever either is wanted.
  const checks = Object.fromEntries(
    Object.entries({ ssl, whois, dns, dnssec, email, headers, ports, blacklist, uptime, mixedContent, subdomains }).filter(([, v]) => v),
  ) as RawScan["checks"];

  return {
    target: host, scannedAt: new Date().toISOString(), checks,
    fingerprint: want.has("defacement") && page && page.status < 400 ? fingerprint(page.body) : null,
  };
}

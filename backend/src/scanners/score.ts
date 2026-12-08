import crypto from "node:crypto";
import type { CheckResult, RawScan } from "./index";
import type { DnsChangesResult, DefacementResult, PrivacyResult, MixedTrackResult } from "./stateful";
import type { SubdomainResult } from "./subdomains";

/** Everything a scan produced, as stored on a ScanRun. */
export type ScanResults = Omit<RawScan["checks"], "mixedContent" | "subdomains"> & {
  dnsChanges?: CheckResult<DnsChangesResult>;
  defacement?: CheckResult<DefacementResult>;
  whoisPrivacy?: CheckResult<PrivacyResult>;
  mixedContent?: CheckResult<MixedTrackResult>;
  subdomains?: CheckResult<SubdomainResult & { newSubdomains: string[] }>;
};

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type FindingDraft = {
  key: string; check: string; severity: Severity; title: string; detail?: string; recommendation?: string;
  /** Event findings (a change happened) stay open until someone resolves them; others auto-resolve when no longer seen. */
  event?: boolean;
};

const ok = <T>(r?: CheckResult<T>) => (r?.status === "ok" ? r.data : undefined);
const short = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 10);

/** Composite security score 0–100 (higher is better). Checks that errored are left out rather than counted as failures. */
export function securityScore(r: ScanResults): number {
  const parts: [number, number][] = []; // [weight, 0..1]
  const ssl = ok(r.ssl);
  if (ssl) {
    let v = !ssl.trusted || ssl.status === "expired" ? 0 : ({ "A+": 1, A: 0.95, B: 0.75, C: 0.5, D: 0.3 } as Record<string, number>)[ssl.grade] ?? 0;
    if (ssl.status === "critical") v *= 0.5; else if (ssl.status === "warning") v *= 0.85;
    parts.push([25, v]);
  } else if (r.ssl) parts.push([25, 0]); // no TLS at all is a real failure
  const w = ok(r.whois);
  if (w) parts.push([10, w.status === "expired" ? 0 : w.status === "critical" ? 0.4 : w.status === "warning" ? 0.8 : 1]);
  const ds = ok(r.dnssec);
  if (ds) parts.push([5, ds.status === "signed-valid" ? 1 : ds.status === "unsigned" ? 0.5 : 0]);
  const em = ok(r.email);
  if (em) parts.push([15, em.score / 100]);
  const hd = ok(r.headers);
  if (hd) parts.push([15, hd.score / 100]);
  const pt = ok(r.ports);
  if (pt) parts.push([10, Math.max(0, 1 - pt.open.reduce((s, p) => s + (p.risk === "high" ? 0.4 : 0.15), 0))]);
  const bl = ok(r.blacklist);
  if (bl) parts.push([10, bl.reputation === "listed" ? 0 : bl.reputation === "clean" ? 1 : 0.7]);
  const up = ok(r.uptime);
  if (up) parts.push([10, up.status === "up" ? 1 : 0]);
  const total = parts.reduce((s, [w]) => s + w, 0);
  return total ? Math.round((parts.reduce((s, [w, v]) => s + w * v, 0) / total) * 100) : 0;
}

const RISK_WEIGHT: Record<Severity, number> = { critical: 40, high: 20, medium: 8, low: 2, info: 0 };

/** Risk 0–100: 0 = no problem found; 100 = expired/untrusted certificate or expired registration. Uptime doesn't move risk. */
export function riskScore(r: ScanResults, findings: FindingDraft[]): number {
  const ssl = ok(r.ssl), w = ok(r.whois);
  if ((ssl && (ssl.status === "expired" || ssl.status === "untrusted")) || w?.status === "expired") return 100;
  return Math.min(95, findings.filter((f) => f.check !== "uptime").reduce((s, f) => s + RISK_WEIGHT[f.severity], 0));
}

export function buildFindings(r: ScanResults): FindingDraft[] {
  const f: FindingDraft[] = [];
  const push = (d: FindingDraft) => f.push(d);

  // SSL/TLS
  if (r.ssl?.status === "error") push({ key: "ssl:error", check: "ssl", severity: "high", title: "TLS handshake failed", detail: r.ssl.error, recommendation: "Serve HTTPS with a valid certificate on port 443." });
  const ssl = ok(r.ssl);
  if (ssl) {
    if (!ssl.trusted) push({ key: "ssl:untrusted", check: "ssl", severity: "critical", title: ssl.hostnameMatch ? "Certificate is not trusted" : "Certificate does not match the hostname", detail: ssl.error ?? undefined, recommendation: "Install a certificate from a public CA covering this hostname, with the full chain." });
    if (ssl.status === "expired") push({ key: "ssl:expiry", check: "ssl", severity: "critical", title: "SSL certificate has expired", detail: `Expired ${-ssl.daysRemaining!} day(s) ago`, recommendation: "Renew and deploy the certificate now." });
    else if (ssl.status === "critical") push({ key: "ssl:expiry", check: "ssl", severity: "high", title: `SSL certificate expires in ${ssl.daysRemaining} day(s)`, detail: `Valid until ${ssl.validTo?.slice(0, 10)} (${ssl.issuer})`, recommendation: "Renew the certificate this week; check auto-renewal." });
    else if (ssl.status === "warning") push({ key: "ssl:expiry", check: "ssl", severity: "medium", title: `SSL certificate expires in ${ssl.daysRemaining} days`, detail: `Valid until ${ssl.validTo?.slice(0, 10)} (${ssl.issuer})`, recommendation: "Schedule renewal." });
    if (ssl.legacyProtocols?.length) push({ key: "ssl:legacy", check: "ssl", severity: "medium", title: `Legacy TLS accepted (${ssl.legacyProtocols.join(", ")})`, recommendation: "Disable TLS 1.0/1.1 — PCI DSS and RBI guidance require TLS 1.2+." });
    if (["C", "D"].includes(ssl.grade)) push({ key: "ssl:grade", check: "ssl", severity: "high", title: `Weak TLS configuration (grade ${ssl.grade}, ${ssl.protocol})`, recommendation: "Enable TLS 1.2 and 1.3." });
  }

  // Domain registration
  const w = ok(r.whois);
  if (w) {
    if (w.status === "expired") push({ key: "whois:expiry", check: "whois", severity: "critical", title: "Domain registration has expired", detail: `Expired ${w.expiresAt?.slice(0, 10)}`, recommendation: "Renew with your registrar immediately before the domain is released." });
    else if (w.status === "critical") push({ key: "whois:expiry", check: "whois", severity: "high", title: `Domain expires in ${w.daysRemaining} days`, detail: `Registrar: ${w.registrar ?? "unknown"}`, recommendation: "Renew now and enable auto-renew." });
    else if (w.status === "warning") push({ key: "whois:expiry", check: "whois", severity: "medium", title: `Domain expires in ${w.daysRemaining} days`, detail: `Registrar: ${w.registrar ?? "unknown"}`, recommendation: "Renew and enable auto-renew." });
    if (w.statuses.some((s) => /hold/i.test(s))) push({ key: "whois:hold", check: "whois", severity: "high", title: "Domain is on hold", detail: w.statuses.join(", "), recommendation: "Contact your registrar — a hold stops the domain resolving." });
    if (w.statuses.length && !w.statuses.some((s) => /client ?transfer ?prohibited/i.test(s))) push({ key: "whois:lock", check: "whois", severity: "low", title: "Registrar transfer lock is off", recommendation: "Enable clientTransferProhibited to prevent domain hijacking." });
  }

  // DNSSEC
  const ds = ok(r.dnssec);
  if (ds?.status === "signed-invalid") push({ key: "dnssec:invalid", check: "dnssec", severity: "high", title: "DNSSEC validation fails", detail: "Validating resolvers may refuse to resolve this domain.", recommendation: "Fix the DS / DNSKEY mismatch at your registrar and DNS host." });
  if (ds?.status === "unsigned") push({ key: "dnssec:unsigned", check: "dnssec", severity: "low", title: "DNSSEC is not enabled", recommendation: "Enable DNSSEC signing at your DNS provider and publish the DS record." });

  // Email
  const em = ok(r.email);
  if (em) {
    if (!em.spf.present) push({ key: "email:spf", check: "email", severity: "medium", title: "No SPF record", recommendation: `Publish "v=spf1 include:<your mail provider> -all".` });
    else if (em.spf.issues.length) push({ key: "email:spf", check: "email", severity: "medium", title: "SPF record has problems", detail: em.spf.issues.join("; "), recommendation: "Use a single SPF record ending in -all or ~all, within 10 lookups." });
    if (!em.dmarc.present) push({ key: "email:dmarc", check: "email", severity: "high", title: "No DMARC record — domain can be spoofed", recommendation: `Publish _dmarc TXT "v=DMARC1; p=quarantine; rua=mailto:dmarc@${em.domain}" and move to p=reject.` });
    else if (em.dmarc.issues.length) push({ key: "email:dmarc", check: "email", severity: em.dmarc.policy === "none" ? "medium" : "low", title: "DMARC policy is weak", detail: em.dmarc.issues.join("; "), recommendation: "Move to p=quarantine, then p=reject, with rua reporting." });
    if (!em.dkim.found.length) push({ key: "email:dkim", check: "email", severity: "low", title: "No DKIM key found on common selectors", detail: `Checked: ${em.dkim.checked.join(", ")}`, recommendation: "Enable DKIM signing with your mail provider (it may use a custom selector)." });
  }

  // Headers
  const hd = ok(r.headers);
  for (const c of hd?.checks ?? []) {
    if (c.status === "pass") continue;
    const important = ["Strict-Transport-Security", "Content-Security-Policy"].includes(c.header);
    push({ key: `headers:${c.header.toLowerCase()}`, check: "headers", severity: c.status === "fail" && important ? "medium" : "low", title: c.status === "fail" ? `${c.header} ${c.header.includes("/") ? "discloses versions" : "missing"}` : `${c.header} is weak`, detail: c.value ?? undefined, recommendation: c.advice ?? undefined });
  }

  // Ports
  for (const p of ok(r.ports)?.open ?? []) push({ key: `ports:${p.port}`, check: "ports", severity: p.risk, title: `Port ${p.port} (${p.service}) is open to the internet`, recommendation: "Close it at the firewall / security group, or restrict to a VPN or allow-list." });

  // Blacklists
  const bl = ok(r.blacklist);
  if (bl?.reputation === "listed") push({ key: "blacklist:listed", check: "blacklist", severity: "high", title: `IP ${bl.ip} is on ${bl.listedCount} blocklist(s)`, detail: bl.lists.filter((l) => l.status === "listed").map((l) => l.list).join(", "), recommendation: "Find the cause (compromised host, open relay), fix it and request delisting." });

  // Uptime (reported, but doesn't affect risk)
  const up = ok(r.uptime);
  if (up?.status === "down") push({ key: "uptime:down", check: "uptime", severity: "high", title: "Site is not responding", detail: up.error ?? undefined, recommendation: "Check the web server, load balancer and DNS." });

  // Stateful
  const dc = ok(r.dnsChanges);
  for (const c of dc?.changes ?? []) {
    push({
      key: `dnsChanges:${c.type}:${short(JSON.stringify(c))}`, check: "dnsChanges", event: true, severity: c.critical ? "critical" : "medium",
      title: `${c.type} records changed${c.critical ? " — possible DNS hijack" : ""}`,
      detail: [c.added.length && `added: ${c.added.join(", ")}`, c.removed.length && `removed: ${c.removed.join(", ")}`].filter(Boolean).join(" · "),
      recommendation: "Confirm this change was planned. If not, lock your registrar/DNS account, rotate credentials and revert.",
    });
  }
  const df = ok(r.defacement);
  if (df?.changed) push({ key: `defacement:${df.current.textHash}`, check: "defacement", event: true, severity: df.severity!, title: `Homepage content changed (${df.changedFields.join(", ")})`, detail: df.changedFields.includes("title") ? `Title: "${df.previous?.title}" → "${df.current.title}"` : undefined, recommendation: "Confirm the change was a planned release; investigate immediately if not." });
  const wp = ok(r.whoisPrivacy);
  if (wp?.disabled) push({ key: "whoisPrivacy:disabled", check: "whoisPrivacy", event: true, severity: "high", title: "WHOIS privacy protection was disabled", detail: "Registrant contact details are now public.", recommendation: "Re-enable privacy / redaction with your registrar." });
  const mc = ok(r.mixedContent);
  if (mc?.items.length) push({ key: "mixedContent:present", check: "mixedContent", severity: "medium", title: `${mc.items.length} insecure (http://) resource(s) on HTTPS pages`, detail: mc.items.slice(0, 5).map((i) => i.resource).join(", "), recommendation: "Load every script, stylesheet, image and form over HTTPS." });
  const sd = ok(r.subdomains);
  if (sd?.newSubdomains.length) push({ key: `subdomains:new:${short(sd.newSubdomains.join(","))}`, check: "subdomains", event: true, severity: "low", title: `${sd.newSubdomains.length} new subdomain(s) discovered`, detail: sd.newSubdomains.slice(0, 20).join(", "), recommendation: "Confirm each is expected, inventoried and monitored (shadow IT check)." });

  return f;
}

import dns from "node:dns/promises";
import { gradeFromScore, registrableDomain } from "./net";

// ---------- DNS records ----------

export type DnsRecords = { A: string[]; AAAA: string[]; MX: string[]; TXT: string[]; NS: string[]; CNAME: string[]; SOA: string | null; PTR: string[] };

const settle = async <T>(p: Promise<T>, fallback: T) => { try { return await p; } catch { return fallback; } };

export async function checkDns(host: string): Promise<DnsRecords> {
  const apex = registrableDomain(host);
  const [A, AAAA, MX, TXT, NS, CNAME, SOA] = await Promise.all([
    settle(dns.resolve4(host), [] as string[]),
    settle(dns.resolve6(host), [] as string[]),
    settle(dns.resolveMx(host).then((r) => r.sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${m.exchange.toLowerCase()}`)), [] as string[]),
    settle(dns.resolveTxt(host).then((r) => r.map((parts) => parts.join(""))), [] as string[]),
    settle(dns.resolveNs(apex).then((r) => r.map((n) => n.toLowerCase())), [] as string[]),
    settle(dns.resolveCname(host).then((r) => r.map((n) => n.toLowerCase())), [] as string[]),
    settle(dns.resolveSoa(apex).then((s) => `${s.nsname} ${s.hostmaster} ${s.serial}`), null),
  ]);
  if (!A.length && !AAAA.length && !CNAME.length) throw new Error(`${host} has no A, AAAA or CNAME record`);
  const PTR = A[0] ? await settle(dns.reverse(A[0]), [] as string[]) : [];
  const sort = (x: string[]) => [...new Set(x)].sort();
  return { A: sort(A), AAAA: sort(AAAA), MX, TXT: sort(TXT), NS: sort(NS), CNAME, SOA, PTR };
}

// ---------- DNSSEC (via DNS-over-HTTPS, which reports the validating resolver's AD flag) ----------

export type DnssecResult = { domain: string; status: "signed-valid" | "signed-invalid" | "unsigned"; hasDS: boolean; hasDNSKEY: boolean };

async function doh(name: string, type: string) {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}&do=1`, {
    headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`DNS-over-HTTPS query failed (${res.status})`);
  return (await res.json()) as { Status: number; AD?: boolean; Answer?: { type: number; data: string }[] };
}

export async function checkDnssec(host: string): Promise<DnssecResult> {
  const domain = registrableDomain(host);
  const [ds, key, soa] = await Promise.all([doh(domain, "DS"), doh(domain, "DNSKEY"), doh(domain, "SOA")]);
  const hasDS = !!ds.Answer?.some((a) => a.type === 43);
  const hasDNSKEY = !!key.Answer?.some((a) => a.type === 48);
  let status: DnssecResult["status"] = "unsigned";
  if (hasDS) status = soa.Status === 2 ? "signed-invalid" : soa.AD ? "signed-valid" : "signed-invalid";
  return { domain, status, hasDS, hasDNSKEY };
}

// ---------- Email security: SPF, DKIM, DMARC ----------

export type EmailResult = {
  domain: string; score: number; grade: string;
  spf: { present: boolean; records: string[]; allQualifier: string | null; lookups: number; issues: string[] };
  dmarc: { present: boolean; record: string | null; policy: string | null; subdomainPolicy: string | null; rua: boolean; pct: number | null; issues: string[] };
  dkim: { found: string[]; checked: string[] };
};

const DKIM_SELECTORS = ["default", "google", "selector1", "selector2", "k1", "k2", "s1", "s2", "mail", "dkim", "smtp", "mandrill", "zoho", "amazonses"];

export async function checkEmail(host: string): Promise<EmailResult> {
  const domain = registrableDomain(host);
  const txt = (name: string) => settle(dns.resolveTxt(name).then((r) => r.map((p) => p.join(""))), [] as string[]);

  const spfRecords = (await txt(domain)).filter((t) => /^v=spf1\b/i.test(t));
  const spfIssues: string[] = [];
  let allQualifier: string | null = null;
  let lookups = 0;
  if (spfRecords.length > 1) spfIssues.push("Multiple SPF records — receivers treat this as a permanent error");
  if (spfRecords[0]) {
    const terms = spfRecords[0].split(/\s+/);
    lookups = terms.filter((t) => /^[+~?-]?(include:|a\b|a:|mx\b|mx:|ptr|exists:|redirect=)/i.test(t)).length;
    allQualifier = terms.find((t) => /^[+~?-]?all$/i.test(t))?.replace(/all/i, "") || (terms.some((t) => /^all$/i.test(t)) ? "+" : null);
    if (lookups > 10) spfIssues.push(`SPF needs ${lookups} DNS lookups (limit is 10)`);
    if (allQualifier === "+" || allQualifier === "?") spfIssues.push(`"${allQualifier}all" lets anyone send as this domain`);
    if (!allQualifier && !/redirect=/i.test(spfRecords[0])) spfIssues.push("SPF has no 'all' mechanism");
  }

  const dmarcRec = (await txt(`_dmarc.${domain}`)).find((t) => /^v=DMARC1/i.test(t)) ?? null;
  const tag = (k: string) => dmarcRec?.match(new RegExp(`(?:^|;)\\s*${k}=([^;]+)`, "i"))?.[1].trim().toLowerCase() ?? null;
  const policy = tag("p");
  const pct = tag("pct") ? Number(tag("pct")) : null;
  const dmarcIssues: string[] = [];
  if (dmarcRec && policy === "none") dmarcIssues.push("DMARC policy is p=none (monitoring only — spoofed mail is still delivered)");
  if (dmarcRec && !tag("rua")) dmarcIssues.push("No aggregate report address (rua)");
  if (pct !== null && pct < 100) dmarcIssues.push(`DMARC applies to only ${pct}% of mail`);

  const dkimFound = (
    await Promise.all(DKIM_SELECTORS.map(async (s) => ((await txt(`${s}._domainkey.${domain}`)).some((t) => /p=/i.test(t)) ? s : null)))
  ).filter(Boolean) as string[];

  let score = 0;
  if (spfRecords.length === 1) score += allQualifier === "-" ? 30 : allQualifier === "~" ? 25 : 10;
  else if (spfRecords.length > 1) score += 5;
  if (lookups > 10) score -= 10;
  if (dmarcRec) score += policy === "reject" ? 50 : policy === "quarantine" ? 40 : 15;
  if (dkimFound.length) score += 20;
  score = Math.max(0, Math.min(100, score));

  return {
    domain, score, grade: gradeFromScore(score),
    spf: { present: spfRecords.length > 0, records: spfRecords, allQualifier, lookups, issues: spfIssues },
    dmarc: { present: !!dmarcRec, record: dmarcRec, policy, subdomainPolicy: tag("sp"), rua: !!tag("rua"), pct, issues: dmarcIssues },
    dkim: { found: dkimFound, checked: DKIM_SELECTORS },
  };
}

// ---------- DNS blocklists ----------

export type BlacklistResult = {
  ip: string; reputation: "clean" | "listed" | "unknown"; listedCount: number; checkedCount: number; errorCount: number;
  lists: { list: string; status: "listed" | "not_listed" | "error"; detail?: string }[];
};

const DNSBLS = ["zen.spamhaus.org", "bl.spamcop.net", "b.barracudacentral.org", "dnsbl-1.uceprotect.net"];

export async function checkBlacklist(host: string): Promise<BlacklistResult> {
  const [ip] = await dns.resolve4(host);
  if (!ip) throw new Error("No IPv4 address to check");
  const rev = ip.split(".").reverse().join(".");
  const lists = await Promise.all(DNSBLS.map(async (list) => {
    try {
      const answers = await dns.resolve4(`${rev}.${list}`);
      // 127.255.255.x = refusal (e.g. Spamhaus blocks queries from large public resolvers) — not an answer.
      if (answers.some((a) => a.startsWith("127.255.255.") || !a.startsWith("127."))) return { list, status: "error" as const, detail: `refused (${answers[0]})` };
      return { list, status: "listed" as const, detail: answers.join(", ") };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOTFOUND" || code === "ENODATA") return { list, status: "not_listed" as const };
      return { list, status: "error" as const, detail: code ?? "lookup failed" };
    }
  }));
  const listedCount = lists.filter((l) => l.status === "listed").length;
  const errorCount = lists.filter((l) => l.status === "error").length;
  const answered = lists.length - errorCount;
  return {
    ip, listedCount, errorCount, checkedCount: lists.length, lists,
    reputation: listedCount ? "listed" : answered >= lists.length / 2 ? "clean" : "unknown",
  };
}

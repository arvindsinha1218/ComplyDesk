import dns from "node:dns/promises";
import { registrableDomain } from "./net";

export type Subdomain = { name: string; sources: ("ct" | "dns")[]; resolves: boolean | null };
export type SubdomainResult = { domain: string; total: number; ctAvailable: boolean; subdomains: Subdomain[] };

const COMMON = ["www", "mail", "api", "app", "dev", "staging", "stage", "test", "uat", "qa", "admin", "portal", "vpn", "remote", "beta", "cdn", "blog", "shop", "m", "ftp", "git", "gitlab", "jira", "jenkins", "grafana", "status", "docs", "auth", "sso", "pay", "payments", "dashboard", "internal", "intranet", "webmail", "smtp", "ns1", "ns2"];

/** Certificate Transparency logs (crt.sh) + a common-prefix DNS probe. */
export async function discoverSubdomains(host: string, limit: number): Promise<SubdomainResult> {
  const domain = registrableDomain(host);
  const found = new Map<string, Set<"ct" | "dns">>();
  const add = (n: string, src: "ct" | "dns") => {
    const name = n.trim().toLowerCase().replace(/^\*\./, "");
    if (!name.endsWith(`.${domain}`) || name.includes("*") || name.includes(" ")) return;
    (found.get(name) ?? found.set(name, new Set()).get(name)!).add(src);
  };

  let ctAvailable = true;
  try {
    const res = await fetch(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json&exclude=expired`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(String(res.status));
    const rows = (await res.json()) as { name_value: string }[];
    for (const r of rows) for (const n of r.name_value.split("\n")) add(n, "ct");
  } catch {
    // crt.sh is often slow or rate-limited — fall back to CertSpotter's free CT API.
    try {
      const res = await fetch(`https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(domain)}&include_subdomains=true&expand=dns_names`, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(String(res.status));
      for (const row of (await res.json()) as { dns_names?: string[] }[]) for (const n of row.dns_names ?? []) add(n, "ct");
    } catch {
      ctAvailable = false; // the DNS probe below still runs
    }
  }

  await Promise.all(COMMON.map(async (p) => {
    try { if ((await dns.resolve4(`${p}.${domain}`)).length) add(`${p}.${domain}`, "dns"); } catch { /* not present */ }
  }));

  const names = [...found.keys()].sort().slice(0, limit);
  const subdomains: Subdomain[] = [];
  // Resolve in small batches to see which CT-only names are live.
  for (let i = 0; i < names.length; i += 20) {
    subdomains.push(...(await Promise.all(names.slice(i, i + 20).map(async (name) => {
      const sources = [...found.get(name)!];
      if (sources.includes("dns")) return { name, sources, resolves: true };
      try { return { name, sources, resolves: (await dns.resolve4(name)).length > 0 }; } catch { return { name, sources, resolves: false }; }
    }))));
  }
  return { domain, total: found.size, ctAvailable, subdomains };
}

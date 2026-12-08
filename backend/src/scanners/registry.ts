import { daysBetween, registrableDomain } from "./net";

export type WhoisResult = {
  domain: string; registrar: string | null; createdAt: string | null; expiresAt: string | null; daysRemaining: number | null;
  statuses: string[]; nameservers: string[];
  privacy: "protected" | "exposed" | "unknown";
  registrant: { name: string | null; org: string | null; country: string | null } | null;
  status: "ok" | "warning" | "critical" | "expired" | "unknown";
};

type Vcard = [string, Record<string, unknown>, string, unknown][];
type Entity = { roles?: string[]; vcardArray?: [string, Vcard]; remarks?: { title?: string; description?: string[] }[]; entities?: Entity[] };

function vcardField(e: Entity | undefined, field: string): string | null {
  const row = e?.vcardArray?.[1]?.find((r) => r[0] === field);
  if (!row) return null;
  const v = row[3];
  if (field === "adr" && Array.isArray(v)) return (v[v.length - 1] as string) || null;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function findRole(entities: Entity[] | undefined, role: string): Entity | undefined {
  for (const e of entities ?? []) {
    if (e.roles?.includes(role)) return e;
    const nested = findRole(e.entities, role);
    if (nested) return nested;
  }
}

const PRIVACY_RE = /redact|privacy|private|proxy|protect|withheld|not disclosed|gdpr|data protected|contact privacy|whoisguard/i;

// IANA's RDAP bootstrap file maps each TLD to its registry's RDAP server. Cached for a day.
let bootstrap: { at: number; map: Map<string, string> } | null = null;
async function rdapBase(tld: string): Promise<string | null> {
  if (!bootstrap || Date.now() - bootstrap.at > 86_400_000) {
    try {
      const j = (await (await fetch("https://data.iana.org/rdap/dns.json", { signal: AbortSignal.timeout(10_000) })).json()) as { services: [string[], string[]][] };
      const map = new Map<string, string>();
      for (const [tlds, urls] of j.services) for (const t of tlds) map.set(t.toLowerCase(), urls.find((u) => u.startsWith("https://")) ?? urls[0]);
      bootstrap = { at: Date.now(), map };
    } catch {
      return null;
    }
  }
  return bootstrap.map.get(tld) ?? null;
}

const HEADERS = { accept: "application/rdap+json, application/json", "user-agent": "ComplyDesk-Monitor/1.0" };

/** Domain registration via RDAP (the structured successor to WHOIS): the TLD registry's server from IANA's bootstrap, falling back to rdap.org. */
export async function checkWhois(host: string): Promise<WhoisResult> {
  const domain = registrableDomain(host);
  const base = await rdapBase(domain.split(".").pop()!);
  let res = base ? await fetch(`${base.replace(/\/?$/, "/")}domain/${domain}`, { signal: AbortSignal.timeout(15_000), headers: HEADERS }).catch(() => null) : null;
  if (!res || (!res.ok && res.status !== 404)) res = await fetch(`https://rdap.org/domain/${domain}`, { signal: AbortSignal.timeout(15_000), headers: HEADERS });
  if (res.status === 404) throw new Error(`No RDAP record for ${domain}`);
  if (!res.ok) throw new Error(`RDAP lookup failed (${res.status})`);
  const j = (await res.json()) as {
    events?: { eventAction: string; eventDate: string }[]; status?: string[]; entities?: Entity[];
    nameservers?: { ldhName?: string }[]; remarks?: { title?: string; description?: string[] }[];
  };
  const ev = (a: string) => j.events?.find((e) => e.eventAction === a)?.eventDate ?? null;
  const expiresAt = ev("expiration");
  const days = daysBetween(expiresAt ? new Date(expiresAt) : null);
  const registrarEnt = findRole(j.entities, "registrar");
  const registrantEnt = findRole(j.entities, "registrant");

  const rName = vcardField(registrantEnt, "fn");
  const rOrg = vcardField(registrantEnt, "org");
  const remarks = [...(j.remarks ?? []), ...(registrantEnt?.remarks ?? [])].map((r) => `${r.title ?? ""} ${(r.description ?? []).join(" ")}`).join(" ");
  let privacy: WhoisResult["privacy"];
  if (!registrantEnt) privacy = PRIVACY_RE.test(remarks) ? "protected" : "unknown";
  else if (PRIVACY_RE.test(`${rName ?? ""} ${rOrg ?? ""} ${remarks}`) || (!rName && !rOrg)) privacy = "protected";
  else privacy = "exposed";

  return {
    domain, registrar: vcardField(registrarEnt, "fn"), createdAt: ev("registration"), expiresAt, daysRemaining: days,
    statuses: j.status ?? [], nameservers: (j.nameservers ?? []).map((n) => (n.ldhName ?? "").toLowerCase()).filter(Boolean),
    privacy,
    registrant: privacy === "exposed" ? { name: rName, org: rOrg, country: vcardField(registrantEnt, "adr") } : null,
    status: days === null ? "unknown" : days < 0 ? "expired" : days <= 14 ? "critical" : days <= 45 ? "warning" : "ok",
  };
}

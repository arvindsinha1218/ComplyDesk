import type { ReactNode } from "react";
import { Badge } from "./ui";
import { fmtDate } from "../lib/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type CheckResult = { status: "ok" | "error"; ms: number; data?: any; error?: string };
export type ScanResults = Record<string, CheckResult | undefined>;
export type Finding = { id?: string; key: string; check: string; severity: string; title: string; detail?: string | null; recommendation?: string | null; status?: string; taskId?: string | null; firstSeenAt?: string; lastSeenAt?: string };

export const CHECK_LABELS: Record<string, string> = {
  ssl: "SSL/TLS certificate", whois: "Domain registration", dns: "DNS records", dnssec: "DNSSEC", email: "Email security",
  headers: "Security headers", ports: "Open ports", blacklist: "Blocklists", uptime: "Uptime",
  dnsChanges: "DNS change monitor", defacement: "Defacement monitor", whoisPrivacy: "WHOIS privacy", mixedContent: "Mixed content", subdomains: "Subdomains",
};
const ORDER = Object.keys(CHECK_LABELS);

const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-3 py-0.5"><span className="text-slate-500">{k}</span><span className="text-right text-slate-800">{v ?? "—"}</span></div>
);
const days = (n: number | null | undefined) => (n == null ? "—" : n < 0 ? `expired ${-n}d ago` : `${n} days`);
const stateBadge = (s: string) => <Badge value={({ ok: "compliant", warning: "expiring", critical: "expired", expired: "expired", untrusted: "rejected", unknown: "pending" } as Record<string, string>)[s] ?? s} />;

function body(id: string, d: any): ReactNode {
  switch (id) {
    case "ssl": return <>
      <Row k="Status" v={stateBadge(d.status)} /><Row k="Expires" v={`${fmtDate(d.validTo)} (${days(d.daysRemaining)})`} />
      <Row k="Issuer" v={d.issuer} /><Row k="Protocol / grade" v={`${d.protocol} · ${d.grade}`} />
      <Row k="Trusted chain / hostname" v={`${d.trusted ? "yes" : "no"} / ${d.hostnameMatch ? "match" : "mismatch"}`} />
      <Row k="Legacy TLS" v={d.legacyProtocols === null ? "could not test" : d.legacyProtocols.length ? d.legacyProtocols.join(", ") : "refused ✓"} />
      {d.error && <div className="mt-1 text-xs text-red-600">{d.error}</div>}
    </>;
    case "whois": return <>
      <Row k="Status" v={stateBadge(d.status)} /><Row k="Expires" v={d.expiresAt ? `${fmtDate(d.expiresAt)} (${days(d.daysRemaining)})` : "not published"} />
      <Row k="Registrar" v={d.registrar} /><Row k="Created" v={fmtDate(d.createdAt)} /><Row k="Privacy" v={d.privacy} />
      <Row k="Transfer lock" v={d.statuses.some((s: string) => /transfer ?prohibited/i.test(s)) ? "on ✓" : "off"} />
    </>;
    case "dns": return <>
      {(["A", "AAAA", "CNAME", "MX", "NS"] as const).map((t) => <Row key={t} k={t} v={d[t].length ? d[t].join(", ") : "—"} />)}
      <Row k="TXT" v={`${d.TXT.length} record(s)`} /><Row k="PTR" v={d.PTR.join(", ") || "—"} />
    </>;
    case "dnssec": return <><Row k="Status" v={<Badge value={d.status === "signed-valid" ? "compliant" : d.status === "unsigned" ? "pending" : "rejected"} />} /><Row k="Detail" v={d.status} /><Row k="DS / DNSKEY" v={`${d.hasDS ? "yes" : "no"} / ${d.hasDNSKEY ? "yes" : "no"}`} /></>;
    case "email": return <>
      <Row k="Grade" v={`${d.grade} (${d.score}/100)`} />
      <Row k="SPF" v={d.spf.present ? `${d.spf.allQualifier ?? ""}all · ${d.spf.lookups} lookups` : "missing"} />
      <Row k="DMARC" v={d.dmarc.present ? `p=${d.dmarc.policy}${d.dmarc.rua ? " · rua ✓" : ""}` : "missing"} />
      <Row k="DKIM" v={d.dkim.found.join(", ") || "not found"} />
      {[...d.spf.issues, ...d.dmarc.issues].map((i: string) => <div key={i} className="mt-1 text-xs text-amber-700">• {i}</div>)}
    </>;
    case "headers": return <>
      <Row k="Grade" v={`${d.grade} (${d.score}/100)`} />
      {d.checks.map((c: any) => <div key={c.header} className="flex items-center justify-between gap-2 py-0.5"><span className="truncate text-slate-600" title={c.value ?? ""}>{c.header}</span><span className={c.status === "pass" ? "text-emerald-600" : c.status === "partial" ? "text-amber-600" : "text-red-600"}>{c.points}/{c.max}</span></div>)}
    </>;
    case "ports": return d.open.length
      ? <>{d.open.map((p: any) => <Row key={p.port} k={`${p.port} ${p.service}`} v={<Badge kind="severity" value={p.risk} />} />)}<div className="mt-1 text-xs text-slate-500">{d.checked} ports checked on {d.ip}</div></>
      : <div className="text-emerald-700">No unexpected open ports ({d.checked} checked on {d.ip})</div>;
    case "blacklist": return <>
      <Row k="Reputation" v={<Badge value={d.reputation === "clean" ? "compliant" : d.reputation === "listed" ? "rejected" : "pending"} />} /><Row k="IP" v={d.ip} />
      {d.lists.map((l: any) => <Row key={l.list} k={l.list} v={l.status.replace("_", " ")} />)}
    </>;
    case "uptime": return <><Row k="Status" v={<Badge value={d.status === "up" ? "compliant" : "rejected"} />} /><Row k="HTTP" v={d.httpStatus} /><Row k="Response" v={d.responseMs != null ? `${d.responseMs} ms (${d.performance})` : null} /><Row k="Redirects" v={d.redirects} /><Row k="Final URL" v={<span className="break-all">{d.finalUrl}</span>} /></>;
    case "dnsChanges": return d.baselineCreated ? <div className="text-slate-500">Baseline recorded — changes show from the next scan.</div>
      : d.changes.length ? d.changes.map((c: any) => <div key={c.type} className="py-0.5"><b className={c.critical ? "text-red-600" : ""}>{c.type}</b> {c.added.length > 0 && <span className="text-emerald-700">+{c.added.join(", ")} </span>}{c.removed.length > 0 && <span className="text-red-600">−{c.removed.join(", ")}</span>}</div>)
      : <div className="text-emerald-700">No changes since last scan</div>;
    case "defacement": return d.baselineCreated ? <div className="text-slate-500">Baseline fingerprint recorded.</div> : <>
      <Row k="Changed" v={d.changed ? d.changedFields.join(", ") : "no"} /><Row k="Title" v={d.current.title} /><Row k="Headings" v={d.current.headings.length} />
    </>;
    case "whoisPrivacy": return <><Row k="Current" v={d.current} /><Row k="Previous" v={d.previous ?? "—"} />{d.disabled && <div className="mt-1 text-xs font-medium text-red-600">Privacy was disabled since the last scan</div>}</>;
    case "mixedContent": return d.items.length
      ? <>{d.items.slice(0, 8).map((i: any) => <div key={i.page + i.resource} className="truncate py-0.5 text-xs" title={`${i.page} → ${i.resource}`}><span className="text-slate-500">{i.type}</span> {i.resource}</div>)}<div className="mt-1 text-xs text-slate-500">{d.pagesScanned.length} page(s) scanned</div></>
      : <div className="text-emerald-700">No insecure resources on {d.pagesScanned.length} page(s)</div>;
    case "subdomains": return <>
      <Row k="Found" v={`${d.total}${d.ctAvailable ? "" : " (CT logs unavailable)"}`} />
      {d.newSubdomains?.length > 0 && <Row k="New" v={<span className="text-amber-700">{d.newSubdomains.length}</span>} />}
      <div className="mt-1 max-h-40 overflow-y-auto text-xs">{d.subdomains.map((s: any) => <div key={s.name} className="flex justify-between gap-2"><span className={d.newSubdomains?.includes(s.name) ? "font-medium text-amber-700" : ""}>{s.name}</span><span className="text-slate-400">{s.sources.join("+")}{s.resolves === false ? " · no DNS" : ""}</span></div>)}</div>
    </>;
  }
  return <pre className="text-xs">{JSON.stringify(d, null, 2)}</pre>;
}

export default function CheckCards({ results, findings }: { results: ScanResults; findings: Finding[] }) {
  const ids = ORDER.filter((id) => results[id]);
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {ids.map((id) => {
        const r = results[id]!;
        const f = findings.filter((x) => x.check === id && x.status !== "resolved");
        const worst = ["critical", "high", "medium", "low"].find((s) => f.some((x) => x.severity === s));
        return (
          <div key={id} className="card p-4 text-sm">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">{CHECK_LABELS[id]}</div>
              {r.status === "error" ? <Badge value="pending" /> : worst ? <Badge kind="severity" value={worst} /> : <Badge value="compliant" />}
            </div>
            {r.status === "error" ? <div className="text-slate-500">Could not check: {r.error}</div> : body(id, r.data)}
          </div>
        );
      })}
    </div>
  );
}

export function FindingsList({ findings, actions }: { findings: Finding[]; actions?: (f: Finding) => ReactNode }) {
  if (!findings.length) return <div className="card p-6 text-center text-sm text-emerald-700">No findings — nothing needs attention.</div>;
  return (
    <div className="card divide-y divide-slate-100">
      {findings.map((f) => (
        <div key={f.id ?? f.key} className={`flex flex-wrap items-start gap-3 px-4 py-3 text-sm ${f.status && f.status !== "open" ? "opacity-60" : ""}`}>
          <Badge kind="severity" value={f.severity} />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-slate-900">{f.title} {f.status && f.status !== "open" && <span className="ml-1 text-xs font-normal text-slate-500">({f.status})</span>}</div>
            {f.detail && <div className="mt-0.5 break-words text-xs text-slate-500">{f.detail.length > 240 ? `${f.detail.slice(0, 240)}…` : f.detail}</div>}
            {f.recommendation && <div className="mt-0.5 text-xs text-teal-800">→ {f.recommendation}</div>}
            {f.firstSeenAt && <div className="mt-0.5 text-[11px] text-slate-400">{CHECK_LABELS[f.check]} · first seen {fmtDate(f.firstSeenAt)}</div>}
          </div>
          {actions?.(f)}
        </div>
      ))}
    </div>
  );
}

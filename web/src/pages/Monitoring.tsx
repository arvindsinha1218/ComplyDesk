import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Download, Loader2 } from "lucide-react";
import { api, daysUntil, download } from "../lib/api";
import { useMe } from "../components/Layout";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader, Stat } from "../components/ui";

export type DomainRow = {
  id: string; hostname: string; monitoring: boolean; leadDays: number; scanning: boolean; score: number | null; riskScore: number | null;
  sslExpiresAt: string | null; sslGrade: string | null; tlsVersion: string | null; domainExpiresAt: string | null; uptime: string | null; responseMs: number | null;
  lastCheckedAt: string | null; lastError: string | null; openFindings: Record<string, number>;
};
type List = { plan: { domains: number; leadTimes: number[]; historyDays: number; subdomains: number }; domains: DomainRow[] };

export const riskTone = (r: number | null) => (r == null ? "text-slate-400" : r >= 60 ? "text-red-600" : r >= 20 ? "text-amber-600" : "text-emerald-600");
export const scoreTone = (s: number | null) => (s == null ? "text-slate-400" : s >= 85 ? "text-emerald-600" : s >= 60 ? "text-amber-600" : "text-red-600");

function ExpiryCell({ date, warn, crit, extra }: { date: string | null; warn: number; crit: number; extra?: string | null }) {
  const d = daysUntil(date);
  if (d === null) return <span className="text-slate-400">—</span>;
  const cls = d < 0 ? "text-red-600 font-medium" : d <= crit ? "text-red-600" : d <= warn ? "text-amber-600" : "text-slate-700";
  return <span className={cls}>{d < 0 ? `expired` : `${d}d`}{extra && <span className="ml-1 text-xs text-slate-400">{extra}</span>}</span>;
}

const SEV_CHIP: Record<string, string> = { critical: "bg-red-100 text-red-700", high: "bg-orange-100 text-orange-700", medium: "bg-amber-100 text-amber-700", low: "bg-slate-100 text-slate-600" };
export const SevCount = ({ sev, n }: { sev: string; n: number }) => <span title={`${n} ${sev}`} className={`rounded px-1.5 text-xs font-medium tabular-nums ${SEV_CHIP[sev]}`}>{n} {sev[0].toUpperCase()}</span>;

export default function Monitoring() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = !["AUDITOR", "VIEWER"].includes(me?.role ?? "");
  const [adding, setAdding] = useState(false);
  const { data, isLoading } = useQuery<List>({
    queryKey: ["domains"], queryFn: () => api("/monitoring/domains"),
    refetchInterval: (q) => (q.state.data?.domains.some((d) => d.scanning) ? 4000 : false),
  });
  const rescan = useMutation({ mutationFn: (id: string) => api(`/monitoring/domains/${id}/scan`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["domains"] }) });
  const domains = data?.domains ?? [];
  const needsAction = domains.filter((d) => (d.riskScore ?? 0) >= 20 || d.uptime === "down");

  return (
    <div>
      <PageHeader title="Domain monitoring" subtitle="Daily checks of certificates, registration, DNS, email security, headers, ports, blocklists and uptime"
        actions={<>
          <button className="btn-ghost" onClick={() => download("/monitoring/findings/export?format=csv", "complydesk-findings.csv")}><Download className="h-4 w-4" />Findings CSV</button>
          {canWrite && <button className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add domain</button>}
        </>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Domains" value={`${domains.length}`} hint={data ? `of ${data.plan.domains} on your plan` : undefined} />
        <Stat label="Healthy" value={domains.filter((d) => d.lastCheckedAt).length - needsAction.length} tone="green" />
        <Stat label="Needs action" value={needsAction.length} tone={needsAction.length ? "red" : "slate"} />
        <Stat label="Certs expiring ≤ 30d" value={domains.filter((d) => (daysUntil(d.sslExpiresAt) ?? 999) <= 30).length} tone="amber" />
      </div>
      <div className="card overflow-x-auto">
        {isLoading ? <Empty>Loading…</Empty> : !domains.length ? <Empty>No domains yet. Add your website, API and payment domains to start daily monitoring.</Empty> : (
          <table className="w-full">
            <thead className="bg-slate-50"><tr>
              <th className="th">Domain</th><th className="th">Score</th><th className="th">Risk</th><th className="th">SSL</th><th className="th">Registration</th><th className="th">Uptime</th><th className="th">Open findings</th><th className="th">Checked</th><th className="th" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {domains.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="td"><Link to={`/monitoring/${d.id}`} className="font-medium text-teal-700 hover:underline">{d.hostname}</Link>{!d.monitoring && <span className="ml-2 text-xs text-slate-400">paused</span>}
                    {d.lastError && <div className="max-w-xs truncate text-xs text-red-600" title={d.lastError}>{d.lastError}</div>}</td>
                  <td className={`td font-semibold tabular-nums ${scoreTone(d.score)}`}>{d.score ?? "—"}</td>
                  <td className={`td font-semibold tabular-nums ${riskTone(d.riskScore)}`}>{d.riskScore ?? "—"}</td>
                  <td className="td whitespace-nowrap"><ExpiryCell date={d.sslExpiresAt} warn={30} crit={7} extra={d.sslGrade} /></td>
                  <td className="td whitespace-nowrap"><ExpiryCell date={d.domainExpiresAt} warn={45} crit={14} /></td>
                  <td className="td">{d.uptime ? <Badge value={d.uptime === "up" ? "compliant" : "rejected"} /> : "—"}{d.responseMs != null && <span className="ml-1 text-xs text-slate-400">{d.responseMs}ms</span>}</td>
                  <td className="td"><div className="flex gap-1">{(["critical", "high", "medium", "low"] as const).filter((s) => d.openFindings[s]).map((s) => <SevCount key={s} sev={s} n={d.openFindings[s]} />)}{!Object.keys(d.openFindings).length && d.lastCheckedAt && <span className="text-xs text-emerald-600">none</span>}</div></td>
                  <td className="td whitespace-nowrap text-xs text-slate-500">{d.scanning ? <span className="flex items-center gap-1 text-teal-700"><Loader2 className="h-3 w-3 animate-spin" />scanning</span> : d.lastCheckedAt ? new Date(d.lastCheckedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "pending"}</td>
                  <td className="td text-right">{canWrite && <button className="btn-ghost px-2" title="Re-check now" disabled={d.scanning || rescan.isPending} onClick={() => rescan.mutate(d.id)}><RefreshCw className="h-4 w-4" /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {adding && data && <AddDomain leadTimes={data.plan.leadTimes} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddDomain({ leadTimes, onClose }: { leadTimes: number[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [hostname, setHostname] = useState("");
  const [leadDays, setLeadDays] = useState(leadTimes.includes(30) ? 30 : leadTimes[0]);
  const add = useMutation({ mutationFn: () => api("/monitoring/domains", { method: "POST", json: { hostname, leadDays } }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["domains"] }); onClose(); } });
  return (
    <Modal open onClose={onClose} title="Add a domain to monitor">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Field label="Domain or hostname"><input className="input" placeholder="pay.example.in" value={hostname} onChange={(e) => setHostname(e.target.value)} required autoFocus /></Field>
        <Field label="Alert me before certificate / registration expiry">
          <select className="input" value={leadDays} onChange={(e) => setLeadDays(Number(e.target.value))}>{leadTimes.map((d) => <option key={d} value={d}>{d} days</option>)}</select>
        </Field>
        <p className="text-xs text-slate-500">The first scan starts immediately and then runs every 24 hours. Private and internal addresses are refused.</p>
        <ErrorText error={add.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={add.isPending}>Add & scan</button></div>
      </form>
    </Modal>
  );
}

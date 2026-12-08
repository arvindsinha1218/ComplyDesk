import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, RefreshCw, FileCheck2, Trash2, Loader2, Check, EyeOff, ListPlus, RotateCcw, Copy } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { useMe } from "../components/Layout";
import { ErrorText, PageHeader, Stat } from "../components/ui";
import CheckCards, { FindingsList, type Finding, type ScanResults } from "../components/CheckCards";
import { riskTone, scoreTone, type DomainRow } from "./Monitoring";

type Detail = {
  domain: Omit<DomainRow, "openFindings"> & { badgeToken: string; registrar: string | null; sslIssuer: string | null };
  leadTimes: number[]; historyDays: number;
  latest: { id: string; createdAt: string; score: number; riskScore: number; results: ScanResults } | null;
  history: { id: string; createdAt: string; score: number; riskScore: number; trigger: string }[];
  findings: (Finding & { id: string; status: string })[];
};

export default function DomainDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = !["AUDITOR", "VIEWER"].includes(me?.role ?? "");
  const [showClosed, setShowClosed] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const { data, error } = useQuery<Detail>({
    queryKey: ["domain", id], queryFn: () => api(`/monitoring/domains/${id}`),
    refetchInterval: (q) => (q.state.data?.domain.scanning ? 3000 : false),
  });
  const refresh = () => ["domain", "domains", "tasks", "documents", "framework", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const scan = useMutation({ mutationFn: () => api(`/monitoring/domains/${id}/scan`, { method: "POST" }), onSuccess: refresh });
  const patch = useMutation({ mutationFn: (json: { leadDays?: number; monitoring?: boolean }) => api(`/monitoring/domains/${id}`, { method: "PATCH", json }), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api(`/monitoring/domains/${id}`, { method: "DELETE" }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["domains"] }); nav("/monitoring"); } });
  const evidence = useMutation({
    mutationFn: () => api<{ linked: string[] }>(`/monitoring/domains/${id}/evidence`, { method: "POST" }),
    onSuccess: (r) => { setMsg(`Scan report saved to Documents${r.linked.length ? ` and linked to ${r.linked.join(", ")} for review` : ""}.`); refresh(); },
  });
  const setStatus = useMutation({ mutationFn: ({ fid, status }: { fid: string; status: string }) => api(`/monitoring/findings/${fid}`, { method: "PATCH", json: { status } }), onSuccess: refresh });
  const toTask = useMutation({ mutationFn: (fid: string) => api(`/monitoring/findings/${fid}/task`, { method: "POST" }), onSuccess: () => { setMsg("Remediation task created — see Remediation."); refresh(); } });

  if (error) return <ErrorText error={error} />;
  if (!data) return <div className="text-sm text-slate-500">Loading…</div>;
  const { domain: d, latest } = data;
  const open = data.findings.filter((f) => f.status === "open");
  const closed = data.findings.filter((f) => f.status !== "open");
  const badgeUrl = `${location.origin}/api/public/badge/${d.badgeToken}.svg`;
  const chart = data.history.map((h) => ({ date: new Date(h.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }), score: h.score, risk: h.riskScore }));

  return (
    <div>
      <Link to="/monitoring" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" />All domains</Link>
      <PageHeader title={d.hostname}
        subtitle={<>{d.scanning ? <span className="inline-flex items-center gap-1 text-teal-700"><Loader2 className="h-3 w-3 animate-spin" />Scanning — this takes up to a minute</span> : d.lastCheckedAt ? `Last checked ${new Date(d.lastCheckedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : "Not scanned yet"}
          {!d.monitoring && " · daily monitoring paused"}</>}
        actions={canWrite && <>
          <button className="btn-ghost" disabled={!latest || evidence.isPending} onClick={() => evidence.mutate()} title="Save the latest scan as a compliance evidence document"><FileCheck2 className="h-4 w-4" />Save as evidence</button>
          <button className="btn-ghost text-red-600" onClick={() => confirm(`Stop monitoring ${d.hostname} and delete its scan history and findings?`) && del.mutate()}><Trash2 className="h-4 w-4" /></button>
          <button className="btn-primary" disabled={d.scanning || scan.isPending} onClick={() => scan.mutate()}><RefreshCw className={`h-4 w-4 ${d.scanning ? "animate-spin" : ""}`} />Re-check now</button>
        </>} />
      {d.lastError && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{d.lastError}</div>}
      {msg && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</div>}
      <ErrorText error={scan.error ?? evidence.error ?? patch.error ?? setStatus.error ?? toTask.error} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Security score" value={<span className={scoreTone(d.score)}>{d.score ?? "—"}<span className="text-sm text-slate-400">/100</span></span>} hint="Weighted across all checks" />
        <Stat label="Risk score" value={<span className={riskTone(d.riskScore)}>{d.riskScore ?? "—"}</span>} hint="0 = no open issues · 100 = outage risk" />
        <Stat label="Open findings" value={open.length} tone={open.some((f) => f.severity === "critical" || f.severity === "high") ? "red" : open.length ? "amber" : "green"} />
        <div className="card p-4 text-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Settings</div>
          <label className="mt-2 flex items-center justify-between gap-2"><span className="text-slate-600">Expiry alert lead time</span>
            <select className="input w-auto py-1 text-xs" disabled={!canWrite} value={d.leadDays} onChange={(e) => patch.mutate({ leadDays: Number(e.target.value) })}>
              {[...new Set([...data.leadTimes, d.leadDays])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} days</option>)}
            </select></label>
          <label className="mt-2 flex items-center justify-between gap-2"><span className="text-slate-600">Daily monitoring</span>
            <input type="checkbox" disabled={!canWrite} checked={d.monitoring} onChange={(e) => patch.mutate({ monitoring: e.target.checked })} /></label>
        </div>
      </div>

      {chart.length > 1 && (
        <div className="card mt-4 p-4">
          <div className="mb-2 text-sm font-semibold text-slate-900">Score history <span className="font-normal text-slate-400">· last {data.historyDays} days</span></div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ left: -20, right: 8, top: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} /><Tooltip />
                <Line type="monotone" dataKey="score" name="Security score" stroke="#0d9488" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="risk" name="Risk score" stroke="#dc2626" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <h2 className="mb-2 mt-6 flex items-center justify-between text-sm font-semibold text-slate-900">
        <span>Findings ({open.length} open)</span>
        {closed.length > 0 && <button className="text-xs font-normal text-teal-700 hover:underline" onClick={() => setShowClosed(!showClosed)}>{showClosed ? "Hide" : "Show"} {closed.length} resolved / accepted</button>}
      </h2>
      <FindingsList findings={showClosed ? data.findings : open} actions={canWrite ? (f) => (
        <div className="flex gap-1">
          {f.status === "open" ? <>
            {!f.taskId && <button className="btn-ghost px-2 py-1 text-xs" title="Create a remediation task" onClick={() => toTask.mutate(f.id!)}><ListPlus className="h-3.5 w-3.5" />Task</button>}
            {f.taskId && <Link to="/tasks" className="btn-ghost px-2 py-1 text-xs">Task ↗</Link>}
            <button className="btn-ghost px-2 py-1 text-xs" title="Mark fixed" onClick={() => setStatus.mutate({ fid: f.id!, status: "resolved" })}><Check className="h-3.5 w-3.5" />Resolve</button>
            <button className="btn-ghost px-2 py-1 text-xs" title="Accept the risk (won't alert again)" onClick={() => setStatus.mutate({ fid: f.id!, status: "accepted" })}><EyeOff className="h-3.5 w-3.5" />Accept</button>
          </> : <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setStatus.mutate({ fid: f.id!, status: "open" })}><RotateCcw className="h-3.5 w-3.5" />Reopen</button>}
        </div>
      ) : undefined} />

      <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-900">Check results {latest && <span className="font-normal text-slate-400">· {fmtDate(latest.createdAt)}</span>}</h2>
      {latest ? <CheckCards results={latest.results} findings={data.findings} /> : <div className="card p-6 text-center text-sm text-slate-500">{d.scanning ? "First scan in progress…" : "No scan yet."}</div>}

      <div className="card mt-6 p-4 text-sm">
        <div className="mb-2 font-semibold text-slate-900">Security badge</div>
        <p className="mb-3 text-slate-500">Show your live security grade on your website or trust page. The badge shows only the grade and score — no findings.</p>
        <div className="flex flex-wrap items-center gap-4">
          <img src={badgeUrl} alt="Security badge" className="h-5" />
          <code className="min-w-0 flex-1 truncate rounded bg-slate-50 px-2 py-1 text-xs">{`<img src="${badgeUrl}" alt="${d.hostname} security grade">`}</code>
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => navigator.clipboard.writeText(`<img src="${badgeUrl}" alt="${d.hostname} security grade">`)}><Copy className="h-3.5 w-3.5" />Copy</button>
        </div>
      </div>
    </div>
  );
}

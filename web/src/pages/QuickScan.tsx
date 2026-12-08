import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Radar, Loader2, Plus } from "lucide-react";
import { api } from "../lib/api";
import { useMe } from "../components/Layout";
import { ErrorText, PageHeader, Stat } from "../components/ui";
import CheckCards, { CHECK_LABELS, FindingsList, type Finding, type ScanResults } from "../components/CheckCards";
import { riskTone, scoreTone } from "./Monitoring";

const CHECKS = ["ssl", "whois", "dns", "dnssec", "email", "headers", "ports", "blacklist", "uptime", "mixedContent", "subdomains"];
const DEFAULT = CHECKS.filter((c) => c !== "mixedContent" && c !== "subdomains");
type Result = { target: string; scannedAt: string; score: number; riskScore: number; results: ScanResults; findings: Finding[] };

export default function QuickScan() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = !["AUDITOR", "VIEWER"].includes(me?.role ?? "");
  const [target, setTarget] = useState("");
  const [checks, setChecks] = useState<string[]>(DEFAULT);
  const [added, setAdded] = useState(false);
  const scan = useMutation({ mutationFn: () => api<Result>("/monitoring/quick-scan", { method: "POST", json: { target, checks } }), onSuccess: () => setAdded(false) });
  const monitor = useMutation({ mutationFn: (hostname: string) => api("/monitoring/domains", { method: "POST", json: { hostname } }), onSuccess: () => { setAdded(true); qc.invalidateQueries({ queryKey: ["domains"] }); } });
  const r = scan.data;
  const toggle = (c: string) => setChecks((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  return (
    <div>
      <PageHeader title="Security scan" subtitle="Run an on-demand external scan of any domain — a vendor, a new acquisition or your own site. Nothing is stored." />
      {!canWrite ? <div className="card p-6 text-sm text-slate-500">Your role has read-only access.</div> : (
        <form className="card p-4" onSubmit={(e) => { e.preventDefault(); scan.mutate(); }}>
          <div className="flex flex-wrap gap-2">
            <input className="input min-w-0 flex-1" placeholder="example.in or https://pay.example.in" value={target} onChange={(e) => setTarget(e.target.value)} required />
            <button className="btn-primary" disabled={scan.isPending || !checks.length}>{scan.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}{scan.isPending ? "Scanning…" : "Scan"}</button>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
            {CHECKS.map((c) => <label key={c} className="flex items-center gap-1.5"><input type="checkbox" checked={checks.includes(c)} onChange={() => toggle(c)} />{CHECK_LABELS[c]}</label>)}
          </div>
          <p className="mt-2 text-xs text-slate-400">Only scan domains you own or are authorised to assess. Port checks make plain TCP connections to 15 common service ports. Limit: 30 scans per hour.</p>
          <ErrorText error={scan.error} />
        </form>
      )}

      {r && (
        <div className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-900">{r.target}</h2>
            {canWrite && (added ? <span className="text-sm text-emerald-700">Added to daily monitoring ✓</span>
              : <button className="btn-ghost" disabled={monitor.isPending} onClick={() => monitor.mutate(r.target)}><Plus className="h-4 w-4" />Monitor daily</button>)}
          </div>
          <ErrorText error={monitor.error} />
          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            <Stat label="Security score" value={<span className={scoreTone(r.score)}>{r.score}<span className="text-sm text-slate-400">/100</span></span>} />
            <Stat label="Risk score" value={<span className={riskTone(r.riskScore)}>{r.riskScore}</span>} />
            <Stat label="Findings" value={r.findings.length} tone={r.findings.some((f) => f.severity === "critical" || f.severity === "high") ? "red" : r.findings.length ? "amber" : "green"} />
          </div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Findings</h3>
          <FindingsList findings={r.findings} />
          <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-900">Check results</h3>
          <CheckCards results={r.results} findings={r.findings} />
        </div>
      )}
    </div>
  );
}

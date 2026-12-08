import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, daysUntil, fmtDate, type ReqStatus } from "../lib/api";
import { Badge, Empty, PageHeader, Progress, Stat } from "../components/ui";
import { SevCount, riskTone } from "./Monitoring";

type MonSummary = { total: number; healthy: number; needsAction: number; certsExpiring: number; domainsExpiring: number; down: number; openFindings: Record<string, number>; worst: { id: string; hostname: string; riskScore: number | null; uptime: string | null }[] };

function MonitoringCard() {
  const { data: m } = useQuery<MonSummary>({ queryKey: ["domains", "summary"], queryFn: () => api("/monitoring/summary") });
  if (!m) return null;
  return (
    <div className="card mt-6 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">Domain monitoring</h2>
        <Link to="/monitoring" className="text-sm text-teal-700 hover:underline">{m.total ? "View all" : "Add your first domain"} →</Link>
      </div>
      {!m.total ? <p className="text-sm text-slate-500">Monitor SSL certificates, domain registration, DNS, email security, headers, open ports and uptime daily — and save each scan as PCI DSS / ISO 27001 evidence.</p> : (
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div><div className="text-2xl font-semibold text-emerald-600">{m.healthy}</div><div className="text-xs text-slate-500">healthy</div></div>
            <div><div className={`text-2xl font-semibold ${m.needsAction ? "text-red-600" : "text-slate-900"}`}>{m.needsAction}</div><div className="text-xs text-slate-500">need action</div></div>
            <div><div className={`text-2xl font-semibold ${m.certsExpiring + m.domainsExpiring ? "text-amber-600" : "text-slate-900"}`}>{m.certsExpiring + m.domainsExpiring}</div><div className="text-xs text-slate-500">expiring ≤ 30d</div></div>
            <div className="col-span-3 flex justify-center gap-1">{(["critical", "high", "medium", "low"] as const).filter((s) => m.openFindings[s]).map((s) => <SevCount key={s} sev={s} n={m.openFindings[s]} />)}</div>
          </div>
          <ul className="divide-y divide-slate-100">
            {m.worst.map((d) => <li key={d.id} className="flex justify-between py-1.5"><Link to={`/monitoring/${d.id}`} className="text-teal-700 hover:underline">{d.hostname}</Link><span className={`font-semibold ${riskTone(d.riskScore)}`}>{d.uptime === "down" ? "down" : `risk ${d.riskScore}`}</span></li>)}
            {!m.worst.length && <li className="py-1.5 text-emerald-700">All domains healthy</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

type Dash = {
  score: number;
  frameworks: { id: string; name: string; shortName: string; readiness: number; coverage: number; counts: Record<ReqStatus, number>; applicable: number; auditDate: string | null; gaps: { id: string; ref: string; title: string; status: string }[] }[];
  stats: { documents: number; missingEvidence: number; inReview: number; openTasks: number; overdueTasks: number; expired: number; expiring30: number };
  expiring: { id: string; title: string; category: string; expiresAt: string }[];
  overdue: { id: string; title: string; severity: string; dueDate: string; assignee: string | null }[];
  tasksBySeverity: { severity: string; count: number }[];
  activity: { id: string; actor: string; action: string; detail: string | null; createdAt: string }[];
};

export default function Dashboard() {
  const { data, isLoading } = useQuery<Dash>({ queryKey: ["dashboard"], queryFn: () => api("/dashboard") });
  if (isLoading || !data) return <div className="text-sm text-slate-500">Loading…</div>;
  const { stats } = data;
  return (
    <div>
      <PageHeader title="Compliance overview" subtitle="Readiness across every framework you track" />
      {!data.frameworks.length && (
        <div className="card mb-6 p-6 text-sm">No frameworks enabled yet. <Link to="/frameworks" className="text-teal-700 underline">Choose your frameworks</Link> to start tracking evidence.</div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Audit readiness" value={`${data.score}%`} tone={data.score >= 85 ? "green" : data.score >= 60 ? "amber" : "red"} hint="Average across frameworks" />
        <Stat label="Missing / expired evidence" value={stats.missingEvidence} tone={stats.missingEvidence ? "red" : "green"} hint={`${stats.inReview} awaiting review`} />
        <Stat label="Expiring ≤ 30 days" value={stats.expiring30} tone={stats.expiring30 ? "amber" : "slate"} hint={`${stats.expired} already expired`} />
        <Stat label="Open remediation" value={stats.openTasks} tone={stats.overdueTasks ? "red" : "slate"} hint={`${stats.overdueTasks} overdue`} />
      </div>
      <MonitoringCard />

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {data.frameworks.map((f) => (
          <Link to={`/frameworks/${f.id}`} key={f.id} className="card block p-5 transition hover:border-teal-300">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-900">{f.name}</div>
                <div className="text-xs text-slate-500">{f.auditDate ? `Audit ${fmtDate(f.auditDate)} · ${daysUntil(f.auditDate)} days` : "No audit date set"}</div>
              </div>
              <div className="text-2xl font-semibold tabular-nums">{f.readiness}%</div>
            </div>
            <div className="mt-3"><Progress value={f.readiness} /></div>
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600">
              <span>✅ {f.counts.compliant} compliant</span><span>🔎 {f.counts.in_review} in review</span>
              <span>⏳ {f.counts.expired} expired</span><span>❌ {f.counts.missing} missing</span>
            </div>
            {f.gaps.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
                Top gaps: {f.gaps.slice(0, 3).map((g) => `${g.ref} ${g.title}`).join(" · ")}
              </div>
            )}
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="card">
          <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Expiring documents (90 days)</div>
          {!data.expiring.length ? <Empty>Nothing expiring soon</Empty> : (
            <ul className="divide-y divide-slate-100">
              {data.expiring.map((d) => {
                const days = daysUntil(d.expiresAt)!;
                return (
                  <li key={d.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                    <span className="truncate">{d.title}</span>
                    <Badge value={days < 0 ? "expired" : days <= 30 ? "expiring" : "valid"} />
                    <span className="w-20 shrink-0 text-right text-xs text-slate-500">{days < 0 ? `${-days}d ago` : `in ${days}d`}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Overdue tasks</div>
          {!data.overdue.length ? <Empty>No overdue tasks 🎉</Empty> : (
            <ul className="divide-y divide-slate-100">
              {data.overdue.map((t) => (
                <li key={t.id} className="px-4 py-2 text-sm">
                  <div className="flex items-center gap-2"><Badge kind="severity" value={t.severity} /><span className="truncate">{t.title}</span></div>
                  <div className="mt-0.5 text-xs text-slate-500">Due {fmtDate(t.dueDate)}{t.assignee && ` · ${t.assignee}`}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Recent activity</div>
          <ul className="divide-y divide-slate-100">
            {data.activity.map((a) => (
              <li key={a.id} className="px-4 py-2 text-sm">
                <div><span className="font-medium">{a.actor}</span> <span className="text-slate-500">{a.action.replace(/[._]/g, " ")}</span></div>
                {a.detail && <div className="truncate text-xs text-slate-500">{a.detail}</div>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

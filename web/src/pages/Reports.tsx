import { useState } from "react";
import { useSearchParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import Markdown from "react-markdown";
import { Printer, Download, Sparkles } from "lucide-react";
import { api, download, fmtDate, type CatalogItem, type FrameworkDetail, type Task } from "../lib/api";
import { Badge, Empty, ErrorText, PageHeader, Progress } from "../components/ui";

type Report = { generatedAt: string; organisation: { name: string; industry: string }; auditDate: string | null; framework: FrameworkDetail; tasks: Task[] };

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const { data: catalog = [] } = useQuery<CatalogItem[]>({ queryKey: ["frameworks"], queryFn: () => api("/frameworks") });
  const enabled = catalog.filter((f) => f.enabled);
  const fwId = params.get("framework") ?? enabled[0]?.id ?? "";
  const { data: rep, isLoading } = useQuery<Report>({ queryKey: ["report", fwId], queryFn: () => api(`/reports/${fwId}`), enabled: !!fwId });
  const [summary, setSummary] = useState<Record<string, string>>({});
  const ai = useMutation({ mutationFn: () => api<{ summary: string }>(`/reports/${fwId}/summary`, { method: "POST" }), onSuccess: (r) => setSummary({ ...summary, [fwId]: r.summary }) });

  return (
    <div>
      <PageHeader title="Compliance reports" subtitle="Auditor-ready status per framework — print to PDF or export CSV"
        actions={<>
          <select className="input w-56" value={fwId} onChange={(e) => setParams({ framework: e.target.value })}>
            {enabled.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <button className="btn-ghost" disabled={!fwId || ai.isPending} onClick={() => ai.mutate()}><Sparkles className="h-4 w-4" />{ai.isPending ? "Writing…" : "AI summary"}</button>
          <button className="btn-ghost" disabled={!fwId} onClick={() => download(`/reports/${fwId}/csv`, `${fwId}-report.csv`)}><Download className="h-4 w-4" />CSV</button>
          <button className="btn-primary" disabled={!rep} onClick={() => window.print()}><Printer className="h-4 w-4" />Print / PDF</button>
        </>} />
      <ErrorText error={ai.error} />
      {!enabled.length ? <div className="card"><Empty>Enable a framework to generate reports.</Empty></div> : isLoading || !rep ? <Empty>Loading…</Empty> : (
        <div className="card space-y-6 p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500">Compliance status report</div>
              <h2 className="text-2xl font-semibold">{rep.framework.name}</h2>
              <div className="text-sm text-slate-600">{rep.organisation.name} · {rep.organisation.industry}</div>
            </div>
            <div className="text-right text-sm text-slate-600">
              <div>Generated {fmtDate(rep.generatedAt)}</div>
              {rep.auditDate && <div>Audit date {fmtDate(rep.auditDate)}</div>}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-5">
            <div className="sm:col-span-2">
              <div className="text-sm text-slate-500">Readiness</div>
              <div className="text-4xl font-semibold">{rep.framework.readiness}%</div>
              <div className="mt-2"><Progress value={rep.framework.readiness} /></div>
            </div>
            {(["compliant", "in_review", "missing"] as const).map((k) => (
              <div key={k}>
                <div className="text-sm capitalize text-slate-500">{k.replace("_", " ")}</div>
                <div className="text-2xl font-semibold">{rep.framework.counts[k]}</div>
              </div>
            ))}
          </div>
          <p className="text-sm text-slate-600">
            {rep.framework.counts.compliant} of {rep.framework.applicable} applicable requirements have approved, current evidence; {rep.framework.counts.in_review} await review, {rep.framework.counts.expired} have expired or stale evidence and {rep.framework.counts.missing} have none. {rep.framework.counts.not_applicable} marked not applicable.
          </p>

          {summary[fwId] && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4">
              <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-teal-800"><Sparkles className="h-4 w-4" />Executive summary (AI-drafted — review before sharing)</div>
              <div className="prose-md text-sm text-slate-800"><Markdown>{summary[fwId]}</Markdown></div>
            </div>
          )}

          <section>
            <h3 className="mb-2 font-semibold">Requirement status</h3>
            <table className="w-full border border-slate-200 text-sm">
              <thead className="bg-slate-50"><tr><th className="th">Ref</th><th className="th">Requirement</th><th className="th">Evidence</th><th className="th">Owner</th><th className="th">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rep.framework.requirements.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="td font-mono text-xs">{r.ref}</td>
                    <td className="td">{r.title}</td>
                    <td className="td text-xs">
                      {r.evidence.filter((e) => e.status !== "rejected").map((e) => <div key={e.linkId}>{e.document.title} <span className="text-slate-400">({e.status}{e.validity !== "valid" ? `, ${e.validity}` : ""})</span></div>)}
                      {!r.evidence.some((e) => e.status !== "rejected") && <span className="text-slate-400">Needed: {r.expectedEvidence}</span>}
                    </td>
                    <td className="td text-xs">{r.owner ?? "—"}</td>
                    <td className="td"><Badge value={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h3 className="mb-2 font-semibold">Open remediation ({rep.tasks.filter((t) => t.status !== "done").length})</h3>
            {!rep.tasks.filter((t) => t.status !== "done").length ? <p className="text-sm text-slate-500">None.</p> : (
              <table className="w-full border border-slate-200 text-sm">
                <thead className="bg-slate-50"><tr><th className="th">Task</th><th className="th">Severity</th><th className="th">Assignee</th><th className="th">Due</th><th className="th">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rep.tasks.filter((t) => t.status !== "done").map((t) => (
                    <tr key={t.id}><td className="td">{t.title}</td><td className="td"><Badge kind="severity" value={t.severity} /></td><td className="td">{t.assignee ?? "—"}</td><td className="td">{fmtDate(t.dueDate)}</td><td className="td"><Badge value={t.status} /></td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <p className="text-xs text-slate-400">Generated by ComplyDesk. This report reflects evidence recorded in ComplyDesk and does not replace the assessor's opinion.</p>
        </div>
      )}
    </div>
  );
}

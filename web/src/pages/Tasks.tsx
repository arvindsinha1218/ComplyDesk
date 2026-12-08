import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, FileUp, Download } from "lucide-react";
import { api, daysUntil, download, fmtDate, type Task } from "../lib/api";
import { useMe } from "../components/Layout";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader, Stat } from "../components/ui";
import TaskForm from "../components/TaskForm";

const SOURCES = ["", "manual", "vapt", "gap", "expiry", "monitor"];

export default function Tasks() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [status, setStatus] = useState("active");
  const [source, setSource] = useState("");
  const [editing, setEditing] = useState<Task | null | "new">(null);
  const [importing, setImporting] = useState(false);
  const params = new URLSearchParams({ ...(status && { status }), ...(source && { source }) });
  const { data: tasks = [], isLoading } = useQuery<Task[]>({ queryKey: ["tasks", params.toString()], queryFn: () => api(`/tasks?${params}`) });
  const setTaskStatus = useMutation({
    mutationFn: ({ id, s }: { id: string; s: string }) => api(`/tasks/${id}`, { method: "PATCH", json: { status: s } }),
    onSuccess: () => ["tasks", "framework", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
  });
  const canWrite = !["AUDITOR", "VIEWER"].includes(me?.role ?? "");
  const overdue = tasks.filter((t) => t.status !== "done" && t.dueDate && new Date(t.dueDate) < new Date()).length;

  return (
    <div>
      <PageHeader title="Remediation" subtitle="Gaps, VAPT findings and renewals — tracked to closure"
        actions={<>
          <button className="btn-ghost" onClick={() => download("/tasks/export.csv", "remediation-tasks.csv")}><Download className="h-4 w-4" />CSV</button>
          {canWrite && <button className="btn-ghost" onClick={() => setImporting(true)}><FileUp className="h-4 w-4" />Import VAPT findings</button>}
          {canWrite && <button className="btn-primary" onClick={() => setEditing("new")}><Plus className="h-4 w-4" />New task</button>}
        </>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        {(["critical", "high", "medium", "low"] as const).map((s) => (
          <Stat key={s} label={s} value={tasks.filter((t) => t.severity === s && t.status !== "done").length} tone={s === "critical" || s === "high" ? "red" : "slate"} />
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="input max-w-[10rem]" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Open & in progress</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option><option value="">All</option>
        </select>
        <select className="input max-w-[10rem]" value={source} onChange={(e) => setSource(e.target.value)}>
          {SOURCES.map((s) => <option key={s} value={s}>{s ? `Source: ${s}` : "All sources"}</option>)}
        </select>
        {overdue > 0 && <span className="text-sm text-red-600">{overdue} overdue</span>}
      </div>
      <div className="card overflow-x-auto">
        {isLoading ? <Empty>Loading…</Empty> : !tasks.length ? <Empty>No tasks here.</Empty> : (
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">Task</th><th className="th">Severity</th><th className="th">Source</th><th className="th">Requirement</th><th className="th">Assignee</th><th className="th">Due</th><th className="th">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {tasks.map((t) => {
                const days = daysUntil(t.dueDate);
                const late = t.status !== "done" && days !== null && days < 0;
                return (
                  <tr key={t.id} className="align-top hover:bg-slate-50">
                    <td className="td"><button className="text-left font-medium text-slate-900 hover:text-teal-700" onClick={() => canWrite && setEditing(t)}>{t.title}</button>
                      {t.description && <div className="mt-0.5 line-clamp-2 max-w-lg whitespace-pre-line text-xs text-slate-500">{t.description}</div>}</td>
                    <td className="td"><Badge kind="severity" value={t.severity} /></td>
                    <td className="td text-xs uppercase text-slate-500">{t.source}</td>
                    <td className="td font-mono text-xs">{t.requirementId ?? "—"}</td>
                    <td className="td">{t.assignee ?? "—"}</td>
                    <td className={`td whitespace-nowrap ${late ? "font-medium text-red-600" : ""}`}>{fmtDate(t.dueDate)}{late && <div className="text-xs">{-days!}d overdue</div>}</td>
                    <td className="td">
                      {canWrite ? (
                        <select className="input py-1 text-xs" value={t.status} onChange={(e) => setTaskStatus.mutate({ id: t.id, s: e.target.value })}>
                          <option value="open">open</option><option value="in_progress">in progress</option><option value="done">done</option>
                        </select>
                      ) : <Badge value={t.status} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {editing && <TaskForm open onClose={() => setEditing(null)} task={editing === "new" ? null : editing} />}
      {importing && <ImportVapt onClose={() => setImporting(false)} />}
    </div>
  );
}

const SAMPLE = `title,severity,host,description,recommendation,assignee
SQL injection in login form,Critical,app.example.in,Unsanitised username parameter,Use parameterised queries,Rahul
Missing HSTS header,Medium,www.example.in,,Enable Strict-Transport-Security,`;

function ImportVapt({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [csv, setCsv] = useState("");
  const [reportName, setReportName] = useState("");
  const imp = useMutation({
    mutationFn: () => api<{ created: number; skipped: number }>("/tasks/import-vapt", { method: "POST", json: { csv, reportName: reportName || undefined } }),
    onSuccess: (r) => { alert(`Imported ${r.created} finding(s); ${r.skipped} skipped (duplicates or no title).`); ["tasks", "dashboard", "framework"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="Import VAPT findings (CSV)" wide>
      <div className="space-y-3">
        <p className="text-sm text-slate-600">Columns: <code>title</code> (or finding/name), <code>severity</code> (or risk), optional <code>host</code>, <code>description</code>, <code>recommendation</code>, <code>assignee</code>, <code>duedate</code>. Due dates default to the severity SLA. Re-importing the same report skips duplicates.</p>
        <Field label="Report name"><input className="input" value={reportName} onChange={(e) => setReportName(e.target.value)} placeholder="e.g. Web App VAPT Nov 2026 — XYZ Security" /></Field>
        <Field label="CSV file"><input type="file" accept=".csv,text/csv" className="input" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} /></Field>
        <Field label="…or paste CSV"><textarea className="input font-mono text-xs" rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={SAMPLE} /></Field>
        <ErrorText error={imp.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setCsv(SAMPLE)}>Use sample</button>
          <button className="btn-primary" disabled={!csv || imp.isPending} onClick={() => imp.mutate()}>Import</button>
        </div>
      </div>
    </Modal>
  );
}

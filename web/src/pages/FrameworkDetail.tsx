import { Fragment, useState } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Upload, Link2, ListPlus, Check, X } from "lucide-react";
import { api, download, fmtDate, type Doc, type FrameworkDetail as FD, type ReqStatus } from "../lib/api";
import { useMe } from "../components/Layout";
import { Badge, Modal, PageHeader, Progress, Stat } from "../components/ui";
import UploadDocument from "../components/UploadDocument";
import TaskForm from "../components/TaskForm";

const FILTERS: (ReqStatus | "all")[] = ["all", "missing", "expired", "in_review", "compliant", "not_applicable"];

export default function FrameworkDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: fw } = useQuery<FD>({ queryKey: ["framework", id], queryFn: () => api(`/frameworks/${id}`) });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [uploadFor, setUploadFor] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [taskFor, setTaskFor] = useState<FD["requirements"][number] | null>(null);
  const canWrite = !["AUDITOR", "VIEWER"].includes(me?.role ?? "");
  const canReview = me?.role === "ADMIN" || me?.role === "AUDITOR";

  const refresh = () => ["framework", "frameworks", "dashboard", "documents", "tasks"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const patchReq = useMutation({ mutationFn: ({ reqId, ...json }: { reqId: string; notApplicable?: boolean; owner?: string | null }) => api(`/frameworks/requirements/${encodeURIComponent(reqId)}`, { method: "PATCH", json }), onSuccess: refresh });
  const review = useMutation({
    mutationFn: ({ linkId, status }: { linkId: string; status: string }) => {
      const comment = status === "rejected" ? prompt("Reason for rejection (shown to the team):") : null;
      if (status === "rejected" && comment === null) return Promise.resolve();
      return api(`/documents/links/${linkId}/review`, { method: "PATCH", json: { status, comment } });
    },
    onSuccess: refresh,
  });
  const unlink = useMutation({ mutationFn: (linkId: string) => api(`/documents/links/${linkId}`, { method: "DELETE" }), onSuccess: refresh });
  const gapTasks = useMutation({ mutationFn: () => api<{ created: number }>(`/frameworks/${id}/gap-tasks`, { method: "POST" }), onSuccess: (r) => { alert(`${r.created} remediation task(s) created.`); refresh(); } });

  if (!fw) return <div className="text-sm text-slate-500">Loading…</div>;
  const rows = fw.requirements.filter((r) => filter === "all" || r.status === filter);
  const domains = [...new Set(rows.map((r) => r.domain))];

  return (
    <div>
      <PageHeader
        title={fw.name}
        subtitle={<>{fw.description} {fw.auditDate && <>· Audit on <b>{fmtDate(fw.auditDate)}</b></>}</>}
        actions={<>
          {canWrite && <button className="btn-ghost" disabled={gapTasks.isPending} onClick={() => gapTasks.mutate()}><ListPlus className="h-4 w-4" />Create tasks for gaps</button>}
          <Link to={`/reports?framework=${fw.id}`} className="btn-primary">Report</Link>
        </>}
      />
      {!fw.enabled && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">This framework isn't enabled — it won't count towards your dashboard. <Link to="/frameworks" className="underline">Enable it</Link></div>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="card p-4 lg:col-span-1">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Readiness</div>
          <div className="mt-1 text-2xl font-semibold">{fw.readiness}%</div>
          <div className="mt-2"><Progress value={fw.readiness} /></div>
        </div>
        <Stat label="Compliant" value={fw.counts.compliant} tone="green" hint={`of ${fw.applicable} applicable`} />
        <Stat label="In review" value={fw.counts.in_review} />
        <Stat label="Expired / stale" value={fw.counts.expired} tone={fw.counts.expired ? "amber" : "slate"} />
        <Stat label="Missing" value={fw.counts.missing} tone={fw.counts.missing ? "red" : "slate"} />
      </div>

      <div className="mt-6 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${filter === f ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            {f === "not_applicable" ? "N/A" : f.replace("_", " ")} {f !== "all" && `(${fw.counts[f]})`}
          </button>
        ))}
      </div>

      <div className="card mt-3 overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th w-8" /><th className="th w-24">Ref</th><th className="th">Requirement</th><th className="th">Owner</th><th className="th">Evidence</th><th className="th">Status</th></tr></thead>
          <tbody>
            {domains.map((d) => (
              <Fragment key={d}>
                <tr className="bg-slate-50/60"><td colSpan={6} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{d}</td></tr>
                {rows.filter((r) => r.domain === d).map((r) => (
                  <Fragment key={r.id}>
                    <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setOpen(open === r.id ? null : r.id)}>
                      <td className="td">{open === r.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                      <td className="td font-mono text-xs">{r.ref}</td>
                      <td className="td">{r.title}{r.openTasks > 0 && <span className="ml-2 rounded bg-slate-100 px-1.5 text-[11px] text-slate-500">{r.openTasks} task{r.openTasks > 1 && "s"}</span>}</td>
                      <td className="td text-xs">{r.owner ?? "—"}</td>
                      <td className="td text-xs">{r.evidence.filter((e) => e.status !== "rejected").length}</td>
                      <td className="td"><Badge value={r.status} /></td>
                    </tr>
                    {open === r.id && (
                      <tr className="bg-slate-50/50">
                        <td />
                        <td colSpan={5} className="px-3 pb-4 pt-1 text-sm">
                          <div className="text-slate-600"><b>Expected evidence:</b> {r.expectedEvidence} <span className="text-xs text-slate-400">· refresh {r.frequency}</span></div>
                          {r.note && <div className="mt-1 text-xs text-slate-500">Note: {r.note}</div>}
                          <div className="mt-3 space-y-1.5">
                            {r.evidence.length === 0 && <div className="text-xs text-slate-500">No evidence linked yet.</div>}
                            {r.evidence.map((e) => (
                              <div key={e.linkId} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
                                <button className="font-medium text-teal-700 hover:underline" onClick={() => e.document.fileName && download(`/documents/${e.document.id}/file`, e.document.fileName)}>{e.document.title}</button>
                                <Badge value={e.status} />
                                {e.validity !== "valid" && <Badge value={e.validity} />}
                                {e.document.expiresAt && <span className="text-xs text-slate-500">exp. {fmtDate(e.document.expiresAt)}</span>}
                                {e.reviewComment && <span className="text-xs text-red-600">“{e.reviewComment}”</span>}
                                <span className="ml-auto flex gap-1">
                                  {canReview && e.status !== "approved" && <button className="btn-ghost px-2 py-1 text-emerald-700" title="Approve" onClick={() => review.mutate({ linkId: e.linkId, status: "approved" })}><Check className="h-3.5 w-3.5" />Approve</button>}
                                  {canReview && e.status !== "rejected" && <button className="btn-ghost px-2 py-1 text-red-600" title="Reject" onClick={() => review.mutate({ linkId: e.linkId, status: "rejected" })}><X className="h-3.5 w-3.5" />Reject</button>}
                                  {canWrite && <button className="btn-ghost px-2 py-1 text-slate-500" onClick={() => confirm("Unlink this document from the requirement?") && unlink.mutate(e.linkId)}>Unlink</button>}
                                </span>
                              </div>
                            ))}
                          </div>
                          {canWrite && (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <button className="btn-primary" onClick={() => setUploadFor(r.id)}><Upload className="h-4 w-4" />Upload evidence</button>
                              <button className="btn-ghost" onClick={() => setLinkFor(r.id)}><Link2 className="h-4 w-4" />Link existing</button>
                              <button className="btn-ghost" onClick={() => setTaskFor(r)}><ListPlus className="h-4 w-4" />Task</button>
                              <button className="btn-ghost" onClick={() => { const o = prompt("Owner", r.owner ?? ""); if (o !== null) patchReq.mutate({ reqId: r.id, owner: o || null }); }}>Set owner</button>
                              <label className="ml-2 flex items-center gap-1.5 text-xs text-slate-600">
                                <input type="checkbox" checked={r.status === "not_applicable"} onChange={(ev) => patchReq.mutate({ reqId: r.id, notApplicable: ev.target.checked })} /> Not applicable
                              </label>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <UploadDocument open={!!uploadFor} onClose={() => setUploadFor(null)} requirementIds={uploadFor ? [uploadFor] : []} />
      {linkFor && <LinkExisting requirementId={linkFor} onClose={() => { setLinkFor(null); refresh(); }} />}
      {taskFor && (
        <TaskForm open onClose={() => setTaskFor(null)}
          defaults={{ title: `${fw.shortName} ${taskFor.ref}: ${taskFor.status === "missing" ? "collect" : "update"} evidence`, description: `${taskFor.title}\nExpected evidence: ${taskFor.expectedEvidence}`, requirementId: taskFor.id, assignee: taskFor.owner }} />
      )}
    </div>
  );
}

function LinkExisting({ requirementId, onClose }: { requirementId: string; onClose: () => void }) {
  const { data: docs = [] } = useQuery<Doc[]>({ queryKey: ["documents"], queryFn: () => api("/documents") });
  const [q, setQ] = useState("");
  const link = useMutation({ mutationFn: (docId: string) => api(`/documents/${docId}/links`, { method: "POST", json: { requirementIds: [requirementId] } }), onSuccess: onClose });
  const list = docs.filter((d) => !d.links.some((l) => l.requirementId === requirementId) && d.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open onClose={onClose} title={`Link a document to ${requirementId}`}>
      <input className="input mb-3" placeholder="Search documents…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
        {list.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="truncate">{d.title} <span className="text-xs capitalize text-slate-400">· {d.category}</span></span>
            <button className="btn-ghost px-2 py-1" disabled={link.isPending} onClick={() => link.mutate(d.id)}>Link</button>
          </li>
        ))}
        {!list.length && <li className="py-6 text-center text-sm text-slate-500">No matching documents</li>}
      </ul>
    </Modal>
  );
}

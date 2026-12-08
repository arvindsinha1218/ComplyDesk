import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload, Download, Trash2 } from "lucide-react";
import { api, daysUntil, download, fmtDate, type Doc } from "../lib/api";
import { useMe } from "../components/Layout";
import { Badge, Empty, PageHeader } from "../components/ui";
import UploadDocument, { CATEGORIES } from "../components/UploadDocument";

export default function Documents() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [expiring, setExpiring] = useState("");
  const [uploading, setUploading] = useState(false);
  const params = new URLSearchParams({ ...(q && { q }), ...(category && { category }), ...(expiring && { expiring }) });
  const { data: docs = [], isLoading } = useQuery<Doc[]>({ queryKey: ["documents", params.toString()], queryFn: () => api(`/documents?${params}`) });
  const del = useMutation({ mutationFn: (id: string) => api(`/documents/${id}`, { method: "DELETE" }), onSuccess: () => ["documents", "framework", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })) });
  const canWrite = !["AUDITOR", "VIEWER"].includes(me?.role ?? "");

  return (
    <div>
      <PageHeader title="Evidence vault" subtitle="Audit documents, certificates and reports — with expiry tracking"
        actions={canWrite && <button className="btn-primary" onClick={() => setUploading(true)}><Upload className="h-4 w-4" />Upload</button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Search title…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input max-w-[11rem]" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className="input max-w-[12rem]" value={expiring} onChange={(e) => setExpiring(e.target.value)}>
          <option value="">Any expiry</option><option value="0">Expired</option><option value="30">Expiring ≤ 30 days</option><option value="90">Expiring ≤ 90 days</option>
        </select>
      </div>
      <div className="card overflow-x-auto">
        {isLoading ? <Empty>Loading…</Empty> : !docs.length ? <Empty>No documents yet. Upload your first certificate, policy or report.</Empty> : (
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">Document</th><th className="th">Category</th><th className="th">Mapped to</th><th className="th">Issued</th><th className="th">Expires</th><th className="th">Owner</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {docs.map((d) => {
                const days = daysUntil(d.expiresAt);
                return (
                  <tr key={d.id} className="align-top">
                    <td className="td">
                      <div className="font-medium text-slate-900">{d.title}</div>
                      {d.aiSummary && <div className="mt-0.5 max-w-md text-xs text-slate-500">{d.aiSummary}</div>}
                      <div className="text-xs text-slate-400">{d.fileName ?? "no file"} · by {d.uploadedBy}</div>
                    </td>
                    <td className="td capitalize">{d.category}</td>
                    <td className="td">
                      <div className="flex max-w-xs flex-wrap gap-1">
                        {d.links.map((l) => <span key={l.id} className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${l.status === "approved" ? "bg-emerald-50 text-emerald-700" : l.status === "rejected" ? "bg-red-50 text-red-600 line-through" : "bg-sky-50 text-sky-700"}`}>{l.requirementId}</span>)}
                        {!d.links.length && <span className="text-xs text-slate-400">unmapped</span>}
                      </div>
                    </td>
                    <td className="td whitespace-nowrap">{fmtDate(d.issuedAt)}</td>
                    <td className="td whitespace-nowrap">
                      {d.expiresAt ? <div className="flex flex-col items-start gap-1">{fmtDate(d.expiresAt)}{days !== null && days <= 30 && <Badge value={days < 0 ? "expired" : "expiring"} />}</div> : "—"}
                    </td>
                    <td className="td">{d.owner ?? "—"}</td>
                    <td className="td whitespace-nowrap text-right">
                      {d.fileName && <button className="btn-ghost px-2" title="Download" onClick={() => download(`/documents/${d.id}/file`, d.fileName!)}><Download className="h-4 w-4" /></button>}
                      {canWrite && <button className="btn-ghost ml-1 px-2 text-red-600" title="Delete" onClick={() => confirm(`Delete "${d.title}"? Its evidence links are removed too.`) && del.mutate(d.id)}><Trash2 className="h-4 w-4" /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <UploadDocument open={uploading} onClose={() => setUploading(false)} />
    </div>
  );
}

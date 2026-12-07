import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, fmtDate, type CatalogItem } from "../lib/api";
import { useMe } from "../components/Layout";
import { Field, Modal, PageHeader, Progress } from "../components/ui";

export default function Frameworks() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data = [] } = useQuery<CatalogItem[]>({ queryKey: ["frameworks"], queryFn: () => api("/frameworks") });
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [auditDate, setAuditDate] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["frameworks"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };
  const enable = useMutation({
    mutationFn: ({ id, date }: { id: string; date: string }) => api(`/frameworks/${id}/enable`, { method: "POST", json: { auditDate: date || null } }),
    onSuccess: () => { setEditing(null); refresh(); },
  });
  const disable = useMutation({ mutationFn: (id: string) => api(`/frameworks/${id}`, { method: "DELETE" }), onSuccess: refresh });
  const isAdmin = me?.role === "ADMIN";

  return (
    <div>
      <PageHeader title="Frameworks" subtitle="Choose the standards and regulations you're audited against" />
      <div className="grid gap-4 md:grid-cols-2">
        {data.map((f) => (
          <div key={f.id} className={`card p-5 ${f.enabled ? "" : "opacity-90"}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{f.name}</div>
                <p className="mt-1 text-sm text-slate-500">{f.description}</p>
                <div className="mt-1 text-xs text-slate-400">{f.requirementCount} requirements{f.auditDate && ` · audit ${fmtDate(f.auditDate)}`}</div>
              </div>
              {f.enabled && <div className="text-2xl font-semibold tabular-nums">{f.readiness}%</div>}
            </div>
            {f.enabled && <div className="mt-3"><Progress value={f.readiness ?? 0} /></div>}
            <div className="mt-4 flex gap-2">
              {f.enabled ? (
                <>
                  <Link to={`/frameworks/${f.id}`} className="btn-primary">Open checklist</Link>
                  {isAdmin && <button className="btn-ghost" onClick={() => { setEditing(f); setAuditDate(f.auditDate?.slice(0, 10) ?? ""); }}>Audit date</button>}
                  {isAdmin && <button className="btn-ghost text-red-600" onClick={() => confirm(`Stop tracking ${f.shortName}? Evidence stays in the vault.`) && disable.mutate(f.id)}>Disable</button>}
                </>
              ) : isAdmin ? (
                <button className="btn-primary" onClick={() => { setEditing(f); setAuditDate(""); }}>Enable</button>
              ) : <span className="text-xs text-slate-400">Not enabled</span>}
            </div>
          </div>
        ))}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`${editing?.enabled ? "Update" : "Enable"} ${editing?.shortName}`}>
        <Field label="Next audit / assessment date (optional)"><input type="date" className="input" value={auditDate} onChange={(e) => setAuditDate(e.target.value)} /></Field>
        {enable.error && <p className="mt-2 text-sm text-red-600">{(enable.error as Error).message}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn-primary" disabled={enable.isPending} onClick={() => editing && enable.mutate({ id: editing.id, date: auditDate })}>Save</button>
        </div>
      </Modal>
    </div>
  );
}

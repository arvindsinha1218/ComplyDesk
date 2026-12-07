import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { api, auth, type Doc } from "../lib/api";
import { ErrorText, Field, Modal } from "./ui";

export const CATEGORIES = ["policy", "certificate", "report", "screenshot", "log", "contract", "other"];

type Analysis = {
  category: string; summary: string; issuedAt: string | null; expiresAt: string | null;
  suggestedRequirements: { requirementId: string; reason: string }[]; concerns: string[];
};

/** Upload a document, optionally pre-linked to requirements; then offer AI analysis to fill dates and suggest mappings. */
export default function UploadDocument({ open, onClose, requirementIds = [] }: { open: boolean; onClose: () => void; requirementIds?: string[] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ title: "", category: "other", issuedAt: "", expiresAt: "", owner: "", notes: "" });
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  const refresh = () => ["documents", "framework", "frameworks", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const close = () => { setForm({ title: "", category: "other", issuedAt: "", expiresAt: "", owner: "", notes: "" }); setFile(null); setDoc(null); setAnalysis(null); onClose(); };

  const uploadM = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append("requirementIds", JSON.stringify(requirementIds));
      if (file) fd.append("file", file);
      const res = await fetch("/api/documents", { method: "POST", headers: { Authorization: `Bearer ${auth.token}` }, body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      return data as Doc;
    },
    onSuccess: (d) => { setDoc(d); refresh(); },
  });
  const analyzeM = useMutation({
    mutationFn: () => api<Analysis>(`/documents/${doc!.id}/analyze`, { method: "POST" }),
    onSuccess: (a) => { setAnalysis(a); setPicked(a.suggestedRequirements.map((s) => s.requirementId).filter((id) => !requirementIds.includes(id))); },
  });
  const applyM = useMutation({
    mutationFn: async () => {
      const patch: Record<string, string> = { category: analysis!.category };
      if (!form.issuedAt && analysis!.issuedAt) patch.issuedAt = analysis!.issuedAt;
      if (!form.expiresAt && analysis!.expiresAt) patch.expiresAt = analysis!.expiresAt;
      await api(`/documents/${doc!.id}`, { method: "PATCH", json: patch });
      if (picked.length) await api(`/documents/${doc!.id}/links`, { method: "POST", json: { requirementIds: picked } });
    },
    onSuccess: () => { refresh(); close(); },
  });

  return (
    <Modal open={open} onClose={close} title={doc ? "Document uploaded" : "Upload evidence"} wide={!!analysis}>
      {!doc ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); uploadM.mutate(); }}>
          <Field label="File (PDF, image, text, Office — max 25 MB)">
            <input type="file" className="input" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !form.title) setForm({ ...form, title: f.name.replace(/\.[^.]+$/, "") }); }} />
          </Field>
          <Field label="Title"><input className="input" value={form.title} onChange={set("title")} required minLength={2} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Category"><select className="input" value={form.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Issued / dated"><input type="date" className="input" value={form.issuedAt} onChange={set("issuedAt")} /></Field>
            <Field label="Expires"><input type="date" className="input" value={form.expiresAt} onChange={set("expiresAt")} /></Field>
          </div>
          <Field label="Owner"><input className="input" value={form.owner} onChange={set("owner")} /></Field>
          <Field label="Notes"><textarea className="input" rows={2} value={form.notes} onChange={set("notes")} /></Field>
          {requirementIds.length > 0 && <p className="text-xs text-slate-500">Will be linked to: {requirementIds.join(", ")}</p>}
          <ErrorText error={uploadM.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={close}>Cancel</button>
            <button className="btn-primary" disabled={uploadM.isPending}>{uploadM.isPending ? "Uploading…" : "Upload"}</button>
          </div>
        </form>
      ) : !analysis ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-700">"{doc.title}" is in the evidence vault{requirementIds.length ? ` and linked to ${requirementIds.length} requirement(s)` : ""}.</p>
          <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">
            Let AI read the document to detect issue/expiry dates and suggest which requirements it satisfies.
          </div>
          <ErrorText error={analyzeM.error} />
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" onClick={close}>Done</button>
            <button className="btn-primary" disabled={analyzeM.isPending} onClick={() => analyzeM.mutate()}><Sparkles className="h-4 w-4" />{analyzeM.isPending ? "Analysing…" : "Analyse with AI"}</button>
          </div>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="text-slate-700">{analysis.summary}</p>
          <div className="flex flex-wrap gap-4 text-slate-600">
            <span>Category: <b className="capitalize">{analysis.category}</b></span>
            <span>Issued: <b>{analysis.issuedAt ?? "not found"}</b></span>
            <span>Expires: <b>{analysis.expiresAt ?? "not found"}</b></span>
          </div>
          {analysis.suggestedRequirements.length > 0 && (
            <div>
              <div className="mb-1 font-medium">Suggested requirement mappings</div>
              <ul className="space-y-1">
                {analysis.suggestedRequirements.map((s) => (
                  <li key={s.requirementId}>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1" disabled={requirementIds.includes(s.requirementId)} checked={requirementIds.includes(s.requirementId) || picked.includes(s.requirementId)}
                        onChange={(e) => setPicked(e.target.checked ? [...picked, s.requirementId] : picked.filter((p) => p !== s.requirementId))} />
                      <span><b>{s.requirementId}</b> — <span className="text-slate-600">{s.reason}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {analysis.concerns.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <div className="mb-1 font-medium text-amber-900">Auditor concerns</div>
              <ul className="list-disc pl-5 text-amber-900">{analysis.concerns.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </div>
          )}
          <ErrorText error={applyM.error} />
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" onClick={close}>Skip</button>
            <button className="btn-primary" disabled={applyM.isPending} onClick={() => applyM.mutate()}>Apply suggestions</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

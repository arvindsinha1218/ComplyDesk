import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, UserPlus } from "lucide-react";
import { api, inr } from "../lib/api";
import { useMe } from "../components/Layout";
import { Badge, ErrorText, Field, Modal, PageHeader } from "../components/ui";
import { AlertChannels, ApiKeys } from "../components/Integrations";

type Plan = { id: string; name: string; priceInr: number; frameworks: number; users: number; aiPerMonth: number; highlights: string[] };
type Billing = { plan: Plan; plans: Plan[]; usage: { frameworks: number; users: number; ai: number } };
type User = { id: string; name: string; email: string; role: string; createdAt: string };

export default function Settings() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: billing } = useQuery<Billing>({ queryKey: ["billing"], queryFn: () => api("/billing") });
  const { data: users = [] } = useQuery<User[]>({ queryKey: ["users"], queryFn: () => api("/auth/users") });
  const [adding, setAdding] = useState(false);
  const isAdmin = me?.role === "ADMIN";
  const change = useMutation({
    mutationFn: (plan: string) => api("/billing/plan", { method: "POST", json: { plan } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["billing"] }); qc.invalidateQueries({ queryKey: ["me"] }); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/auth/users/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }) });

  return (
    <div className="space-y-8">
      <PageHeader title="Settings & plan" subtitle={me?.orgName} />
      {billing && (
        <section>
          <h2 className="mb-1 font-semibold">Plan</h2>
          <p className="mb-3 text-sm text-slate-500">
            Using {billing.usage.frameworks}/{billing.plan.frameworks} frameworks · {billing.usage.users}/{billing.plan.users} members · AI {billing.usage.ai}/{billing.plan.aiPerMonth} this month
          </p>
          <div className="grid gap-4 md:grid-cols-3">
            {billing.plans.map((p) => {
              const current = p.id === billing.plan.id;
              return (
                <div key={p.id} className={`card p-5 ${current ? "ring-2 ring-teal-500" : ""}`}>
                  <div className="flex items-center justify-between"><div className="font-semibold">{p.name}</div>{current && <Badge value="compliant" />}</div>
                  <div className="mt-2 text-2xl font-semibold">{inr(p.priceInr)}<span className="text-sm font-normal text-slate-500">/month</span></div>
                  <ul className="mt-3 space-y-1 text-sm text-slate-600">{p.highlights.map((h) => <li key={h} className="flex gap-1.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />{h}</li>)}</ul>
                  {isAdmin && !current && <button className="btn-primary mt-4 w-full justify-center" disabled={change.isPending} onClick={() => change.mutate(p.id)}>Switch to {p.name}</button>}
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-400">+ GST. Payments are not connected yet — switching changes the plan immediately (demo).</p>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Team</h2>
          {isAdmin && <button className="btn-primary" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" />Add member</button>}
        </div>
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="td">{u.name}</td><td className="td">{u.email}</td><td className="td text-xs">{u.role}</td>
                  <td className="td text-right">{isAdmin && u.id !== me?.id && <button className="text-xs text-red-600 hover:underline" onClick={() => confirm(`Remove ${u.name}?`) && remove.mutate(u.id)}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">Auditors get read-only access and can approve or reject evidence — invite your QSA or ISO lead auditor instead of emailing spreadsheets.</p>
      </section>
      {isAdmin && <AlertChannels />}
      {isAdmin && <ApiKeys />}
      {adding && <AddUser onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddUser({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "MEMBER" });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const add = useMutation({ mutationFn: () => api("/auth/users", { method: "POST", json: form }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["users"] }); onClose(); } });
  return (
    <Modal open onClose={onClose} title="Add team member">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Field label="Name"><input className="input" value={form.name} onChange={set("name")} required /></Field>
        <Field label="Email"><input type="email" className="input" value={form.email} onChange={set("email")} required /></Field>
        <Field label="Temporary password (min 8)"><input type="password" className="input" value={form.password} onChange={set("password")} required minLength={8} /></Field>
        <Field label="Role">
          <select className="input" value={form.role} onChange={set("role")}>
            <option value="MEMBER">Member — manage evidence & tasks</option><option value="ADMIN">Admin — plus team, frameworks, plan</option><option value="AUDITOR">Auditor — read-only + evidence review</option><option value="VIEWER">Viewer — read-only</option>
          </select>
        </Field>
        <ErrorText error={add.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={add.isPending}>Add</button></div>
      </form>
    </Modal>
  );
}

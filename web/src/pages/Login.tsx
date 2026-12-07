import { useState } from "react";
import { Link } from "react-router";
import { CheckSquare } from "lucide-react";
import { api, auth } from "../lib/api";
import { Field, ErrorText } from "../components/ui";

export default function Login({ mode }: { mode: "login" | "register" }) {
  const [form, setForm] = useState({ email: "", password: "", name: "", orgName: "", industry: "Fintech" });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = mode === "login" ? { email: form.email, password: form.password } : form;
      const { token } = await api<{ token: string }>(`/auth/${mode === "login" ? "login" : "register"}`, { method: "POST", json: body });
      auth.set(token);
      location.href = "/";
    } catch (err) { setError(err); } finally { setBusy(false); }
  }

  return (
    <div className="flex min-h-screen">
      <div className="hidden flex-1 flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold"><CheckSquare className="text-teal-400" /> ComplyDesk</div>
        <div>
          <h1 className="text-3xl font-semibold leading-tight">Audit evidence for PCI DSS, ISO 27001, VAPT, CERT-In and DPDP — in one place.</h1>
          <ul className="mt-6 space-y-2 text-slate-300">
            <li>• Upload certificates, policies and reports; map them to every requirement</li>
            <li>• See missing and expiring evidence before your auditor does</li>
            <li>• Turn VAPT findings and gaps into tracked remediation tasks</li>
            <li>• Generate auditor-ready reports with AI summaries</li>
          </ul>
        </div>
        <div className="text-xs text-slate-500">Built for fintechs, NBFCs and IT companies in India.</div>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
          <h2 className="text-lg font-semibold">{mode === "login" ? "Sign in" : "Create your workspace"}</h2>
          {mode === "register" && (
            <>
              <Field label="Company name"><input className="input" value={form.orgName} onChange={set("orgName")} required /></Field>
              <Field label="Industry">
                <select className="input" value={form.industry} onChange={set("industry")}>
                  {["Fintech", "NBFC", "IT Services", "SaaS"].map((i) => <option key={i}>{i}</option>)}
                </select>
              </Field>
              <Field label="Your name"><input className="input" value={form.name} onChange={set("name")} required /></Field>
            </>
          )}
          <Field label="Work email"><input className="input" type="email" value={form.email} onChange={set("email")} required /></Field>
          <Field label="Password"><input className="input" type="password" value={form.password} onChange={set("password")} required minLength={mode === "register" ? 8 : undefined} /></Field>
          <ErrorText error={error} />
          <button className="btn-primary w-full justify-center" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create workspace"}</button>
          <p className="text-center text-sm text-slate-500">
            {mode === "login" ? <>New here? <Link className="text-teal-700 hover:underline" to="/signup">Create a workspace</Link></> : <>Have an account? <Link className="text-teal-700 hover:underline" to="/login">Sign in</Link></>}
          </p>
        </form>
      </div>
    </div>
  );
}

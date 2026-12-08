import { useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Radar, CheckCircle2, ArrowRight, ShieldAlert } from "lucide-react";
import { api, fmtDate } from "../../lib/api";
import { TOOLS, toolBySlug, type Tool } from "../../lib/tools";
import { usePageTitle } from "../../components/PublicLayout";
import { ErrorText } from "../../components/ui";
import CheckCards, { FindingsList, type Finding, type ScanResults } from "../../components/CheckCards";
import { SpfGenerator, DmarcGenerator } from "../../components/Generators";
import { CtaBand, ToolCard } from "./Home";

type ScanResult = { target: string; scannedAt: string; score: number; riskScore: number; results: ScanResults; findings: Finding[] };

export default function ToolPage() {
  const { slug } = useParams();
  const tool = toolBySlug(slug);
  usePageTitle(tool ? `${tool.name} — free online tool` : "Free tools");
  if (!tool) return <Navigate to="/tools" replace />;

  const related = TOOLS.filter((t) => t.slug !== tool.slug && t.category === tool.category).concat(TOOLS.filter((t) => t.category !== tool.category)).slice(0, 3);
  return (
    <>
      <section className="bg-slate-950 pb-24 pt-12 text-white">
        <div className="mx-auto max-w-5xl px-4">
          <Link to="/tools" className="text-sm text-slate-400 hover:text-white">← All free tools</Link>
          <div className="mt-4 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-teal-500/15 text-teal-300"><tool.icon className="h-6 w-6" /></div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{tool.name}</h1>
          </div>
          <p className="mt-3 max-w-3xl text-lg text-slate-300">{tool.short}</p>
        </div>
      </section>
      <div className="mx-auto -mt-16 max-w-5xl px-4">
        {tool.kind === "scan" && <ScanTool key={tool.slug} tool={tool} />}
        {tool.kind === "decode" && <CertDecoder />}
        {tool.kind === "spf" && <SpfGenerator />}
        {tool.kind === "dmarc" && <DmarcGenerator />}

        <section className="mt-12 grid gap-8 md:grid-cols-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">About this tool</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{tool.about}</p>
            {tool.compliance && <p className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900"><b>Compliance:</b> {tool.compliance}</p>}
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">What it checks</h2>
            <ul className="mt-2 space-y-1.5 text-sm text-slate-700">{tool.checks.map((c) => <li key={c} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />{c}</li>)}</ul>
          </div>
        </section>

        <section className="my-14">
          <h2 className="mb-4 text-lg font-semibold text-slate-900">Related tools</h2>
          <div className="grid gap-4 md:grid-cols-3">{related.map((t) => <ToolCard key={t.slug} slug={t.slug} />)}</div>
        </section>
      </div>
      <CtaBand />
    </>
  );
}

function ScanTool({ tool }: { tool: Tool }) {
  const [params, setParams] = useSearchParams();
  const [target, setTarget] = useState(params.get("d") ?? "");
  const scan = useMutation({ mutationFn: (t: string) => api<ScanResult>("/public/tools/scan", { method: "POST", json: { tool: tool.slug, target: t } }) });
  const run = (t: string) => { setParams(t ? { d: t } : {}, { replace: true }); scan.mutate(t); };
  useEffect(() => { const d = params.get("d"); if (d) scan.mutate(d); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const r = scan.data;
  const full = tool.slug === "website-security-scan";

  return (
    <>
      <form className="card p-5 shadow-lg" onSubmit={(e) => { e.preventDefault(); if (target.trim()) run(target.trim()); }}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="input flex-1 py-3 text-base" placeholder="example.com" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Domain" />
          <button className="btn-primary justify-center px-6 py-3 text-base" disabled={scan.isPending || !target.trim()}>
            {scan.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Radar className="h-5 w-5" />}{scan.isPending ? "Checking…" : "Check"}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-400">Free, no login, nothing stored. Only check domains you own or are authorised to assess.</p>
        <div className="mt-2"><ErrorText error={scan.error} /></div>
      </form>

      {scan.isPending && <div className="card mt-6 p-10 text-center text-sm text-slate-500"><Loader2 className="mx-auto mb-2 h-6 w-6 animate-spin text-teal-600" />Running checks against {target}… this can take up to a minute.</div>}

      {r && !scan.isPending && (
        <div className="mt-6 space-y-6">
          <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500">Results for</div>
              <div className="text-xl font-semibold text-slate-900">{r.target}</div>
              <div className="text-xs text-slate-400">Checked {new Date(r.scannedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</div>
            </div>
            {full && (
              <div className="flex gap-6 text-center">
                <div><div className={`text-3xl font-semibold ${r.score >= 85 ? "text-emerald-600" : r.score >= 60 ? "text-amber-600" : "text-red-600"}`}>{r.score}</div><div className="text-xs text-slate-500">security score</div></div>
                <div><div className={`text-3xl font-semibold ${r.riskScore >= 60 ? "text-red-600" : r.riskScore >= 20 ? "text-amber-600" : "text-emerald-600"}`}>{r.riskScore}</div><div className="text-xs text-slate-500">risk score</div></div>
              </div>
            )}
            <Link to={`/signup?domain=${encodeURIComponent(r.target)}`} className="btn-primary">Monitor this daily <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <CheckCards results={r.results} findings={r.findings} />
          <div>
            <h2 className="mb-2 font-semibold text-slate-900">{r.findings.length ? `${r.findings.length} thing${r.findings.length > 1 ? "s" : ""} to fix` : "Findings"}</h2>
            <FindingsList findings={r.findings} />
          </div>
        </div>
      )}
    </>
  );
}

type Cert = { subject: string[]; issuer: string[]; validFrom: string; validTo: string; daysRemaining: number; serialNumber: string; fingerprint256: string; subjectAltName: string[]; keyType: string; keySize: number | null; curve: string | null; isCA: boolean; selfSigned: boolean; keyUsage: string[] };

function CertDecoder() {
  const [pem, setPem] = useState("");
  const decode = useMutation({ mutationFn: () => api<{ certificates: Cert[] }>("/public/tools/decode-cert", { method: "POST", json: { pem } }) });
  const hasKey = /PRIVATE KEY-----/.test(pem);
  return (
    <>
      <div className="card p-5 shadow-lg">
        <textarea className="input font-mono text-xs" rows={9} placeholder={"-----BEGIN CERTIFICATE-----\nMIIF...\n-----END CERTIFICATE-----"} value={pem} onChange={(e) => setPem(e.target.value)} />
        {hasKey && <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-red-600"><ShieldAlert className="h-4 w-4" />That contains a private key. Remove it — never paste private keys into any website.</p>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <ErrorText error={decode.error} />
          <button className="btn-primary ml-auto" disabled={!pem || hasKey || decode.isPending} onClick={() => decode.mutate()}>Decode</button>
        </div>
      </div>
      {decode.data?.certificates.map((c, i) => (
        <div key={c.fingerprint256} className="card mt-4 p-5 text-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-900">Certificate {i + 1}{c.isCA ? " · CA" : ""}{c.selfSigned ? " · self-signed" : ""}</div>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c.daysRemaining < 0 ? "bg-red-100 text-red-700" : c.daysRemaining <= 30 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"}`}>
              {c.daysRemaining < 0 ? `expired ${-c.daysRemaining} days ago` : `${c.daysRemaining} days remaining`}
            </span>
          </div>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
            <dt className="text-slate-500">Subject</dt><dd className="break-all">{c.subject.join(", ")}</dd>
            <dt className="text-slate-500">Issuer</dt><dd className="break-all">{c.issuer.join(", ")}</dd>
            <dt className="text-slate-500">Valid</dt><dd>{fmtDate(c.validFrom)} → {fmtDate(c.validTo)}</dd>
            <dt className="text-slate-500">SANs</dt><dd className="break-all">{c.subjectAltName.join(", ") || "—"}</dd>
            <dt className="text-slate-500">Key</dt><dd>{c.keyType?.toUpperCase()} {c.keySize ? `${c.keySize}-bit` : c.curve ?? ""}</dd>
            <dt className="text-slate-500">Serial</dt><dd className="break-all font-mono text-xs">{c.serialNumber}</dd>
            <dt className="text-slate-500">SHA-256</dt><dd className="break-all font-mono text-xs">{c.fingerprint256}</dd>
          </dl>
        </div>
      ))}
    </>
  );
}

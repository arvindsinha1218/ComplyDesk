import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { Field } from "./ui";

// Estimated DNS lookups per include, including nested includes (checked against published records; providers change them).
const SPF_PROVIDERS = [
  { id: "google", label: "Google Workspace", include: "_spf.google.com", lookups: 4 },
  { id: "m365", label: "Microsoft 365", include: "spf.protection.outlook.com", lookups: 2 },
  { id: "zoho", label: "Zoho Mail (India)", include: "zoho.in", lookups: 1 },
  { id: "ses", label: "Amazon SES", include: "amazonses.com", lookups: 1 },
  { id: "sendgrid", label: "SendGrid", include: "sendgrid.net", lookups: 1 },
  { id: "mailchimp", label: "Mailchimp / Mandrill", include: "servers.mcsv.net", lookups: 1 },
  { id: "freshdesk", label: "Freshdesk", include: "email.freshdesk.com", lookups: 2 },
  { id: "zendesk", label: "Zendesk", include: "mail.zendesk.com", lookups: 1 },
];

function Output({ host, value, note }: { host: string; value: string; note?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-5 rounded-lg bg-slate-900 p-4 text-sm text-slate-100">
      <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
        <span>TXT record · host <b className="text-slate-200">{host}</b></span>
        <button className="flex items-center gap-1 hover:text-white" onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      <code className="block break-all font-mono">{value}</code>
      {note && <div className="mt-2 text-xs">{note}</div>}
    </div>
  );
}

export function SpfGenerator() {
  const [providers, setProviders] = useState<string[]>(["google"]);
  const [useA, setUseA] = useState(false);
  const [useMx, setUseMx] = useState(false);
  const [ips, setIps] = useState("");
  const [includes, setIncludes] = useState("");
  const [all, setAll] = useState("~all");
  const ipList = ips.split(/[\s,]+/).filter(Boolean);
  const extra = includes.split(/[\s,]+/).filter(Boolean).map((i) => i.replace(/^include:/, ""));
  const chosen = SPF_PROVIDERS.filter((p) => providers.includes(p.id));
  const parts = ["v=spf1", ...(useA ? ["a"] : []), ...(useMx ? ["mx"] : []), ...ipList.map((ip) => (ip.includes(":") ? `ip6:${ip}` : `ip4:${ip}`)), ...chosen.map((p) => `include:${p.include}`), ...extra.map((i) => `include:${i}`), all];
  const lookups = chosen.reduce((s, p) => s + p.lookups, 0) + extra.length + (useA ? 1 : 0) + (useMx ? 1 : 0);
  const toggle = (id: string) => setProviders((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="card p-5 shadow-lg">
      <div className="text-sm font-medium text-slate-700">Who sends email for your domain?</div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {SPF_PROVIDERS.map((p) => (
          <label key={p.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${providers.includes(p.id) ? "border-teal-400 bg-teal-50" : "border-slate-200"}`}>
            <input type="checkbox" checked={providers.includes(p.id)} onChange={() => toggle(p.id)} />{p.label}
          </label>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Your own sending IPs (IPv4 / IPv6, comma-separated)"><input className="input" value={ips} onChange={(e) => setIps(e.target.value)} placeholder="203.0.113.10, 2001:db8::1" /></Field>
        <Field label="Other includes (comma-separated)"><input className="input" value={includes} onChange={(e) => setIncludes(e.target.value)} placeholder="spf.mandrillapp.com" /></Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={useA} onChange={(e) => setUseA(e.target.checked)} />Domain's A record sends mail</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={useMx} onChange={(e) => setUseMx(e.target.checked)} />MX servers send mail</label>
        <label className="flex items-center gap-1.5">Others:
          <select className="input w-auto py-1" value={all} onChange={(e) => setAll(e.target.value)}>
            <option value="~all">~all — soft fail (recommended while testing)</option><option value="-all">-all — hard fail (strict)</option>
          </select>
        </label>
      </div>
      <Output host="@" value={parts.join(" ")} note={
        <span className={lookups > 10 ? "text-red-300" : lookups > 8 ? "text-amber-300" : "text-emerald-300"}>
          About {lookups}/10 DNS lookups{lookups > 10 ? " — over the limit: receivers will return permerror. Remove an include or use ip4 ranges." : ""}
        </span>} />
      <p className="mt-2 text-xs text-slate-500">Publish only one SPF record per domain. Lookup counts are estimates; verify with the <a className="text-teal-700 underline" href="/tools/email-security-checker">email security checker</a> after publishing.</p>
    </div>
  );
}

export function DmarcGenerator() {
  const [domain, setDomain] = useState("");
  const [p, setP] = useState("none");
  const [sp, setSp] = useState("");
  const [pct, setPct] = useState(100);
  const [rua, setRua] = useState("");
  const [ruf, setRuf] = useState("");
  const [adkim, setAdkim] = useState("r");
  const [aspf, setAspf] = useState("r");
  const mailto = (s: string) => s.split(/[\s,]+/).filter(Boolean).map((a) => (a.startsWith("mailto:") ? a : `mailto:${a}`)).join(",");
  const parts = [`v=DMARC1`, `p=${p}`, sp && `sp=${sp}`, pct !== 100 && `pct=${pct}`, rua && `rua=${mailto(rua)}`, ruf && `ruf=${mailto(ruf)}`, ruf && "fo=1", adkim === "s" && "adkim=s", aspf === "s" && "aspf=s"].filter(Boolean);

  return (
    <div className="card p-5 shadow-lg">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your domain"><input className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="yourcompany.in" /></Field>
        <Field label="Policy (p)">
          <select className="input" value={p} onChange={(e) => setP(e.target.value)}>
            <option value="none">none — monitor only (start here)</option><option value="quarantine">quarantine — send failures to spam</option><option value="reject">reject — block failures (goal)</option>
          </select>
        </Field>
        <Field label="Subdomain policy (sp)">
          <select className="input" value={sp} onChange={(e) => setSp(e.target.value)}>
            <option value="">Same as policy</option><option value="none">none</option><option value="quarantine">quarantine</option><option value="reject">reject</option>
          </select>
        </Field>
        <Field label={`Apply to ${pct}% of failing mail (pct)`}><input type="range" min={1} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full" /></Field>
        <Field label="Aggregate reports to (rua) — recommended"><input className="input" value={rua} onChange={(e) => setRua(e.target.value)} placeholder="dmarc-reports@yourcompany.in" /></Field>
        <Field label="Forensic reports to (ruf) — optional"><input className="input" value={ruf} onChange={(e) => setRuf(e.target.value)} placeholder="dmarc-forensic@yourcompany.in" /></Field>
        <Field label="DKIM alignment"><select className="input" value={adkim} onChange={(e) => setAdkim(e.target.value)}><option value="r">relaxed</option><option value="s">strict</option></select></Field>
        <Field label="SPF alignment"><select className="input" value={aspf} onChange={(e) => setAspf(e.target.value)}><option value="r">relaxed</option><option value="s">strict</option></select></Field>
      </div>
      <Output host={`_dmarc${domain ? `.${domain}` : ""}`} value={parts.join("; ")}
        note={!rua ? <span className="text-amber-300">Add a rua address — without reports you can't see who is sending as your domain.</span> : p === "none" ? <span className="text-slate-300">Review reports for 2–4 weeks, then move to quarantine and reject.</span> : undefined} />
    </div>
  );
}

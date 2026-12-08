import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  ArrowRight, Radar, BellRing, FolderLock, ListChecks, FileBarChart, Globe, Webhook, ShieldCheck, Sparkles, CheckCircle2,
} from "lucide-react";
import { TOOLS } from "../../lib/tools";
import { usePageTitle } from "../../components/PublicLayout";

const FEATURES = [
  { icon: Globe, title: "Domain & certificate monitoring", text: "Daily checks of SSL certificates, domain registration, DNS, DNSSEC, email security, security headers, open ports, blocklists and uptime." },
  { icon: BellRing, title: "Alerts before things break", text: "Expiry reminders at 7–90 days, plus alerts for downtime, DNS hijacking, defacement and new subdomains — to email, Slack, Teams, Discord or webhooks." },
  { icon: FolderLock, title: "Evidence vault", text: "Store certificates, policies, VAPT reports and audit logs. Map each document to PCI DSS, ISO 27001, CERT-In and DPDP requirements." },
  { icon: ListChecks, title: "Gaps become tasks", text: "Missing evidence, VAPT findings and scan findings turn into remediation tasks with owners, SLAs and due dates." },
  { icon: FileBarChart, title: "Auditor-ready reports", text: "Readiness per framework, an auditor role for approvals, and AI-written executive summaries for your board." },
  { icon: Webhook, title: "API, CLI & SIEM", text: "REST API, a CI-friendly CLI, signed webhooks, Splunk HEC and CEF export so findings land where your SOC works." },
];

const FRAMEWORKS = [
  { name: "PCI DSS v4.0.1", text: "Card data security for payment aggregators, gateways and issuers." },
  { name: "ISO/IEC 27001:2022", text: "Annex A controls with evidence and review cycles." },
  { name: "VAPT programme", text: "Scope, reports, findings and retest evidence." },
  { name: "CERT-In Directions", text: "6-hour incident reporting, log retention and NTP sync." },
  { name: "DPDP Act 2023", text: "Consent, notices, breach response and data-principal rights." },
];

export default function Home() {
  usePageTitle("Compliance automation & free website security tools");
  const nav = useNavigate();
  const [domain, setDomain] = useState("");
  const scan = (e: React.FormEvent) => { e.preventDefault(); if (domain.trim()) nav(`/tools/website-security-scan?d=${encodeURIComponent(domain.trim())}`); };

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-slate-950 text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(20,184,166,0.25),transparent_55%)]" />
        <div className="relative mx-auto max-w-6xl px-4 py-20 sm:py-28">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-xs font-medium text-teal-200"><Sparkles className="h-3.5 w-3.5" />Free security scan — no signup</div>
          <h1 className="mt-5 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Never miss a certificate expiry, an exposed port or an audit deadline.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-slate-300">
            ComplyDesk monitors your domains every day and keeps your PCI DSS, ISO 27001, CERT-In and DPDP evidence audit-ready — built for fintechs, NBFCs and IT companies.
          </p>
          <form onSubmit={scan} className="mt-8 flex max-w-xl flex-col gap-2 sm:flex-row">
            <input className="flex-1 rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-white placeholder:text-slate-400 outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/30"
              placeholder="Enter your domain, e.g. yourcompany.in" value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Domain to scan" />
            <button className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-500 px-5 py-3 font-medium text-slate-950 hover:bg-teal-400"><Radar className="h-5 w-5" />Scan free</button>
          </form>
          <p className="mt-3 text-sm text-slate-400">9 checks in about 30 seconds · security score · prioritised fixes</p>
        </div>
      </section>

      {/* Stats strip */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-8 text-center sm:grid-cols-4">
          {[["14", "security checks per domain"], ["15", "free tools, no login"], ["5", "compliance frameworks"], ["80+", "mapped requirements"]].map(([n, l]) => (
            <div key={l}><div className="text-3xl font-semibold text-slate-900">{n}</div><div className="mt-1 text-sm text-slate-500">{l}</div></div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-16 bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-4">
          <SectionHead kicker="Platform" title="Monitoring and compliance in one workspace" text="Outages from expired certificates and audit findings from missing evidence have the same cause: nobody was watching. ComplyDesk watches both." />
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="card p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700"><f.icon className="h-5 w-5" /></div>
                <h3 className="mt-4 font-semibold text-slate-900">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-20">
        <div className="mx-auto max-w-6xl px-4">
          <SectionHead kicker="How it works" title="From domain list to audit evidence in three steps" />
          <div className="mt-12 grid gap-8 md:grid-cols-3">
            {[
              ["Add your domains", "Websites, APIs and payment pages. The first scan runs immediately, then every 24 hours."],
              ["Fix what we find", "Each finding comes with a severity, a recommendation and a one-click remediation task."],
              ["Prove it to auditors", "Save any scan as evidence mapped to PCI DSS 4.2.1, ISO 27001 A.8.24 / A.8.8 and DPDP."],
            ].map(([t, d], i) => (
              <div key={t} className="relative">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">{i + 1}</div>
                <h3 className="mt-4 font-semibold text-slate-900">{t}</h3>
                <p className="mt-1.5 text-sm text-slate-600">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Free tools */}
      <section className="bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-4">
          <SectionHead kicker="Free tools" title="Free security tools — no account needed" text="The same scanners that power daily monitoring, available to anyone." />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TOOLS.slice(0, 9).map((t) => <ToolCard key={t.slug} slug={t.slug} />)}
          </div>
          <div className="mt-8 text-center"><Link to="/tools" className="btn-ghost px-4 py-2">See all {TOOLS.length} free tools <ArrowRight className="h-4 w-4" /></Link></div>
        </div>
      </section>

      {/* Compliance */}
      <section id="compliance" className="scroll-mt-16 py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 lg:grid-cols-2">
          <div>
            <SectionHead align="left" kicker="Compliance" title="Built for Indian regulated businesses" text="Track the evidence auditors and regulators ask for, see what is missing or expiring, and invite your QSA or lead auditor to review it directly." />
            <ul className="mt-6 space-y-2 text-sm text-slate-700">
              {["Readiness score per framework", "Expiry reminders for certificates, policies and reports", "VAPT CSV import into tracked remediation", "Auditor role with approve / reject and comments"].map((x) => (
                <li key={x} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />{x}</li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3">
            {FRAMEWORKS.map((f) => (
              <div key={f.name} className="card flex items-start gap-3 p-4">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-600" />
                <div><div className="font-semibold text-slate-900">{f.name}</div><div className="text-sm text-slate-600">{f.text}</div></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <CtaBand />
    </>
  );
}

export function SectionHead({ kicker, title, text, align = "center" }: { kicker: string; title: string; text?: string; align?: "center" | "left" }) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : ""}>
      <div className="text-sm font-semibold uppercase tracking-wider text-teal-700">{kicker}</div>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{title}</h2>
      {text && <p className="mt-3 text-slate-600">{text}</p>}
    </div>
  );
}

export function ToolCard({ slug }: { slug: string }) {
  const t = TOOLS.find((x) => x.slug === slug)!;
  return (
    <Link to={`/tools/${t.slug}`} className="card group flex gap-4 p-5 transition hover:border-teal-300 hover:shadow-md">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-teal-300"><t.icon className="h-5 w-5" /></div>
      <div>
        <div className="font-semibold text-slate-900 group-hover:text-teal-700">{t.name}</div>
        <p className="mt-1 text-sm text-slate-600">{t.short}</p>
      </div>
    </Link>
  );
}

export function CtaBand({ domain }: { domain?: string }) {
  return (
    <section className="bg-slate-950 py-16 text-white">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 text-center">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight">{domain ? `Monitor ${domain} every day` : "Start monitoring your domains today"}</h2>
        <p className="max-w-xl text-slate-300">Get alerted before certificates or domains expire, when ports open or DNS changes — and keep the evidence for your next audit.</p>
        <Link to={domain ? `/signup?domain=${encodeURIComponent(domain)}` : "/signup"} className="inline-flex items-center gap-2 rounded-lg bg-teal-500 px-5 py-3 font-medium text-slate-950 hover:bg-teal-400">Create your workspace <ArrowRight className="h-4 w-4" /></Link>
      </div>
    </section>
  );
}

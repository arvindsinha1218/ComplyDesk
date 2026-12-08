import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { api, inr } from "../../lib/api";
import { usePageTitle } from "../../components/PublicLayout";
import { SectionHead } from "./Home";

type Plan = { id: string; name: string; priceInr: number; highlights: string[] };

const FAQ = [
  ["Are the free tools really free?", "Yes. All the tools on the Free tools page work without an account. Results aren't stored. There is a fair-use limit per IP address."],
  ["What does daily monitoring add?", "Scheduled scans, change detection (DNS, defacement, WHOIS privacy, new subdomains), expiry reminders, alert channels, scan history and saving scans as audit evidence."],
  ["Is GST included?", "Prices are per month and exclude 18% GST."],
  ["Can our auditor get access?", "On Growth and Enterprise, invite your QSA or ISO lead auditor with the Auditor role. They can review and approve evidence but can't change anything else."],
  ["Do you scan our internal network?", "No. ComplyDesk only checks what is visible from the internet, and refuses private and internal addresses."],
];

export default function Pricing() {
  usePageTitle("Pricing");
  const { data: plans = [] } = useQuery<Plan[]>({ queryKey: ["public-plans"], queryFn: () => api("/public/plans") });
  return (
    <div className="bg-slate-50">
      <div className="mx-auto max-w-6xl px-4 py-16">
        <SectionHead kicker="Pricing" title="Simple monthly plans" text="Every plan includes domain monitoring, the evidence vault and compliance reports. Free tools stay free." />
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {plans.map((p) => {
            const popular = p.id === "growth";
            return (
              <div key={p.id} className={`card relative flex flex-col p-6 ${popular ? "ring-2 ring-teal-500" : ""}`}>
                {popular && <span className="absolute -top-3 left-6 rounded-full bg-teal-600 px-3 py-0.5 text-xs font-medium text-white">Most popular</span>}
                <div className="text-lg font-semibold text-slate-900">{p.name}</div>
                <div className="mt-3 text-4xl font-semibold text-slate-900">{inr(p.priceInr)}<span className="text-base font-normal text-slate-500">/month</span></div>
                <div className="text-xs text-slate-400">+ GST</div>
                <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-700">{p.highlights.map((h) => <li key={h} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />{h}</li>)}</ul>
                <Link to="/signup" className={`mt-6 justify-center ${popular ? "btn-primary" : "btn-ghost"} py-2`}>Get started</Link>
              </div>
            );
          })}
        </div>
        <div className="mx-auto mt-20 max-w-3xl">
          <h2 className="mb-6 text-center text-2xl font-semibold text-slate-900">Questions</h2>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group p-5">
                <summary className="cursor-pointer list-none font-medium text-slate-900">{q}<span className="float-right text-slate-400 group-open:rotate-45">+</span></summary>
                <p className="mt-2 text-sm text-slate-600">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

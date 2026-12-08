import { TOOLS, type Tool } from "../../lib/tools";
import { usePageTitle } from "../../components/PublicLayout";
import { CtaBand, ToolCard } from "./Home";

const CATEGORIES: Tool["category"][] = ["Security", "SSL & certificates", "Domain & DNS", "Email"];

export default function Tools() {
  usePageTitle("Free website security tools");
  return (
    <>
      <section className="bg-slate-950 py-16 text-white">
        <div className="mx-auto max-w-6xl px-4">
          <h1 className="text-4xl font-semibold tracking-tight">Free security tools</h1>
          <p className="mt-3 max-w-2xl text-lg text-slate-300">{TOOLS.length} tools for SSL, DNS, email security and attack surface — free, no login, nothing stored.</p>
        </div>
      </section>
      <div className="mx-auto max-w-6xl space-y-12 px-4 py-14">
        {CATEGORIES.map((c) => (
          <section key={c}>
            <h2 className="mb-4 text-lg font-semibold text-slate-900">{c}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{TOOLS.filter((t) => t.category === c).map((t) => <ToolCard key={t.slug} slug={t.slug} />)}</div>
          </section>
        ))}
      </div>
      <CtaBand />
    </>
  );
}

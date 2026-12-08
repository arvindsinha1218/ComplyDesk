import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { CheckSquare, Menu, X } from "lucide-react";
import { auth } from "../lib/api";
import { TOOLS } from "../lib/tools";

export function usePageTitle(title: string) {
  useEffect(() => { document.title = `${title} | ComplyDesk`; }, [title]);
}

const LINKS = [
  { to: "/#features", label: "Features" },
  { to: "/tools", label: "Free tools" },
  { to: "/pricing", label: "Pricing" },
];

export default function PublicLayout() {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const signedIn = !!auth.token;
  useEffect(() => {
    setOpen(false);
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
    else window.scrollTo(0, 0);
  }, [pathname, hash]);

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-800">
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link to="/" className="flex items-center gap-2 text-lg font-semibold text-slate-900"><CheckSquare className="h-6 w-6 text-teal-600" />ComplyDesk</Link>
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            {LINKS.map((l) => <NavLink key={l.to} to={l.to} className={({ isActive }) => (isActive && !l.to.includes("#") ? "text-teal-700" : "hover:text-slate-900")}>{l.label}</NavLink>)}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {signedIn ? <Link to="/dashboard" className="btn-primary">Open dashboard</Link> : <>
              <Link to="/login" className="btn px-3 text-slate-700 hover:text-slate-900">Sign in</Link>
              <Link to="/signup" className="btn-primary">Get started</Link>
            </>}
          </div>
          <button className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
        </div>
        {open && (
          <div className="space-y-1 border-t border-slate-200 px-4 py-3 md:hidden">
            {LINKS.map((l) => <Link key={l.to} to={l.to} className="block py-1.5 text-sm font-medium">{l.label}</Link>)}
            <Link to={signedIn ? "/dashboard" : "/signup"} className="btn-primary mt-2 w-full justify-center">{signedIn ? "Open dashboard" : "Get started"}</Link>
            {!signedIn && <Link to="/login" className="block py-1.5 text-center text-sm">Sign in</Link>}
          </div>
        )}
      </header>

      <main className="flex-1"><Outlet /></main>

      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="flex items-center gap-2 font-semibold text-slate-900"><CheckSquare className="h-5 w-5 text-teal-600" />ComplyDesk</div>
            <p className="mt-2 text-slate-500">Compliance evidence and external security monitoring for fintechs, NBFCs and IT companies in India.</p>
          </div>
          <FooterCol title="Free tools" links={TOOLS.slice(0, 6).map((t) => ({ to: `/tools/${t.slug}`, label: t.name }))} />
          <FooterCol title="More tools" links={TOOLS.slice(6, 12).map((t) => ({ to: `/tools/${t.slug}`, label: t.name }))} />
          <FooterCol title="Product" links={[{ to: "/#features", label: "Features" }, { to: "/#compliance", label: "Compliance frameworks" }, { to: "/pricing", label: "Pricing" }, { to: "/signup", label: "Create account" }, { to: "/login", label: "Sign in" }]} />
        </div>
        <div className="border-t border-slate-200 py-4 text-center text-xs text-slate-400">© {new Date().getFullYear()} ComplyDesk. Free tools are provided as-is; only scan domains you own or are authorised to assess.</div>
      </footer>
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: { to: string; label: string }[] }) {
  return (
    <div>
      <div className="mb-2 font-semibold text-slate-900">{title}</div>
      <ul className="space-y-1.5">{links.map((l) => <li key={l.to}><Link to={l.to} className="text-slate-500 hover:text-teal-700">{l.label}</Link></li>)}</ul>
    </div>
  );
}

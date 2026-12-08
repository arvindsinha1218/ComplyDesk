import type { ReactNode } from "react";

const SEV: Record<string, string> = {
  critical: "bg-red-100 text-red-700 ring-red-200",
  high: "bg-orange-100 text-orange-700 ring-orange-200",
  medium: "bg-amber-100 text-amber-700 ring-amber-200",
  low: "bg-slate-100 text-slate-600 ring-slate-200",
  info: "bg-sky-50 text-sky-700 ring-sky-200",
};
const STATUS: Record<string, string> = {
  compliant: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  approved: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  done: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  valid: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  in_review: "bg-sky-100 text-sky-700 ring-sky-200",
  pending: "bg-sky-100 text-sky-700 ring-sky-200",
  in_progress: "bg-sky-100 text-sky-700 ring-sky-200",
  expired: "bg-amber-100 text-amber-800 ring-amber-200",
  stale: "bg-amber-100 text-amber-800 ring-amber-200",
  expiring: "bg-amber-100 text-amber-800 ring-amber-200",
  missing: "bg-red-50 text-red-700 ring-red-200",
  open: "bg-red-50 text-red-700 ring-red-200",
  rejected: "bg-red-100 text-red-700 ring-red-200",
  not_applicable: "bg-slate-100 text-slate-500 ring-slate-200",
  resolved: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  accepted: "bg-slate-100 text-slate-600 ring-slate-200",
  up: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  down: "bg-red-100 text-red-700 ring-red-200",
};

export function Badge({ value, kind = "status" }: { value: string; kind?: "status" | "severity" }) {
  const cls = (kind === "severity" ? SEV : STATUS)[value] ?? "bg-slate-100 text-slate-600 ring-slate-200";
  const label = value === "not_applicable" ? "N/A" : value.replace(/_/g, " ");
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${cls}`}>{label}</span>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone = "slate" }: { label: string; value: ReactNode; hint?: string; tone?: "slate" | "red" | "amber" | "green" }) {
  const color = { slate: "text-slate-900", red: "text-red-600", amber: "text-amber-600", green: "text-emerald-600" }[tone];
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className={`card max-h-[90vh] w-full overflow-y-auto p-5 ${wide ? "max-w-3xl" : "max-w-lg"}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <button className="text-slate-400 hover:text-slate-600" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="p-10 text-center text-sm text-slate-500">{children}</div>;
}

export function Progress({ value }: { value: number }) {
  const color = value >= 85 ? "bg-emerald-500" : value >= 60 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="text-sm text-red-600">{error instanceof Error ? error.message : String(error)}</p>;
}

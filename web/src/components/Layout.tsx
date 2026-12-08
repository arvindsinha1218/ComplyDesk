import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutDashboard, Layers, FolderOpen, ListChecks, FileBarChart, Settings, LogOut, CheckSquare, Bell, Crown, Globe, Radar, Wrench } from "lucide-react";
import { api, auth, fmtDate, UPGRADE_EVENT, type Me } from "../lib/api";
import { Modal } from "./ui";

export const useMe = () => useQuery<Me>({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me"), staleTime: Infinity });

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/frameworks", label: "Frameworks", icon: Layers },
  { to: "/documents", label: "Evidence vault", icon: FolderOpen },
  { to: "/monitoring", label: "Domain monitoring", icon: Globe },
  { to: "/scan", label: "Security scan", icon: Radar },
  { to: "/tasks", label: "Remediation", icon: ListChecks },
  { to: "/reports", label: "Reports", icon: FileBarChart },
  { to: "/settings", label: "Settings & plan", icon: Settings },
  { to: "/tools", label: "Free tools", icon: Wrench },
];

type Notifs = { unread: number; items: { id: string; kind: string; message: string; read: boolean; createdAt: string }[] };

function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useQuery<Notifs>({ queryKey: ["notifications"], queryFn: () => api("/notifications"), refetchInterval: 60_000 });
  const markRead = useMutation({ mutationFn: () => api("/notifications/read", { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  return (
    <div className="relative">
      <button className="btn-ghost relative" onClick={() => { setOpen(!open); if (!open && data?.unread) markRead.mutate(); }} aria-label="Notifications">
        <Bell className="h-4 w-4" />
        {!!data?.unread && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 max-h-96 w-96 overflow-y-auto p-2">
          {!data?.items.length && <div className="p-4 text-center text-sm text-slate-500">No reminders yet</div>}
          {data?.items.map((n) => (
            <div key={n.id} className={`rounded-lg px-3 py-2 text-sm ${n.read ? "text-slate-600" : "bg-teal-50 text-slate-800"}`}>
              <div>{n.message}</div>
              <div className="mt-0.5 text-xs text-slate-400">{n.kind} · {fmtDate(n.createdAt)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { data: me } = useMe();
  const nav = useNavigate();
  const [upgradeMsg, setUpgradeMsg] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setUpgradeMsg((e as CustomEvent<string>).detail ?? "This needs a higher plan.");
    window.addEventListener(UPGRADE_EVENT, on);
    return () => window.removeEventListener(UPGRADE_EVENT, on);
  }, []);
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-slate-900 text-slate-300">
        <div className="flex items-center gap-2 px-5 py-5 text-white">
          <CheckSquare className="h-6 w-6 text-teal-400" />
          <div>
            <div className="font-semibold leading-tight">ComplyDesk</div>
            <div className="text-[11px] text-slate-400">Compliance & audit automation</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${isActive ? "bg-slate-800 text-white" : "hover:bg-slate-800/60 hover:text-white"}`}>
              <Icon className="h-4 w-4" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 p-4 text-xs">
          <div className="truncate font-medium text-white">{me?.orgName}</div>
          <div className="truncate text-slate-400">{me?.name} · {me?.role?.toLowerCase()} · <span className="capitalize">{me?.plan}</span></div>
          <button className="mt-3 flex items-center gap-1.5 text-slate-400 hover:text-white" onClick={() => { auth.clear(); nav("/login"); }}>
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">
        <div className="no-print -mt-2 mb-4 flex justify-end"><NotificationBell /></div>
        {me?.role === "AUDITOR" && (
          <div className="no-print mb-4 rounded-lg border border-violet-200 bg-violet-50 px-4 py-2 text-sm text-violet-700">
            Auditor view — read-only. You can approve or reject evidence on each framework page.
          </div>
        )}
        {me?.role === "VIEWER" && (
          <div className="no-print mb-4 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-600">
            Viewer — read-only access to dashboards, evidence, monitoring and reports.
          </div>
        )}
        <Outlet />
      </main>
      <Modal open={!!upgradeMsg} onClose={() => setUpgradeMsg(null)} title="Upgrade required">
        <div className="flex gap-3">
          <Crown className="h-6 w-6 shrink-0 text-amber-500" />
          <p className="text-sm text-slate-700">{upgradeMsg}</p>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setUpgradeMsg(null)}>Not now</button>
          <button className="btn-primary" onClick={() => { setUpgradeMsg(null); nav("/settings"); }}>See plans</button>
        </div>
      </Modal>
    </div>
  );
}

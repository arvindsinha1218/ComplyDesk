const TOKEN_KEY = "complydesk.token";

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set(token: string) { localStorage.setItem(TOKEN_KEY, token); },
  clear() { localStorage.removeItem(TOKEN_KEY); },
};

export const UPGRADE_EVENT = "complydesk:upgrade-required";

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (auth.token) headers.set("Authorization", `Bearer ${auth.token}`);
  let body = init.body;
  if (init.json !== undefined) { headers.set("Content-Type", "application/json"); body = JSON.stringify(init.json); }
  const res = await fetch(`/api${path}`, { ...init, headers, body });
  if (res.status === 401 && !path.startsWith("/auth/login")) { auth.clear(); location.href = "/login"; }
  if (res.status === 204) return undefined as T;
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
  if (res.status === 402) window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: (data as any)?.error }));
  if (!res.ok) throw new Error((data as any)?.error ?? res.statusText);
  return data as T;
}

/** Downloads a protected file with the bearer token. */
export async function download(path: string, fallbackName: string) {
  const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${auth.token}` } });
  if (!res.ok) throw new Error("Download failed");
  const name = /filename="?([^"]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const daysUntil = (d?: string | null) => (d ? Math.floor((new Date(d).getTime() - Date.now()) / 86_400_000) : null);
export const toDateInput = (d?: string | null) => (d ? d.slice(0, 10) : "");

export type Me = { id: string; name: string; email: string; role: "ADMIN" | "MEMBER" | "AUDITOR" | "VIEWER"; orgName: string; industry: string; plan: string };

export type ReqStatus = "compliant" | "in_review" | "expired" | "missing" | "not_applicable";

export type Doc = {
  id: string; title: string; category: string; fileName: string | null; mimeType: string | null; size: number;
  issuedAt: string | null; expiresAt: string | null; owner: string | null; notes: string | null; aiSummary: string | null;
  uploadedBy: string; createdAt: string; links: { id: string; requirementId: string; status: string }[];
};

export type Task = {
  id: string; title: string; description: string | null; requirementId: string | null; frameworkId: string | null;
  source: string; severity: string; status: string; assignee: string | null; dueDate: string | null; closedAt: string | null; createdAt: string;
};

export type FrameworkDetail = {
  id: string; name: string; shortName: string; description: string; enabled: boolean; auditDate: string | null;
  counts: Record<ReqStatus, number>; applicable: number; coverage: number; readiness: number;
  requirements: {
    id: string; ref: string; domain: string; title: string; expectedEvidence: string; frequency: string; status: ReqStatus;
    owner: string | null; note: string | null; openTasks: number;
    evidence: { linkId: string; status: string; validity: string; reviewComment: string | null; reviewedBy: string | null; document: { id: string; title: string; category: string; expiresAt: string | null; issuedAt: string | null; fileName: string | null } }[];
  }[];
};

export type CatalogItem = { id: string; name: string; shortName: string; description: string; requirementCount: number; enabled: boolean; readiness: number | null; coverage: number | null; counts: Record<ReqStatus, number> | null; auditDate: string | null };

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Send, Trash2, KeyRound, Copy } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { Badge, Empty, ErrorText, Field, Modal } from "./ui";

type Channel = { id: string; type: string; name: string; target: string; secret: string | null; events: string; enabled: boolean; lastError: string | null };
type Channels = { chatAlerts: boolean; siem: boolean; events: string[]; channels: Channel[] };

const TYPES: Record<string, { label: string; placeholder: string; secret?: string }> = {
  email: { label: "Email", placeholder: "security@yourcompany.in" },
  slack: { label: "Slack", placeholder: "https://hooks.slack.com/services/…" },
  teams: { label: "Microsoft Teams", placeholder: "https://…webhook.office.com/…" },
  discord: { label: "Discord", placeholder: "https://discord.com/api/webhooks/…" },
  webhook: { label: "Webhook (signed JSON)", placeholder: "https://api.yourcompany.in/hooks/complydesk", secret: "Signing secret (HMAC-SHA256, optional)" },
  splunk: { label: "Splunk HEC", placeholder: "https://splunk.yourcompany.in:8088/services/collector/event", secret: "HEC token" },
};
const EVENT_LABELS: Record<string, string> = { expiry: "Expiry reminders", findings: "New findings", downtime: "Downtime", dns_change: "DNS changes" };

export function AlertChannels() {
  const qc = useQueryClient();
  const { data } = useQuery<Channels>({ queryKey: ["channels"], queryFn: () => api("/monitoring/channels") });
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const inv = () => qc.invalidateQueries({ queryKey: ["channels"] });
  const patch = useMutation({ mutationFn: ({ id, ...json }: { id: string; enabled: boolean }) => api(`/monitoring/channels/${id}`, { method: "PATCH", json }), onSuccess: inv });
  const del = useMutation({ mutationFn: (id: string) => api(`/monitoring/channels/${id}`, { method: "DELETE" }), onSuccess: inv });
  const test = useMutation({ mutationFn: (id: string) => api(`/monitoring/channels/${id}/test`, { method: "POST" }), onSuccess: () => { setNote("Test alert sent."); inv(); }, onError: () => inv() });

  return (
    <section>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="font-semibold">Alert channels</h2>
        <button className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add channel</button>
      </div>
      <p className="mb-3 text-sm text-slate-500">Where domain-monitoring alerts go: expiry reminders, new findings, downtime and DNS changes. {data && !data.chatAlerts && "Slack, Teams, Discord and webhooks need the Growth plan."}</p>
      {note && <p className="mb-2 text-sm text-emerald-700">{note}</p>}
      <ErrorText error={test.error ?? patch.error} />
      <div className="card overflow-hidden">
        {!data?.channels.length ? <Empty>No channels. In-app notifications are always on.</Empty> : (
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">Channel</th><th className="th">Destination</th><th className="th">Events</th><th className="th">Enabled</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.channels.map((c) => (
                <tr key={c.id}>
                  <td className="td"><div className="font-medium">{c.name}</div><div className="text-xs text-slate-500">{TYPES[c.type]?.label ?? c.type}</div></td>
                  <td className="td max-w-xs"><div className="truncate text-xs text-slate-600" title={c.target}>{c.target}</div>{c.lastError && <div className="truncate text-xs text-red-600" title={c.lastError}>Last error: {c.lastError}</div>}</td>
                  <td className="td text-xs text-slate-600">{c.events.split(",").map((e) => EVENT_LABELS[e] ?? e).join(", ")}</td>
                  <td className="td"><input type="checkbox" checked={c.enabled} onChange={(e) => patch.mutate({ id: c.id, enabled: e.target.checked })} /></td>
                  <td className="td whitespace-nowrap text-right">
                    <button className="btn-ghost px-2 py-1 text-xs" disabled={test.isPending} onClick={() => { setNote(null); test.mutate(c.id); }}><Send className="h-3.5 w-3.5" />Test</button>
                    <button className="btn-ghost px-2 py-1 text-xs text-red-600" onClick={() => confirm(`Delete ${c.name}?`) && del.mutate(c.id)}><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-400">Webhooks are signed with <code>x-complydesk-signature: sha256=…</code> over the raw body. Email delivery is logged to the server console until an SMTP provider is configured.</p>
      {adding && data && <AddChannel events={data.events} chat={data.chatAlerts} siem={data.siem} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddChannel({ events, chat, siem, onClose }: { events: string[]; chat: boolean; siem: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [type, setType] = useState("email");
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [secret, setSecret] = useState("");
  const [ev, setEv] = useState<string[]>(events);
  const add = useMutation({
    mutationFn: () => api("/monitoring/channels", { method: "POST", json: { type, name: name || TYPES[type].label, target, secret: secret || null, events: ev } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["channels"] }); onClose(); },
  });
  const allowed = (t: string) => t === "email" || (t === "splunk" ? siem : chat);
  return (
    <Modal open onClose={onClose} title="Add alert channel">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Field label="Type">
          <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k} disabled={!allowed(k)}>{v.label}{!allowed(k) ? (k === "splunk" ? " (Enterprise)" : " (Growth+)") : ""}</option>)}
          </select>
        </Field>
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={`e.g. #sec-alerts`} /></Field>
        <Field label={type === "email" ? "Email address" : "URL (https)"}><input className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={TYPES[type].placeholder} required /></Field>
        {TYPES[type].secret && <Field label={TYPES[type].secret!}><input className="input" value={secret} onChange={(e) => setSecret(e.target.value)} /></Field>}
        <div>
          <div className="mb-1 text-xs font-medium text-slate-600">Events</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{events.map((e) => <label key={e} className="flex items-center gap-1.5"><input type="checkbox" checked={ev.includes(e)} onChange={() => setEv(ev.includes(e) ? ev.filter((x) => x !== e) : [...ev, e])} />{EVENT_LABELS[e] ?? e}</label>)}</div>
        </div>
        <ErrorText error={add.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={add.isPending || !ev.length}>Add</button></div>
      </form>
    </Modal>
  );
}

type Key = { id: string; name: string; prefix: string; scopes: string; createdBy: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string };

export function ApiKeys() {
  const qc = useQueryClient();
  const { data } = useQuery<{ apiEnabled: boolean; keys: Key[] }>({ queryKey: ["api-keys"], queryFn: () => api("/monitoring/api-keys") });
  const [name, setName] = useState("");
  const [write, setWrite] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const inv = () => qc.invalidateQueries({ queryKey: ["api-keys"] });
  const create = useMutation({ mutationFn: () => api<{ key: string }>("/monitoring/api-keys", { method: "POST", json: { name, write } }), onSuccess: (r) => { setCreated(r.key); setName(""); inv(); } });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/monitoring/api-keys/${id}`, { method: "DELETE" }), onSuccess: inv });
  const curl = `curl -H "Authorization: Bearer ${created ?? "cd_live_…"}" ${location.origin.replace(":5210", ":4400")}/api/v1/domains`;

  return (
    <section>
      <h2 className="mb-1 font-semibold">API keys</h2>
      <p className="mb-3 text-sm text-slate-500">Use the REST API (<code>/api/v1</code>) to add domains, trigger scans and pull findings into your own tooling. 120 requests/minute per key.</p>
      {data && !data.apiEnabled ? <div className="card p-4 text-sm text-slate-500">The REST API is available on Growth and Enterprise plans.</div> : <>
        <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <input className="input max-w-xs" placeholder="Key name, e.g. CI pipeline" value={name} onChange={(e) => setName(e.target.value)} required />
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />Allow write (add/remove domains, trigger scans)</label>
          <button className="btn-primary" disabled={create.isPending}><KeyRound className="h-4 w-4" />Create key</button>
        </form>
        <ErrorText error={create.error} />
        {created && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
            <div className="mb-1 font-medium text-amber-900">Copy this key now — it won't be shown again.</div>
            <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-1 text-xs">{created}</code>
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => navigator.clipboard.writeText(created)}><Copy className="h-3.5 w-3.5" />Copy</button></div>
          </div>
        )}
        <div className="card overflow-hidden">
          {!data?.keys.length ? <Empty>No API keys yet.</Empty> : (
            <table className="w-full">
              <thead className="bg-slate-50"><tr><th className="th">Name</th><th className="th">Key</th><th className="th">Scopes</th><th className="th">Created</th><th className="th">Last used</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.keys.map((k) => (
                  <tr key={k.id} className={k.revokedAt ? "opacity-50" : ""}>
                    <td className="td">{k.name}</td><td className="td font-mono text-xs">{k.prefix}…</td><td className="td text-xs">{k.scopes}</td>
                    <td className="td text-xs">{fmtDate(k.createdAt)} · {k.createdBy}</td><td className="td text-xs">{k.lastUsedAt ? fmtDate(k.lastUsedAt) : "never"}</td>
                    <td className="td text-right">{k.revokedAt ? <Badge value="rejected" /> : <button className="text-xs text-red-600 hover:underline" onClick={() => confirm(`Revoke ${k.name}? Integrations using it will stop working.`) && revoke.mutate(k.id)}>Revoke</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{curl}</pre>
      </>}
    </section>
  );
}

import crypto from "node:crypto";
import { prisma } from "../lib/db";
import { planOf } from "../lib/plans";
import { assertPublicHost } from "../scanners/net";

export type AlertEvent = "expiry" | "findings" | "downtime" | "dns_change" | "test";
export const ALERT_EVENTS: Exclude<AlertEvent, "test">[] = ["expiry", "findings", "downtime", "dns_change"];
export const CHANNEL_TYPES = ["email", "slack", "teams", "discord", "webhook", "splunk"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export type AlertPayload = {
  event: AlertEvent; title: string; lines: string[];
  domain?: { id: string; hostname: string; score: number | null; riskScore: number | null };
  findings?: { severity: string; title: string; detail?: string | null; check: string }[];
};

/** In-app notification, de-duplicated by refKey. Returns true when newly created. */
export async function createNotification(orgId: string, kind: string, message: string, refKey: string) {
  try {
    await prisma.notification.create({ data: { orgId, kind, message, refKey } });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return false;
    throw e;
  }
}

async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  await assertPublicHost(new URL(url).hostname); // webhook targets get the same SSRF guard as scans
  const json = JSON.stringify(body);
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: json, signal: AbortSignal.timeout(10_000), redirect: "error" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

async function sendOne(ch: { type: string; target: string; secret: string | null }, orgName: string, p: AlertPayload) {
  const text = `${p.title}\n${p.lines.map((l) => `• ${l}`).join("\n")}`;
  switch (ch.type as ChannelType) {
    case "email":
      // Email transport isn't wired yet (no SMTP provider configured) — logged for now.
      console.log(`[alert:email → ${ch.target}] ${text.replace(/\n/g, " | ")}`);
      return;
    case "slack":
      return post(ch.target, { text: `*${p.title}*\n${p.lines.map((l) => `• ${l}`).join("\n")}` });
    case "discord":
      return post(ch.target, { content: `**${p.title}**\n${p.lines.map((l) => `• ${l}`).join("\n")}`.slice(0, 1990) });
    case "teams":
      return post(ch.target, { "@type": "MessageCard", "@context": "https://schema.org/extensions", summary: p.title, themeColor: "0D9488", title: p.title, text: p.lines.join("<br>") });
    case "splunk":
      return post(ch.target, { source: "complydesk", sourcetype: "complydesk:alert", event: { organisation: orgName, ...p } }, ch.secret ? { authorization: `Splunk ${ch.secret}` } : {});
    case "webhook": {
      const body = { organisation: orgName, generatedAt: new Date().toISOString(), ...p };
      const sig = ch.secret ? crypto.createHmac("sha256", ch.secret).update(JSON.stringify(body)).digest("hex") : null;
      return post(ch.target, body, sig ? { "x-complydesk-signature": `sha256=${sig}` } : {});
    }
  }
}

/** Fan out to every enabled channel subscribed to the event. Chat/webhook/SIEM channels need a plan that includes them. */
export async function dispatch(orgId: string, p: AlertPayload, onlyChannelId?: string) {
  const { org, plan } = await planOf(orgId);
  const channels = await prisma.alertChannel.findMany({ where: { orgId, enabled: true, ...(onlyChannelId ? { id: onlyChannelId } : {}) } });
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const ch of channels) {
    if (p.event !== "test" && !ch.events.split(",").includes(p.event)) continue;
    if (ch.type !== "email" && !plan.chatAlerts) continue;
    if (ch.type === "splunk" && !plan.siem) continue;
    try {
      await sendOne(ch, org.name, p);
      if (ch.lastError) await prisma.alertChannel.update({ where: { id: ch.id }, data: { lastError: null } });
      results.push({ id: ch.id, ok: true });
    } catch (e) {
      const error = (e as Error).message;
      await prisma.alertChannel.update({ where: { id: ch.id }, data: { lastError: `${new Date().toISOString().slice(0, 16)} ${error}` } });
      results.push({ id: ch.id, ok: false, error });
    }
  }
  return results;
}

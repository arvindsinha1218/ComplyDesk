import { prisma } from "../lib/db";
import { DAY } from "../lib/util";

const WINDOWS = [30, 7]; // days-before-expiry reminders

/**
 * Scans every organisation for expiring/expired documents and overdue tasks.
 * Creates de-duplicated in-app notifications and a renewal task per expiring document.
 * Email delivery is a stub (console) — wire SES/SendGrid in `deliver`.
 */
export async function runReminders(now = new Date()) {
  const horizon = new Date(now.getTime() + 30 * DAY);
  const docs = await prisma.document.findMany({ where: { expiresAt: { not: null, lte: horizon } } });
  let created = 0;

  for (const d of docs) {
    const days = Math.floor((d.expiresAt!.getTime() - now.getTime()) / DAY);
    const stamp = d.expiresAt!.toISOString().slice(0, 10);
    if (days < 0) {
      created += await notify(d.orgId, "expired", `"${d.title}" expired on ${stamp}. Upload a renewed document.`, `doc:${d.id}:expired:${stamp}`);
    } else {
      const window = days <= WINDOWS[1] ? WINDOWS[1] : WINDOWS[0];
      created += await notify(d.orgId, "expiry", `"${d.title}" expires in ${days} day${days === 1 ? "" : "s"} (${stamp}).`, `doc:${d.id}:${window}:${stamp}`);
    }
    // One renewal task per document version (keyed on expiry date).
    await prisma.task.upsert({
      where: { orgId_refKey: { orgId: d.orgId, refKey: `renew:${d.id}:${stamp}` } },
      update: {},
      create: {
        orgId: d.orgId, refKey: `renew:${d.id}:${stamp}`, source: "expiry", severity: days < 0 ? "high" : "medium",
        title: `Renew: ${d.title}`, description: `Document ${days < 0 ? "expired" : "expires"} on ${stamp}. Obtain the renewed version and upload it as evidence.`,
        assignee: d.owner, dueDate: d.expiresAt,
      },
    });
  }

  const overdue = await prisma.task.findMany({ where: { status: { not: "done" }, dueDate: { lt: now } } });
  for (const t of overdue) {
    created += await notify(t.orgId, "overdue", `Task overdue: "${t.title}"${t.assignee ? ` (${t.assignee})` : ""}.`, `task:${t.id}:overdue`);
  }
  if (created) console.log(`[reminders] ${created} new notification(s)`);
  return created;
}

async function notify(orgId: string, kind: string, message: string, refKey: string) {
  const existing = await prisma.notification.findUnique({ where: { orgId_refKey: { orgId, refKey } } });
  if (existing) return 0;
  await prisma.notification.create({ data: { orgId, kind, message, refKey } });
  await deliver(orgId, message);
  return 1;
}

async function deliver(orgId: string, message: string) {
  // Placeholder for email / Slack delivery to org admins.
  console.log(`[reminder:${orgId}] ${message}`);
}

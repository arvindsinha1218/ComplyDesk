import { prisma } from "./db";

export type PlanId = "starter" | "growth" | "enterprise";

export type Plan = {
  id: PlanId; name: string; priceInr: number;
  frameworks: number; users: number; aiPerMonth: number; auditorRole: boolean;
  // Domain monitoring
  domains: number; subdomains: number; leadTimes: number[]; historyDays: number;
  chatAlerts: boolean; api: boolean; siem: boolean;
  highlights: string[];
};

export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: "starter", name: "Starter", priceInr: 5000, frameworks: 2, users: 5, aiPerMonth: 0, auditorRole: false,
    domains: 5, subdomains: 25, leadTimes: [30], historyDays: 7, chatAlerts: false, api: false, siem: false,
    highlights: ["2 frameworks", "5 team members", "Evidence vault & expiry reminders", "Remediation tasks", "5 monitored domains · email alerts", "Compliance reports (CSV / print)"],
  },
  growth: {
    id: "growth", name: "Growth", priceInr: 12000, frameworks: 5, users: 15, aiPerMonth: 100, auditorRole: true,
    domains: 50, subdomains: 500, leadTimes: [7, 14, 30, 60], historyDays: 90, chatAlerts: true, api: true, siem: false,
    highlights: ["All 5 frameworks", "15 team members", "Auditor access & approvals", "50 monitored domains · 90-day history", "Slack / Teams / Discord / webhook alerts", "REST API", "AI analysis & summaries (100/mo)"],
  },
  enterprise: {
    id: "enterprise", name: "Enterprise", priceInr: 25000, frameworks: 5, users: 100, aiPerMonth: 500, auditorRole: true,
    domains: 500, subdomains: 2000, leadTimes: [7, 14, 30, 60, 90], historyDays: 730, chatAlerts: true, api: true, siem: true,
    highlights: ["Everything in Growth", "100 team members", "500 domains · 2-year history", "SIEM export (Splunk HEC, CEF)", "AI (500/mo)", "Priority support"],
  },
};

export class PlanError extends Error {}

export async function planOf(orgId: string) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  return { org, plan: PLANS[(org.plan as PlanId) in PLANS ? (org.plan as PlanId) : "starter"] };
}

/** Reserve one AI call against the monthly quota (resets every 30 days). */
export async function useAiQuota(orgId: string) {
  const { org, plan } = await planOf(orgId);
  if (plan.aiPerMonth === 0) throw new PlanError(`AI features are available on Growth and Enterprise plans.`);
  let used = org.aiUsed;
  if (Date.now() - org.aiResetAt.getTime() > 30 * 86_400_000) {
    used = 0;
    await prisma.organization.update({ where: { id: orgId }, data: { aiUsed: 0, aiResetAt: new Date() } });
  }
  if (used >= plan.aiPerMonth) throw new PlanError(`Monthly AI limit reached (${plan.aiPerMonth}). Upgrade for more.`);
  await prisma.organization.update({ where: { id: orgId }, data: { aiUsed: { increment: 1 } } });
}

export async function refundAiQuota(orgId: string) {
  await prisma.organization.update({ where: { id: orgId }, data: { aiUsed: { decrement: 1 } } });
}

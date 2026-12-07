import { prisma } from "./db";

export type PlanId = "starter" | "growth" | "enterprise";

export const PLANS: Record<PlanId, { id: PlanId; name: string; priceInr: number; frameworks: number; users: number; aiPerMonth: number; auditorRole: boolean; highlights: string[] }> = {
  starter: {
    id: "starter", name: "Starter", priceInr: 5000, frameworks: 2, users: 5, aiPerMonth: 0, auditorRole: false,
    highlights: ["2 frameworks", "5 team members", "Evidence vault & expiry reminders", "Remediation tasks", "Compliance reports (CSV / print)"],
  },
  growth: {
    id: "growth", name: "Growth", priceInr: 12000, frameworks: 5, users: 15, aiPerMonth: 100, auditorRole: true,
    highlights: ["All 5 frameworks", "15 team members", "Auditor access & approvals", "VAPT findings import", "AI document analysis & summaries (100/mo)"],
  },
  enterprise: {
    id: "enterprise", name: "Enterprise", priceInr: 25000, frameworks: 5, users: 100, aiPerMonth: 500, auditorRole: true,
    highlights: ["Everything in Growth", "100 team members", "AI (500/mo)", "Priority support", "Custom frameworks (roadmap)"],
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

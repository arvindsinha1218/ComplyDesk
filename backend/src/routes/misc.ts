import { Router } from "express";
import { z } from "zod";
import { prisma, logActivity } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { PLANS, planOf } from "../lib/plans";

// Notifications + plan/billing.
const r = Router();

r.get("/notifications", async (req, res) => {
  const items = await prisma.notification.findMany({ where: { orgId: req.user!.orgId }, orderBy: { createdAt: "desc" }, take: 50 });
  res.json({ unread: items.filter((n) => !n.read).length, items });
});

r.post("/notifications/read", async (req, res) => {
  await prisma.notification.updateMany({ where: { orgId: req.user!.orgId, read: false }, data: { read: true } });
  res.json({ ok: true });
});

r.get("/billing", async (req, res) => {
  const { org, plan } = await planOf(req.user!.orgId);
  const [frameworks, users] = await Promise.all([
    prisma.orgFramework.count({ where: { orgId: org.id } }),
    prisma.user.count({ where: { orgId: org.id } }),
  ]);
  res.json({ plan, plans: Object.values(PLANS), usage: { frameworks, users, ai: org.aiUsed } });
});

/**
 * Plan change. Payments are not wired yet: this switches the plan directly (for local/demo use).
 * Hook a payment gateway (e.g. Razorpay Subscriptions) here before going live.
 */
r.post("/billing/plan", requireAdmin, async (req, res) => {
  const { plan } = z.object({ plan: z.enum(["starter", "growth", "enterprise"]) }).parse(req.body);
  await prisma.organization.update({ where: { id: req.user!.orgId }, data: { plan } });
  await logActivity(req.user!.orgId, req.user!.name, "plan.changed", plan);
  res.json({ ok: true });
});

export default r;

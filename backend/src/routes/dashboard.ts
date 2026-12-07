import { Router } from "express";
import { prisma } from "../lib/db";
import { overview } from "../services/compliance";
import { DAY } from "../lib/util";

const r = Router();

r.get("/", async (req, res) => {
  const orgId = req.user!.orgId;
  const now = new Date();
  const [ov, expiring, tasks, activity, docCount] = await Promise.all([
    overview(orgId),
    prisma.document.findMany({ where: { orgId, expiresAt: { not: null, lte: new Date(now.getTime() + 90 * DAY) } }, orderBy: { expiresAt: "asc" }, take: 20 }),
    prisma.task.findMany({ where: { orgId, status: { not: "done" } }, select: { id: true, title: true, severity: true, dueDate: true, assignee: true, source: true } }),
    prisma.activity.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: 12 }),
    prisma.document.count({ where: { orgId } }),
  ]);
  const overdue = tasks.filter((t) => t.dueDate && t.dueDate < now);
  res.json({
    score: ov.score,
    frameworks: ov.frameworks,
    stats: {
      documents: docCount,
      missingEvidence: ov.frameworks.reduce((s, f) => s + f.counts.missing + f.counts.expired, 0),
      inReview: ov.frameworks.reduce((s, f) => s + f.counts.in_review, 0),
      openTasks: tasks.length,
      overdueTasks: overdue.length,
      expired: expiring.filter((d) => d.expiresAt! < now).length,
      expiring30: expiring.filter((d) => d.expiresAt! >= now && d.expiresAt!.getTime() - now.getTime() <= 30 * DAY).length,
    },
    expiring,
    overdue: overdue.sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime()).slice(0, 10),
    tasksBySeverity: ["critical", "high", "medium", "low"].map((s) => ({ severity: s, count: tasks.filter((t) => t.severity === s).length })),
    activity,
  });
});

export default r;

import { Router } from "express";
import { z } from "zod";
import { prisma, logActivity } from "../lib/db";
import { requireWrite, requireAdmin } from "../lib/auth";
import { FRAMEWORKS, FRAMEWORK_BY_ID, REQUIREMENT_BY_ID } from "../lib/frameworks";
import { PlanError, planOf } from "../lib/plans";
import { frameworkStatus, overview } from "../services/compliance";
import { DAY, SLA_DAYS } from "../lib/util";

const r = Router();

/** Catalog + which frameworks the org has enabled, with readiness for each. */
r.get("/", async (req, res) => {
  const ov = await overview(req.user!.orgId);
  const enabled = new Map(ov.frameworks.map((f) => [f.id, f]));
  res.json(FRAMEWORKS.map((f) => {
    const e = enabled.get(f.id);
    return { id: f.id, name: f.name, shortName: f.shortName, description: f.description, requirementCount: f.requirements.length, enabled: !!e, readiness: e?.readiness ?? null, coverage: e?.coverage ?? null, counts: e?.counts ?? null, auditDate: e?.auditDate ?? null };
  }));
});

r.post("/:id/enable", requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  if (!FRAMEWORK_BY_ID.has(id)) return res.status(404).json({ error: "Unknown framework" });
  const { plan } = await planOf(req.user!.orgId);
  const count = await prisma.orgFramework.count({ where: { orgId: req.user!.orgId, frameworkId: { not: id } } });
  if (count >= plan.frameworks) throw new PlanError(`The ${plan.name} plan includes ${plan.frameworks} frameworks. Upgrade to track more.`);
  const { auditDate } = z.object({ auditDate: z.coerce.date().nullish() }).parse(req.body ?? {});
  await prisma.orgFramework.upsert({
    where: { orgId_frameworkId: { orgId: req.user!.orgId, frameworkId: id } },
    update: { auditDate: auditDate ?? null },
    create: { orgId: req.user!.orgId, frameworkId: id, auditDate: auditDate ?? null },
  });
  await logActivity(req.user!.orgId, req.user!.name, "framework.enabled", id);
  res.json({ ok: true });
});

r.delete("/:id", requireAdmin, async (req, res) => {
  await prisma.orgFramework.deleteMany({ where: { orgId: req.user!.orgId, frameworkId: String(req.params.id) } });
  res.status(204).end();
});

r.get("/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!FRAMEWORK_BY_ID.has(id)) return res.status(404).json({ error: "Unknown framework" });
  const enabled = await prisma.orgFramework.findUnique({ where: { orgId_frameworkId: { orgId: req.user!.orgId, frameworkId: id } } });
  res.json({ ...(await frameworkStatus(req.user!.orgId, id)), enabled: !!enabled, auditDate: enabled?.auditDate ?? null });
});

/** Owner / N/A / note on a requirement. */
r.patch("/requirements/:reqId", requireWrite, async (req, res) => {
  const requirementId = String(req.params.reqId);
  if (!REQUIREMENT_BY_ID.has(requirementId)) return res.status(404).json({ error: "Unknown requirement" });
  const body = z.object({ notApplicable: z.boolean().optional(), owner: z.string().nullish(), note: z.string().nullish() }).parse(req.body);
  const orgId = req.user!.orgId;
  const row = await prisma.requirementState.upsert({
    where: { orgId_requirementId: { orgId, requirementId } },
    update: body,
    create: { orgId, requirementId, ...body },
  });
  res.json(row);
});

/** Create one remediation task for every missing / expired requirement that has no open task yet. */
r.post("/:id/gap-tasks", requireWrite, async (req, res) => {
  const orgId = req.user!.orgId;
  const fw = await frameworkStatus(orgId, String(req.params.id));
  let created = 0;
  for (const rq of fw.requirements) {
    if ((rq.status !== "missing" && rq.status !== "expired") || rq.openTasks > 0) continue;
    await prisma.task.create({
      data: {
        orgId, frameworkId: fw.id, requirementId: rq.id, source: "gap", severity: "medium",
        title: `${fw.shortName} ${rq.ref}: ${rq.status === "expired" ? "refresh" : "collect"} evidence`,
        description: `${rq.title}\nExpected evidence: ${rq.evidence}`,
        assignee: rq.owner, dueDate: new Date(Date.now() + SLA_DAYS.medium * DAY),
      },
    });
    created++;
  }
  await logActivity(orgId, req.user!.name, "tasks.from_gaps", `${fw.shortName}: ${created}`);
  res.json({ created });
});

export default r;

import { Router } from "express";
import { prisma, logActivity } from "../lib/db";
import { FRAMEWORK_BY_ID } from "../lib/frameworks";
import { frameworkStatus } from "../services/compliance";
import { frameworkSummary, aiErrorMessage } from "../services/ai";
import { useAiQuota, refundAiQuota } from "../lib/plans";
import { toCsv } from "../lib/util";

const r = Router();

async function buildReport(orgId: string, frameworkId: string) {
  const [org, fw, tasks, enabled] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true, industry: true } }),
    frameworkStatus(orgId, frameworkId),
    prisma.task.findMany({ where: { orgId, frameworkId }, orderBy: [{ status: "asc" }, { dueDate: "asc" }] }),
    prisma.orgFramework.findUnique({ where: { orgId_frameworkId: { orgId, frameworkId } } }),
  ]);
  return { generatedAt: new Date(), organisation: org, auditDate: enabled?.auditDate ?? null, framework: fw, tasks };
}

r.get("/:frameworkId", async (req, res) => {
  const id = String(req.params.frameworkId);
  if (!FRAMEWORK_BY_ID.has(id)) return res.status(404).json({ error: "Unknown framework" });
  res.json(await buildReport(req.user!.orgId, id));
});

r.get("/:frameworkId/csv", async (req, res) => {
  const id = String(req.params.frameworkId);
  if (!FRAMEWORK_BY_ID.has(id)) return res.status(404).json({ error: "Unknown framework" });
  const rep = await buildReport(req.user!.orgId, id);
  const rows = rep.framework.requirements.map((r) => ({
    ref: r.ref, domain: r.domain, requirement: r.title, status: r.status, owner: r.owner ?? "",
    evidence: r.evidence.filter((e) => e.status !== "rejected").map((e) => `${e.document.title} [${e.status}/${e.validity}]`).join("; "),
    expectedEvidence: r.expectedEvidence,
    openTasks: r.openTasks,
  }));
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${id}-compliance-report.csv"`);
  res.send(toCsv(rows));
});

r.post("/:frameworkId/summary", async (req, res) => {
  const id = String(req.params.frameworkId);
  if (!FRAMEWORK_BY_ID.has(id)) return res.status(404).json({ error: "Unknown framework" });
  const orgId = req.user!.orgId;
  await useAiQuota(orgId);
  try {
    const summary = await frameworkSummary(orgId, id);
    await logActivity(orgId, req.user!.name, "report.ai_summary", id);
    res.json({ summary });
  } catch (e) {
    console.error("[ai]", e);
    await refundAiQuota(orgId);
    res.status(502).json({ error: e instanceof Error && e.message.startsWith("The model") ? e.message : aiErrorMessage(e) });
  }
});

export default r;

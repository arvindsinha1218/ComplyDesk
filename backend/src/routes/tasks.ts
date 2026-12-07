import { Router } from "express";
import { z } from "zod";
import { prisma, logActivity } from "../lib/db";
import { requireWrite } from "../lib/auth";
import { REQUIREMENT_BY_ID } from "../lib/frameworks";
import { DAY, SEVERITIES, SLA_DAYS, normSeverity, parseCsv, toCsv } from "../lib/util";

const r = Router();

const TaskFields = z.object({
  title: z.string().min(2),
  description: z.string().nullish(),
  requirementId: z.string().nullish(),
  severity: z.enum(SEVERITIES).default("medium"),
  status: z.enum(["open", "in_progress", "done"]).default("open"),
  assignee: z.string().nullish(),
  dueDate: z.coerce.date().nullish(),
});

const fwOf = (requirementId?: string | null) => (requirementId && REQUIREMENT_BY_ID.get(requirementId)?.frameworkId) || null;

r.get("/", async (req, res) => {
  const { status, frameworkId, source } = req.query as Record<string, string | undefined>;
  const tasks = await prisma.task.findMany({
    where: {
      orgId: req.user!.orgId,
      ...(status === "active" ? { status: { not: "done" } } : status ? { status } : {}),
      ...(frameworkId ? { frameworkId } : {}),
      ...(source ? { source } : {}),
    },
    orderBy: [{ status: "asc" }, { dueDate: "asc" }],
  });
  res.json(tasks);
});

r.get("/export.csv", async (req, res) => {
  const tasks = await prisma.task.findMany({ where: { orgId: req.user!.orgId }, orderBy: { createdAt: "asc" } });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="remediation-tasks.csv"`);
  res.send(toCsv(tasks.map((t) => ({
    title: t.title, framework: t.frameworkId, requirement: t.requirementId?.split(":")[1] ?? "", source: t.source,
    severity: t.severity, status: t.status, assignee: t.assignee, dueDate: t.dueDate, closedAt: t.closedAt,
  }))));
});

r.post("/", requireWrite, async (req, res) => {
  const body = TaskFields.parse(req.body);
  const task = await prisma.task.create({
    data: { ...body, orgId: req.user!.orgId, frameworkId: fwOf(body.requirementId), dueDate: body.dueDate ?? new Date(Date.now() + SLA_DAYS[body.severity] * DAY) },
  });
  await logActivity(req.user!.orgId, req.user!.name, "task.created", task.title);
  res.status(201).json(task);
});

r.patch("/:id", requireWrite, async (req, res) => {
  const body = TaskFields.partial().parse(req.body);
  const task = await prisma.task.findFirst({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  if (!task) return res.status(404).json({ error: "Not found" });
  const updated = await prisma.task.update({
    where: { id: task.id },
    data: {
      ...body,
      ...(body.requirementId !== undefined ? { frameworkId: fwOf(body.requirementId) } : {}),
      ...(body.status ? { closedAt: body.status === "done" ? (task.closedAt ?? new Date()) : null } : {}),
    },
  });
  if (body.status && body.status !== task.status) await logActivity(req.user!.orgId, req.user!.name, `task.${body.status}`, task.title);
  res.json(updated);
});

r.delete("/:id", requireWrite, async (req, res) => {
  await prisma.task.deleteMany({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  res.status(204).end();
});

/**
 * Import VAPT findings from CSV. Recognised columns (case/spacing-insensitive):
 * title|finding|name, severity|risk, description|details, host|asset|url, recommendation|remediation, assignee|owner, duedate.
 * Each finding becomes a remediation task with an SLA due date by severity; it is linked to the VAPT requirement V9.
 */
r.post("/import-vapt", requireWrite, async (req, res) => {
  const { csv, reportName } = z.object({ csv: z.string().min(1), reportName: z.string().optional() }).parse(req.body);
  const rows = parseCsv(csv);
  const orgId = req.user!.orgId;
  let created = 0, skipped = 0;
  for (const row of rows) {
    const title = row.title || row.finding || row.name || row.vulnerability;
    if (!title) { skipped++; continue; }
    const severity = normSeverity(row.severity || row.risk || row.riskrating);
    const host = row.host || row.asset || row.url || row.affectedasset;
    const refKey = `vapt:${(reportName ?? "").slice(0, 40)}:${title}:${host ?? ""}`.slice(0, 190);
    const due = row.duedate && !isNaN(Date.parse(row.duedate)) ? new Date(row.duedate) : new Date(Date.now() + SLA_DAYS[severity] * DAY);
    const exists = await prisma.task.findUnique({ where: { orgId_refKey: { orgId, refKey } } });
    if (exists) { skipped++; continue; }
    await prisma.task.create({
      data: {
        orgId, refKey, source: "vapt", severity, frameworkId: "vapt", requirementId: "vapt:V9",
        title: host ? `${title} — ${host}` : title,
        description: [row.description || row.details, (row.recommendation || row.remediation) && `Recommendation: ${row.recommendation || row.remediation}`, reportName && `Report: ${reportName}`].filter(Boolean).join("\n\n") || null,
        assignee: row.assignee || row.owner || null, dueDate: due,
      },
    });
    created++;
  }
  await logActivity(orgId, req.user!.name, "vapt.imported", `${created} findings${reportName ? ` from ${reportName}` : ""}`);
  res.json({ created, skipped });
});

export default r;

import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma, logActivity } from "../lib/db";
import { signToken, requireAuth, requireAdmin, type AuthUser } from "../lib/auth";
import { PlanError, planOf } from "../lib/plans";

const r = Router();
const tokenFor = (u: { id: string; orgId: string; role: string; name: string }) =>
  signToken({ id: u.id, orgId: u.orgId, role: u.role as AuthUser["role"], name: u.name });

r.post("/register", async (req, res) => {
  const body = z.object({
    orgName: z.string().min(2),
    industry: z.enum(["Fintech", "NBFC", "IT Services", "SaaS"]).default("Fintech"),
    name: z.string().min(2),
    email: z.string().email(),
    password: z.string().min(8),
  }).parse(req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) return res.status(409).json({ error: "Email already registered" });
  const org = await prisma.organization.create({ data: { name: body.orgName, industry: body.industry } });
  const user = await prisma.user.create({
    data: { orgId: org.id, name: body.name, email: body.email, password: await bcrypt.hash(body.password, 10), role: "ADMIN" },
  });
  await logActivity(org.id, user.name, "org.created");
  res.json({ token: tokenFor(user) });
});

r.post("/login", async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.password))) return res.status(401).json({ error: "Invalid email or password" });
  res.json({ token: tokenFor(user) });
});

r.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, include: { org: true } });
  res.json({ id: user.id, name: user.name, email: user.email, role: user.role, orgId: user.orgId, orgName: user.org.name, industry: user.org.industry, plan: user.org.plan });
});

r.get("/users", requireAuth, async (req, res) => {
  res.json(await prisma.user.findMany({ where: { orgId: req.user!.orgId }, select: { id: true, name: true, email: true, role: true, createdAt: true }, orderBy: { createdAt: "asc" } }));
});

r.post("/users", requireAuth, requireAdmin, async (req, res) => {
  const body = z.object({
    name: z.string().min(2), email: z.string().email(), password: z.string().min(8),
    role: z.enum(["ADMIN", "MEMBER", "AUDITOR", "VIEWER"]),
  }).parse(req.body);
  const { plan } = await planOf(req.user!.orgId);
  const count = await prisma.user.count({ where: { orgId: req.user!.orgId } });
  if (count >= plan.users) throw new PlanError(`The ${plan.name} plan allows ${plan.users} team members.`);
  if (body.role === "AUDITOR" && !plan.auditorRole) throw new PlanError("Auditor access is available on Growth and Enterprise plans.");
  const user = await prisma.user.create({
    data: { ...body, password: await bcrypt.hash(body.password, 10), orgId: req.user!.orgId },
    select: { id: true, name: true, email: true, role: true },
  });
  await logActivity(req.user!.orgId, req.user!.name, "user.added", `${user.email} (${user.role})`);
  res.status(201).json(user);
});

r.delete("/users/:id", requireAuth, requireAdmin, async (req, res) => {
  if (req.params.id === req.user!.id) return res.status(400).json({ error: "You can't remove yourself" });
  await prisma.user.deleteMany({ where: { id: String(req.params.id), orgId: req.user!.orgId } });
  res.status(204).end();
});

export default r;

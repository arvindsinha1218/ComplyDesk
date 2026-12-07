import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma, logActivity } from "../lib/db";
import { requireWrite, requireReviewer } from "../lib/auth";
import { REQUIREMENT_BY_ID } from "../lib/frameworks";
import { useAiQuota, refundAiQuota } from "../lib/plans";
import { analyzeDocument, aiErrorMessage } from "../services/ai";

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).slice(0, 10)}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const r = Router();
const CATEGORIES = ["policy", "certificate", "report", "screenshot", "log", "contract", "other"] as const;

const DocFields = z.object({
  title: z.string().min(2),
  category: z.enum(CATEGORIES).default("other"),
  issuedAt: z.coerce.date().nullish(),
  expiresAt: z.coerce.date().nullish(),
  owner: z.string().nullish(),
  notes: z.string().nullish(),
});

const emptyToNull = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" ? null : v]));

r.get("/", async (req, res) => {
  const { q, category, expiring } = req.query as Record<string, string | undefined>;
  const docs = await prisma.document.findMany({
    where: {
      orgId: req.user!.orgId,
      ...(category ? { category } : {}),
      ...(q ? { title: { contains: q } } : {}),
      ...(expiring ? { expiresAt: { not: null, lte: new Date(Date.now() + Number(expiring) * 86_400_000) } } : {}),
    },
    include: { links: { select: { id: true, requirementId: true, status: true } } },
    orderBy: { createdAt: "desc" },
  });
  res.json(docs);
});

r.post("/", requireWrite, upload.single("file"), async (req, res) => {
  const fields = DocFields.parse(emptyToNull(req.body));
  const requirementIds: string[] = req.body.requirementIds ? JSON.parse(req.body.requirementIds) : [];
  const f = req.file;
  const doc = await prisma.document.create({
    data: {
      ...fields, orgId: req.user!.orgId, uploadedBy: req.user!.name,
      fileName: f?.originalname, storedName: f?.filename, mimeType: f?.mimetype, size: f?.size ?? 0,
    },
  });
  const valid = requirementIds.filter((id) => REQUIREMENT_BY_ID.has(id));
  if (valid.length) await prisma.evidenceLink.createMany({ data: valid.map((requirementId) => ({ orgId: req.user!.orgId, documentId: doc.id, requirementId })) });
  await logActivity(req.user!.orgId, req.user!.name, "document.uploaded", doc.title);
  res.status(201).json(doc);
});

async function ownDoc(orgId: string, id: string) {
  return prisma.document.findFirst({ where: { id, orgId }, include: { links: true } });
}

r.get("/:id", async (req, res) => {
  const doc = await ownDoc(req.user!.orgId, String(req.params.id));
  if (!doc) return res.status(404).json({ error: "Not found" });
  res.json(doc);
});

r.patch("/:id", requireWrite, async (req, res) => {
  const doc = await ownDoc(req.user!.orgId, String(req.params.id));
  if (!doc) return res.status(404).json({ error: "Not found" });
  const data = DocFields.partial().parse(emptyToNull(req.body));
  res.json(await prisma.document.update({ where: { id: doc.id }, data }));
});

r.delete("/:id", requireWrite, async (req, res) => {
  const doc = await ownDoc(req.user!.orgId, String(req.params.id));
  if (!doc) return res.status(404).json({ error: "Not found" });
  await prisma.document.delete({ where: { id: doc.id } });
  if (doc.storedName) fs.promises.unlink(path.join(UPLOAD_DIR, doc.storedName)).catch(() => {});
  await logActivity(req.user!.orgId, req.user!.name, "document.deleted", doc.title);
  res.status(204).end();
});

r.get("/:id/file", async (req, res) => {
  const doc = await ownDoc(req.user!.orgId, String(req.params.id));
  if (!doc?.storedName) return res.status(404).json({ error: "No file" });
  res.download(path.join(UPLOAD_DIR, doc.storedName), doc.fileName ?? doc.storedName);
});

// ---------- Evidence links ----------

r.post("/:id/links", requireWrite, async (req, res) => {
  const doc = await ownDoc(req.user!.orgId, String(req.params.id));
  if (!doc) return res.status(404).json({ error: "Not found" });
  const { requirementIds } = z.object({ requirementIds: z.array(z.string()).min(1) }).parse(req.body);
  const valid = requirementIds.filter((id) => REQUIREMENT_BY_ID.has(id) && !doc.links.some((l) => l.requirementId === id));
  if (valid.length) await prisma.evidenceLink.createMany({ data: valid.map((requirementId) => ({ orgId: doc.orgId, documentId: doc.id, requirementId })) });
  res.json({ added: valid.length });
});

r.delete("/links/:linkId", requireWrite, async (req, res) => {
  await prisma.evidenceLink.deleteMany({ where: { id: String(req.params.linkId), orgId: req.user!.orgId } });
  res.status(204).end();
});

r.patch("/links/:linkId/review", requireReviewer, async (req, res) => {
  const body = z.object({ status: z.enum(["approved", "rejected", "pending"]), comment: z.string().nullish() }).parse(req.body);
  const link = await prisma.evidenceLink.findFirst({ where: { id: String(req.params.linkId), orgId: req.user!.orgId }, include: { document: true } });
  if (!link) return res.status(404).json({ error: "Not found" });
  const updated = await prisma.evidenceLink.update({
    where: { id: link.id },
    data: { status: body.status, reviewComment: body.comment ?? null, reviewedBy: req.user!.name, reviewedAt: new Date() },
  });
  await logActivity(req.user!.orgId, req.user!.name, `evidence.${body.status}`, `${link.requirementId} ← ${link.document.title}`);
  res.json(updated);
});

// ---------- AI analysis ----------

r.post("/:id/analyze", requireWrite, async (req, res) => {
  const orgId = req.user!.orgId;
  const doc = await ownDoc(orgId, String(req.params.id));
  if (!doc) return res.status(404).json({ error: "Not found" });
  await useAiQuota(orgId);
  try {
    const analysis = await analyzeDocument({ ...doc, storedPath: doc.storedName ? path.join(UPLOAD_DIR, doc.storedName) : null });
    await prisma.document.update({ where: { id: doc.id }, data: { aiSummary: analysis.summary } });
    res.json(analysis);
  } catch (e) {
    console.error("[ai]", e);
    await refundAiQuota(orgId);
    res.status(502).json({ error: e instanceof Error && e.message.startsWith("The model") ? e.message : aiErrorMessage(e) });
  }
});

export default r;

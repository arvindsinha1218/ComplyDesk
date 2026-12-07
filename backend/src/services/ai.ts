import fs from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ALL_REQUIREMENTS, REQUIREMENT_BY_ID } from "../lib/frameworks";
import { frameworkStatus } from "./compliance";
import { prisma } from "../lib/db";

export const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;
function getClient() {
  // Resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
  client ??= new Anthropic();
  return client;
}

export function aiErrorMessage(e: unknown) {
  const notConfigured = "AI is not configured: set ANTHROPIC_API_KEY on the server (or run `ant auth login` locally).";
  if (e instanceof Anthropic.AuthenticationError) return notConfigured;
  if (e instanceof Anthropic.RateLimitError) return "AI rate limit reached. Try again in a minute.";
  if (e instanceof Anthropic.APIError) return `AI service error (${e.status ?? "network"}).`;
  if (e instanceof Error && /credentials|api key|apiKey/i.test(e.message)) return notConfigured;
  return "AI is unavailable right now.";
}

// ---------- Document analysis ----------

// Frozen catalog → stable, cacheable system prompt.
const CATALOG = ALL_REQUIREMENTS.map((r) => `${r.id} | ${r.title} | evidence: ${r.evidence}`).join("\n");
const ANALYZE_SYSTEM = `You are ComplyDesk's evidence analyst. Compliance teams at Indian fintechs, NBFCs and IT companies upload audit documents (policies, certificates, VAPT reports, scan reports, screenshots, logs, contracts).

For each document, decide:
- category: policy | certificate | report | screenshot | log | contract | other
- a 2–3 sentence summary of what the document proves to an auditor
- issuedAt / expiresAt as YYYY-MM-DD if the document states them (certificate validity, report date, policy review date). Use null when absent; never guess.
- which requirements below it is valid evidence for (only ids from the catalog; strongest matches first, at most 6), with a one-line reason each
- concerns an auditor would raise (missing signature or approval, outdated version, scope gaps). Empty list if none.

Requirement catalog (id | title | expected evidence):
${CATALOG}`;

const Analysis = z.object({
  category: z.enum(["policy", "certificate", "report", "screenshot", "log", "contract", "other"]),
  summary: z.string(),
  issuedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  suggestedRequirements: z.array(z.object({ requirementId: z.string(), reason: z.string() })),
  concerns: z.array(z.string()),
});
export type DocAnalysis = z.infer<typeof Analysis>;

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
const TEXT_TYPES = /^text\/|json|csv|xml|markdown/;

export async function analyzeDocument(doc: { title: string; fileName: string | null; mimeType: string | null; storedPath: string | null; notes: string | null }) {
  const content: Anthropic.ContentBlockParam[] = [];
  const mime = doc.mimeType ?? "";
  if (doc.storedPath) {
    const buf = await fs.readFile(doc.storedPath);
    if (mime === "application/pdf") {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } });
    } else if ((IMAGE_TYPES as readonly string[]).includes(mime)) {
      content.push({ type: "image", source: { type: "base64", media_type: mime as (typeof IMAGE_TYPES)[number], data: buf.toString("base64") } });
    } else if (TEXT_TYPES.test(mime)) {
      content.push({ type: "text", text: `<document>\n${buf.toString("utf8")}\n</document>` });
    }
  }
  const readable = content.length > 0;
  content.push({
    type: "text",
    text: `Title: ${doc.title}\nFile name: ${doc.fileName ?? "(none)"}\nUploader notes: ${doc.notes ?? "(none)"}${readable ? "" : "\n(The file content could not be attached — base the analysis on the title and file name, and say so in concerns.)"}\n\nAnalyse this document.`,
  });

  const res = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: zodOutputFormat(Analysis) },
    system: [{ type: "text", text: ANALYZE_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("The model could not analyse this document.");
  const out = res.parsed_output;
  out.suggestedRequirements = out.suggestedRequirements.filter((s) => REQUIREMENT_BY_ID.has(s.requirementId));
  const isDate = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : null);
  out.issuedAt = isDate(out.issuedAt);
  out.expiresAt = isDate(out.expiresAt);
  return out;
}

// ---------- Executive summary for reports ----------

const SUMMARY_SYSTEM = `You write audit-readiness summaries for CISOs and compliance heads at Indian fintechs, NBFCs and IT companies.
You receive a JSON snapshot of one framework: requirement statuses, evidence, open remediation tasks and expiring documents.
Write concise Markdown with these sections: **Overall position** (2–3 sentences with the readiness %), **Top risks** (bullets, cite requirement refs), **Next 30 days** (numbered, concrete actions with owners where known), **Auditor notes** (what an auditor will ask for first).
Ground every statement in the snapshot. No preamble. You are not the auditor; flag judgement calls briefly.`;

export async function frameworkSummary(orgId: string, frameworkId: string) {
  const [org, fw, tasks] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true, industry: true } }),
    frameworkStatus(orgId, frameworkId),
    prisma.task.findMany({ where: { orgId, frameworkId, status: { not: "done" } }, take: 50, orderBy: { dueDate: "asc" } }),
  ]);
  const snapshot = {
    organisation: org,
    today: new Date().toISOString().slice(0, 10),
    framework: { name: fw.name, readiness: fw.readiness, coverage: fw.coverage, counts: fw.counts },
    requirements: fw.requirements.map((r) => ({
      ref: r.ref, title: r.title, status: r.status, owner: r.owner,
      evidence: r.evidence.map((e) => ({ title: e.document.title, review: e.status, validity: e.validity, expiresAt: e.document.expiresAt })),
    })),
    openTasks: tasks.map((t) => ({ title: t.title, severity: t.severity, status: t.status, assignee: t.assignee, dueDate: t.dueDate, overdue: !!t.dueDate && t.dueDate < new Date() })),
  };

  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: SUMMARY_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `<snapshot>\n${JSON.stringify(snapshot)}\n</snapshot>\n\nWrite the summary.` }],
  });
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw new Error("The model declined to write this summary.");
  return final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
}

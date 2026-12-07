import { prisma } from "../lib/db";
import { FRAMEWORKS, FRAMEWORK_BY_ID, FREQUENCY_DAYS, type Requirement } from "../lib/frameworks";
import { DAY, pct } from "../lib/util";

export type ReqStatus = "compliant" | "in_review" | "expired" | "missing" | "not_applicable";

type LinkWithDoc = Awaited<ReturnType<typeof loadLinks>>[number];

function loadLinks(orgId: string, frameworkId?: string) {
  return prisma.evidenceLink.findMany({
    where: { orgId, ...(frameworkId ? { requirementId: { startsWith: `${frameworkId}:` } } : {}) },
    include: { document: { select: { id: true, title: true, category: true, issuedAt: true, expiresAt: true, createdAt: true, fileName: true } } },
    orderBy: { createdAt: "desc" },
  });
}

/** Evidence is valid until the document's expiry date, or — if it has none — while it's younger than the requirement's review frequency. */
export function linkValidity(req: Requirement, link: LinkWithDoc, now = Date.now()) {
  const d = link.document;
  if (d.expiresAt) return d.expiresAt.getTime() < now ? ("expired" as const) : ("valid" as const);
  // No stated validity: age-based freshness by review frequency.
  const maxAge = FREQUENCY_DAYS[req.frequency];
  const asOf = (d.issuedAt ?? d.createdAt).getTime();
  if (maxAge && now - asOf > maxAge * DAY) return "stale" as const;
  return "valid" as const;
}

export function requirementStatus(req: Requirement, links: LinkWithDoc[], na: boolean): ReqStatus {
  if (na) return "not_applicable";
  const live = links.filter((l) => l.status !== "rejected");
  const valid = live.filter((l) => linkValidity(req, l) === "valid");
  if (valid.some((l) => l.status === "approved")) return "compliant";
  if (valid.length) return "in_review";
  if (live.length) return "expired";
  return "missing";
}

export async function frameworkStatus(orgId: string, frameworkId: string) {
  const fw = FRAMEWORK_BY_ID.get(frameworkId);
  if (!fw) throw new Error("Unknown framework");
  const [links, states, tasks] = await Promise.all([
    loadLinks(orgId, frameworkId),
    prisma.requirementState.findMany({ where: { orgId, requirementId: { startsWith: `${frameworkId}:` } } }),
    prisma.task.findMany({ where: { orgId, requirementId: { startsWith: `${frameworkId}:` }, status: { not: "done" } }, select: { id: true, requirementId: true } }),
  ]);
  const stateById = new Map(states.map((s) => [s.requirementId, s]));
  const requirements = fw.requirements.map((r) => {
    const rl = links.filter((l) => l.requirementId === r.id);
    const st = stateById.get(r.id);
    return {
      ...r,
      expectedEvidence: r.evidence,
      status: requirementStatus(r, rl, !!st?.notApplicable),
      owner: st?.owner ?? null,
      note: st?.note ?? null,
      openTasks: tasks.filter((t) => t.requirementId === r.id).length,
      evidence: rl.map((l) => ({
        linkId: l.id, status: l.status, validity: linkValidity(r, l), reviewComment: l.reviewComment, reviewedBy: l.reviewedBy,
        document: l.document,
      })),
    };
  });
  const counts = { compliant: 0, in_review: 0, expired: 0, missing: 0, not_applicable: 0 } as Record<ReqStatus, number>;
  for (const r of requirements) counts[r.status]++;
  const applicable = requirements.length - counts.not_applicable;
  return {
    id: fw.id, name: fw.name, shortName: fw.shortName, description: fw.description,
    counts, applicable,
    coverage: pct(counts.compliant, applicable),
    // In-review evidence counts half: uploaded but not yet accepted by the auditor.
    readiness: applicable ? Math.round(((counts.compliant + counts.in_review * 0.5) / applicable) * 100) : 0,
    requirements,
  };
}

export async function overview(orgId: string) {
  const enabled = await prisma.orgFramework.findMany({ where: { orgId } });
  const frameworks = await Promise.all(
    enabled.map(async (e) => {
      const s = await frameworkStatus(orgId, e.frameworkId);
      const { requirements, ...rest } = s;
      return { ...rest, auditDate: e.auditDate, gaps: requirements.filter((r) => r.status === "missing" || r.status === "expired").map((r) => ({ id: r.id, ref: r.ref, title: r.title, status: r.status })) };
    }),
  );
  const order = FRAMEWORKS.map((f) => f.id);
  frameworks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const score = frameworks.length ? Math.round(frameworks.reduce((s, f) => s + f.readiness, 0) / frameworks.length) : 0;
  return { score, frameworks };
}

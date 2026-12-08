// Pure comparison logic for stateful checks: given the previous baseline and the current observation,
// return what changed and the next baseline. Persistence lives in services/monitor.ts.
import type { DnsRecords } from "./dns";
import type { Fingerprint, MixedItem } from "./http";

export type DnsChange = { type: string; added: string[]; removed: string[]; critical: boolean };
export type DnsChangesResult = { baselineCreated: boolean; changes: DnsChange[]; suspicious: boolean };
const WATCHED = ["A", "AAAA", "MX", "NS", "TXT", "CNAME"] as const;
const CRITICAL = new Set(["A", "AAAA", "NS", "MX"]);

export function compareDns(prev: DnsRecords | null, cur: DnsRecords): { result: DnsChangesResult; baseline: DnsRecords } {
  if (!prev) return { result: { baselineCreated: true, changes: [], suspicious: false }, baseline: cur };
  const changes: DnsChange[] = [];
  for (const t of WATCHED) {
    const before = new Set(prev[t] ?? []), after = new Set(cur[t] ?? []);
    const added = [...after].filter((x) => !before.has(x)), removed = [...before].filter((x) => !after.has(x));
    if (added.length || removed.length) changes.push({ type: t, added, removed, critical: CRITICAL.has(t) });
  }
  return { result: { baselineCreated: false, changes, suspicious: changes.some((c) => c.critical) }, baseline: cur };
}

export type DefacementResult = { baselineCreated: boolean; changed: boolean; changedFields: string[]; severity: "high" | "low" | null; current: Fingerprint; previous: Fingerprint | null };

export function compareFingerprint(prev: Fingerprint | null, cur: Fingerprint): { result: DefacementResult; baseline: Fingerprint } {
  if (!prev) return { result: { baselineCreated: true, changed: false, changedFields: [], severity: null, current: cur, previous: null }, baseline: cur };
  const fields: string[] = [];
  if (prev.title !== cur.title) fields.push("title");
  if (prev.description !== cur.description) fields.push("meta description");
  if (JSON.stringify(prev.headings) !== JSON.stringify(cur.headings)) fields.push("headings");
  if (prev.textHash !== cur.textHash) fields.push("visible text");
  const structural = fields.some((f) => f !== "visible text");
  // Large swings in text length on top of a structural change are the classic defacement pattern.
  return {
    result: { baselineCreated: false, changed: fields.length > 0, changedFields: fields, severity: fields.length ? (structural ? "high" : "low") : null, current: cur, previous: prev },
    baseline: cur,
  };
}

export type PrivacyResult = { baselineCreated: boolean; previous: string | null; current: string; disabled: boolean };

export function comparePrivacy(prev: { privacy: string } | null, current: string): { result: PrivacyResult; baseline: { privacy: string } } {
  return {
    result: { baselineCreated: !prev, previous: prev?.privacy ?? null, current, disabled: prev?.privacy === "protected" && current === "exposed" },
    baseline: { privacy: current },
  };
}

export type TrackedMixed = MixedItem & { firstSeenAt: string; occurrences: number };
export type MixedTrackResult = { pagesScanned: string[]; items: TrackedMixed[]; newCount: number };

export function compareMixed(prev: Record<string, TrackedMixed> | null, pagesScanned: string[], items: MixedItem[]) {
  const now = new Date().toISOString();
  const next: Record<string, TrackedMixed> = {};
  let newCount = 0;
  for (const it of items) {
    const key = `${it.page} ${it.resource}`;
    const before = prev?.[key];
    if (!before) newCount++;
    next[key] = { ...it, firstSeenAt: before?.firstSeenAt ?? now, occurrences: (before?.occurrences ?? 0) + 1 };
  }
  return { result: { pagesScanned, items: Object.values(next), newCount } as MixedTrackResult, baseline: next };
}

export function compareSubdomains(prev: string[] | null, current: string[]) {
  const before = new Set(prev ?? []);
  return { newSubdomains: prev ? current.filter((s) => !before.has(s)) : [], baselineCreated: !prev, baseline: [...new Set([...(prev ?? []), ...current])].sort() };
}

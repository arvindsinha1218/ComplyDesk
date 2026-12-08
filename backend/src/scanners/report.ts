import { CHECK_LABELS, type CheckId } from "./index";
import type { FindingDraft, ScanResults } from "./score";

/** One-line summary per check, used by the text report, CLI and evidence files. */
export function summarize(id: CheckId, r: ScanResults[keyof ScanResults]): string {
  if (!r) return "not run";
  if (r.status === "error") return `could not check — ${r.error}`;
  const d = r.data as any;
  switch (id) {
    case "ssl": return `${d.protocol} (grade ${d.grade}), ${d.trusted ? "trusted" : "NOT trusted"}, issuer ${d.issuer}, expires in ${d.daysRemaining}d${d.legacyProtocols?.length ? `, accepts ${d.legacyProtocols.join("/")}` : ""}`;
    case "whois": return `registrar ${d.registrar ?? "unknown"}, expires ${d.expiresAt ? `in ${d.daysRemaining}d` : "unknown"}, privacy ${d.privacy}`;
    case "dns": return `A ${d.A.join(", ") || "—"} · MX ${d.MX.length} · NS ${d.NS.length} · TXT ${d.TXT.length}`;
    case "dnssec": return d.status;
    case "email": return `grade ${d.grade} (${d.score}/100) — SPF ${d.spf.present ? d.spf.allQualifier + "all" : "missing"}, DMARC ${d.dmarc.policy ?? "missing"}, DKIM ${d.dkim.found.join(", ") || "not found"}`;
    case "headers": return `grade ${d.grade} (${d.score}/100)`;
    case "ports": return d.open.length ? `open: ${d.open.map((p: any) => `${p.port}/${p.service}`).join(", ")} (checked ${d.checked})` : `no unexpected open ports (checked ${d.checked})`;
    case "blacklist": return `${d.reputation} — listed on ${d.listedCount} of ${d.checkedCount}${d.errorCount ? `, ${d.errorCount} unanswered` : ""}`;
    case "uptime": return d.status === "up" ? `online (HTTP ${d.httpStatus}), ${d.responseMs}ms (${d.performance})` : `DOWN — ${d.error}`;
    case "dnsChanges": return d.baselineCreated ? "baseline recorded" : d.changes.length ? `${d.changes.length} record set(s) changed${d.suspicious ? " — SUSPICIOUS" : ""}` : "no changes";
    case "defacement": return d.baselineCreated ? "baseline recorded" : d.changed ? `changed: ${d.changedFields.join(", ")}` : "no changes";
    case "whoisPrivacy": return d.disabled ? "privacy DISABLED since last check" : `privacy ${d.current}`;
    case "mixedContent": return `${d.items.length} insecure resource(s) on ${d.pagesScanned.length} page(s)`;
    case "subdomains": return `${d.total} found${d.newSubdomains?.length ? `, ${d.newSubdomains.length} new` : ""}${d.ctAvailable ? "" : " (CT logs unavailable)"}`;
  }
}

export function textReport(target: string, scannedAt: string, score: number, risk: number, results: ScanResults, findings: FindingDraft[]) {
  const ids = (Object.keys(CHECK_LABELS) as CheckId[]).filter((id) => results[id as keyof ScanResults]);
  const lines = [
    "COMPLYDESK EXTERNAL SECURITY SCAN", "",
    `Target:          ${target}`, `Scanned:         ${scannedAt}`, `Security score:  ${score}/100`, `Risk score:      ${risk}/100 (0 = no problem found)`, "",
    "CHECKS",
    ...ids.map((id) => {
      const r = results[id as keyof ScanResults];
      const mark = !r || r.status === "error" ? "?" : findings.some((f) => f.check === id && ["critical", "high"].includes(f.severity)) ? "✗" : findings.some((f) => f.check === id) ? "!" : "✓";
      return `${mark} ${CHECK_LABELS[id].padEnd(34)} ${summarize(id, r)}`;
    }),
    "", `FINDINGS (${findings.length})`,
    ...(findings.length ? findings.map((f) => `[${f.severity.toUpperCase()}] ${f.title}${f.detail ? ` — ${f.detail}` : ""}${f.recommendation ? `\n    → ${f.recommendation}` : ""}`) : ["None."]),
  ];
  return lines.join("\n");
}

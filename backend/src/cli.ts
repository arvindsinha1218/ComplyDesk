// Command-line scanner — no database or account needed. Usable in CI:
//   npm run scan -- example.com
//   npm run scan -- example.com --only ssl,headers,email --json
//   npm run scan -- example.com --fail-on 70      (exit code 1 when the score is below 70)
import { normalizeHost, STATELESS_CHECKS, type CheckId } from "./scanners";
import { textReport } from "./scanners/report";
import { quickScan } from "./services/monitor";

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const target = args.find((a, i) => !a.startsWith("--") && !["--only", "--fail-on"].includes(args[i - 1]));
  const host = target && normalizeHost(target);
  if (!host) {
    console.error("Usage: npm run scan -- <domain> [--only ssl,dns,...] [--json] [--fail-on <score>]\nChecks: " + [...STATELESS_CHECKS, "mixedContent", "subdomains"].join(", "));
    process.exit(2);
  }
  const only = flag("--only")?.split(",").map((s) => s.trim()) as CheckId[] | undefined;
  const failOn = flag("--fail-on") ? Number(flag("--fail-on")) : null;
  const res = await quickScan(host, only?.length ? only : [...STATELESS_CHECKS], 100);
  if (args.includes("--json")) console.log(JSON.stringify(res, null, 2));
  else console.log(textReport(res.target, res.scannedAt, res.score, res.riskScore, res.results, res.findings));
  if (failOn !== null && res.score < failOn) {
    console.error(`\nScore ${res.score} is below --fail-on ${failOn}`);
    process.exit(1);
  }
}

main().catch((e) => { console.error((e as Error).message); process.exit(2); });

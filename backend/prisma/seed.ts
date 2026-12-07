// Demo data for local development only.
// Logins (password for all: Demo@1234):
//   admin@demo.local    — Admin
//   member@demo.local   — Member (compliance engineer)
//   auditor@demo.local  — Auditor (read-only + evidence review)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY);
const ahead = (d: number) => new Date(Date.now() + d * DAY);
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "uploads");

async function main() {
  await prisma.organization.deleteMany({ where: { name: "Acme Payments Pvt Ltd" } });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });

  const org = await prisma.organization.create({ data: { name: "Acme Payments Pvt Ltd", industry: "Fintech", plan: "growth" } });
  const password = await bcrypt.hash("Demo@1234", 10);
  for (const [email, name, role] of [
    ["admin@demo.local", "Priya Sharma", "ADMIN"],
    ["member@demo.local", "Rahul Verma", "MEMBER"],
    ["auditor@demo.local", "Anita Rao (QSA)", "AUDITOR"],
  ] as const) {
    await prisma.user.upsert({ where: { email }, update: { orgId: org.id, name, role, password }, create: { email, name, role, password, orgId: org.id } });
  }

  for (const [frameworkId, days] of [["pci", 75], ["iso27001", 120], ["vapt", 45], ["certin", null], ["dpdp", 200]] as const) {
    await prisma.orgFramework.create({ data: { orgId: org.id, frameworkId, auditDate: days ? ahead(days) : null } });
  }

  type Seed = { title: string; category: string; issued: Date; expires?: Date; owner: string; links: [string, "approved" | "pending" | "rejected"][] };
  const docs: Seed[] = [
    { title: "Information Security Policy v3.2", category: "policy", issued: ago(120), owner: "Priya Sharma", links: [["pci:12.1.1", "approved"], ["iso27001:5.2", "approved"]] },
    { title: "Access Control Policy", category: "policy", issued: ago(200), owner: "Rahul Verma", links: [["iso27001:A.5.15", "approved"]] },
    { title: "PCI DSS AOC 2025 (prior year)", category: "certificate", issued: ago(330), expires: ahead(20), owner: "Priya Sharma", links: [["pci:12.8.1", "pending"]] },
    { title: "ISO 27001 Certificate — BSI", category: "certificate", issued: ago(700), expires: ahead(390), owner: "Priya Sharma", links: [["iso27001:4.3", "approved"]] },
    { title: "SSL certificate — api.acmepay.in", category: "certificate", issued: ago(360), expires: ahead(5), owner: "Rahul Verma", links: [["pci:4.2.1", "approved"]] },
    { title: "Q3 ASV scan — passing", category: "report", issued: ago(70), owner: "Rahul Verma", links: [["pci:11.3.2", "approved"]] },
    { title: "Q2 internal vulnerability scan", category: "report", issued: ago(150), owner: "Rahul Verma", links: [["pci:11.3.1", "approved"], ["iso27001:A.8.8", "approved"]] },
    { title: "External & Web App VAPT Report — CERT-In empanelled", category: "report", issued: ago(60), owner: "Rahul Verma", links: [["vapt:V3", "approved"], ["vapt:V5", "approved"], ["pci:11.4.1", "pending"]] },
    { title: "VAPT engagement letter & RoE", category: "contract", issued: ago(90), owner: "Priya Sharma", links: [["vapt:V1", "approved"], ["vapt:V2", "approved"]] },
    { title: "CERT-In PoC nomination", category: "other", issued: ago(400), owner: "Priya Sharma", links: [["certin:C2", "approved"]] },
    { title: "NTP configuration screenshot", category: "screenshot", issued: ago(30), owner: "Rahul Verma", links: [["certin:C3", "pending"]] },
    { title: "Privacy notice (website)", category: "policy", issued: ago(40), owner: "Priya Sharma", links: [["dpdp:D1", "pending"]] },
    { title: "Security awareness training records FY25", category: "log", issued: ago(250), owner: "Priya Sharma", links: [["pci:12.6.1", "approved"], ["iso27001:A.6.3", "rejected"]] },
    { title: "Backup restore test", category: "report", issued: ago(20), owner: "Rahul Verma", links: [["iso27001:A.8.13", "approved"]] },
  ];

  for (const d of docs) {
    const storedName = `${crypto.randomUUID()}.txt`;
    fs.writeFileSync(path.join(UPLOAD_DIR, storedName), `${d.title}\nIssued: ${d.issued.toISOString().slice(0, 10)}\n${d.expires ? `Valid until: ${d.expires.toISOString().slice(0, 10)}\n` : ""}Owner: ${d.owner}\n\n(Demo placeholder document)\n`);
    await prisma.document.create({
      data: {
        orgId: org.id, title: d.title, category: d.category, issuedAt: d.issued, expiresAt: d.expires, owner: d.owner,
        fileName: `${d.title.replace(/[^\w]+/g, "-")}.txt`, storedName, mimeType: "text/plain", size: 200, uploadedBy: d.owner,
        links: {
          create: d.links.map(([requirementId, status]) => ({
            orgId: org.id, requirementId, status,
            ...(status !== "pending" ? { reviewedBy: "Anita Rao (QSA)", reviewedAt: ago(5), reviewComment: status === "rejected" ? "Records don't cover contractors — re-upload full list." : null } : {}),
          })),
        },
      },
    });
  }

  await prisma.requirementState.createMany({
    data: [
      { orgId: org.id, requirementId: "pci:9.4.1", notApplicable: false, owner: "Rahul Verma" },
      { orgId: org.id, requirementId: "dpdp:D10", notApplicable: true, note: "No services offered to children" },
      { orgId: org.id, requirementId: "dpdp:D11", notApplicable: true, note: "Not notified as a Significant Data Fiduciary" },
      { orgId: org.id, requirementId: "certin:C6", notApplicable: true, note: "Not a DC / VPS / cloud / VPN / VA provider" },
    ],
  });

  const tasks = [
    { title: "SQL injection in /api/v1/merchants search — api.acmepay.in", severity: "critical", source: "vapt", requirementId: "vapt:V9", frameworkId: "vapt", assignee: "Rahul Verma", dueDate: ago(3) },
    { title: "Missing HSTS header — www.acmepay.in", severity: "medium", source: "vapt", requirementId: "vapt:V9", frameworkId: "vapt", assignee: "Rahul Verma", dueDate: ahead(40) },
    { title: "Outdated jQuery on merchant portal", severity: "high", source: "vapt", requirementId: "vapt:V9", frameworkId: "vapt", assignee: "Rahul Verma", dueDate: ahead(12), status: "in_progress" },
    { title: "Configure 180-day log retention in India region", severity: "high", source: "gap", requirementId: "certin:C4", frameworkId: "certin", assignee: "Rahul Verma", dueDate: ahead(20) },
    { title: "Draft DPDP breach-notification SOP", severity: "medium", source: "gap", requirementId: "dpdp:D7", frameworkId: "dpdp", assignee: "Priya Sharma", dueDate: ahead(30) },
    { title: "Complete six-monthly firewall rule review", severity: "medium", source: "manual", requirementId: "pci:1.2.7", frameworkId: "pci", assignee: "Rahul Verma", dueDate: ahead(14) },
    { title: "Re-upload training records incl. contractors", severity: "low", source: "manual", requirementId: "iso27001:A.6.3", frameworkId: "iso27001", assignee: "Priya Sharma", dueDate: ago(1) },
  ];
  for (const t of tasks) await prisma.task.create({ data: { orgId: org.id, ...t } });

  await prisma.activity.createMany({
    data: [
      { orgId: org.id, actor: "Anita Rao (QSA)", action: "evidence.rejected", detail: "iso27001:A.6.3 ← Security awareness training records FY25", createdAt: ago(5) },
      { orgId: org.id, actor: "Rahul Verma", action: "vapt.imported", detail: "3 findings from Web App VAPT", createdAt: ago(10) },
      { orgId: org.id, actor: "Priya Sharma", action: "document.uploaded", detail: "Privacy notice (website)", createdAt: ago(12) },
    ],
  });
  console.log("Seeded demo org. Logins: admin@demo.local / member@demo.local / auditor@demo.local (password Demo@1234)");
}

main().finally(() => prisma.$disconnect());

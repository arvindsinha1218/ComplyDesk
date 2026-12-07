// Compliance framework catalog. Requirement ids are "<frameworkId>:<ref>".
// This is a practical evidence checklist, not legal advice — scope and applicability are confirmed with your auditor.

export type Frequency = "annual" | "semi-annual" | "quarterly" | "monthly" | "ongoing" | "event";

export type Requirement = {
  id: string;
  frameworkId: string;
  ref: string;
  domain: string;
  title: string;
  evidence: string; // what artefact satisfies an auditor
  frequency: Frequency;
};

export type Framework = {
  id: string;
  name: string;
  shortName: string;
  description: string;
  requirements: Requirement[];
};

/** Days after which evidence for a requirement is considered stale. "event" evidence never goes stale by age. */
export const FREQUENCY_DAYS: Record<Frequency, number | null> = {
  annual: 365,
  "semi-annual": 183,
  quarterly: 92,
  monthly: 31,
  ongoing: 92,
  event: null,
};

type Row = [ref: string, domain: string, title: string, evidence: string, frequency: Frequency];

function fw(id: string, name: string, shortName: string, description: string, rows: Row[]): Framework {
  return {
    id, name, shortName, description,
    requirements: rows.map(([ref, domain, title, evidence, frequency]) => ({ id: `${id}:${ref}`, frameworkId: id, ref, domain, title, evidence, frequency })),
  };
}

export const FRAMEWORKS: Framework[] = [
  fw("pci", "PCI DSS v4.0.1", "PCI DSS", "Payment Card Industry Data Security Standard — key sub-requirements an assessor typically samples.", [
    ["1.2.1", "Network security", "NSC configuration standards defined and maintained", "Firewall / security-group rule baselines approved by the owner", "semi-annual"],
    ["1.2.4", "Network security", "Accurate data-flow diagrams maintained", "Current CDE data-flow diagram showing all account-data flows", "annual"],
    ["1.2.7", "Network security", "NSC rule sets reviewed every six months", "Rule review record with reviewer sign-off", "semi-annual"],
    ["2.2.1", "Secure configuration", "Configuration standards developed and applied", "CIS / hardening baselines and compliance scan output", "annual"],
    ["3.5.1", "Protect stored data", "PAN rendered unreadable wherever stored", "Encryption / tokenisation design and database evidence", "annual"],
    ["3.7.1", "Protect stored data", "Key-management procedures", "KMS / HSM key policy and rotation records", "annual"],
    ["4.2.1", "Encryption in transit", "Strong cryptography for PAN over public networks", "TLS configuration and valid certificate inventory", "ongoing"],
    ["5.2.1", "Anti-malware", "Anti-malware deployed on applicable systems", "EDR / AV console export covering in-scope hosts", "quarterly"],
    ["6.3.1", "Secure systems", "Vulnerabilities identified and risk-ranked", "Risk-ranked vulnerability register", "ongoing"],
    ["6.3.3", "Secure systems", "Critical / high patches installed within one month", "Patch compliance report for in-scope systems", "monthly"],
    ["6.4.1", "Secure systems", "Public-facing web apps protected", "WAF configuration or application security assessment", "annual"],
    ["7.2.4", "Access control", "User access reviewed every six months", "Access review records with approver sign-off", "semi-annual"],
    ["8.4.2", "Authentication", "MFA for all access into the CDE", "MFA enforcement configuration and coverage report", "annual"],
    ["10.2.1", "Logging", "Audit logs enabled for all system components", "SIEM log-source coverage list", "quarterly"],
    ["10.5.1", "Logging", "Audit log history retained ≥ 12 months", "Retention configuration screenshot", "annual"],
    ["11.3.1", "Testing", "Internal vulnerability scans quarterly", "Quarterly internal scan reports with rescans", "quarterly"],
    ["11.3.2", "Testing", "External ASV scans quarterly", "Passing ASV scan report for each quarter", "quarterly"],
    ["11.4.1", "Testing", "Annual penetration testing", "Pen-test report and remediation evidence", "annual"],
    ["12.1.1", "Policy", "Information security policy published", "Approved InfoSec policy with review date", "annual"],
    ["12.5.1", "Policy", "Inventory of in-scope system components", "Current asset inventory", "ongoing"],
    ["12.6.1", "Policy", "Security awareness programme", "Training completion records", "annual"],
    ["12.8.1", "Third parties", "List of third-party service providers", "TPSP register with services and AOC status", "annual"],
    ["12.10.1", "Incident response", "Incident response plan ready", "IR plan and latest tabletop exercise record", "annual"],
  ]),
  fw("iso27001", "ISO/IEC 27001:2022", "ISO 27001", "ISMS clauses 4–10 and key Annex A controls.", [
    ["4.3", "ISMS clauses", "Scope of the ISMS determined", "Approved ISMS scope statement", "annual"],
    ["5.2", "ISMS clauses", "Information security policy", "Top-management-approved policy", "annual"],
    ["6.1.2", "ISMS clauses", "Information security risk assessment", "Risk assessment methodology and risk register", "annual"],
    ["6.1.3", "ISMS clauses", "Risk treatment and Statement of Applicability", "Risk treatment plan and signed SoA", "annual"],
    ["7.2", "ISMS clauses", "Competence of personnel", "Role competence matrix and training records", "annual"],
    ["9.2", "ISMS clauses", "Internal audit", "Internal audit programme and report", "annual"],
    ["9.3", "ISMS clauses", "Management review", "Management review minutes", "annual"],
    ["10.2", "ISMS clauses", "Nonconformity and corrective action", "Corrective-action log with closure evidence", "ongoing"],
    ["A.5.9", "Organisational controls", "Inventory of information and assets", "Asset register with owners", "ongoing"],
    ["A.5.15", "Organisational controls", "Access control policy", "Access control policy and role matrix", "annual"],
    ["A.5.19", "Organisational controls", "Supplier relationships security", "Supplier register and security assessments", "annual"],
    ["A.5.24", "Organisational controls", "Incident management planning", "Incident management procedure", "annual"],
    ["A.5.30", "Organisational controls", "ICT readiness for business continuity", "BCP / DR plan and test report", "annual"],
    ["A.6.3", "People controls", "Security awareness and training", "Training completion records", "annual"],
    ["A.8.2", "Technological controls", "Privileged access rights", "Privileged account list and review records", "quarterly"],
    ["A.8.8", "Technological controls", "Management of technical vulnerabilities", "Vulnerability scans and remediation tracker", "quarterly"],
    ["A.8.13", "Technological controls", "Information backup", "Backup policy and restore test record", "quarterly"],
    ["A.8.15", "Technological controls", "Logging", "Log configuration and review evidence", "quarterly"],
    ["A.8.24", "Technological controls", "Use of cryptography", "Cryptography standard and key-management records", "annual"],
    ["A.8.28", "Technological controls", "Secure coding", "Secure coding standard and SAST results", "annual"],
  ]),
  fw("vapt", "VAPT Programme", "VAPT", "Vulnerability assessment & penetration testing evidence — typically at least annually and after significant change, per your regulator.", [
    ["V1", "Planning", "Testing scope and rules of engagement approved", "Signed scope / RoE document", "annual"],
    ["V2", "Planning", "Qualified tester engaged", "Engagement letter (CERT-In empanelled auditor where required)", "annual"],
    ["V3", "Testing", "External network VAPT", "External VAPT report", "annual"],
    ["V4", "Testing", "Internal network VAPT", "Internal VAPT report", "annual"],
    ["V5", "Testing", "Web application security testing (OWASP Top 10)", "Web application VAPT report", "annual"],
    ["V6", "Testing", "Mobile application security testing", "Mobile app VAPT report (Android / iOS)", "annual"],
    ["V7", "Testing", "API security testing", "API VAPT report", "annual"],
    ["V8", "Testing", "Cloud configuration review", "Cloud security posture review report", "annual"],
    ["V9", "Remediation", "Findings remediated within agreed timelines", "Remediation tracker with closure evidence", "ongoing"],
    ["V10", "Remediation", "Re-test / closure report issued", "Re-test report confirming closure", "annual"],
  ]),
  fw("certin", "CERT-In Directions (Apr 2022)", "CERT-In", "Directions under Section 70B(6) of the IT Act, 2000 and related CERT-In audit expectations.", [
    ["C1", "Incident reporting", "Cyber incidents reported to CERT-In within 6 hours", "Incident reporting SOP and CERT-In submission records", "event"],
    ["C2", "Governance", "Point of Contact designated and communicated to CERT-In", "PoC nomination letter / acknowledgement", "annual"],
    ["C3", "Time sync", "System clocks synchronised to NIC / NPL NTP servers", "NTP configuration evidence", "annual"],
    ["C4", "Logging", "ICT system logs retained for a rolling 180 days within India", "Log retention configuration and storage location", "quarterly"],
    ["C5", "Logging", "Logs provided to CERT-In on request", "Log export procedure", "annual"],
    ["C6", "Subscriber data", "Subscriber / customer KYC records kept for 5 years (DC, VPS, cloud, VPN, VA providers)", "Retention policy and data inventory", "annual"],
    ["C7", "Audit", "Cybersecurity audit by a CERT-In empanelled auditor where mandated", "Audit report and auditor empanelment proof", "annual"],
    ["C8", "Incident response", "Incident response plan aligned to CERT-In reporting", "IR plan with CERT-In escalation steps", "annual"],
  ]),
  fw("dpdp", "DPDP Act 2023 & Rules 2025", "DPDP", "Digital Personal Data Protection Act, 2023 and DPDP Rules, 2025 (phased commencement).", [
    ["D1", "Notice & consent", "Clear, itemised privacy notice to data principals", "Published notice and consent flow screenshots", "annual"],
    ["D2", "Notice & consent", "Consent captured, recorded and withdrawable", "Consent records / consent manager integration", "ongoing"],
    ["D3", "Data inventory", "Personal data inventory and purpose mapping", "Data map / record of processing", "annual"],
    ["D4", "Rights", "Data principal rights handled (access, correction, erasure, nomination)", "Rights request SOP and request log", "ongoing"],
    ["D5", "Rights", "Grievance redressal mechanism published", "Grievance officer details and response log", "annual"],
    ["D6", "Security", "Reasonable security safeguards (encryption, access control, logging, backups)", "Security controls evidence", "annual"],
    ["D7", "Breach", "Personal data breach intimation to the Board and affected principals", "Breach response SOP and notification templates", "event"],
    ["D8", "Retention", "Erasure when purpose is served; retention schedule", "Retention schedule and erasure records", "annual"],
    ["D9", "Processors", "Data processor contracts with security obligations", "Signed DPAs with processors", "annual"],
    ["D10", "Children", "Verifiable parental consent for children's data", "Age-gating and parental consent flow", "annual"],
    ["D11", "Significant Data Fiduciary", "DPO, annual DPIA and audit (if notified as SDF)", "DPO appointment, DPIA and audit report", "annual"],
  ]),
];

export const FRAMEWORK_BY_ID = new Map(FRAMEWORKS.map((f) => [f.id, f]));
export const REQUIREMENT_BY_ID = new Map(FRAMEWORKS.flatMap((f) => f.requirements).map((r) => [r.id, r]));
export const ALL_REQUIREMENTS = FRAMEWORKS.flatMap((f) => f.requirements);

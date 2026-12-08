import { ShieldCheck, Lock, CalendarClock, Network, KeyRound, Mail, FileCode2, ScanLine, Ban, Activity, ImageOff, GitFork, FileSearch, MailPlus, MailCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type ToolKind = "scan" | "decode" | "spf" | "dmarc";
export type Tool = {
  slug: string; name: string; short: string; icon: LucideIcon; kind: ToolKind; category: "Security" | "SSL & certificates" | "Domain & DNS" | "Email";
  about: string; checks: string[]; compliance?: string;
};

export const TOOLS: Tool[] = [
  {
    slug: "website-security-scan", name: "Website Security Scan", kind: "scan", category: "Security", icon: ShieldCheck,
    short: "One scan, nine checks: SSL, registration, DNS, DNSSEC, email security, headers, ports, blocklists and uptime — with a score and fixes.",
    about: "Runs every external check we monitor and rolls them into a 0–100 security score and a risk score, with a prioritised list of findings and the fix for each.",
    checks: ["Certificate validity, chain and TLS version", "Domain expiry and transfer lock", "SPF, DKIM and DMARC", "Security headers", "High-risk open ports", "IP reputation on major blocklists", "Availability and response time"],
    compliance: "PCI DSS 11.3.2 (external scans), ISO 27001 A.8.8 (technical vulnerabilities)",
  },
  {
    slug: "ssl-checker", name: "SSL Certificate Checker", kind: "scan", category: "SSL & certificates", icon: Lock,
    short: "Check certificate expiry, issuer, chain trust, hostname match and whether TLS 1.0/1.1 is still accepted.",
    about: "Connects to your server on port 443 and inspects the certificate it presents, then probes for legacy TLS versions that PCI DSS no longer allows.",
    checks: ["Days until expiry", "Trusted chain and hostname match", "Negotiated TLS version", "TLS 1.0 / 1.1 acceptance", "Overall grade A+ to F"],
    compliance: "PCI DSS 4.2.1 (strong cryptography in transit), ISO 27001 A.8.24",
  },
  {
    slug: "domain-expiry-checker", name: "Domain Expiry Checker", kind: "scan", category: "Domain & DNS", icon: CalendarClock,
    short: "Look up when a domain expires, who the registrar is and whether transfer lock is on (RDAP/WHOIS).",
    about: "Queries the registry's RDAP service (the modern replacement for WHOIS) for registration and expiry dates, registrar, status flags and privacy.",
    checks: ["Expiry date and days remaining", "Registrar and creation date", "Transfer lock status", "WHOIS privacy"],
  },
  {
    slug: "dns-lookup", name: "DNS Lookup", kind: "scan", category: "Domain & DNS", icon: Network,
    short: "See A, AAAA, CNAME, MX, NS, TXT, SOA and reverse DNS records for any domain.",
    about: "Resolves all common record types through public resolvers, so you can confirm a change has propagated or audit what a domain publishes.",
    checks: ["A / AAAA", "CNAME", "MX", "NS and SOA", "TXT", "PTR (reverse DNS)"],
  },
  {
    slug: "dnssec-checker", name: "DNSSEC Checker", kind: "scan", category: "Domain & DNS", icon: KeyRound,
    short: "Check whether a domain is signed with DNSSEC and validates correctly.",
    about: "Looks for DS and DNSKEY records and asks a validating resolver whether answers are authenticated, so you can tell unsigned from broken.",
    checks: ["DS record at the parent zone", "DNSKEY records", "Validation (AD flag)"],
  },
  {
    slug: "email-security-checker", name: "SPF, DKIM & DMARC Checker", kind: "scan", category: "Email", icon: Mail,
    short: "Grade your email authentication: SPF policy and lookup count, DMARC policy and reporting, DKIM selectors.",
    about: "Reads your SPF and DMARC records, counts SPF DNS lookups against the limit of 10, and probes common DKIM selectors (Google, Microsoft 365 and others).",
    checks: ["SPF present, qualifier and lookup count", "DMARC policy (none / quarantine / reject)", "DMARC aggregate reporting (rua)", "DKIM selectors found"],
    compliance: "RBI and CERT-In guidance on anti-phishing controls",
  },
  {
    slug: "security-headers-checker", name: "Security Headers Checker", kind: "scan", category: "Security", icon: FileCode2,
    short: "Score HSTS, CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy and cross-origin headers.",
    about: "Fetches your homepage and grades each HTTP security header out of 100, with the exact header to add for anything missing or weak.",
    checks: ["Strict-Transport-Security", "Content-Security-Policy", "X-Frame-Options / frame-ancestors", "X-Content-Type-Options", "Referrer-Policy and Permissions-Policy", "COOP / CORP / COEP"],
    compliance: "PCI DSS 6.4 (public-facing web apps), OWASP ASVS V14",
  },
  {
    slug: "port-scanner", name: "Open Port Checker", kind: "scan", category: "Security", icon: ScanLine,
    short: "Find databases, RDP, SMB, Redis, Docker and admin ports that are exposed to the internet.",
    about: "Makes a plain TCP connection to 15 services that should almost never be public, such as RDP, SMB, MySQL, PostgreSQL, MongoDB, Redis and the Docker API.",
    checks: ["Remote access: SSH, Telnet, RDP, VNC", "File sharing: FTP, SMB", "Databases: MySQL, PostgreSQL, MSSQL, MongoDB, Redis, Elasticsearch, Memcached", "Docker API and admin panels"],
    compliance: "PCI DSS 1.3 (restrict inbound traffic), CERT-In VAPT scope",
  },
  {
    slug: "blacklist-checker", name: "IP Blacklist Checker", kind: "scan", category: "Email", icon: Ban,
    short: "Check whether your server's IP is listed on Spamhaus, SpamCop, Barracuda or SORBS.",
    about: "Resolves the domain and queries each DNS blocklist. A listing usually means compromised hosts or a mail misconfiguration, and hurts email delivery.",
    checks: ["Spamhaus ZEN", "SpamCop", "Barracuda", "SORBS"],
  },
  {
    slug: "website-uptime-checker", name: "Website Uptime Checker", kind: "scan", category: "Security", icon: Activity,
    short: "Is it down for everyone? Check HTTP status, response time and redirects.",
    about: "Requests your site over HTTPS (falling back to HTTP) from our servers and reports status code, response time and the redirect chain.",
    checks: ["HTTP status", "Response time", "Redirect chain and final URL", "HTTPS availability"],
  },
  {
    slug: "mixed-content-checker", name: "Mixed Content Checker", kind: "scan", category: "SSL & certificates", icon: ImageOff,
    short: "Find scripts, images and stylesheets loaded over http:// on your HTTPS pages.",
    about: "Crawls your homepage and up to five linked or sitemap pages looking for insecure resources that browsers block or warn about.",
    checks: ["Scripts and iframes (blocked by browsers)", "Stylesheets and fonts", "Images and media", "Form actions posting to http://"],
  },
  {
    slug: "subdomain-finder", name: "Subdomain Finder", kind: "scan", category: "Domain & DNS", icon: GitFork,
    short: "Discover subdomains from Certificate Transparency logs and common names — know your attack surface.",
    about: "Searches public Certificate Transparency logs for every certificate issued to the domain, adds common names, and checks which ones resolve.",
    checks: ["Certificate Transparency (crt.sh, CertSpotter)", "Common subdomain names", "DNS resolution status"],
    compliance: "ISO 27001 A.5.9 (asset inventory)",
  },
  {
    slug: "certificate-decoder", name: "Certificate Decoder", kind: "decode", category: "SSL & certificates", icon: FileSearch,
    short: "Paste a PEM certificate to see its subject, SANs, issuer, validity, key and fingerprint.",
    about: "Decodes X.509 certificates on our server without connecting anywhere. Paste a full chain to inspect each certificate. Never paste a private key.",
    checks: ["Subject and issuer", "Subject Alternative Names", "Validity and days remaining", "Key type and size", "SHA-256 fingerprint", "CA / self-signed flags"],
  },
  {
    slug: "spf-generator", name: "SPF Record Generator", kind: "spf", category: "Email", icon: MailPlus,
    short: "Build a valid SPF record for Google Workspace, Microsoft 365, Zoho, SES and other senders.",
    about: "Pick the services that send email for your domain and get a ready-to-publish TXT record, with a live count of DNS lookups against the limit of 10.",
    checks: ["Common providers", "Custom IPs and includes", "Lookup counter", "Soft-fail vs hard-fail"],
  },
  {
    slug: "dmarc-generator", name: "DMARC Record Generator", kind: "dmarc", category: "Email", icon: MailCheck,
    short: "Create a DMARC record step by step — from monitoring (p=none) to full enforcement (p=reject).",
    about: "Choose a policy, reporting addresses and alignment, and get the TXT record to publish at _dmarc.yourdomain.",
    checks: ["Policy and subdomain policy", "Aggregate (rua) and forensic (ruf) reports", "Percentage rollout", "SPF/DKIM alignment"],
  },
];

export const toolBySlug = (slug?: string) => TOOLS.find((t) => t.slug === slug);

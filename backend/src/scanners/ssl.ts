import tls from "node:tls";
import { daysBetween } from "./net";

export type SslResult = {
  trusted: boolean; hostnameMatch: boolean; error: string | null;
  issuer: string | null; subject: string | null; san: string[];
  validFrom: string | null; validTo: string | null; daysRemaining: number | null;
  protocol: string | null; legacyProtocols: string[] | null; grade: string;
  status: "ok" | "warning" | "critical" | "expired" | "untrusted";
};

function connect(host: string, opts: tls.ConnectionOptions, timeoutMs = 10_000): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    let s: tls.TLSSocket;
    try {
      s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, ...opts }, () => resolve(s));
    } catch (e) { return reject(e); }
    s.setTimeout(timeoutMs, () => { s.destroy(); reject(new Error("TLS handshake timed out")); });
    s.once("error", reject);
  });
}

/** true = server accepted this legacy version, false = refused, null = could not tell (runtime can't offer it / timeout). */
async function probeLegacy(host: string, version: "TLSv1" | "TLSv1.1"): Promise<boolean | null> {
  try {
    const s = await connect(host, { minVersion: version, maxVersion: version, ciphers: "DEFAULT@SECLEVEL=0" }, 6_000);
    const ok = s.getProtocol() === version;
    s.destroy();
    return ok;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (/timed out|no protocols available|unsupported protocol|no ciphers available|ERR_SSL_NO_PROTOCOLS/i.test(msg)) return null;
    return false; // handshake rejected by the server
  }
}

const PROTO_GRADE: Record<string, string> = { "TLSv1.3": "A+", "TLSv1.2": "A", "TLSv1.1": "C", TLSv1: "D" };

export async function checkSsl(host: string): Promise<SslResult> {
  const s = await connect(host, {});
  const cert = s.getPeerCertificate();
  const protocol = s.getProtocol();
  const chainOk = s.authorized;
  const chainErr = s.authorizationError ? String(s.authorizationError) : null;
  s.destroy();
  if (!cert || !cert.valid_to) throw new Error("Server presented no certificate");

  const idErr = tls.checkServerIdentity(host, cert);
  const validTo = new Date(cert.valid_to);
  const days = daysBetween(validTo);
  const [v10, v11] = await Promise.all([probeLegacy(host, "TLSv1"), probeLegacy(host, "TLSv1.1")]);
  const legacyProtocols = v10 === null && v11 === null ? null : [v10 && "TLSv1", v11 && "TLSv1.1"].filter(Boolean) as string[];

  const trusted = chainOk && !idErr;
  let grade = PROTO_GRADE[protocol ?? ""] ?? "F";
  if (legacyProtocols?.length && (grade === "A+" || grade === "A")) grade = "B";
  if (!trusted || (days !== null && days < 0)) grade = "F";

  const status: SslResult["status"] = !trusted ? "untrusted" : days! < 0 ? "expired" : days! <= 7 ? "critical" : days! <= 30 ? "warning" : "ok";
  const name = (o: unknown) => {
    const x = o as Record<string, string | string[]> | undefined;
    const v = x?.O ?? x?.CN;
    return Array.isArray(v) ? v[0] : v ?? null;
  };
  return {
    trusted, hostnameMatch: !idErr, error: chainErr ?? idErr?.message ?? null,
    issuer: name(cert.issuer), subject: name(cert.subject),
    san: (cert.subjectaltname ?? "").split(",").map((x) => x.trim().replace(/^DNS:/, "")).filter(Boolean).slice(0, 50),
    validFrom: new Date(cert.valid_from).toISOString(), validTo: validTo.toISOString(), daysRemaining: days,
    protocol, legacyProtocols, grade, status,
  };
}

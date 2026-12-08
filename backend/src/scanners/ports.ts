import net from "node:net";

export type PortsResult = { ip: string | null; checked: number; open: { port: number; service: string; risk: "high" | "medium" }[] };

// Ports that should almost never be reachable from the internet. 80/443 are expected and not probed.
export const PORTS: { port: number; service: string; risk: "high" | "medium" }[] = [
  { port: 21, service: "FTP", risk: "medium" },
  { port: 22, service: "SSH", risk: "medium" },
  { port: 23, service: "Telnet", risk: "high" },
  { port: 445, service: "SMB", risk: "high" },
  { port: 1433, service: "MS SQL Server", risk: "high" },
  { port: 2375, service: "Docker API (unencrypted)", risk: "high" },
  { port: 3306, service: "MySQL", risk: "high" },
  { port: 3389, service: "RDP", risk: "high" },
  { port: 5432, service: "PostgreSQL", risk: "high" },
  { port: 5900, service: "VNC", risk: "high" },
  { port: 6379, service: "Redis", risk: "high" },
  { port: 8080, service: "HTTP alt / admin panel", risk: "medium" },
  { port: 9200, service: "Elasticsearch", risk: "high" },
  { port: 11211, service: "Memcached", risk: "high" },
  { port: 27017, service: "MongoDB", risk: "high" },
];

function probe(ip: string, port: number, timeoutMs = 2_500): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ host: ip, port });
    const done = (open: boolean) => { s.destroy(); resolve(open); };
    s.setTimeout(timeoutMs, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

/** TCP-connect probe. `ip` must already have passed the SSRF guard. */
export async function checkPorts(ip: string): Promise<PortsResult> {
  const results = await Promise.all(PORTS.map(async (p) => ((await probe(ip, p.port)) ? p : null)));
  return { ip, checked: PORTS.length, open: results.filter(Boolean) as PortsResult["open"] };
}

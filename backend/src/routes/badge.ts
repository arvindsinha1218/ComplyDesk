import { Router } from "express";
import { prisma } from "../lib/db";

// Public security badge: <img src="https://<api>/api/public/badge/<token>.svg">. Token is unguessable and per domain.
const r = Router();

r.get("/badge/:token.svg", async (req, res) => {
  const d = await prisma.domain.findUnique({ where: { badgeToken: String(req.params.token) }, select: { hostname: true, score: true, lastCheckedAt: true } });
  const score = d?.score;
  const color = score == null ? "#94a3b8" : score >= 85 ? "#059669" : score >= 60 ? "#d97706" : "#dc2626";
  const right = !d ? "unknown" : score == null ? "pending" : `${score}/100`;
  const left = "security score";
  const lw = 98, rw = Math.max(54, right.length * 7 + 14);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + rw}" height="20" role="img" aria-label="${left}: ${right}">
<title>${d ? `${d.hostname} — ` : ""}${left}: ${right}${d?.lastCheckedAt ? ` (checked ${d.lastCheckedAt.toISOString().slice(0, 10)})` : ""}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${lw + rw}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#0f172a"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/><rect width="${lw + rw}" height="20" fill="url(#s)"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="14">${left}</text><text x="${lw + rw / 2}" y="14">${right}</text></g></svg>`;
  res.setHeader("Content-Type", "image/svg+xml");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin"); // embeddable on other sites
  res.send(svg);
});

export default r;

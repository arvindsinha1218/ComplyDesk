import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

const SECRET = process.env.JWT_SECRET || "dev-secret";

export type AuthUser = { id: string; orgId: string; role: "ADMIN" | "MEMBER" | "AUDITOR" | "VIEWER"; name: string };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(u: AuthUser) {
  return jwt.sign(u, SECRET, { expiresIn: "12h" });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    req.user = jwt.verify(token, SECRET) as AuthUser;
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

/** Auditors (apart from reviewing evidence) and viewers are read-only. */
export function requireWrite(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role === "AUDITOR" || req.user?.role === "VIEWER") return res.status(403).json({ error: "Your role has read-only access" });
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "ADMIN") return res.status(403).json({ error: "Admin only" });
  next();
}

export function requireReviewer(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "ADMIN" && req.user?.role !== "AUDITOR") return res.status(403).json({ error: "Only admins and auditors can review evidence" });
  next();
}

import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { ZodError } from "zod";
import { requireAuth } from "./lib/auth";
import { PlanError } from "./lib/plans";
import authRoutes from "./routes/auth";
import frameworkRoutes from "./routes/frameworks";
import documentRoutes from "./routes/documents";
import taskRoutes from "./routes/tasks";
import dashboardRoutes from "./routes/dashboard";
import reportRoutes from "./routes/reports";
import miscRoutes from "./routes/misc";
import monitoringRoutes from "./routes/monitoring";
import v1Routes from "./routes/v1";
import badgeRoutes from "./routes/badge";
import publicToolRoutes from "./routes/publicTools";
import { runReminders } from "./services/reminders";
import { startScheduler } from "./services/monitor";

const app = express();
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN ?? "http://localhost:5210").split(",") }));
app.use(express.json({ limit: "5mb" }));
app.use(morgan("dev"));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "complydesk" }));
app.use("/api/auth", authRoutes);
app.use("/api/frameworks", requireAuth, frameworkRoutes);
app.use("/api/documents", requireAuth, documentRoutes);
app.use("/api/tasks", requireAuth, taskRoutes);
app.use("/api/dashboard", requireAuth, dashboardRoutes);
app.use("/api/reports", requireAuth, reportRoutes);
app.use("/api/monitoring", requireAuth, monitoringRoutes);
app.use("/api/v1", v1Routes); // API-key auth, own error format
app.use("/api/public", badgeRoutes); // no auth
app.use("/api/public", publicToolRoutes); // free tools for the marketing site, no auth
app.use("/api", requireAuth, miscRoutes);

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof PlanError) return res.status(402).json({ error: err.message, code: "upgrade_required" });
  if (typeof err?.status === "number" && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  if (err?.code === "P2002") return res.status(409).json({ error: "Already exists" });
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "File too large (max 25 MB)" });
  if (err instanceof SyntaxError) return res.status(400).json({ error: "Malformed request" });
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
app.use(onError);

const port = Number(process.env.PORT ?? 4400);
app.listen(port, () => console.log(`ComplyDesk API on http://localhost:${port}`));

// Expiry reminders and overdue-task alerts.
const hours = Number(process.env.REMINDER_INTERVAL_HOURS ?? 6);
runReminders().catch((e) => console.error("[reminders]", e));
setInterval(() => runReminders().catch((e) => console.error("[reminders]", e)), hours * 3_600_000).unref();

// Domain monitoring: scans every monitored domain daily (SCAN_INTERVAL_HOURS).
startScheduler();

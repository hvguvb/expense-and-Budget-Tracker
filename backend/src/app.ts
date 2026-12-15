import { apiDocs } from "./routes/apiDocs.js";
import { financeRoutes } from "./routes/finance.js";
import express from "express";
import { randomUUID } from "node:crypto";
import { databaseReady } from "./config/database.js";
import { authRoutes } from "./routes/auth.js";
import type { AuthConfig } from "./config/auth.js";
import type { AuthMailer } from "./services/authEmail.js";
export function createApp(config?: AuthConfig, mailer?: AuthMailer) {
  const app = express();
  app.disable("x-powered-by");
  // Render is the only trusted hop. Behind Vercel this identifies the Vercel
  // edge, not the end user; do not trust arbitrary additional forwarded hops.
  if (config?.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use((req, res, next) => {
    const id = randomUUID(),
      started = Date.now();
    res.set("X-Request-ID", id);
    res.on("finish", () => {
      if (config?.NODE_ENV !== "production") return;
      console.info(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          requestId: id,
          method: req.method,
          route:
            typeof req.route?.path === "string" ? req.route.path : "unmatched",
          status: res.statusCode,
          durationMs: Date.now() - started,
        }),
      );
    });
    next();
  });
  app.get("/api/v1/health", (_req, res) => {
    res.set("Cache-Control", "no-store").json({ status: "ok" });
  });
  app.get("/api/v1/ready", async (_req, res) => {
    const ready = await databaseReady();
    res
      .status(ready ? 200 : 503)
      .set("Cache-Control", "no-store")
      .json({ status: ready ? "ready" : "unavailable" });
  });
  if (config && config.NODE_ENV === "development")
    app.use("/api/v1/docs", apiDocs);
  else app.use("/api/v1/docs", (_req, res) => res.sendStatus(404));
  if (config) app.use("/api/v1/auth", authRoutes(config, mailer));
  if (config) app.use("/api/v1", financeRoutes(config));
  return app;
}

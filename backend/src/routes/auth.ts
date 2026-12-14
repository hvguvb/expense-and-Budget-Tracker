import { restoreAccount } from "../services/privacy.js";
import express from "express";
import type { ErrorRequestHandler } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { ZodError } from "zod";
import { randomUUID } from "node:crypto";
import type { AuthConfig } from "../config/auth.js";
import { createMailer, type AuthMailer } from "../services/authEmail.js";
import { register, sendLink, redeem } from "../services/accountsAuth.js";
import { login, rotate } from "../services/authSessions.js";
import { sessionRoutes } from "./sessions.js";

import { browserCookies } from "../middleware/authBrowser.js";
import * as schema from "../validators/auth.js";
import { AuthError } from "../utils/authError.js";
const accepted = {
  message: "إذا كانت البيانات مؤهلة فستصلك رسالة على بريدك الإلكتروني.",
};
function limit(max: number) {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "طلبات كثيرة. حاول لاحقاً." },
  });
}
export function authRoutes(
  cfg: AuthConfig,
  mailer: AuthMailer = createMailer(cfg),
) {
  const router = express.Router();
  const cookies = browserCookies(cfg);
  router.use((_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Request-ID": randomUUID() });
    next();
  });
  router.use(
    cors({
      origin: cfg.CLIENT_URL,
      credentials: true,
      allowedHeaders: ["Content-Type", "X-CSRF-Token"],
      methods: ["GET", "POST", "DELETE"],
    }),
  );
  router.use(cookieParser(), cookies.protect, express.json({ limit: "8kb" }));
  router.get("/csrf", cookies.bootstrap);
  const authLimit = limit(60),
    mailLimit = limit(12);
  router.post("/register", authLimit, mailLimit, async (req, res) => {
    const v = schema.registration.parse(req.body);
    await register(cfg, mailer, v.name, v.email, v.password);
    res.status(202).json(accepted);
  });
  for (const [path, purpose] of [
    ["/forgot-password", "reset_password"],
    ["/resend-verification", "verify_email"],
  ] as const) {
    router.post(path, authLimit, mailLimit, async (req, res) => {
      const { email } = schema.address.parse(req.body);
      await sendLink(cfg, mailer, email, purpose);
      res.status(202).json(accepted);
    });
  }
  router.post("/verify-email", authLimit, async (req, res) => {
    await redeem(schema.verification.parse(req.body).token, "verify_email");
    res.sendStatus(204);
  });
  router.post("/reset-password", authLimit, mailLimit, async (req, res) => {
    const v = schema.reset.parse(req.body);
    await redeem(v.token, "reset_password", v.password);
    cookies.clear(res);
    res.sendStatus(204);
  });
  router.post("/restore", authLimit, mailLimit, async (req, res) => {
    const value = schema.credentials.parse(req.body);
    await restoreAccount(value.email, value.password);
    res.sendStatus(204);
  });
  router.post("/login", authLimit, async (req, res) => {
    const v = schema.credentials.parse(req.body);
    const pair = await login(
      cfg,
      v.email,
      v.password,
      req.ip || "unknown",
      req.get("User-Agent")?.trim().slice(0, 512) || "unknown",
    );
    cookies.write(res, pair);
    res.sendStatus(204);
  });
  router.post("/refresh", limit(120), async (req, res) => {
    const pair = await rotate(cfg, req.cookies[cookies.prefix + "refresh"]);
    cookies.write(res, pair);
    res.sendStatus(204);
  });
  router.use(sessionRoutes(cfg, cookies));
  const handle: ErrorRequestHandler = (err, _req, res, _next) => {
    void _next;
    const status =
      err instanceof AuthError
        ? err.status
        : err instanceof ZodError || err.type === "entity.parse.failed"
          ? 400
          : err.type === "entity.too.large"
            ? 413
            : 500;
    if (status === 500)
      console.error(
        "Authentication request failed",
        res.getHeader("X-Request-ID"),
        err.name,
      );
    res.status(status).json({
      message:
        err instanceof AuthError
          ? err.message
          : status === 500
            ? "تعذّر إكمال الطلب. حاول مجدداً."
            : "تحقق من البيانات المدخلة.",
    });
  };
  router.use(handle);
  return router;
}

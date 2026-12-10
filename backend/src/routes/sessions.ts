import { Router, type Request } from "express";
import type { AuthConfig } from "../config/auth.js";
import { authenticate } from "../services/authSessions.js";
import { User } from "../models/user.js";
import { Session } from "../models/session.js";
import type { browserCookies } from "../middleware/authBrowser.js";
import * as schema from "../validators/auth.js";
import { AuthError, unauthorized } from "../utils/authError.js";
export function sessionRoutes(
  cfg: AuthConfig,
  cookies: ReturnType<typeof browserCookies>,
) {
  const router = Router();
  const identity = (req: Request) =>
    authenticate(cfg, req.cookies[cookies.prefix + "access"]);
  router.get("/me", async (req, res) => {
    const { userId } = await identity(req);
    const user = await User.findById(userId);
    if (!user) throw unauthorized();
    res.json(user.toJSON());
  });
  router.get("/sessions", async (req, res) => {
    const { userId, sid } = await identity(req);
    const rows = await Session.find({
      userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .select("userAgent ipAddress lastUsedAt expiresAt")
      .sort({ lastUsedAt: -1 })
      .lean();
    res.json(
      rows.map((r) => ({
        id: String(r._id),
        current: String(r._id) === sid,
        userAgent: r.userAgent,
        ipAddress: r.ipAddress,
        lastUsedAt: r.lastUsedAt,
        expiresAt: r.expiresAt,
      })),
    );
  });
  router.delete("/sessions/:id", async (req, res) => {
    const { userId, sid } = await identity(req);
    const id = schema.identifier.parse(req.params.id);
    const r = await Session.updateOne(
      { _id: id, userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    if (!r.matchedCount) throw new AuthError(404, "الجلسة غير موجودة.");
    if (id === sid) cookies.clear(res);
    res.sendStatus(204);
  });
  router.post("/logout", async (req, res) => {
    const { userId, sid } = await identity(req);
    await Session.updateOne(
      { _id: sid, userId },
      { $set: { revokedAt: new Date() } },
    );
    cookies.clear(res);
    res.sendStatus(204);
  });
  router.post("/logout-all", async (req, res) => {
    const { userId } = await identity(req);
    await Session.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    cookies.clear(res);
    res.sendStatus(204);
  });
  return router;
}

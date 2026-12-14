import mongoose, { Types } from "mongoose";
import { User } from "../models/user.js";
import { Session } from "../models/session.js";
import type { AuthConfig } from "../config/auth.js";
import {
  accessLife,
  refreshLife,
  minute,
  sign,
  claims,
  digest,
  matchesPassword,
} from "../utils/authCrypto.js";
import { AuthError, unauthorized } from "../utils/authError.js";

const loginError = () =>
  new AuthError(
    401,
    "تعذّر تسجيل الدخول. تحقق من البيانات وتأكيد البريد الإلكتروني.",
  );
async function tokens(
  cfg: AuthConfig,
  userId: string,
  sid: string,
  expires: number,
) {
  const accessExpires = Math.min(Date.now() + accessLife, expires);
  return {
    access: await sign(cfg, "access", userId, sid, accessExpires),
    refresh: await sign(cfg, "refresh", userId, sid, expires),
    accessExpires,
    expires,
  };
}
export async function login(
  cfg: AuthConfig,
  email: string,
  password: string,
  ipAddress: string,
  userAgent: string,
) {
  const user = await User.findOne({ email }).select("+passwordHash +lockUntil");
  const passwordHash =
    typeof user?.passwordHash === "string" ? user.passwordHash : undefined;
  const ok = await matchesPassword(password, passwordHash);
  if (!user || !passwordHash || (user.lockUntil && user.lockUntil > new Date()))
    throw loginError();
  if (!ok) {
    await User.updateOne(
      {
        _id: user._id,
        passwordHash,
        deletionRequestedAt: null,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }],
      },
      [
        {
          $set: {
            failedLogins: { $add: [{ $ifNull: ["$failedLogins", 0] }, 1] },
          },
        },
        {
          $set: {
            lockUntil: {
              $cond: [
                { $gte: ["$failedLogins", 5] },
                new Date(Date.now() + 15 * minute),
                null,
              ],
            },
            failedLogins: {
              $cond: [{ $gte: ["$failedLogins", 5] }, 0, "$failedLogins"],
            },
          },
        },
      ],
      { updatePipeline: true },
    );
    throw loginError();
  }
  if (!user.emailVerifiedAt || user.deletionRequestedAt) throw loginError();
  const id = new Types.ObjectId();
  const pair = await tokens(
    cfg,
    user.id,
    id.toHexString(),
    Date.now() + refreshLife,
  );
  await mongoose.connection.transaction(async (session) => {
    const current = await User.updateOne(
      {
        _id: user._id,
        passwordHash,
        deletionRequestedAt: null,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }],
      },
      { $set: { lockUntil: null, failedLogins: 0 }, $inc: { __v: 1 } },
      { session },
    );
    if (!current.matchedCount) throw loginError();
    await Session.create(
      [
        {
          _id: id,
          userId: user._id,
          ipAddress,
          userAgent,
          expiresAt: new Date(pair.expires),
          refreshTokenHash: digest(pair.refresh),
        },
      ],
      { session },
    );
  });
  return pair;
}
export async function rotate(cfg: AuthConfig, raw: unknown) {
  const identity = await claims(cfg, "refresh", raw);
  if (!identity || typeof raw !== "string") throw unauthorized();
  const active = {
    _id: identity.sid,
    userId: identity.userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  };
  const session = await Session.findOne(active).select("expiresAt").lean();
  if (!session) throw unauthorized();
  const pair = await tokens(
    cfg,
    identity.userId,
    identity.sid,
    session.expiresAt.getTime(),
  );
  const swapped = await Session.updateOne(
    { ...active, refreshTokenHash: digest(raw) },
    {
      $set: { refreshTokenHash: digest(pair.refresh), lastUsedAt: new Date() },
    },
  );
  if (!swapped.modifiedCount) {
    await Session.updateOne(active, { $set: { revokedAt: new Date() } });
    throw unauthorized();
  }
  return pair;
}
export async function authenticate(cfg: AuthConfig, raw: unknown) {
  const identity = await claims(cfg, "access", raw);
  if (
    !identity ||
    !(await Session.exists({
      _id: identity.sid,
      userId: identity.userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }))
  )
    throw unauthorized();
  return identity;
}

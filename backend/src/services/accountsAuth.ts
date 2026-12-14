import mongoose from "mongoose";
import { User } from "../models/user.js";
import { ActionToken } from "../models/actionToken.js";
import { Session } from "../models/session.js";
import type { AuthConfig } from "../config/auth.js";
import type { AuthMailer, MailPurpose } from "./authEmail.js";
import { nonce, digest, minute, hashPassword } from "../utils/authCrypto.js";
import { invalidLink } from "../utils/authError.js";
import { ensureDefault } from "./finance/defaults.js";
async function issue(
  userId: string,
  purpose: MailPurpose,
  txn: mongoose.ClientSession,
) {
  const token = nonce();
  await ActionToken.create(
    [
      {
        userId,
        purpose,
        tokenHash: digest(token),
        expiresAt: new Date(
          Date.now() + (purpose === "verify_email" ? 1440 : 30) * minute,
        ),
      },
    ],
    { session: txn },
  );
  return token;
}
async function deliver(
  cfg: AuthConfig,
  mailer: AuthMailer,
  email: string,
  purpose: MailPurpose,
  token: string,
) {
  const path = purpose === "verify_email" ? "/verify-email" : "/reset-password";
  const delivery = mailer
    .send(email, purpose, cfg.CLIENT_URL + path + "#token=" + token)
    .catch(() => {
      console.error("Authentication email delivery failed");
    });
  // Keep SMTP latency out of public responses for email-based account lookup.
  if (cfg.NODE_ENV !== "production") await delivery;
}
export async function register(
  cfg: AuthConfig,
  mailer: AuthMailer,
  name: string,
  email: string,
  password: string,
) {
  const passwordHash = await hashPassword(password);
  try {
    const token = await mongoose.connection.transaction(async (txn) => {
      const user = new User({
        name,
        email,
        passwordHash,
        onboarding: "pending",
      });
      await user.save({ session: txn });
      await ensureDefault(user.id, "SYP", txn);
      return issue(user.id, "verify_email", txn);
    });
    await deliver(cfg, mailer, email, "verify_email", token);
  } catch (err) {
    if (!(err instanceof mongoose.mongo.MongoServerError && err.code === 11000))
      throw err;
  }
}
export async function sendLink(
  cfg: AuthConfig,
  mailer: AuthMailer,
  email: string,
  purpose: MailPurpose,
) {
  const token = await mongoose.connection.transaction(async (txn) => {
    const user = await User.findOne({ email }).session(txn);
    if (
      !user ||
      user.deletionRequestedAt ||
      (purpose === "verify_email" && user.emailVerifiedAt)
    )
      return null;
    const active = await User.updateOne(
      { _id: user._id, deletionRequestedAt: null },
      { $inc: { financeRevision: 1 } },
      { session: txn },
    );
    if (!active.matchedCount) return null;
    return issue(user.id, purpose, txn);
  });
  if (token) await deliver(cfg, mailer, email, purpose, token);
}
export async function redeem(
  token: string,
  purpose: MailPurpose,
  password?: string,
) {
  const passwordHash = password ? await hashPassword(password) : undefined;
  await mongoose.connection.transaction(async (txn) => {
    const now = new Date();
    const action = await ActionToken.findOneAndUpdate(
      {
        purpose,
        tokenHash: digest(token),
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { session: txn },
    );
    if (!action?.userId) throw invalidLink();
    const changes =
      purpose === "verify_email"
        ? { emailVerifiedAt: now }
        : { passwordHash, lockUntil: null, failedLogins: 0 };
    const result = await User.updateOne(
      { _id: action.userId },
      { $set: changes },
      { session: txn },
    );
    if (!result.matchedCount) throw invalidLink();
    await ActionToken.updateMany(
      { userId: action.userId, purpose, usedAt: null },
      { $set: { usedAt: now } },
      { session: txn },
    );
    if (purpose === "reset_password")
      await Session.updateMany(
        { userId: action.userId, revokedAt: null },
        { $set: { revokedAt: now } },
        { session: txn },
      );
  });
}

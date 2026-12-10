import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { AuthConfig } from "../config/auth.js";
export const minute = 60_000,
  accessLife = 15 * minute,
  refreshLife = 7 * 24 * 60 * minute;
export const nonce = () => randomBytes(32).toString("hex");
export const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
export function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
export async function hashPassword(password: string) {
  const salt = nonce();
  return salt + ":" + (await derive(password, salt)).toString("hex");
}
export async function matchesPassword(password: string, stored?: string) {
  const [salt, key] = stored?.split(":") ?? [];
  const actual = await derive(password, salt ?? "missing-account");
  return equal(actual.toString("hex"), key ?? "0".repeat(128));
}
export type Kind = "access" | "refresh";
function key(cfg: AuthConfig, kind: string) {
  return createHmac("sha256", Buffer.from(cfg.AUTH_SECRET, "hex"))
    .update(kind)
    .digest();
}
export async function sign(
  cfg: AuthConfig,
  kind: Kind,
  userId: string,
  sid: string,
  expires: number,
) {
  return new SignJWT({ sid })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("expense-tracker")
    .setAudience(kind)
    .setSubject(userId)
    .setJti(nonce())
    .setIssuedAt()
    .setExpirationTime(Math.floor(expires / 1000))
    .sign(key(cfg, kind));
}
export async function claims(cfg: AuthConfig, kind: Kind, token: unknown) {
  if (typeof token !== "string") return null;
  try {
    const { payload } = await jwtVerify(token, key(cfg, kind), {
      algorithms: ["HS256"],
      issuer: "expense-tracker",
      audience: kind,
      requiredClaims: ["exp", "iat", "jti", "sid", "sub"],
    });
    if (
      typeof payload.sid !== "string" ||
      typeof payload.sub !== "string" ||
      !/^[a-f0-9]{24}$/.test(payload.sid) ||
      !/^[a-f0-9]{24}$/.test(payload.sub)
    )
      return null;
    return { sid: payload.sid, userId: payload.sub };
  } catch {
    return null;
  }
}
export function csrfMac(cfg: AuthConfig, value: string) {
  return createHmac("sha256", key(cfg, "csrf")).update(value).digest("hex");
}

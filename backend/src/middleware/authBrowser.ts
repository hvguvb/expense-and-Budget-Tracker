import type { Request, Response, NextFunction } from "express";
import type { AuthConfig } from "../config/auth.js";
import { equal, nonce, csrfMac, refreshLife } from "../utils/authCrypto.js";
import { AuthError } from "../utils/authError.js";
export function browserCookies(cfg: AuthConfig) {
  const secure =
    cfg.NODE_ENV !== "test" || cfg.CLIENT_URL.startsWith("https://");
  const prefix = secure ? "__Host-tracker-" : "tracker-";
  const options = {
    path: "/",
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
  };
  function bootstrap(req: Request, res: Response) {
    const old = req.cookies[prefix + "csrf"];
    let value: string;
    if (typeof old === "string" && valid(old)) value = old;
    else {
      const id = nonce();
      value = id + "." + csrfMac(cfg, id);
    }
    res.cookie(prefix + "csrf", value, { ...options, maxAge: refreshLife });
    res.json({ csrfToken: value });
  }
  function valid(value: string) {
    const [id, mac] = value.split(".");
    return (
      !!id &&
      !!mac &&
      /^[a-f0-9]{64}$/.test(id) &&
      equal(mac, csrfMac(cfg, id)) &&
      value === id + "." + mac
    );
  }
  function protect(req: Request, _res: Response, next: NextFunction) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const header = req.get("X-CSRF-Token"),
      cookie = req.cookies[prefix + "csrf"];
    if (
      req.get("Origin") !== cfg.CLIENT_URL ||
      !header ||
      typeof cookie !== "string" ||
      !equal(header, cookie) ||
      !valid(header)
    )
      throw new AuthError(403, "تعذّر التحقق من الطلب. حدّث الصفحة.");
    next();
  }
  function write(
    res: Response,
    pair: {
      access: string;
      refresh: string;
      expires: number;
      accessExpires: number;
    },
  ) {
    res.cookie(prefix + "access", pair.access, {
      ...options,
      expires: new Date(pair.accessExpires),
    });
    res.cookie(prefix + "refresh", pair.refresh, {
      ...options,
      expires: new Date(pair.expires),
    });
  }
  function clear(res: Response) {
    for (const key of ["access", "refresh"])
      res.clearCookie(prefix + key, options);
  }
  return { prefix, bootstrap, protect, write, clear };
}

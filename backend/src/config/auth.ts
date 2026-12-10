import { z } from "zod";
export function authConfig(env: NodeJS.ProcessEnv) {
  const schema = z.object({
    AUTH_SECRET: z.string().regex(/^[a-f0-9]{64}$/i),
    CLIENT_URL: z.url(),
    NODE_ENV: z
      .enum(["production", "development", "test"])
      .default("development"),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.email().optional(),
  });
  const parsed = schema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      "Invalid auth configuration: " +
        parsed.error.issues.map((i) => i.path.join(".")).join(", "),
    );
  const cfg = parsed.data;
  if (
    cfg.NODE_ENV === "production" &&
    (!cfg.CLIENT_URL.startsWith("https://") ||
      !cfg.SMTP_HOST ||
      !cfg.SMTP_FROM ||
      !cfg.SMTP_USER ||
      !cfg.SMTP_PASS)
  )
    throw new Error(
      "Production requires HTTPS CLIENT_URL and SMTP_HOST, SMTP_FROM, SMTP_USER, SMTP_PASS.",
    );
  return cfg;
}
export type AuthConfig = ReturnType<typeof authConfig>;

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
    MAIL_PROVIDER: z.enum(["smtp", "brevo"]).default("smtp"),
    BREVO_API_KEY: z.string().min(1).optional(),
    MAIL_FROM: z.email().optional(),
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
      (cfg.MAIL_PROVIDER === "smtp"
        ? !cfg.SMTP_HOST || !cfg.SMTP_FROM || !cfg.SMTP_USER || !cfg.SMTP_PASS
        : !cfg.BREVO_API_KEY || !cfg.MAIL_FROM))
  )
    throw new Error(
      "Production requires HTTPS CLIENT_URL and credentials for the selected mail provider.",
    );
  return cfg;
}
export type AuthConfig = ReturnType<typeof authConfig>;

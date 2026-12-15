import nodemailer from "nodemailer";
import type { AuthConfig } from "../config/auth.js";
export type MailPurpose = "verify_email" | "reset_password";
export interface AuthMailer {
  send(to: string, purpose: MailPurpose, link: string): Promise<void>;
}
export function createMailer(cfg: AuthConfig): AuthMailer {
  if (cfg.NODE_ENV !== "production")
    return {
      async send(_to, purpose, link) {
        console.info("Development email [" + purpose + "] " + link);
      },
    };
  if (cfg.MAIL_PROVIDER === "brevo")
    return {
      async send(to, purpose, link) {
        const subject =
          purpose === "verify_email"
            ? "تأكيد البريد الإلكتروني"
            : "إعادة تعيين كلمة المرور";
        const response = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: {
            "api-key": cfg.BREVO_API_KEY!,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sender: { email: cfg.MAIL_FROM },
            to: [{ email: to }],
            subject,
            textContent: subject + "\n" + link,
          }),
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        });
        if (!response.ok) throw new Error("Email delivery failed");
      },
    };
  const sender = nodemailer.createTransport({
    host: cfg.SMTP_HOST!,
    port: cfg.SMTP_PORT,
    secure: cfg.SMTP_PORT === 465,
    requireTLS: true,
    auth: { user: cfg.SMTP_USER!, pass: cfg.SMTP_PASS! },
  });
  return {
    async send(to, purpose, link) {
      const subject =
        purpose === "verify_email"
          ? "تأكيد البريد الإلكتروني"
          : "إعادة تعيين كلمة المرور";
      await sender.sendMail({
        from: cfg.SMTP_FROM!,
        to,
        subject,
        text: subject + "\n" + link,
      });
    },
  };
}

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

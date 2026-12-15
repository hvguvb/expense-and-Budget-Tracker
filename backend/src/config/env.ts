import { z } from "zod";
import path from "node:path";
const schema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(65535)),
    CLIENT_URL: z.url().refine((value) => {
      try {
        const url = new URL(value);
        return (
          ["http:", "https:"].includes(url.protocol) && value === url.origin
        );
      } catch {
        return false;
      }
    }, "Expected an HTTP origin"),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(?:\+srv)?:\/\/[^\s/?#]+\/[^\s/?#]+(?:\?[^\s#]*)?$/),
    RECEIPTS_DIR: z.string().optional(),
    RECEIPT_STORAGE: z.enum(["disk", "supabase"]).default("disk"),
    SUPABASE_URL: z.string().optional(),
    SUPABASE_SERVICE_KEY: z.string().min(1).optional(),
    SUPABASE_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.NODE_ENV === "production" &&
      value.RECEIPT_STORAGE === "disk" &&
      (!value.RECEIPTS_DIR ||
        !path.isAbsolute(value.RECEIPTS_DIR) ||
        path.resolve(value.RECEIPTS_DIR) ===
          path.parse(path.resolve(value.RECEIPTS_DIR)).root)
    )
      ctx.addIssue({
        code: "custom",
        path: ["RECEIPTS_DIR"],
        message: "Production requires an absolute persistent receipt directory",
      });
    if (value.RECEIPT_STORAGE === "supabase") {
      if (
        !value.SUPABASE_URL ||
        !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(value.SUPABASE_URL)
      )
        ctx.addIssue({
          code: "custom",
          path: ["SUPABASE_URL"],
          message: "Expected a Supabase HTTPS project origin",
        });
      if (!value.SUPABASE_SERVICE_KEY)
        ctx.addIssue({
          code: "custom",
          path: ["SUPABASE_SERVICE_KEY"],
          message: "Required",
        });
      if (!value.SUPABASE_BUCKET)
        ctx.addIssue({
          code: "custom",
          path: ["SUPABASE_BUCKET"],
          message: "Required",
        });
    }
  });
export function loadEnv(input: NodeJS.ProcessEnv) {
  if (input.RENDER === "true" && input.NODE_ENV !== "production")
    throw new Error("Render requires NODE_ENV=production");
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Error(
      "Invalid or missing environment variables: " +
        [
          ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
        ].join(", "),
    );
  return result.data;
}

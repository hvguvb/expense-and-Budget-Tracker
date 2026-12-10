import { z } from "zod";
const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(12).max(128);
const token = z.string().regex(/^[a-f0-9]{64}$/);
export const registration = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password,
});
export const credentials = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
export const address = z.strictObject({ email });
export const verification = z.strictObject({ token });
export const reset = z.strictObject({ token, password });
export const identifier = z.string().regex(/^[a-f0-9]{24}$/i);

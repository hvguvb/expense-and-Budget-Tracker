import { Schema, model } from "mongoose";
const cleanupSchema = new Schema(
  { _id: { type: String, required: true } },
  { timestamps: true },
);
export const ReceiptCleanup = model("PrivacyReceiptCleanup", cleanupSchema);

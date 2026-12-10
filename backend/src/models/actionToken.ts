import { Schema, model } from "mongoose";
export const tokenPurposes = ["verify_email", "reset_password"] as const;
const schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      immutable: true,
    },
    purpose: {
      type: String,
      enum: tokenPurposes,
      required: true,
      immutable: true,
    },
    tokenHash: {
      type: String,
      required: true,
      immutable: true,
      select: false,
      match: /^[a-f0-9]{64}$/,
    },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: "throw",
    toJSON: {
      transform: (_doc, ret) => ({
        id: ret._id,
        purpose: ret.purpose,
        expiresAt: ret.expiresAt,
        usedAt: ret.usedAt,
      }),
    },
  },
);
schema.index({ tokenHash: 1 }, { unique: true });
schema.index({ userId: 1, purpose: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const ActionToken = model("ActionToken", schema);

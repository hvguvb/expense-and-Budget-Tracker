import { Schema, model } from "mongoose";
const schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
      ref: "User",
    },
    refreshTokenHash: {
      type: String,
      required: true,
      select: false,
      match: /^[a-f0-9]{64}$/,
    },
    userAgent: { type: String, trim: true, maxlength: 512, required: true },
    ipAddress: { type: String, trim: true, maxlength: 64, required: true },
    lastUsedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    strict: "throw",
    toJSON: {
      transform: (_doc, ret) => ({
        id: ret._id,
        userAgent: ret.userAgent,
        ipAddress: ret.ipAddress,
        lastUsedAt: ret.lastUsedAt,
        expiresAt: ret.expiresAt,
        revokedAt: ret.revokedAt,
      }),
    },
  },
);
schema.index({ refreshTokenHash: 1 }, { unique: true });
schema.index({ userId: 1, revokedAt: 1, lastUsedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = model("Session", schema);

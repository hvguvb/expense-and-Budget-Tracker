import { Schema, model } from "mongoose";
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);
schema.index({ userId: 1, key: 1 }, { unique: true });
export const ImportRequest = model("ImportRequest", schema);

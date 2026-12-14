import { Schema, model } from "mongoose";
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    eventKey: { type: String, required: true, immutable: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    read: { type: Boolean, default: false },
  },
  { timestamps: true, strict: "throw" },
);
schema.index({ userId: 1, eventKey: 1 }, { unique: true });
schema.index({ userId: 1, read: 1, createdAt: -1 });
export const Notification = model("Notification", schema);

import { model, Schema } from "mongoose";
const schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    nameArabic: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 80,
      required: true,
    },
    type: {
      type: String,
      enum: ["expense", "income"],
      required: true,
      immutable: true,
    },
    color: { type: String, required: true, match: /^#[0-9a-f]{6}$/i },
    icon: { type: String, required: true, maxlength: 40, trim: true },
    isDefault: { type: Boolean, default: false, immutable: true },
    isArchived: { type: Boolean, default: false },
    sortOrder: {
      type: Number,
      default: 0,
      min: 0,
      max: 2147483647,
      validate: Number.isSafeInteger,
    },
  },
  { timestamps: true, optimisticConcurrency: true, strict: true },
);
schema.index({ userId: 1, type: 1, nameArabic: 1 }, { unique: true });
schema.index({ userId: 1, type: 1, isArchived: 1, sortOrder: 1, _id: 1 });
export const Category = model("Category", schema);

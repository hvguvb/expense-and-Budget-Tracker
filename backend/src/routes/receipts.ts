import express from "express";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { Ledger } from "../models/finance.js";
import { display } from "../services/finance/entries.js";
import {
  invalid,
  missing,
  revision,
  write,
} from "../services/finance/common.js";
import { id, version } from "../validators/finance.js";
import { AuthError } from "../utils/authError.js";
import {
  receiptFolder as folder,
  removeReceipt as remove,
  safeReceiptKey as safeKey,
} from "../services/finance/receiptFiles.js";

// Only reap old generated files. The grace period protects uploads in flight and
// leaves committed files alone even after a process crash or transaction retry.
export async function reapReceipts() {
  const dir = folder();
  const files = await readdir(dir).catch(() => [] as string[]);
  for (const key of files) {
    if (!safeKey.test(key)) continue;
    const info = await stat(path.join(dir, key)).catch(() => null);
    if (!info || Date.now() - info.mtimeMs < 24 * 60 * 60_000) continue;
    if (!(await Ledger.exists({ "receipt.key": key }))) await remove(key);
  }
}
function validate(filename: string, mime: string, bytes: Buffer) {
  if (
    !filename ||
    filename.length > 180 ||
    /[\\/]/.test(filename) ||
    [...filename].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw invalid("اسم الملف غير صالح.");
  const ext = path.extname(filename).toLowerCase();
  const types: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
  };
  const expected = types[ext];
  let valid = false;
  if (
    expected === "image/png" &&
    bytes.length >= 45 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    let offset = 8,
      seenData = false,
      seenHeader = false;
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset),
        end = offset + 12 + length;
      if (end > bytes.length) break;
      const type = bytes.toString("ascii", offset + 4, offset + 8);
      if (offset === 8)
        seenHeader =
          type === "IHDR" &&
          length === 13 &&
          bytes.readUInt32BE(offset + 8) > 0 &&
          bytes.readUInt32BE(offset + 12) > 0;
      if (type === "IDAT" && length > 0) seenData = true;
      if (type === "IEND") {
        valid = seenHeader && seenData && length === 0 && end === bytes.length;
        break;
      }
      offset = end;
    }
  } else if (expected === "image/jpeg") {
    valid =
      bytes.length > 16 &&
      bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) &&
      bytes[bytes.length - 2] === 0xff &&
      bytes[bytes.length - 1] === 0xd9;
  } else if (expected === "image/webp") {
    valid =
      bytes.length >= 20 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.readUInt32LE(4) + 8 === bytes.length &&
      bytes.toString("ascii", 8, 12) === "WEBP" &&
      ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16)) &&
      bytes.readUInt32LE(16) + 20 <= bytes.length;
  } else if (expected === "application/pdf") {
    valid =
      bytes.length >= 32 &&
      bytes.toString("ascii", 0, 5) === "%PDF-" &&
      /%%EOF\s*$/.test(
        bytes.toString("latin1", Math.max(0, bytes.length - 1024)),
      );
  }
  if (!valid || mime !== expected || !bytes.length)
    throw invalid("نوع الملف غير صالح.");
  return expected!;
}
const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "طلبات كثيرة. حاول لاحقاً." },
});
export const receiptRoutes = express.Router();
receiptRoutes.post(
  "/receipts/:id",
  limiter,
  express.raw({ type: "*/*", limit: "5mb" }),
  async (req, res) => {
    const expenseId = id.parse(req.params.id);
    const query = z
      .strictObject({
        filename: z.string(),
        version: z.coerce.number().int().nonnegative(),
      })
      .parse(req.query);
    if (!Buffer.isBuffer(req.body)) throw invalid("ملف غير صالح.");
    const mime = validate(
      query.filename,
      req.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() || "",
      req.body,
    );
    await mkdir(folder(), { recursive: true, mode: 0o700 });
    const key = randomUUID();
    const file = await open(path.join(folder(), key), "wx", 0o600);
    try {
      await file.writeFile(req.body);
      await file.close();
    } catch (error) {
      await file.close().catch(() => {});
      await remove(key);
      throw error;
    }
    let old: string | undefined;
    let result;
    try {
      result = await write(res.locals.owner, async (tx) => {
        const row = await Ledger.findOne({
          _id: expenseId,
          userId: res.locals.owner,
          type: "expense",
        }).session(tx);
        if (!row) throw missing();
        revision(row.__v, query.version);
        old = row.receipt?.key;
        row.receipt = {
          key,
          filename: query.filename,
          mime,
          size: req.body.length,
        };
        await row.save({ session: tx });
        return display(row);
      });
    } catch (error) {
      // An unknown commit result must retain the file: the database may have committed.
      // Known validation failures occur before the write and can be cleaned immediately.
      if (error instanceof AuthError) await remove(key);
      throw error;
    }
    await remove(old);
    res.status(201).json(result);
  },
);
receiptRoutes.get("/receipts/:id", async (req, res) => {
  const row = await Ledger.findOne({
    _id: id.parse(req.params.id),
    userId: res.locals.owner,
    type: "expense",
  });
  if (!row?.receipt || !safeKey.test(row.receipt.key)) throw missing();
  res.set({
    "Content-Type": row.receipt.mime,
    "Content-Disposition": "attachment",
    "X-Content-Type-Options": "nosniff",
  });
  res.sendFile(path.join(folder(), row.receipt.key), (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});
receiptRoutes.delete("/receipts/:id", async (req, res) => {
  const expenseId = id.parse(req.params.id);
  const body = z.strictObject({ version }).parse(req.body);
  let old: string | undefined;
  const result = await write(res.locals.owner, async (tx) => {
    const row = await Ledger.findOne({
      _id: expenseId,
      userId: res.locals.owner,
      type: "expense",
    }).session(tx);
    if (!row || !row.receipt) throw missing();
    revision(row.__v, body.version);
    old = row.receipt.key;
    row.receipt = null;
    await row.save({ session: tx });
    return display(row);
  });
  await remove(old);
  res.json(result);
});

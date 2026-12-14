import path from "node:path";
import { unlink } from "node:fs/promises";
export const receiptFolder = () =>
  path.resolve(
    process.env.RECEIPTS_DIR || path.join(process.cwd(), "uploads", "receipts"),
  );
export const safeReceiptKey = /^[0-9a-f-]{36}$/;
export async function removeReceipt(key?: string) {
  if (key && safeReceiptKey.test(key))
    await unlink(path.join(receiptFolder(), key)).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT")
          console.error("Receipt file cleanup failed");
      },
    );
}

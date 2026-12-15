import path from "node:path";
import { unlink, mkdir, open, readFile } from "node:fs/promises";
import { ReceiptCleanup } from "../../models/receiptCleanup.js";
export const receiptFolder = () =>
  path.resolve(
    process.env.RECEIPTS_DIR || path.join(process.cwd(), "uploads", "receipts"),
  );
export const safeReceiptKey = /^[0-9a-f-]{36}$/;
const cloud = () => process.env.RECEIPT_STORAGE === "supabase";
async function cloudRequest(route: string, init: RequestInit = {}) {
  const origin = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (
    !origin ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(origin) ||
    !key ||
    !/^[a-z0-9][a-z0-9-]{0,62}$/.test(process.env.SUPABASE_BUCKET || "")
  )
    throw new Error("Invalid receipt storage configuration");
  return fetch(origin + "/storage/v1/" + route, {
    ...init,
    headers: {
      apikey: key,
      ...(key.startsWith("sb_secret_")
        ? {}
        : { Authorization: `Bearer ${key}` }),
      ...init.headers,
    },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
}
export async function verifyReceiptStorage() {
  if (!cloud()) return;
  const result = await cloudRequest("bucket/" + process.env.SUPABASE_BUCKET);
  if (!result.ok) throw new Error("Receipt bucket unavailable");
  const bucket = (await result.json()) as { public?: boolean };
  if (bucket.public !== false)
    throw new Error("Receipt bucket must be private");
}
function validKey(key: string) {
  if (!safeReceiptKey.test(key)) throw new Error("Invalid receipt key");
}
export async function putReceipt(key: string, bytes: Buffer, mime: string) {
  validKey(key);
  if (!cloud()) {
    await mkdir(receiptFolder(), { recursive: true, mode: 0o700 });
    const file = await open(path.join(receiptFolder(), key), "wx", 0o600);
    try {
      await file.writeFile(bytes);
      await file.close();
    } catch (error) {
      await file.close().catch(() => {});
      await unlink(path.join(receiptFolder(), key)).catch(() => {});
      throw error;
    }
    return;
  }
  await verifyReceiptStorage();
  const result = await cloudRequest(
    `object/${process.env.SUPABASE_BUCKET}/${key}`,
    {
      method: "POST",
      headers: { "Content-Type": mime, "x-upsert": "false" },
      body: new Uint8Array(bytes),
    },
  );
  if (!result.ok) throw new Error("Receipt upload failed");
}
export async function readReceipt(key: string): Promise<Buffer | null> {
  validKey(key);
  if (!cloud()) {
    try {
      return await readFile(path.join(receiptFolder(), key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  await verifyReceiptStorage();
  const result = await cloudRequest(
    `object/authenticated/${process.env.SUPABASE_BUCKET}/${key}`,
  );
  if (result.status === 404) return null;
  if (!result.ok) throw new Error("Receipt download failed");
  const size = Number(result.headers.get("content-length"));
  if (size > 5 * 1024 * 1024) throw new Error("Receipt exceeds limit");
  if (!result.body) return Buffer.alloc(0);
  const reader = result.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 5 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("Receipt exceeds limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}
export async function deleteReceipt(key: string) {
  validKey(key);
  if (!cloud()) {
    try {
      await unlink(path.join(receiptFolder(), key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return;
  }
  await verifyReceiptStorage();
  const result = await cloudRequest(`object/${process.env.SUPABASE_BUCKET}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [key] }),
  });
  if (!result.ok) throw new Error("Receipt deletion failed");
}
export async function removeReceipt(key?: string) {
  if (key && safeReceiptKey.test(key))
    await deleteReceipt(key).catch(async () => {
      try {
        await ReceiptCleanup.updateOne(
          { _id: key },
          { $setOnInsert: { _id: key } },
          { upsert: true },
        );
      } catch {
        console.error("Receipt cleanup could not be queued");
      }
    });
}

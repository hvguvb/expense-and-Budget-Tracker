import { purgeDueAccounts } from "./services/privacy.js";
import type { Server } from "node:http";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import {
  connectDatabase,
  disconnectDatabase,
  requireTransactions,
} from "./config/database.js";

import { authConfig } from "./config/auth.js";
import { reapReceipts } from "./routes/receipts.js";
import { processRules } from "./services/planning/recurring.js";
import { access, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { verifyReceiptStorage } from "./services/finance/receiptFiles.js";
const config = loadEnv(process.env);
const auth = authConfig(process.env);
let server: Server | undefined;
let stopping = false;
let scheduler: ReturnType<typeof setInterval> | undefined;
let running: Promise<void> | undefined;
let receiptTimer: ReturnType<typeof setInterval> | undefined;
let receiptCleanup: Promise<void> | undefined;
function runReceiptCleanup() {
  if (receiptCleanup || stopping) return;
  receiptCleanup = purgeDueAccounts()
    // A restored or misconfigured database must never cause the live disk's
    // unreferenced receipts to be automatically removed.
    .then(() =>
      config.NODE_ENV === "production" || config.RECEIPT_STORAGE !== "disk"
        ? undefined
        : reapReceipts(),
    )
    .catch(() => {
      console.error("Receipt cleanup failed");
    })
    .finally(() => {
      receiptCleanup = undefined;
    });
}
function runScheduler() {
  if (running || stopping) return;
  running = processRules()
    .then(() => undefined)
    .catch(() => {
      console.error("Recurring scheduler failed");
    })
    .finally(() => {
      running = undefined;
    });
}
async function shutdown() {
  if (stopping) return;
  stopping = true;
  if (scheduler) clearInterval(scheduler);
  if (receiptTimer) clearInterval(receiptTimer);
  try {
    if (server?.listening) {
      const active = server;
      const deadline = setTimeout(() => active.closeAllConnections(), 5000);
      try {
        const closed = new Promise<void>((resolve, reject) =>
          active.close((error) => (error ? reject(error) : resolve())),
        );
        await Promise.all([closed, running, receiptCleanup]);
      } finally {
        clearTimeout(deadline);
      }
    }
  } finally {
    await disconnectDatabase();
  }
}
async function start() {
  if (config.RECEIPT_STORAGE === "supabase") await verifyReceiptStorage();
  if (config.NODE_ENV === "production" && config.RECEIPT_STORAGE === "disk") {
    const directory = config.RECEIPTS_DIR!;
    if (!(await stat(directory)).isDirectory())
      throw new Error("RECEIPTS_DIR must be a directory");
    await access(directory, constants.R_OK | constants.W_OK | constants.X_OK);
  }
  await connectDatabase(config.MONGODB_URI);
  await requireTransactions();
  if (stopping) {
    await disconnectDatabase();
    return;
  }
  server = createApp(auth).listen(config.PORT, () =>
    console.info("API listening on port", config.PORT),
  );
  runScheduler();
  runReceiptCleanup();
  receiptTimer = setInterval(runReceiptCleanup, 60 * 60_000);
  scheduler = setInterval(runScheduler, 60_000);
  server.once("error", () => {
    console.error("HTTP listener failed");
    process.exitCode = 1;
    void shutdown();
  });
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void shutdown());
for (const event of ["uncaughtException", "unhandledRejection"] as const)
  process.once(event, () => {
    console.error(`Fatal ${event}; shutting down`);
    process.exitCode = 1;
    void shutdown().catch(() => {
      process.exitCode = 1;
    });
  });
try {
  await start();
} catch (error) {
  console.error(
    config.NODE_ENV === "production"
      ? "Startup failed; check service configuration and dependencies"
      : error instanceof Error
        ? error.message
        : "Startup failed",
  );
  process.exitCode = 1;
  await disconnectDatabase();
}

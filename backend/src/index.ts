import type { Server } from "node:http";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import {
  connectDatabase,
  disconnectDatabase,
  requireTransactions,
} from "./config/database.js";

import { authConfig } from "./config/auth.js";
import { processRules } from "./services/planning/recurring.js";
const auth = authConfig(process.env);
const config = loadEnv(process.env);
let server: Server | undefined;
let stopping = false;
let scheduler: ReturnType<typeof setInterval> | undefined;
let running: Promise<void> | undefined;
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
  await running;
  try {
    if (server?.listening) {
      const active = server;
      const deadline = setTimeout(() => active.closeAllConnections(), 5000);
      try {
        await new Promise<void>((resolve, reject) =>
          active.close((error) => (error ? reject(error) : resolve())),
        );
      } finally {
        clearTimeout(deadline);
      }
    }
  } finally {
    await disconnectDatabase();
  }
}
async function start() {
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
  scheduler = setInterval(runScheduler, 60_000);
  server.once("error", () => {
    console.error("HTTP listener failed");
    process.exitCode = 1;
    void shutdown();
  });
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void shutdown());
try {
  await start();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Startup failed");
  process.exitCode = 1;
  await disconnectDatabase();
}

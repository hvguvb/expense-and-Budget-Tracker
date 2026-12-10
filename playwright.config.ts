import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 900000,
  use: {
    channel:
      process.env.PW_CHANNEL ||
      (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
    actionTimeout: 12000,
    navigationTimeout: 20000,
  },
});

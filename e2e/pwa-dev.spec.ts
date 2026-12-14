import { test, expect } from "@playwright/test";
import { createServer } from "vite";
import { resolve } from "node:path";

test("local Vite serves the installable app and offline fallback", async ({
  browser,
}) => {
  const vite = await createServer({
    configFile: resolve("client/vite.config.ts"),
    root: resolve("client"),
    server: { host: "127.0.0.1", port: 0, strictPort: false, proxy: {} },
    logLevel: "silent",
  });
  await vite.listen();
  const address = vite.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  const origin = `http://127.0.0.1:${address.port}`;
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/manifest.webmanifest",
    );
    await context.setOffline(true);
    await page.goto(origin + "/dashboard");
    await expect(
      page.getByRole("heading", { name: "لا يوجد اتصال بالإنترنت" }),
    ).toBeVisible();
  } finally {
    await context.close();
    await vite.close();
  }
});

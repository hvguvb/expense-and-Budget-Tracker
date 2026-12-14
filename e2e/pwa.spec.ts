import { test, expect } from "@playwright/test";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve } from "node:path";

test("offline fallback caches only public assets and never queues writes", async ({
  browser,
}) => {
  const app = express();
  let writes = 0;
  app.get("/api/private", (_req, res) =>
    res.json({ secret: "private-financial-data" }),
  );
  app.post("/api/private", (_req, res) => {
    writes++;
    res.sendStatus(204);
  });
  const dist = resolve("client/dist");
  app.use(express.static(dist));
  app.get("/{*page}", (_req, res) => res.sendFile(resolve(dist, "index.html")));
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  const origin = `http://127.0.0.1:${address.port}`;
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    expect(
      await page.evaluate(async () => (await fetch("/api/private")).json()),
    ).toEqual({ secret: "private-financial-data" });
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      return Promise.all(
        keys.map(async (key) => ({
          key,
          urls: (await (await caches.open(key)).keys()).map(
            (request) => new URL(request.url).pathname,
          ),
        })),
      );
    });
    expect(cached).toEqual([
      {
        key: "budget-static-v1",
        urls: [
          "/offline.html",
          "/manifest.webmanifest",
          "/icons/icon-192.png",
          "/icons/icon-512.png",
        ],
      },
    ]);
    await context.setOffline(true);
    expect(
      await page.evaluate(async () => {
        try {
          await fetch("/api/private", { method: "POST" });
          return "sent";
        } catch {
          return "failed";
        }
      }),
    ).toBe("failed");
    expect(
      await page.evaluate(async () => {
        try {
          await fetch("/api/private");
          return "served";
        } catch {
          return "failed";
        }
      }),
    ).toBe("failed");
    await page.goto(origin + "/dashboard");
    await expect(
      page.getByRole("heading", { name: "لا يوجد اتصال بالإنترنت" }),
    ).toBeVisible();
    await expect(
      page.getByText("لا تُحفظ التغييرات", { exact: false }),
    ).toBeVisible();
    await context.setOffline(false);
    await page.reload();
    expect(writes).toBe(0);
  } finally {
    await context.close();
    await new Promise<void>((resolveClose, reject) =>
      server.close((error) => (error ? reject(error) : resolveClose())),
    );
  }
});

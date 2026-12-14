import { test, expect } from "@playwright/test";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { authConfig } from "../backend/src/config/auth.js";
import { nonce } from "../backend/src/utils/authCrypto.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "../backend/src/config/database.js";
import { createApp } from "../backend/src/app.js";

// The server and database are isolated from the developer's running application.
test("theme persists and all major routes render in both modes and viewport sizes", async ({
  page,
}) => {
  const db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const shell = express(),
    server = createServer(shell),
    links = new Map<string, string>();
  const dist = mkdtempSync(join(tmpdir(), "tracker-theme-dist-"));
  cpSync(resolve("client/dist"), dist, { recursive: true });
  try {
    await connectDatabase(db.getUri("tracker_theme_browser"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing port");
    const origin = `http://127.0.0.1:${address.port}`;
    shell.use(
      createApp(
        authConfig({
          NODE_ENV: "development",
          CLIENT_URL: origin,
          AUTH_SECRET: nonce(),
        }),
        {
          async send(_to, purpose, link) {
            links.set(purpose, link);
          },
        },
      ),
    );
    shell.use(express.static(dist));
    shell.get("/{*page}", (_req, res) =>
      res.sendFile(resolve(dist, "index.html")),
    );

    const screenshotDir = join(tmpdir(), "tracker-theme-audit");
    mkdirSync(screenshotDir, { recursive: true });
    await page.emulateMedia({ colorScheme: "light" });
    for (const theme of ["light", "dark"]) {
      for (const viewport of [
        { name: "desktop", width: 1360, height: 940 },
        { name: "mobile", width: 360, height: 800 },
      ]) {
        await page.setViewportSize(viewport);
        for (const route of ["login", "register", "forgot-password"]) {
          await page.goto(`${origin}/${route}`);
          await page.evaluate(
            (value) => localStorage.setItem("tracker-theme", value),
            theme,
          );
          await page.reload();
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await page.screenshot({
            path: join(
              screenshotDir,
              `theme-${theme}-${viewport.name}-${route}.png`,
            ),
            fullPage: true,
            animations: "disabled",
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
            `${theme} ${viewport.name} ${route} overflows`,
          ).toBeLessThanOrEqual(viewport.width);
        }
      }
    }
    await page.goto(origin + "/register");
    await page.getByLabel("الاسم", { exact: true }).fill("نور");
    await page.getByLabel("البريد الإلكتروني").fill("theme@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("theme-test-password");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("theme@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("theme-test-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    await expect(page.getByText(/دفترك جاهز/)).toBeVisible();
    await page.getByRole("button", { name: "تجربة بيانات تجريبية" }).click();
    await expect(page.locator(".balance-panel")).toBeVisible();

    const routes = [
      "dashboard",
      "budgets",
      "goals",
      "debts",
      "charts",
      "transactions",
      "recurring",
      "income",
      "accounts",
      "transfers",
      "categories",
      "settings",
      "notifications",
      "sessions",
    ];
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate(
        (value) => localStorage.setItem("tracker-theme", value),
        theme,
      );
      for (const viewport of [
        { name: "desktop", width: 1360, height: 940 },
        { name: "mobile", width: 360, height: 800 },
      ]) {
        await page.setViewportSize(viewport);
        for (const route of routes) {
          await page.goto(`${origin}/${route}`);
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await expect(page.locator("main")).toBeVisible();
          if (route !== "sessions")
            await expect(page.locator(".ledger-content")).not.toContainText(
              /جارٍ/,
            );
          await page.screenshot({
            path: join(
              screenshotDir,
              `theme-${theme}-${viewport.name}-${route}.png`,
            ),
            fullPage: true,
            animations: "disabled",
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
            `${theme} ${viewport.name} ${route} overflows`,
          ).toBeLessThanOrEqual(viewport.width);
        }
      }
    }
    await page.goto(origin + "/dashboard");
    await page.getByRole("button", { name: "تفعيل المظهر الفاتح" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.goto(origin + "/settings");
    await page.getByRole("combobox", { name: "المظهر" }).selectOption("system");
    await page.getByRole("button", { name: /حفظ/ }).click();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("tracker-theme")))
      .toBe(null);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "تفعيل المظهر الداكن" }).click();
    await page.goto(origin + "/sessions");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "إنهاء جميع الجلسات" }).click();
    await expect(page).toHaveURL(origin + "/login");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByLabel("البريد الإلكتروني").fill("theme@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("theme-test-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "لوحة التحكم" }),
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    await disconnectDatabase();
    await db.stop();
    rmSync(dist, { recursive: true, force: true });
  }
});

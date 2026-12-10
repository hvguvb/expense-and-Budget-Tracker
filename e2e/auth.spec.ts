import { verifyFinance } from "./finance";
import { verifyPlanning } from "./planning";
import { test, expect } from "@playwright/test";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { authConfig } from "../backend/src/config/auth.js";
import { nonce } from "../backend/src/utils/authCrypto.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "../backend/src/config/database.js";
import { createApp } from "../backend/src/app.js";

test("Arabic registration, verification, session renewal and password reset", async ({
  page,
  context,
}) => {
  const db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const shell = express(),
    server = createServer(shell);
  const links = new Map<string, string>();
  try {
    await connectDatabase(db.getUri("tracker_browser_test"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test port");
    const origin = "http://127.0.0.1:" + address.port;
    const cfg = authConfig({
      NODE_ENV: "development",
      CLIENT_URL: origin,
      AUTH_SECRET: nonce(),
    });
    shell.use(
      createApp(cfg, {
        async send(_to, purpose, link) {
          links.set(purpose, link);
        },
      }),
    );
    const dist = resolve("client/dist");
    shell.use(express.static(dist));
    shell.get("/{*page}", (_req, res) =>
      res.sendFile(resolve(dist, "index.html")),
    );
    const email = "browser@example.test",
      password = "initial-browser-password";
    await page.goto(origin + "/register");
    await page.getByLabel("الاسم", { exact: true }).fill("سارة");
    await page.getByLabel("البريد الإلكتروني").fill(email);
    await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await expect(page.getByRole("status")).toContainText("تم تأكيد");
    await page.getByRole("link", { name: "تسجيل الدخول" }).click();
    async function login(value: string, first = false) {
      await page.getByLabel("البريد الإلكتروني").fill(email);
      await page.getByLabel("كلمة المرور", { exact: true }).fill(value);
      await page.getByRole("button", { name: "دخول", exact: true }).click();
      if (first) {
        await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
        await expect(page.getByText(/دفترك جاهز/)).toBeVisible();
        await page
          .getByRole("button", { name: "تجربة بيانات تجريبية" })
          .click();
        await expect(page.locator(".balance-panel")).toContainText("435,000");
        page.once("dialog", (dialog) => dialog.accept());
        await page
          .getByRole("button", { name: "حذف البيانات التجريبية" })
          .click();
        await expect(page.getByText(/دفترك جاهز/)).toBeVisible();
      }
      await expect(
        page.getByRole("heading", { name: "لوحة التحكم" }),
      ).toBeVisible();
      await page.getByRole("link", { name: "جلساتي" }).click();
      await expect(page.getByText("جلستك الحالية")).toBeVisible();
    }
    await login(password, true);
    const access = (await context.cookies()).find(
      (c) => c.name === "__Host-tracker-access",
    );
    expect(access?.httpOnly).toBe(true);
    expect(access?.secure).toBe(true);
    await context.clearCookies({ name: "__Host-tracker-access" });
    await page.reload();
    await expect(page.getByText("جلستك الحالية")).toBeVisible();
    await page.goto(origin + "/forgot-password");
    await page.getByLabel("البريد الإلكتروني").fill(email);
    await page.getByRole("button").click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("reset_password")!);
    await page.getByLabel("كلمة المرور الجديدة").fill(password + "2");
    await page.getByRole("button", { name: "حفظ كلمة المرور" }).click();
    await expect(page.getByRole("status")).toContainText("تم تغيير");
    await page.goto(origin + "/sessions");
    await expect(page).toHaveURL(origin + "/login");
    await login(password + "2");
    await test.step("Accounts, categories, income, expense, transfer and filtered history", () =>
      verifyFinance(page, origin));
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "إنهاء جميع الجلسات" }).click();
    await expect(page).toHaveURL(origin + "/login");
    await test.step("Onboarding, income, budget warnings and period switching", () =>
      verifyPlanning(page, origin, links));
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    await disconnectDatabase();
    await db.stop();
  }
});

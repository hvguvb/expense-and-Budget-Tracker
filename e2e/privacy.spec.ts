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

test("privacy export, recoverable deletion and restoration on mobile", async ({
  page,
}) => {
  const db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const shell = express(),
    server = createServer(shell),
    links = new Map<string, string>();
  try {
    await connectDatabase(db.getUri("privacy_browser"));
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
    const dist = resolve("client/dist");
    shell.use(express.static(dist));
    shell.get("/{*page}", (_req, res) =>
      res.sendFile(resolve(dist, "index.html")),
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(origin + "/register");
    await page.getByLabel("الاسم", { exact: true }).fill("نور");
    await page.getByLabel("البريد الإلكتروني").fill("privacy@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("privacy-password-123");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toBeVisible();
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("privacy@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("privacy-password-123");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    await page.goto(origin + "/settings");
    await expect(
      page.getByRole("heading", { name: "الخصوصية وبيانات الحساب" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "تنزيل بياناتي" }).click();
    expect((await downloadPromise).suggestedFilename()).toBe(
      "budget-tracker-data.json",
    );
    await page.getByLabel("كلمة المرور الحالية").fill("privacy-password-123");
    await page.getByRole("button", { name: "مراجعة طلب الحذف" }).click();
    await expect(
      page.getByRole("button", { name: "تأكيد حذف الحساب" }),
    ).toBeDisabled();
    await page.getByLabel("اكتب «حذف حسابي» للتأكيد").fill("حذف حسابي");
    await page.getByRole("button", { name: "تأكيد حذف الحساب" }).click();
    await expect(page).toHaveURL(/account-deleted\?recovery=1/);
    await page.getByRole("link", { name: "استعادة الحساب" }).click();
    await page.getByLabel("البريد الإلكتروني").fill("privacy@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("privacy-password-123");
    await page.getByRole("button", { name: "استعادة الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("تمت استعادة الحساب");
  } finally {
    server.close();
    await disconnectDatabase();
    await db.stop();
  }
});

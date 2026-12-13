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
import { User } from "../backend/src/models/user.js";
import { Expense } from "../backend/src/models/finance.js";

test("recurring schedules, dashboard upcoming and idempotent posting", async ({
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
    await connectDatabase(db.getUri("tracker_recurring_browser"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Missing port");
    const origin = "http://127.0.0.1:" + addr.port;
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
    await page.goto(origin + "/register");
    await page.getByLabel("الاسم", { exact: true }).fill("نور");
    await page.getByLabel("البريد الإلكتروني").fill("recurring@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("recurring-test-password");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("recurring@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("recurring-test-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    const today = await page.evaluate(() => {
      const d = new Date();
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
    });
    const tomorrow = new Date(Date.parse(today + "T00:00:00Z") + 86400000)
      .toISOString()
      .slice(0, 10);
    await page.goto(origin + "/recurring");
    await page.getByRole("button", { name: "إضافة معاملة متكررة" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("المبلغ").fill("125");
    await dialog.getByLabel("التكرار").selectOption("monthly");
    await dialog.getByLabel("تاريخ البداية").fill(tomorrow);
    await dialog.getByLabel("ملاحظة (اختياري)").fill("اشتراك قادم");
    await dialog.getByRole("button", { name: "حفظ الجدول" }).click();
    await expect(dialog).toHaveCount(0);
    let card = page.locator("article").filter({ hasText: "اشتراك قادم" });
    await expect(card).toContainText(tomorrow);
    await page.getByRole("button", { name: "إضافة معاملة متكررة" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("النوع").selectOption("income");
    await dialog.getByLabel("المبلغ").fill("250");
    await dialog.getByLabel("التكرار").selectOption("weekly");
    await dialog.getByLabel("تاريخ البداية").fill(tomorrow);
    await dialog.getByLabel("ملاحظة (اختياري)").fill("دخل أسبوعي");
    await dialog.getByRole("button", { name: "حفظ الجدول" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator("article").filter({ hasText: "دخل أسبوعي" }),
    ).toContainText("أسبوعياً");
    await page.setViewportSize({ width: 1360, height: 940 });
    await page.screenshot({
      path: "test-results/recurring-desktop.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 360, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(360);
    await page.screenshot({
      path: "test-results/recurring-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
    page.once("dialog", (dialogue) => dialogue.accept());
    await card.getByRole("button", { name: "إيقاف مؤقت" }).click();
    await expect(card).toContainText("متوقفة مؤقتاً");
    page.once("dialog", (dialogue) => dialogue.accept());
    await card.getByRole("button", { name: "استئناف" }).click();
    await expect(card).toContainText("نشطة");
    await card.getByRole("button", { name: "تعديل" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("المبلغ").fill("150");
    await dialog.getByRole("button", { name: "حفظ الجدول" }).click();
    await expect(card).toContainText("150");
    await page.goto(origin + "/dashboard");
    await expect(
      page.getByRole("region", { name: "المعاملات القادمة" }),
    ).toContainText("اشتراك قادم");
    await page.goto(origin + "/recurring");
    await page.getByRole("button", { name: "إضافة معاملة متكررة" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("المبلغ").fill("20");
    await dialog.getByLabel("التكرار").selectOption("daily");
    await dialog.getByLabel("تاريخ البداية").fill(today);
    await dialog.getByLabel("تاريخ النهاية (اختياري)").fill(today);
    await dialog.getByLabel("ملاحظة (اختياري)").fill("مستحق للتجربة");
    await dialog.getByRole("button", { name: "حفظ الجدول" }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "تسجيل المستحقات الآن" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "تم تسجيل المعاملات المستحقة" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "تسجيل المستحقات الآن" }).click();
    const user = await User.findOne({
      email: "recurring@example.test",
    }).orFail();
    await expect
      .poll(() =>
        Expense.countDocuments({ userId: user._id, note: "مستحق للتجربة" }),
      )
      .toBe(1);
    card = page.locator("article").filter({ hasText: "اشتراك قادم" });
    page.once("dialog", (dialogue) => dialogue.accept());
    await card.getByRole("button", { name: "إلغاء الجدول" }).click();
    await expect(card).toContainText("ملغاة");
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    await disconnectDatabase();
    await db.stop();
  }
});

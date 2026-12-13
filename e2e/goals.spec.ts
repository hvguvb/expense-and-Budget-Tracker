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
import { Transfer, Expense } from "../backend/src/models/finance.js";

test("goals transfer contributions and debts record payments independently", async ({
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
    await connectDatabase(db.getUri("tracker_goals_browser"));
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
    await page.getByLabel("البريد الإلكتروني").fill("goals@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("goal-test-password");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("goals@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("goal-test-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    await page.goto(origin + "/accounts");
    await page.getByRole("button", { name: "+ إضافة حساب" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("اسم الحساب").fill("حصالة");
    await dialog.getByLabel("نوع الحساب").selectOption("savings");
    await dialog.getByRole("button", { name: "حفظ الحساب" }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "+ إضافة حساب" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("اسم الحساب").fill("نقدي للتجربة");
    await dialog.getByLabel("الرصيد الافتتاحي").fill("500");
    await dialog.getByRole("button", { name: "حفظ الحساب" }).click();
    await expect(dialog).toHaveCount(0);
    await page.goto(origin + "/goals");
    await page.getByRole("button", { name: "إضافة هدف" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("اسم الهدف").fill("رحلة");
    await dialog.getByLabel("المبلغ المستهدف").fill("300");
    await dialog.getByLabel("حساب الادخار").selectOption({ label: "حصالة" });
    await dialog.getByRole("button", { name: "حفظ الهدف" }).click();
    await expect(dialog).toHaveCount(0);
    let card = page.locator("article").filter({ hasText: "رحلة" });
    await expect(card).toContainText("300");
    await card.getByRole("button", { name: "إيداع أو سحب" }).click();
    dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("من حساب")
      .selectOption({ label: "نقدي للتجربة · SYP" });
    await dialog.getByLabel("المبلغ").fill("100");
    await dialog.getByRole("button", { name: "تسجيل التحويل" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(card).toContainText("100");
    await card.getByRole("button", { name: "السجل" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("إيداع");
    await dialog.getByRole("button", { name: "إغلاق" }).click();
    await page.setViewportSize({ width: 1360, height: 940 });
    await page.screenshot({
      path: "test-results/goals-desktop.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 360, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(360);
    await page.screenshot({
      path: "test-results/goals-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
    await card.getByRole("button", { name: "إيداع أو سحب" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("نوع التحويل").selectOption("withdraw");
    await dialog
      .getByLabel("إلى حساب")
      .selectOption({ label: "نقدي للتجربة · SYP" });
    await dialog.getByLabel("المبلغ").fill("20");
    await dialog.getByRole("button", { name: "تسجيل التحويل" }).click();
    await expect(card).toContainText("80");
    const user = await User.findOne({ email: "goals@example.test" }).orFail();
    expect(await Transfer.countDocuments({ userId: user._id })).toBe(2);
    expect(await Expense.countDocuments({ userId: user._id })).toBe(0);
    await page.goto(origin + "/debts");
    await page.getByRole("button", { name: "إضافة دين" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("الشخص أو الجهة").fill("أحمد");
    await dialog.getByLabel("المبلغ الأصلي").fill("200");
    await dialog.getByRole("button", { name: "حفظ الدين" }).click();
    await expect(dialog).toHaveCount(0);
    card = page.locator("article").filter({ hasText: "أحمد" });
    await card.getByRole("button", { name: "تسجيل دفعة" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("لا تنشئ معاملة مالية");
    await dialog.getByLabel("مبلغ الدفعة").fill("50");
    await dialog.getByRole("button", { name: "تسجيل الدفعة" }).click();
    await expect(card).toContainText("150");
    await card.getByRole("button", { name: "سجل الدفعات" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("50");
    await dialog.getByRole("button", { name: "إغلاق" }).click();
    expect(await Transfer.countDocuments({ userId: user._id })).toBe(2);
    expect(await Expense.countDocuments({ userId: user._id })).toBe(0);
    await page.setViewportSize({ width: 1360, height: 940 });
    await page.screenshot({
      path: "test-results/debts-desktop.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 360, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(360);
    await page.screenshot({
      path: "test-results/debts-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    await disconnectDatabase();
    await db.stop();
  }
});

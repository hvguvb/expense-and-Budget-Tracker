import { test, expect } from "@playwright/test";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve, join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { authConfig } from "../backend/src/config/auth.js";
import { nonce } from "../backend/src/utils/authCrypto.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "../backend/src/config/database.js";
import { createApp } from "../backend/src/app.js";
import { User } from "../backend/src/models/user.js";
import { Notification } from "../backend/src/models/notification.js";

test("settings and notifications work on desktop and mobile", async ({
  page,
}, testInfo) => {
  const db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const receiptDir = await mkdtemp(
    join(tmpdir(), "tracker-settings-receipts-"),
  );
  const oldDir = process.env.RECEIPTS_DIR;
  const oldStorage = process.env.RECEIPT_STORAGE;
  process.env.RECEIPT_STORAGE = "disk";
  process.env.RECEIPTS_DIR = receiptDir;
  const shell = express(),
    server = createServer(shell),
    links = new Map<string, string>();
  try {
    await connectDatabase(db.getUri("tracker_settings_browser"));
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
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin + "/register");
    await page.getByLabel("الاسم", { exact: true }).fill("نور");
    await page.getByLabel("البريد الإلكتروني").fill("settings@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("settings-only-password");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("settings@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("settings-only-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    await expect(
      page.getByRole("heading", { name: "لوحة التحكم" }),
    ).toBeVisible();
    const user = await User.findOne({
      email: "settings@example.test",
    }).orFail();
    await Notification.create({
      userId: user._id,
      eventKey: "test:one",
      type: "budget",
      title: "تنبيه اختبار",
      message: "رسالة اختبار",
      read: false,
    });
    await page.evaluate(
      (id) =>
        localStorage.setItem(
          "tracker-period-" + id,
          "month=2026-01&currency=EUR",
        ),
      String(user._id),
    );
    await page.goto(origin + "/settings");
    await page.getByLabel("الاسم", { exact: true }).fill("نور اختبار");
    await page.getByLabel("العملة المفضلة").selectOption("USD");
    await page.getByLabel("أول يوم في الأسبوع").selectOption("1");
    await page.getByRole("combobox", { name: "المظهر" }).selectOption("dark");
    await page.getByLabel("المنطقة الزمنية").fill("Asia/Damascus");
    await page.getByRole("button", { name: "حفظ الإعدادات" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "تم حفظ الإعدادات" }),
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(
      await page
        .locator("html")
        .evaluate((e) =>
          getComputedStyle(e).getPropertyValue("--paper").trim(),
        ),
    ).toBe("#151821");
    await page.screenshot({
      path: testInfo.outputPath("settings-desktop-dark.png"),
      fullPage: true,
    });
    await page.reload();
    await expect(page.getByLabel("الاسم", { exact: true })).toHaveValue(
      "نور اختبار",
    );
    await expect(page.getByLabel("العملة المفضلة")).toHaveValue("USD");
    await expect(page.getByLabel("أول يوم في الأسبوع")).toHaveValue("1");
    await expect(page.getByRole("combobox", { name: "المظهر" })).toHaveValue(
      "dark",
    );
    await page.goto(origin + "/dashboard");
    await expect(page.getByLabel("عملة العرض")).toHaveValue("USD");
    await page.screenshot({
      path: testInfo.outputPath("dashboard-desktop-dark.png"),
      fullPage: true,
    });
    await page.goto(origin + "/notifications");
    await expect(page.getByText("تنبيه اختبار")).toBeVisible();
    await page.getByRole("button", { name: "تحديد كمقروء" }).click();
    await expect(
      page.getByRole("button", { name: "تحديد كغير مقروء" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "تحديد كغير مقروء" }).click();
    await expect(
      page.getByRole("button", { name: "تحديد كمقروء" }),
    ).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(origin + "/settings");
    await page.getByRole("combobox", { name: "المظهر" }).selectOption("light");
    await page.getByRole("button", { name: "حفظ الإعدادات" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.goto(origin + "/settings");
    await expect(
      page.getByRole("heading", { name: "الإعدادات" }),
    ).toBeVisible();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe(
      "BODY",
    );
    await page.screenshot({
      path: testInfo.outputPath("settings-mobile-light.png"),
      fullPage: true,
    });
    await page.goto(origin + "/sessions");
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("button", { name: "إنهاء الجلسة", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto(origin + "/register");
    await page.getByLabel("الاسم", { exact: true }).fill("حساب ثانٍ");
    await page.getByLabel("البريد الإلكتروني").fill("second@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("settings-only-password");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("second@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("settings-only-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    await page.goto(origin + "/settings");
    await expect(page.getByLabel("البريد الإلكتروني")).toHaveValue(
      "second@example.test",
    );
    await expect(page.getByLabel("الاسم", { exact: true })).toHaveValue(
      "حساب ثانٍ",
    );
    await page.goto(origin + "/notifications");
    await expect(page.getByText("تنبيه اختبار")).toHaveCount(0);
  } finally {
    server.close();
    await disconnectDatabase();
    await db.stop();
    if (oldDir === undefined) delete process.env.RECEIPTS_DIR;
    else process.env.RECEIPTS_DIR = oldDir;
    if (oldStorage === undefined) delete process.env.RECEIPT_STORAGE;
    else process.env.RECEIPT_STORAGE = oldStorage;
    await rm(receiptDir, { recursive: true, force: true });
  }
});

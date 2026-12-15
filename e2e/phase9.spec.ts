import { test, expect } from "@playwright/test";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve, join } from "node:path";
import { access, mkdtemp, readdir, rm } from "node:fs/promises";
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
import { Category } from "../backend/src/models/category.js";

test("Phase 9 import, receipt and exports on desktop and mobile", async ({
  page,
}) => {
  const db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const receiptDir = await mkdtemp(join(tmpdir(), "tracker-e2e-receipts-"));
  const previousReceiptDir = process.env.RECEIPTS_DIR;
  const previousStorage = process.env.RECEIPT_STORAGE;
  process.env.RECEIPT_STORAGE = "disk";
  process.env.RECEIPTS_DIR = receiptDir;
  const shell = express(),
    server = createServer(shell),
    links = new Map<string, string>();
  try {
    await connectDatabase(db.getUri("tracker_report_browser"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test port");
    const origin = "http://127.0.0.1:" + address.port;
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
    await page.getByLabel("البريد الإلكتروني").fill("reports@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("report-only-password");
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByRole("status")).toContainText("بريدك");
    await page.goto(links.get("verify_email")!);
    await page.getByRole("button", { name: "تأكيد البريد" }).click();
    await page.goto(origin + "/login");
    await page.getByLabel("البريد الإلكتروني").fill("reports@example.test");
    await page
      .getByLabel("كلمة المرور", { exact: true })
      .fill("report-only-password");
    await page.getByRole("button", { name: "دخول", exact: true }).click();
    await page.getByRole("button", { name: "تخطّي الإعداد" }).click();
    await expect(
      page.getByRole("heading", { name: "لوحة التحكم" }),
    ).toBeVisible();
    const user = await User.findOne({ email: "reports@example.test" }).orFail();
    const category = await Category.findOne({
      userId: user._id,
      type: "expense",
    }).orFail();
    await page.goto(origin + "/transactions");
    await page.getByRole("button", { name: "استيراد CSV" }).click();
    const dialog = page.getByRole("dialog");
    const csv = `type,amount,currency,date,categoryId,note\nexpense,12.50,USD,2026-01-01,${category._id},phase9 browser\nexpense,bad,USD,2026-01-02,${category._id},invalid\n`;
    await dialog.getByLabel("ملف CSV").setInputFiles({
      name: "test.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await dialog.getByRole("button", { name: "معاينة الاستيراد" }).click();
    await expect(dialog.getByRole("status")).toContainText("صالح: 1");
    await expect(dialog.getByRole("status")).toContainText("أخطاء: 1");
    await dialog
      .getByRole("button", { name: "استيراد الصفوف الصالحة" })
      .click();
    await expect(dialog.getByRole("status")).toContainText("تم استيراد 1");
    await dialog.getByRole("button", { name: "إغلاق" }).click();
    await expect(page.getByText("phase9 browser")).toBeVisible();
    await page
      .getByRole("row")
      .filter({ hasText: "phase9 browser" })
      .getByRole("button", { name: "عرض" })
      .click();
    const detail = page.getByRole("dialog");
    await detail.getByLabel("إرفاق إيصال").setInputFiles({
      name: "receipt.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await detail.getByRole("button", { name: "رفع الإيصال" }).click();
    await expect(detail.getByText("receipt.png")).toBeVisible();
    expect((await readdir(receiptDir)).length).toBeGreaterThan(0);
    const download = page.waitForEvent("download");
    await detail.getByRole("button", { name: "تنزيل الإيصال" }).click();
    expect((await download).suggestedFilename()).toBe("receipt.png");
    await detail.getByLabel("استبدال الإيصال").setInputFiles({
      name: "replacement.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await detail.getByRole("button", { name: "رفع الإيصال" }).click();
    await expect(detail.getByText("replacement.png")).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await detail.getByRole("button", { name: "حذف الإيصال" }).click();
    await expect(detail.getByText("لا يوجد إيصال مرفق.")).toBeVisible();
    await detail.getByRole("button", { name: "إغلاق" }).click();
    const csvDownload = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "تصدير المعاملات المصفّاة CSV" })
      .click();
    expect((await csvDownload).suggestedFilename()).toBe("transactions.csv");
    const personalDownload = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "تصدير بياناتي الشخصية JSON" })
      .click();
    expect((await personalDownload).suggestedFilename()).toBe(
      "personal-data.json",
    );
    await page.goto(origin + "/reports");
    const pdfDownload = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "تنزيل التقرير الشهري PDF" })
      .click();
    expect((await pdfDownload).suggestedFilename()).toBe("monthly-report.pdf");
    await page.goto(origin + "/transactions");
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByRole("button", { name: "استيراد CSV" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    try {
      await disconnectDatabase();
      await db.stop();
    } finally {
      if (previousReceiptDir === undefined) delete process.env.RECEIPTS_DIR;
      else process.env.RECEIPTS_DIR = previousReceiptDir;
      if (previousStorage === undefined) delete process.env.RECEIPT_STORAGE;
      else process.env.RECEIPT_STORAGE = previousStorage;
      await rm(receiptDir, { recursive: true, force: true });
      expect(process.env.RECEIPTS_DIR).toBe(previousReceiptDir);
      await expect(access(receiptDir)).rejects.toThrow();
    }
  }
});

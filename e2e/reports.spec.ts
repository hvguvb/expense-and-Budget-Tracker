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
import { Category } from "../backend/src/models/category.js";
import { Expense, Income } from "../backend/src/models/finance.js";
import { Budget, BudgetPlan } from "../backend/src/models/budget.js";

test("reports filter transaction drilldown by category, dates and currency", async ({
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
    const secondCategory = await Category.findOne({
      userId: user._id,
      type: "expense",
      _id: { $ne: category._id },
    }).orFail();
    await Expense.create({
      userId: user._id,
      categoryId: category._id,
      amount: 1234n,
      currency: "USD",
      date: "2024-02-10",
      note: "report selected",
    });
    await Expense.create({
      userId: user._id,
      categoryId: secondCategory._id,
      amount: 500n,
      currency: "USD",
      date: "2024-02-18",
      note: "another category",
    });
    await Expense.create({
      userId: user._id,
      categoryId: category._id,
      amount: 9999n,
      currency: "USD",
      date: "2024-03-10",
      note: "outside date",
    });
    await Income.create({
      userId: user._id,
      amount: 10000n,
      currency: "USD",
      date: "2024-02-01",
      source: "salary",
    });
    await BudgetPlan.create({
      userId: user._id,
      currency: "USD",
      month: "2024-02",
      mode: "fixed",
      revision: "fixture",
    });
    await Budget.create({
      userId: user._id,
      currency: "USD",
      month: "2024-02",
      categoryId: category._id,
      amount: 5000n,
      percent: 0,
    });
    await page.goto(origin + "/charts");
    await page.getByLabel("من", { exact: true }).fill("2024-02-01");
    await page.getByLabel("إلى", { exact: true }).fill("2024-02-29");
    await page.getByRole("combobox", { name: "العملة" }).selectOption("USD");
    await expect(page.getByText("12.34").first()).toBeVisible();
    const panel = (name: string) =>
      page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name, exact: true }) });
    const categoryPanel = panel("الإنفاق حسب التصنيف");
    const dailyPanel = panel("الإنفاق اليومي");
    const monthlyPanel = panel("الدخل والمصروفات الشهرية");
    const budgetPanel = panel("الميزانية والمصروف الفعلي");
    for (const chart of [categoryPanel, dailyPanel, monthlyPanel, budgetPanel])
      await expect(chart).toBeVisible();
    for (const chart of [categoryPanel, dailyPanel, monthlyPanel, budgetPanel])
      await chart.getByText("عرض البيانات", { exact: true }).click();
    await expect(categoryPanel).toContainText("12.34");
    await expect(categoryPanel).toContainText("5.00");
    await expect(dailyPanel).toContainText("2024-02-10");
    await expect(dailyPanel).toContainText("12.34");
    await expect(dailyPanel).toContainText("2024-02-18");
    await expect(dailyPanel).toContainText("5.00");
    await expect(monthlyPanel).toContainText("100.00");
    await expect(monthlyPanel).toContainText("17.34");
    await expect(budgetPanel).toContainText("50.00");
    await expect(budgetPanel).toContainText("17.34");
    for (const chart of [categoryPanel, dailyPanel, monthlyPanel, budgetPanel])
      await chart.getByText("عرض البيانات", { exact: true }).click();
    await page.setViewportSize({ width: 1360, height: 940 });
    await page.screenshot({
      path: "test-results/reports-desktop.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 360, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(360);
    await page.screenshot({
      path: "test-results/reports-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
    await categoryPanel
      .getByRole("link", { name: new RegExp(category.nameArabic) })
      .first()
      .click();
    await expect(page).toHaveURL(/\/transactions\?/);
    await expect(page.getByText("report selected")).toBeVisible();
    await expect(page.getByText("outside date")).toHaveCount(0);
    await expect(page.getByText("another category")).toHaveCount(0);
    const url = new URL(page.url());
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      categoryId: String(category._id),
      from: "2024-02-01",
      to: "2024-02-29",
      currency: "USD",
      type: "expense",
    });
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    await disconnectDatabase();
    await db.stop();
  }
});

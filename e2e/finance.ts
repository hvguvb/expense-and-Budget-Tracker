import { expect, type Page } from "@playwright/test";
export async function verifyFinance(page: Page, origin: string) {
  await page.goto(origin + "/accounts");
  async function account(name: string, balance: string) {
    await page.getByRole("button", { name: "+ إضافة حساب" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("اسم الحساب").fill(name);
    await dialog.getByLabel("العملة").selectOption("USD");
    await dialog.getByLabel("الرصيد الافتتاحي").fill(balance);
    await dialog.getByRole("button", { name: "حفظ الحساب" }).click();
    await expect(dialog).toHaveCount(0);
  }
  await account("نقد الاختبار", "100");
  await account("بنك الاختبار", "0");
  await page.getByRole("link", { name: "التصنيفات", exact: true }).click();
  await page.getByRole("button", { name: "+ إضافة تصنيف" }).click();
  await page.getByLabel("الاسم بالعربية").fill("مكتبة الاختبار");
  await page.getByRole("button", { name: "حفظ التصنيف" }).click();
  await expect(
    page.getByText("مكتبة الاختبار", { exact: false }).first(),
  ).toBeVisible();
  await page.getByRole("link", { name: "المعاملات", exact: true }).click();
  async function add(type: string, amount: string) {
    await page
      .getByRole("button", { name: "+ إضافة معاملة", exact: true })
      .click();
    const d = page.getByRole("dialog");
    await d.getByLabel("نوع المعاملة").selectOption(type);
    await d.getByLabel("العملة").selectOption("USD");
    await d.getByLabel("المبلغ", { exact: true }).fill(amount);
    return d;
  }
  const expense = await add("expense", "15.20");
  await expense
    .getByRole("combobox", { name: "التصنيف", exact: true })
    .selectOption({ label: "◆ مكتبة الاختبار" });
  await expense
    .getByRole("combobox", { name: "الحساب", exact: true })
    .selectOption({ label: "نقد الاختبار" });
  await expense.getByLabel("ملاحظة (اختياري)").fill("كتاب اختبار");
  await expense.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(page.getByText("كتاب اختبار")).toBeVisible();
  const income = await add("income", "42.20");
  await income.getByLabel("مصدر الدخل").selectOption("freelance");
  await income
    .getByRole("combobox", { name: "الحساب", exact: true })
    .selectOption({ label: "بنك الاختبار" });
  await income.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(income).toHaveCount(0);
  const transfer = await add("transfer", "10");
  await transfer.getByLabel("من حساب").selectOption({ label: "بنك الاختبار" });
  await transfer.getByLabel("إلى حساب").selectOption({ label: "نقد الاختبار" });
  await transfer.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(transfer).toHaveCount(0);
  await page.getByLabel("البحث", { exact: true }).fill("كتاب اختبار");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "عرض", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("مكتبة الاختبار");
  await page.getByRole("button", { name: "إغلاق" }).click();
  await page.getByRole("link", { name: "الحسابات", exact: true }).click();
  await expect(page.locator(".totals")).toContainText("127.00");
  await expect(
    page.locator("article").filter({ hasText: "نقد الاختبار" }),
  ).toContainText("94.80");
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(
    page.getByRole("heading", { name: "الحسابات", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await page.goto(origin + "/sessions");
  await expect(page.getByText("جلستك الحالية")).toBeVisible();
}

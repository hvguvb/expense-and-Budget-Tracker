import { expect, test, type Page } from "@playwright/test";
import { verifyCurrencyDashboard } from "./currencyDashboard";
import { verifySynchronization } from "./synchronization";
import { verifyDefaultAccounts } from "./defaultAccounts";

export async function verifyPlanning(
  page: Page,
  origin: string,
  links: Map<string, string>,
) {
  const email = "planning@example.test",
    password = "planning-only-password";
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  async function credentials() {
    await page.getByLabel("البريد الإلكتروني").fill(email);
    await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  }
  await page.setViewportSize({ width: 1360, height: 940 });
  await page.goto(origin + "/register");
  await page.getByLabel("الاسم", { exact: true }).fill("نور");
  await credentials();
  await button("إنشاء الحساب").click();
  await expect(page.getByRole("status")).toContainText("بريدك");
  await page.goto(links.get("verify_email")!);
  await button("تأكيد البريد").click();
  await page.goto(origin + "/login");
  await credentials();
  await button("دخول").click();
  await page.getByLabel("العملة المفضلة").selectOption("USD");
  await button("متابعة").click();
  await page.getByLabel(/الدخل الشهري/).fill("1000");
  await button("متابعة").click();
  await expect(page.getByLabel("النسبة ٪ طعام")).toHaveValue("25");
  await page.getByLabel("النسبة ٪ طعام").fill("24");
  await button("متابعة").click();
  await expect(page.getByRole("alert")).toContainText("99");
  await page.getByLabel("النسبة ٪ طعام").fill("25");
  await button("متابعة").click();
  await page.getByLabel("اسم الحساب").fill("المحفظة");
  await button("حفظ وفتح الدفتر").click();
  await expect(page.locator(".balance-panel")).toContainText("1,000.00");
  await expect(page.locator(".budget-summary")).toContainText("1,000.00");
  await button("+ إضافة معاملة").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("المبلغ", { exact: true }).fill("200");
  await dialog
    .locator('select[name="accountId"]')
    .selectOption({ label: "المحفظة · USD" });
  await dialog
    .locator('select[name="categoryId"]')
    .selectOption({ label: "🍽 طعام" });
  await button("حفظ المعاملة").click();
  await expect(page.locator(".balance-panel")).toContainText("800.00");
  await expect(page.locator(".warning-grid")).toContainText("80٪");
  await expect(page.locator(".metrics")).toContainText("80٪");
  await page.screenshot({
    path: test.info().outputPath("dashboard.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(
    page.getByRole("heading", { name: "لوحة التحكم" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await page.screenshot({
    path: test.info().outputPath("mobile.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("link", { name: /إدارة الميزانية/ }).click();
  await button("تعديل الميزانية").click();
  await dialog.getByLabel("النسبة ٪ طعام").fill("10");
  await button("حفظ الميزانية").click();
  await expect(dialog.getByRole("alert")).toContainText("100");
  await expect(dialog.getByLabel("النسبة ٪ طعام")).toHaveValue("10");
  await dialog.getByLabel("طريقة التوزيع").selectOption("fixed");
  await dialog.getByLabel("المبلغ (USD) طعام").fill("150");
  await dialog.getByRole("checkbox").check();
  await button("حفظ الميزانية").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".budget-panel")).toContainText("تجاوزت الميزانية");
  await expect(page.locator(".budget-panel")).toContainText("-50.00");
  await page.reload();
  await expect(page.locator(".budget-summary")).toContainText("-50.00");
  await page.getByLabel("السنة", { exact: true }).selectOption("2024");
  await page.getByLabel("الشهر", { exact: true }).selectOption("02");
  await expect(page.locator(".budget-panel")).toContainText("لم تُحدّد");
  await page.getByRole("link", { name: "العودة إلى لوحة التحكم" }).click();
  await expect(page.locator(".balance-panel")).toContainText("0.00");
  await page.getByLabel("عملة العرض").selectOption("EUR");
  await expect(page.locator(".balance-panel")).toContainText("EUR");
  await page.goto(
    origin +
      "/dashboard?currency=USD&month=" +
      new Date().toISOString().slice(0, 7),
  );
  await expect(page.locator(".balance-panel")).toContainText("800.00");
  await expect(page.locator(".warning-grid")).toContainText("تجاوزت الميزانية");
  for (const currency of ["USD", "EUR", "TRY", "SAR", "AED"]) {
    await page.getByLabel("عملة العرض").selectOption("SYP");
    await expect(page.locator(".balance-panel")).toContainText("SYP");
    await button("+ إضافة معاملة").click();
    await dialog.getByLabel("نوع المعاملة").selectOption("income");
    await dialog
      .getByRole("combobox", { name: "العملة", exact: true })
      .selectOption(currency);
    await dialog.getByLabel("المبلغ", { exact: true }).fill("123.45");
    await button("حفظ المعاملة").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("عملة العرض")).toHaveValue(currency);
    await expect(page.locator(".income-panel")).toContainText(
      currency === "USD" ? "1,123.45" : "123.45",
    );
    await page.reload();
    await expect(page.getByLabel("عملة العرض")).toHaveValue(currency);
    await expect(page.locator(".income-panel")).toContainText(
      currency === "USD" ? "1,123.45" : "123.45",
    );
    await page.getByRole("link", { name: "الدخل", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "الدخل", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "لوحة التحكم", exact: true }).click();
    await expect(page.getByLabel("عملة العرض")).toHaveValue(currency);
    await expect(page.locator(".income-panel")).toContainText(
      currency === "USD" ? "1,123.45" : "123.45",
    );
  }
  for (const source of ["freelance", "salary"]) {
    await button("+ إضافة معاملة").click();
    await dialog.getByLabel("نوع المعاملة").selectOption("income");
    await dialog.getByLabel("مصدر الدخل").selectOption(source);
    await dialog.getByLabel("المبلغ", { exact: true }).fill("2000");
    await button("حفظ المعاملة").click();
    await expect(dialog).toHaveCount(0);
  }
  await expect(page.locator(".income-panel .big-money")).toContainText(
    "4,123.45",
  );
  await page.getByRole("link", { name: "الحسابات", exact: true }).click();
  await page.getByRole("link", { name: "لوحة التحكم", exact: true }).click();
  await expect(page.getByLabel("عملة العرض")).toHaveValue("AED");
  await expect(page.locator(".income-panel .big-money")).toContainText(
    "4,123.45",
  );
  await verifyCurrencyDashboard(page);
  await verifySynchronization(page, origin);
  await verifyDefaultAccounts(page, origin);
}

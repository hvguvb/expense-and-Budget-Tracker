import { expect, type Page } from "@playwright/test";

export async function verifySynchronization(page: Page, origin: string) {
  const cards = page.getByRole("region", { name: "أرصدتك حسب العملة" });
  const history = page.getByRole("region", { name: "إدارة المعاملات" });
  await cards.getByRole("button").filter({ hasText: "USD" }).click();
  await expect(page.locator(".balance-panel")).toContainText("923.45");
  const other = await page.context().newPage();
  try {
    await other.goto(origin + "/income");
    await other.getByRole("button", { name: "+ إضافة دخل" }).click();
    const income = other.getByRole("dialog");
    await income
      .getByRole("combobox", { name: "العملة", exact: true })
      .selectOption("USD");
    await income.getByLabel("المبلغ", { exact: true }).fill("100");
    await income.getByLabel("مصدر الدخل").selectOption("salary");
    await income.getByLabel("ملاحظة (اختياري)").fill("دخل من صفحة أخرى");
    await income.getByRole("button", { name: "حفظ المعاملة" }).click();
    await expect(income).toHaveCount(0);
    await page.bringToFront();
    await expect(page.locator(".balance-panel")).toContainText("1,023.45");
    await expect(history.locator("tbody")).toContainText("دخل من صفحة أخرى");

    await other.bringToFront();
    await other.goto(origin + "/transactions");
    await other
      .getByRole("button", { name: "+ إضافة معاملة", exact: true })
      .click();
    const expense = other.getByRole("dialog");
    await expense
      .getByRole("combobox", { name: "العملة", exact: true })
      .selectOption("USD");
    await expense.getByLabel("المبلغ", { exact: true }).fill("25");
    await expense
      .locator('select[name="categoryId"]')
      .selectOption({ label: "🍽 طعام" });
    await expense.getByLabel("ملاحظة (اختياري)").fill("مصروف من صفحة أخرى");
    await expense.getByRole("button", { name: "حفظ المعاملة" }).click();
    await expect(expense).toHaveCount(0);
    await page.bringToFront();
    await expect(page.locator(".balance-panel")).toContainText("998.45");
    await expect(page.locator(".budget-summary")).toContainText("-75.00");
    await expect(history.locator("tbody")).toContainText("مصروف من صفحة أخرى");

    await other.bringToFront();
    const expenseRow = other
      .locator("tbody tr")
      .filter({ hasText: "مصروف من صفحة أخرى" });
    await expenseRow.getByRole("button", { name: "عرض" }).click();
    await other
      .getByRole("dialog")
      .getByRole("button", { name: "تعديل", exact: true })
      .click();
    await expense.getByLabel("المبلغ", { exact: true }).fill("40");
    await expense.getByRole("button", { name: "حفظ المعاملة" }).click();
    await expect(expense).toHaveCount(0);
    await page.bringToFront();
    await expect(page.locator(".balance-panel")).toContainText("983.45");
    await expect(page.locator(".budget-summary")).toContainText("-90.00");
    await expect(
      history.locator("tbody tr").filter({ hasText: "مصروف من صفحة أخرى" }),
    ).toContainText("40.00");

    await other.bringToFront();
    await expenseRow.getByRole("button", { name: "عرض" }).click();
    other.once("dialog", (confirmation) => confirmation.accept());
    await other
      .getByRole("dialog")
      .getByRole("button", { name: "حذف المعاملة" })
      .click();
    await expect(expense).toHaveCount(0);
    await page.bringToFront();
    await expect(page.locator(".balance-panel")).toContainText("1,023.45");
    await expect(page.locator(".budget-summary")).toContainText("-50.00");
    await expect(history.locator("tbody")).not.toContainText(
      "مصروف من صفحة أخرى",
    );

    await other.bringToFront();
    await other.goto(origin + "/income");
    await other
      .locator("tbody tr")
      .filter({ hasText: "دخل من صفحة أخرى" })
      .getByRole("button", { name: "عرض" })
      .click();
    await other
      .getByRole("dialog")
      .getByRole("button", { name: "تعديل", exact: true })
      .click();
    await income
      .locator('select[name="categoryId"]')
      .selectOption({ label: "✧ هدية" });
    await expect(income.getByLabel("مصدر الدخل")).toHaveValue("gift");
    await income.getByRole("button", { name: "حفظ المعاملة" }).click();
    await expect(income).toHaveCount(0);
    await page.bringToFront();
    const giftRow = history
      .locator("tbody tr")
      .filter({ hasText: "دخل من صفحة أخرى" });
    await expect(giftRow).toContainText("هدية");
    await giftRow.getByRole("button", { name: "عرض" }).click();
    await expect(page.getByRole("dialog")).toContainText("هدية");
    await page.keyboard.press("Escape");

    await page.getByRole("link", { name: "الحسابات", exact: true }).click();
    await expect(page.locator(".totals")).toContainText("1,023.45");
    await page.goBack();
    await expect(page.getByLabel("عملة العرض")).toHaveValue("USD");
    await expect(page.locator(".balance-panel")).toContainText("1,023.45");
    await expect(history.locator("tbody")).not.toContainText(
      "مصروف من صفحة أخرى",
    );
  } finally {
    await other.close();
  }
}

import { expect, type Page } from "@playwright/test";

export async function verifyCurrencyDashboard(page: Page) {
  const cards = page.getByRole("region", { name: "أرصدتك حسب العملة" });
  const history = page.getByRole("region", { name: "إدارة المعاملات" });
  const dialog = page.getByRole("dialog");
  async function add(
    type: string,
    currency: string,
    amount: string,
    source: string,
    note: string,
  ) {
    await page
      .getByRole("button", { name: "+ إضافة معاملة", exact: true })
      .click();
    await dialog.getByLabel("نوع المعاملة").selectOption(type);
    await dialog
      .getByRole("combobox", { name: "العملة", exact: true })
      .selectOption(currency);
    await dialog.getByLabel("المبلغ", { exact: true }).fill(amount);
    if (type === "income")
      await dialog.getByLabel("مصدر الدخل").selectOption(source);
    await dialog.getByLabel("ملاحظة (اختياري)").fill(note);
    await dialog.getByRole("button", { name: "حفظ المعاملة" }).click();
    await expect(dialog).toHaveCount(0);
  }
  await add("income", "SYP", "2000", "salary", "راتب منفصل");
  await add("income", "SYP", "500", "gift", "هدية مستقلة");
  await expect(
    cards.getByRole("button").filter({ hasText: "SYP" }),
  ).toContainText("2,500");
  await expect(
    cards.getByRole("button").filter({ hasText: "USD" }),
  ).toContainText("923.45");
  await expect(history.locator("tbody tr")).toHaveCount(2);
  await history
    .locator("tbody tr")
    .filter({ hasText: "هدية مستقلة" })
    .getByRole("button", { name: "عرض", exact: true })
    .click();
  await dialog.getByRole("button", { name: "تعديل", exact: true }).click();
  await dialog.getByLabel("المبلغ", { exact: true }).fill("600");
  await dialog.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    cards.getByRole("button").filter({ hasText: "SYP" }),
  ).toContainText("2,600");
  await expect(page.locator(".income-panel")).toContainText("2,600");
  await add("expense", "SYP", "200", "", "مصروف سوري");
  await expect(
    cards.getByRole("button").filter({ hasText: "SYP" }),
  ).toContainText("2,400");
  await cards.getByRole("button").filter({ hasText: "USD" }).click();
  await expect(page.getByLabel("عملة العرض")).toHaveValue("USD");
  await expect(page.locator(".balance-panel")).toContainText("923.45");
  await expect(history.locator("tbody")).not.toContainText("هدية مستقلة");
  await add("expense", "USD", "23.45", "", "مصروف دولار");
  await expect(
    cards.getByRole("button").filter({ hasText: "USD" }),
  ).toContainText("900.00");
  await expect(
    cards.getByRole("button").filter({ hasText: "SYP" }),
  ).toContainText("2,400");
  await history
    .locator("tbody tr")
    .filter({ hasText: "مصروف دولار" })
    .getByRole("button", { name: "عرض", exact: true })
    .click();
  page.once("dialog", (dialog) => dialog.accept());
  await dialog
    .getByRole("button", { name: "حذف المعاملة", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    cards.getByRole("button").filter({ hasText: "USD" }),
  ).toContainText("923.45");
  await cards.getByRole("button").filter({ hasText: "SYP" }).click();
  await page.reload();
  await expect(
    cards.getByRole("button").filter({ hasText: "SYP" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(history.locator("tbody tr")).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
}

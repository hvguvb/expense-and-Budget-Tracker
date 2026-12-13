import { expect, type Page } from "@playwright/test";

export async function verifyDefaultAccounts(page: Page, origin: string) {
  await page.goto(origin + "/accounts");
  const main = page
    .locator("article")
    .filter({ hasText: "الحساب الرئيسي" })
    .filter({ hasText: "SYP" });
  await expect(main).toHaveCount(1);
  await expect(main).toContainText("2,400");
  await expect(page.getByText("صافي المعاملات بلا حساب")).toHaveCount(0);

  await page.getByRole("button", { name: "+ إضافة حساب" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("اسم الحساب").fill("السيارة");
  await dialog.getByLabel("العملة").selectOption("SYP");
  await dialog.getByLabel("الرصيد الافتتاحي").fill("0");
  await dialog.getByRole("button", { name: "حفظ الحساب" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "تحويل بين حسابين" }).click();
  await dialog
    .getByRole("combobox", { name: "العملة", exact: true })
    .selectOption("SYP");
  await dialog.getByLabel("المبلغ", { exact: true }).fill("400");
  await dialog
    .getByLabel("من حساب")
    .selectOption({ label: "الحساب الرئيسي · SYP" });
  await dialog.getByLabel("إلى حساب").selectOption({ label: "السيارة · SYP" });
  await dialog.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(dialog).toHaveCount(0);
  const car = page.locator("article").filter({ hasText: "السيارة" });
  await expect(main).toContainText("2,000");
  await expect(car).toContainText("400");
  await expect(page.locator(".totals")).toContainText("2,400");

  await car.getByRole("button", { name: "تعيين كحساب رئيسي" }).click();
  await expect(car).toContainText("الحساب الرئيسي");
  await page.goto(origin + "/dashboard?currency=SYP");
  await expect(page.locator(".balance-panel")).toContainText("2,400");
  await page
    .getByRole("button", { name: "+ إضافة معاملة", exact: true })
    .click();
  const account = dialog.getByRole("combobox", { name: "الحساب", exact: true });
  await expect(account.locator("option:checked")).toContainText("السيارة");
  await expect(account).not.toContainText("بدون ربط بحساب");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

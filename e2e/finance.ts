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
  await account("حساب للحذف", "200");
  const disposable = page.locator("article").filter({ hasText: "حساب للحذف" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await disposable.getByRole("button", { name: "حذف الحساب" }).click();
  await expect(disposable).toHaveCount(1);
  page.once("dialog", (dialog) => dialog.accept());
  await disposable.getByRole("button", { name: "حذف الحساب" }).click();
  await expect(disposable).toHaveCount(0);
  await account("نقد الاختبار", "100");
  await expect(
    page.getByRole("button", { name: "تحويل بين حسابين" }),
  ).toHaveCount(0);
  await page.goto(origin + "/dashboard?currency=USD");
  await page
    .getByRole("button", { name: "+ إضافة معاملة", exact: true })
    .click();
  const singleAccountDialog = page.getByRole("dialog");
  await expect(
    singleAccountDialog
      .getByRole("combobox", { name: "الحساب", exact: true })
      .locator("option:checked"),
  ).toContainText("الحساب الرئيسي (سيُنشأ عند الحفظ)");
  await expect(
    singleAccountDialog.locator('option[value="transfer"]'),
  ).toBeDisabled();
  await expect(
    singleAccountDialog.getByRole("button", { name: "حفظ المعاملة" }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(singleAccountDialog).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "الحسابات", exact: true })
    .click();
  await account("بنك الاختبار", "0");
  await page.getByRole("button", { name: "تحويل بين حسابين" }).click();
  const transferDialog = page.getByRole("dialog");
  await expect(
    transferDialog.getByRole("combobox", { name: "العملة", exact: true }),
  ).toHaveValue("USD");
  await expect(transferDialog.getByLabel("إلى حساب")).toBeDisabled();
  await transferDialog
    .getByLabel("من حساب")
    .selectOption({ label: "نقد الاختبار · USD" });
  await expect(
    transferDialog.getByLabel("إلى حساب").locator("option"),
  ).toHaveCount(2);
  await transferDialog
    .getByLabel("إلى حساب")
    .selectOption({ label: "بنك الاختبار · USD" });
  await page.keyboard.press("Escape");
  await expect(transferDialog).toHaveCount(0);
  await page.getByRole("link", { name: "التصنيفات", exact: true }).click();
  await page.getByRole("button", { name: "+ إضافة تصنيف" }).click();
  await page.getByLabel("الاسم بالعربية").fill("مكتبة الاختبار");
  await page.getByRole("button", { name: "حفظ التصنيف" }).click();
  await expect(
    page.getByText("مكتبة الاختبار", { exact: false }).first(),
  ).toBeVisible();
  await page.getByLabel("نوع التصنيف").selectOption("income");
  await page.getByRole("button", { name: "تقديم عمل حر" }).click();
  await expect(page.locator(".category-list li").first()).toContainText(
    "عمل حر",
  );
  await page.getByRole("link", { name: "المعاملات", exact: true }).click();
  async function add(button: string, amount: string) {
    await page.getByRole("button", { name: button, exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("العملة").selectOption("USD");
    await d.getByLabel("المبلغ", { exact: true }).fill(amount);
    return d;
  }
  const expense = await add("+ إضافة معاملة", "15.20");
  await expense
    .getByRole("combobox", { name: "التصنيف", exact: true })
    .selectOption({ label: "◆ مكتبة الاختبار" });
  await expense
    .getByRole("combobox", { name: "الحساب", exact: true })
    .selectOption({ label: "نقد الاختبار · USD" });
  await expense.getByLabel("ملاحظة (اختياري)").fill("كتاب اختبار");
  await expense.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(page.getByText("كتاب اختبار")).toBeVisible();
  await page.getByRole("link", { name: "الدخل", exact: true }).click();
  const income = await add("+ إضافة دخل", "42.20");
  await expect(
    income.locator('select[name="categoryId"] option:checked'),
  ).toContainText("راتب");
  await income.getByLabel("مصدر الدخل").selectOption("freelance");
  await expect(
    income.locator('select[name="categoryId"] option:checked'),
  ).toContainText("عمل حر");
  await income
    .getByRole("combobox", { name: "الحساب", exact: true })
    .selectOption({ label: "بنك الاختبار · USD" });
  await income.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(income).toHaveCount(0);
  await expect(page.locator("tbody")).toContainText("42.20");
  await page.getByRole("link", { name: "التحويلات", exact: true }).click();
  const transfer = await add("+ إضافة تحويل", "10");
  await transfer
    .getByLabel("من حساب")
    .selectOption({ label: "بنك الاختبار · USD" });
  await transfer
    .getByLabel("إلى حساب")
    .selectOption({ label: "نقد الاختبار · USD" });
  await transfer.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(transfer).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("link", { name: "المعاملات", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByLabel("البحث", { exact: true }).fill("كتاب اختبار");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "عرض", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("مكتبة الاختبار");
  await page.getByRole("button", { name: "نسخ المعاملة" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("checkbox", { name: "تحديد الصفحة" }).check();
  await page.getByRole("button", { name: "تغيير التصنيف" }).click();
  await page.getByLabel("التصنيف الجديد").selectOption({ label: "🍽 طعام" });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "حفظ التصنيف" }).click();
  await expect(
    page.locator("tbody tr").filter({ hasText: "طعام" }),
  ).toHaveCount(2);
  await page.locator("tbody tr").first().getByRole("checkbox").check();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "حذف المحدد" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("link", { name: "الحسابات", exact: true }).click();
  await expect(page.locator(".totals")).toContainText("127.00");
  await expect(
    page.locator("article").filter({ hasText: "نقد الاختبار" }),
  ).toContainText("94.80");
  await expect(
    page.locator("article").filter({ hasText: "بنك الاختبار" }),
  ).toContainText("32.20");
  await page
    .locator("article")
    .filter({ hasText: "نقد الاختبار" })
    .getByRole("link", { name: "المعاملات" })
    .click();
  await page.getByText("التصفية والترتيب").click();
  await page.getByLabel("ترتيب حسب").selectOption("amount");
  await expect(page.getByLabel("العملة")).toHaveValue("USD");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("tbody tr").first()).toContainText("15.20");
  await page.getByLabel("أقل مبلغ").fill("12");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody")).toContainText("15.20");
  await page.getByRole("link", { name: "الحسابات", exact: true }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(
    page.getByRole("heading", { name: "الحسابات", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  const bank = page.locator("article").filter({ hasText: "بنك الاختبار" });
  await bank.getByRole("button", { name: "تعديل الحساب" }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("حساب مؤرشف").check();
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "حفظ الحساب" }).click();
  await expect(editor).toHaveCount(0);
  await expect(bank.getByRole("button", { name: "حذف الحساب" })).toBeVisible();
  await page.reload();
  page.once("dialog", (dialog) => dialog.accept());
  await bank.getByRole("button", { name: "حذف الحساب" }).click();
  await expect(bank).toHaveCount(0);
  await expect(page.locator(".totals")).toContainText("94.80");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "المعاملات", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("tbody")).toContainText("حساب محذوف");
  await page
    .locator("tbody tr")
    .filter({ hasText: "تحويل" })
    .getByRole("button", { name: "عرض", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  const historical = page.getByRole("dialog");
  await expect(
    historical.getByLabel("من حساب").locator("option:checked"),
  ).toContainText("حساب محذوف");
  await historical.getByLabel("ملاحظة (اختياري)").fill("تصحيح ملاحظة التحويل");
  await historical.getByRole("button", { name: "حفظ المعاملة" }).click();
  await expect(historical).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("tbody")).toContainText("تصحيح ملاحظة التحويل");
  await page.goto(origin + "/sessions");
  await expect(page.getByText("جلستك الحالية")).toBeVisible();
}

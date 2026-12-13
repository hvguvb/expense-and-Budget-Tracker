import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { Onboarding } from "../features/planning/Onboarding";
import { AllocationFields } from "../features/planning/AllocationFields";
import { initialDraft, planItems } from "../features/planning/data";
import type { Category } from "../features/finance/data";
import * as service from "../services/auth";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const cat: Category = {
  _id: "c1",
  type: "expense",
  nameArabic: "طعام",
  color: "#314ef2",
  icon: "◆",
  __v: 0,
  isDefault: true,
  isArchived: false,
};
it("edits a threshold independently from a fixed decimal amount", () => {
  const draft = initialDraft([cat]);
  const change = vi.fn();
  render(
    <AllocationFields
      categories={[cat]}
      draft={draft}
      change={change}
      mode="fixed"
      currency="USD"
      thresholds
    />,
  );
  fireEvent.change(screen.getByLabelText("المبلغ (USD) طعام"), {
    target: { value: "123.45" },
  });
  expect(planItems("fixed", change.mock.calls[0]![0])).toEqual([
    { categoryId: "c1", alertPercent: 80, amount: "123.45" },
  ]);
  expect(planItems("percentage", draft)).toEqual([
    { categoryId: "c1", alertPercent: 80, percent: 25 },
  ]);
});
it("skips optional onboarding steps and sends no sample transactions", async () => {
  const api = vi.spyOn(service, "api").mockResolvedValue(null);
  render(
    <Onboarding
      data={{
        categories: [cat],
        accounts: { totals: [], items: [], unassigned: [] },
        currency: "SYP",
      }}
      busy={false}
      run={async (op) => {
        await op();
        return false;
      }}
    />,
  );
  fireEvent.change(screen.getByLabelText("العملة المفضلة"), {
    target: { value: "EUR" },
  });
  fireEvent.click(screen.getByText("متابعة"));
  fireEvent.click(screen.getByText("تخطّي الخطوة"));
  fireEvent.click(screen.getByText("تخطّي الخطوة"));
  fireEvent.click(screen.getByText("استخدام الحساب الرئيسي"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/onboarding",
      "POST",
      { currency: "EUR", timezone: expect.any(String) },
      true,
      true,
      expect.any(String),
    ),
  );
});
it("keeps the entered salary when going back from budget setup", async () => {
  vi.spyOn(service, "api").mockResolvedValue(null);
  render(
    <Onboarding
      data={{
        categories: [cat],
        accounts: { totals: [], items: [], unassigned: [] },
        currency: "USD",
      }}
      busy={false}
      run={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("متابعة"));
  fireEvent.change(screen.getByLabelText(/الدخل الشهري/), {
    target: { value: "835.23" },
  });
  fireEvent.click(screen.getByText("متابعة"));
  await screen.findByText("وزّع ميزانيتك");
  fireEvent.click(screen.getByText("رجوع"));
  expect(
    (screen.getByLabelText(/الدخل الشهري/) as HTMLInputElement).value,
  ).toBe("835.23");
});

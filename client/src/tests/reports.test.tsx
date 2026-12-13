import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ReportsPage } from "../features/reports/ReportsPage";
import * as service from "../services/auth";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("loads reports, applies filters, refreshes on revision and links category transactions", async () => {
  const report = {
    from: "2026-01-01",
    to: "2026-01-31",
    currency: "USD",
    previous: {
      from: "2025-12-01",
      to: "2025-12-31",
      income: "0",
      expenses: "0",
      net: "0",
    },
    changes: { income: null, expenses: null, net: null },
    income: "1234567.89",
    expenses: "5",
    net: "5",
    savingsRate: "50",
    averageDailySpending: "1",
    highestExpense: null,
    categorySpending: [
      { categoryId: "food", name: "طعام", amount: "5", color: "#123456" },
      ...Array.from({ length: 65 }, (_, i) => ({
        categoryId: `cat-${i}`,
        name: `تصنيف ${i}`,
        amount: "1",
        color: "#123456",
      })),
    ],
    accountSpending: [],
    incomeSources: [],
    weeklySpending: [],
    dailySpending: Array.from({ length: 3660 }, (_, i) => ({
      date: `day-${i}`,
      amount: "1",
    })),
    monthly: [{ month: "2026-01", income: "100.00", expenses: "5.00" }],
    cumulativeSpending: [],
    budgetVsActual: [{ month: "2026-01", budget: "20.00", actual: "5.00" }],
  };
  const api = vi.spyOn(service, "api").mockResolvedValue(report);
  const data = {
    currency: "USD",
    categories: [],
    accounts: { items: [], totals: [], unassigned: [] },
  };
  const view = render(<ReportsPage data={data} revision={1} />);
  const links = await screen.findAllByRole("link", { name: "طعام" });
  expect(screen.getByText("1,234,567.89")).toBeTruthy();
  expect(view.container.querySelectorAll(".report-chart")).toHaveLength(4);
  expect(
    view.container.querySelectorAll('svg[aria-label="الإنفاق اليومي"] circle'),
  ).toHaveLength(62);
  const monthly = screen.getByRole("region", {
    name: "الدخل والمصروفات الشهرية",
  });
  const budget = screen.getByRole("region", {
    name: "الميزانية والمصروف الفعلي",
  });
  expect(within(monthly).getByText("الدخل: 100.00")).toBeTruthy();
  expect(within(monthly).getByText("المصروفات: 5.00")).toBeTruthy();
  expect(within(budget).getByText("الميزانية: 20.00")).toBeTruthy();
  expect(within(budget).getByText("الفعلي: 5.00")).toBeTruthy();
  expect(
    within(monthly).getByText("عرض البيانات").closest("details")?.open,
  ).toBe(false);
  fireEvent.click(within(monthly).getByText("عرض البيانات"));
  expect(
    within(monthly).getByText("عرض البيانات").closest("details")?.open,
  ).toBe(true);
  expect(screen.getByText("الصفحة 1 من 60")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "التالي" })[1]!);
  expect(screen.getByText("الصفحة 2 من 60")).toBeTruthy();
  expect(links[0]?.getAttribute("href")).toContain("categoryId=food");
  expect(links[0]?.getAttribute("href")).toContain("currency=USD");
  fireEvent.change(screen.getByLabelText("العملة"), {
    target: { value: "EUR" },
  });
  await waitFor(() =>
    expect(
      api.mock.calls.some((call) => String(call[0]).includes("currency=EUR")),
    ).toBe(true),
  );
  const count = api.mock.calls.length;
  view.rerender(<ReportsPage data={data} revision={2} />);
  await waitFor(() => expect(api.mock.calls.length).toBeGreaterThan(count));
  fireEvent.change(screen.getByLabelText("من"), {
    target: { value: "2030-01-01" },
  });
  expect(screen.getByRole("alert").textContent).toContain("تاريخ");
});

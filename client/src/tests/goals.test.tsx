import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { GoalsPage, DebtsPage } from "../features/goals/GoalsPage";
import type { Data } from "../features/finance/data";
import * as service from "../services/auth";
const data: Data = {
  currency: "USD",
  categories: [],
  accounts: {
    totals: [],
    unassigned: [],
    items: [
      {
        id: "save",
        name: "حساب الادخار",
        type: "savings",
        currency: "USD",
        color: "#123456",
        openingBalance: "0",
        balance: "0",
        isArchived: false,
        version: 0,
      },
      {
        id: "cash",
        name: "نقدي",
        type: "cash",
        currency: "USD",
        color: "#123456",
        openingBalance: "0",
        balance: "0",
        isArchived: false,
        version: 0,
      },
    ],
  },
};
const goal = {
  id: "g1",
  name: "رحلة",
  targetAmount: "100.00",
  currentAmount: "20.00",
  remaining: "80.00",
  progress: "20",
  requiredMonthly: null,
  currency: "USD",
  targetDate: null,
  color: "#123456",
  icon: "★",
  accountId: "save",
  status: "active",
  version: 2,
};
const debt = {
  id: "d1",
  type: "I_owe",
  personOrCompany: "أحمد",
  originalAmount: "100.00",
  paidAmount: "10.00",
  remainingAmount: "90.00",
  currency: "USD",
  dueDate: null,
  note: "",
  status: "active",
  version: 1,
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const run = async (op: () => Promise<unknown>) => {
  await op();
  return true;
};
function dialogs() {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
}
it("creates a goal and deposits via a distinct account using an idempotency key", async () => {
  dialogs();
  const api = vi
    .spyOn(service, "api")
    .mockImplementation(async (path) =>
      path.startsWith("/goals?") ? { items: [goal] } : {},
    );
  render(<GoalsPage data={data} busy={false} run={run} revision={1} />);
  await screen.findByText("رحلة");
  fireEvent.click(screen.getByRole("button", { name: "إيداع أو سحب" }));
  fireEvent.change(screen.getByLabelText("من حساب"), {
    target: { value: "cash" },
  });
  fireEvent.change(screen.getByLabelText("المبلغ"), {
    target: { value: "15.25" },
  });
  fireEvent.click(screen.getByText("تسجيل التحويل"));
  await waitFor(() =>
    expect(
      api.mock.calls.some(
        ([path, method, body, , , key]) =>
          path === "/goals/g1/contributions" &&
          method === "POST" &&
          (body as { direction: string; accountId: string }).direction ===
            "deposit" &&
          (body as { accountId: string }).accountId === "cash" &&
          !!key,
      ),
    ).toBe(true),
  );
});
it("requires confirmation for overpayment and records debt only", async () => {
  dialogs();
  const api = vi
    .spyOn(service, "api")
    .mockImplementation(async (path) =>
      path.startsWith("/debts?") ? { items: [debt] } : {},
    );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<DebtsPage data={data} busy={false} run={run} revision={1} />);
  await screen.findByText("أحمد");
  fireEvent.click(screen.getByRole("button", { name: "تسجيل دفعة" }));
  expect(screen.getByText(/لا تنشئ معاملة مالية/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("مبلغ الدفعة"), {
    target: { value: "90.005" },
  });
  fireEvent.click(screen.getByText("تسجيل الدفعة"));
  expect(confirm).toHaveBeenCalled();
  expect(api.mock.calls.some(([path]) => path === "/debts/d1/payments")).toBe(
    false,
  );
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByText("تسجيل الدفعة"));
  await waitFor(() =>
    expect(
      api.mock.calls.some(
        ([path, method, body, , , key]) =>
          path === "/debts/d1/payments" &&
          method === "POST" &&
          (body as { confirmOverpayment: boolean }).confirmOverpayment &&
          !!key,
      ),
    ).toBe(true),
  );
});
it("edits a debt without sending immutable currency", async () => {
  dialogs();
  const api = vi
    .spyOn(service, "api")
    .mockImplementation(async (path) =>
      path.startsWith("/debts?") ? { items: [debt] } : {},
    );
  render(<DebtsPage data={data} busy={false} run={run} revision={1} />);
  await screen.findByText("أحمد");
  fireEvent.click(screen.getByRole("button", { name: "تعديل" }));
  fireEvent.click(screen.getByText("حفظ الدين"));
  await waitFor(() =>
    expect(
      api.mock.calls.some(
        ([path, method, body]) =>
          path === "/debts/d1" &&
          method === "PUT" &&
          !Object.hasOwn((body as { data: object }).data, "currency"),
      ),
    ).toBe(true),
  );
});
it("shows dated active debts in upcoming order and excludes undated or overdue debts", async () => {
  vi.spyOn(service, "api").mockResolvedValue({
    items: [
      { ...debt, id: "late", personOrCompany: "لاحق", dueDate: "2099-12-02" },
      { ...debt, id: "none", personOrCompany: "بلا تاريخ", dueDate: null },
      { ...debt, id: "early", personOrCompany: "أقرب", dueDate: "2099-01-02" },
      {
        ...debt,
        id: "overdue",
        personOrCompany: "متأخر",
        status: "overdue",
        dueDate: "2000-01-01",
      },
    ],
  });
  render(<DebtsPage data={data} busy={false} run={run} revision={1} />);
  await screen.findByText("أقرب");
  fireEvent.change(screen.getByLabelText("الحالة"), {
    target: { value: "upcoming" },
  });
  const cards = screen.getAllByRole("article");
  expect(cards).toHaveLength(2);
  expect(cards[0]?.textContent).toContain("أقرب");
  expect(cards[1]?.textContent).toContain("لاحق");
});

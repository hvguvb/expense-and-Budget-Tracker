import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  RecurringPage,
  UpcomingPayments,
} from "../features/recurring/RecurringPage";
import * as service from "../services/auth";
import type { Data } from "../features/finance/data";
const data: Data = {
  currency: "USD",
  accounts: { items: [], totals: [], unassigned: [] },
  categories: [
    {
      _id: "food",
      nameArabic: "طعام",
      type: "expense",
      color: "#333",
      icon: "●",
      isDefault: false,
      isArchived: false,
      __v: 0,
    },
    {
      _id: "salary",
      nameArabic: "راتب",
      type: "income",
      color: "#333",
      icon: "●",
      isDefault: true,
      isArchived: false,
      __v: 0,
    },
  ],
};
const rule = {
  id: "r1",
  type: "expense",
  amount: "12.34",
  currency: "USD",
  categoryId: "food",
  accountId: null,
  source: null,
  note: "إيجار",
  frequency: "monthly",
  startDate: "2026-01-01",
  endDate: null,
  timezone: "Asia/Damascus",
  nextRunDate: "2026-01-01",
  status: "active",
  blocked: null,
  version: 2,
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("creates an income schedule and sends its recurrence and optional end date", async () => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  const api = vi.spyOn(service, "api").mockResolvedValue({ items: [] });
  render(
    <RecurringPage
      data={data}
      busy={false}
      revision={1}
      run={async (op) => {
        await op();
        return true;
      }}
    />,
  );
  await screen.findByText("لا توجد معاملات متكررة بعد");
  fireEvent.click(screen.getByRole("button", { name: "إضافة معاملة متكررة" }));
  fireEvent.change(screen.getByLabelText("النوع"), {
    target: { value: "income" },
  });
  fireEvent.change(screen.getByLabelText("التكرار"), {
    target: { value: "yearly" },
  });
  fireEvent.change(screen.getByLabelText("المبلغ"), {
    target: { value: "500.25" },
  });
  fireEvent.change(screen.getByLabelText("مصدر الدخل"), {
    target: { value: "gift" },
  });
  fireEvent.change(screen.getByLabelText("تاريخ البداية"), {
    target: { value: "2026-01-01" },
  });
  fireEvent.change(screen.getByLabelText("تاريخ النهاية (اختياري)"), {
    target: { value: "2028-01-01" },
  });
  fireEvent.click(screen.getByText("حفظ الجدول"));
  await waitFor(() =>
    expect(
      api.mock.calls.some(
        ([path, method, body]) =>
          path === "/recurring" &&
          method === "POST" &&
          (
            body as {
              frequency: string;
              source: string;
              endDate: string;
              categoryId: string;
            }
          ).frequency === "yearly" &&
          (body as { source: string }).source === "gift" &&
          (body as { endDate: string }).endDate === "2028-01-01" &&
          (body as { categoryId: string }).categoryId === "salary",
      ),
    ).toBe(true),
  );
});
it("sends versioned pause, resume and confirmed cancel actions", async () => {
  const api = vi
    .spyOn(service, "api")
    .mockImplementation(async (path) =>
      path === "/recurring" ? { items: [rule] } : {},
    );
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const run = async (op: () => Promise<unknown>) => {
    await op();
    return true;
  };
  const view = render(
    <RecurringPage data={data} busy={false} revision={1} run={run} />,
  );
  await screen.findByText("إيجار");
  fireEvent.click(screen.getByRole("button", { name: "إيقاف مؤقت" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/recurring/r1/pause",
      "POST",
      { version: 2 },
      true,
      true,
      undefined,
    ),
  );
  rule.status = "paused";
  view.rerender(
    <RecurringPage data={data} busy={false} revision={2} run={run} />,
  );
  await screen.findByRole("button", { name: "استئناف" });
  fireEvent.click(screen.getByRole("button", { name: "استئناف" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/recurring/r1/resume",
      "POST",
      { version: 2 },
      true,
      true,
      undefined,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الجدول" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/recurring/r1/cancel",
      "POST",
      { version: 2 },
      true,
      true,
      undefined,
    ),
  );
  rule.status = "active";
});
it("filters upcoming items by selected currency and sorts dates", async () => {
  vi.spyOn(service, "api").mockResolvedValue({
    items: [
      { ...rule, id: "later", nextRunDate: "2026-05-03" },
      { ...rule, id: "eur", currency: "EUR", note: "يورو" },
      { ...rule, id: "earlier", note: "مبكر", nextRunDate: "2026-05-01" },
    ],
  });
  render(<UpcomingPayments data={data} currency="USD" revision={1} />);
  const list = await screen.findByRole("list");
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  expect(rows[0]?.textContent).toContain("مبكر");
  expect(screen.queryByText("يورو")).toBeNull();
});
it("warns about backfill and reuses the creation key after an uncertain failure", async () => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  const api = vi.spyOn(service, "api").mockResolvedValue({ items: [] });
  let attempts = 0;
  render(
    <RecurringPage
      data={data}
      busy={false}
      revision={1}
      run={async (op) => {
        await op();
        attempts++;
        return attempts > 1;
      }}
    />,
  );
  await screen.findByText("لا توجد معاملات متكررة بعد");
  fireEvent.click(screen.getByRole("button", { name: "إضافة معاملة متكررة" }));
  fireEvent.change(screen.getByLabelText("المبلغ"), {
    target: { value: "10" },
  });
  fireEvent.change(screen.getByLabelText("تاريخ البداية"), {
    target: { value: "2000-01-01" },
  });
  expect(screen.getByText(/تاريخ البداية في الماضي/)).toBeTruthy();
  fireEvent.click(screen.getByText("حفظ الجدول"));
  await screen.findByText(/تعذّر الحفظ/);
  fireEvent.click(screen.getByText("حفظ الجدول"));
  await waitFor(() =>
    expect(
      api.mock.calls.filter(
        ([path, method]) => path === "/recurring" && method === "POST",
      ),
    ).toHaveLength(2),
  );
  const calls = api.mock.calls.filter(
    ([path, method]) => path === "/recurring" && method === "POST",
  );
  expect(calls[0]?.[5]).toBeTruthy();
  expect(calls[1]?.[5]).toBe(calls[0]?.[5]);
});

import { it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import {
  HistoryFilters,
  initialFilters,
} from "../features/finance/HistoryFilters";
import { Money, Tag } from "../features/finance/Common";
import { transferCurrencies } from "../features/finance/transferOptions";
import { EntryEditor } from "../features/finance/EntryEditor";
import { AccountsPage } from "../features/finance/AccountsPage";
import type { Account } from "../features/finance/data";
it("offers transfers only for two active accounts with the same currency", () => {
  const account: Account = {
    id: "one",
    name: "بنك",
    type: "bank",
    currency: "USD",
    openingBalance: "0",
    balance: "0",
    color: "#314ef2",
    isArchived: false,
    version: 0,
  };
  expect(transferCurrencies([])).toEqual([]);
  expect(transferCurrencies([account])).toEqual([]);
  expect(
    transferCurrencies([account, { ...account, id: "two", currency: "EUR" }]),
  ).toEqual([]);
  expect(
    transferCurrencies([account, { ...account, id: "two", isArchived: true }]),
  ).toEqual([]);
  expect(transferCurrencies([account, { ...account, id: "two" }])).toEqual([
    "USD",
  ]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("displays exact server decimal text without floating point conversion", () => {
  render(<Money amount="999999999999999999.01" currency="USD" />);
  expect(screen.getByText(/999,999,999,999,999,999.01/)).toBeTruthy();
});
it("shows the Arabic category name and its selected color", () => {
  const { container } = render(
    <Tag
      c={{
        _id: "a",
        type: "expense",
        nameArabic: "مكتبة",
        color: "#314ef2",
        icon: "◆",
        __v: 0,
        isDefault: false,
        isArchived: false,
      }}
    />,
  );
  expect(screen.getByText(/مكتبة/)).toBeTruthy();
  expect(
    (container.firstChild as HTMLElement).style.borderInlineStartColor,
  ).toBe("#314ef2");
});
it("uses a currency for amount filters", () => {
  const change = vi.fn();
  render(
    <HistoryFilters
      data={{
        accounts: { items: [], totals: [], unassigned: [] },
        categories: [],
        currency: "USD",
      }}
      scope=""
      filter={initialFilters()}
      change={change}
    />,
  );
  fireEvent.change(screen.getByLabelText("أقل مبلغ"), {
    target: { value: "20" },
  });
  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({ min: "20", currency: "USD" }),
  );
});
it("sorts an account's history in its own currency even when the user prefers SYP", () => {
  const change = vi.fn();
  render(
    <HistoryFilters
      data={{
        accounts: {
          items: [
            {
              id: "bank",
              name: "بنك",
              type: "bank",
              currency: "USD",
              openingBalance: "0.00",
              balance: "0.00",
              color: "#314ef2",
              isArchived: false,
              version: 0,
            },
          ],
          totals: [],
          unassigned: [],
        },
        categories: [],
        currency: "SYP",
      }}
      scope=""
      filter={{ ...initialFilters(), accountId: "bank" }}
      change={change}
    />,
  );
  fireEvent.change(screen.getByLabelText("ترتيب حسب"), {
    target: { value: "amount" },
  });
  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: "bank",
      sort: "amount",
      currency: "USD",
    }),
  );
});
it("selects the matching default account and offers an automatic account for a new currency", () => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  const account: Account = {
    id: "main",
    name: "الحساب الرئيسي",
    type: "cash",
    currency: "SYP",
    openingBalance: "0",
    balance: "0",
    color: "#314ef2",
    isArchived: false,
    isDefault: true,
    version: 0,
  };
  const alternate = {
    ...account,
    id: "car",
    name: "السيارة",
    isDefault: false,
  };
  render(
    <EntryEditor
      data={{
        accounts: { items: [account, alternate], totals: [], unassigned: [] },
        categories: [],
        currency: "SYP",
      }}
      busy={false}
      run={async () => false}
      close={() => {}}
      kind="expense"
    />,
  );
  const selected = screen.getByLabelText("الحساب") as HTMLSelectElement;
  expect(selected.value).toBe("main");
  expect(screen.queryByText(/بدون ربط بحساب/)).toBeNull();
  fireEvent.change(selected, { target: { value: "car" } });
  expect(selected.value).toBe("car");
  fireEvent.change(screen.getByLabelText("العملة"), {
    target: { value: "USD" },
  });
  expect((screen.getByLabelText("الحساب") as HTMLSelectElement).value).toBe("");
  expect(screen.getByText("الحساب الرئيسي (سيُنشأ عند الحفظ)")).toBeTruthy();
});
it("protects the default account and allows another account to be made default", async () => {
  const account: Account = {
    id: "main",
    name: "الرئيسي",
    type: "cash",
    currency: "SYP",
    openingBalance: "0",
    balance: "0",
    color: "#314ef2",
    isArchived: false,
    isDefault: true,
    version: 0,
  };
  const run = vi.fn(async () => true);
  render(
    <AccountsPage
      data={{
        accounts: {
          items: [
            account,
            { ...account, id: "car", name: "السيارة", isDefault: false },
          ],
          totals: [],
          unassigned: [],
        },
        categories: [],
        currency: "SYP",
      }}
      busy={false}
      run={run}
    />,
  );
  expect(
    (
      screen.getAllByRole("button", {
        name: "حذف الحساب",
      })[0] as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "تعيين كحساب رئيسي" }));
  expect(run).toHaveBeenCalledTimes(1);
});

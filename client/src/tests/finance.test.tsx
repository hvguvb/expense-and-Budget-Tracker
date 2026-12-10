import { it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import {
  HistoryFilters,
  initialFilters,
} from "../features/finance/HistoryFilters";
import { Money, Tag } from "../features/finance/Common";
import { transferCurrencies } from "../features/finance/transferOptions";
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
afterEach(cleanup);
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

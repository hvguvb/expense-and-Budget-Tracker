import { it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import {
  HistoryFilters,
  initialFilters,
} from "../features/finance/HistoryFilters";
import { Money, Tag } from "../features/finance/Common";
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

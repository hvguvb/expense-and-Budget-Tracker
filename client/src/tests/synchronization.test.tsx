import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Workspace } from "../features/finance/Workspace";
import { EntryEditor } from "../features/finance/EntryEditor";
import type { Category } from "../features/finance/data";
import * as service from "../services/auth";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

it("refreshes the visible accounts when another tab changes data or the window regains focus", async () => {
  let balance = "10";
  const api = vi.spyOn(service, "api").mockImplementation(async (path) => {
    if (path === "/me")
      return {
        id: "user-a",
        preferredCurrency: "SYP",
        onboarding: "completed",
      };
    if (path.startsWith("/accounts?"))
      return {
        items: [],
        totals: [{ currency: "SYP", balance }],
        unassigned: [],
      };
    if (path === "/categories") return [];
    return {};
  });
  render(<Workspace path="/accounts" />);
  await screen.findByText("10");
  expect(
    api.mock.calls.find(([path]) => path.startsWith("/accounts?"))?.[0],
  ).toContain("timezone=");
  balance = "20";
  fireEvent(
    window,
    new StorageEvent("storage", {
      key: "tracker-change-user-a",
      newValue: "changed",
    }),
  );
  await screen.findByText("20");
  balance = "30";
  fireEvent.focus(window);
  await screen.findByText("30");
});

it("keeps income source and default category in agreement in both directions", async () => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  const base = {
    type: "income",
    color: "#314ef2",
    icon: "◆",
    __v: 0,
    isDefault: true,
    isArchived: false,
  } as const;
  const categories: Category[] = [
    { ...base, _id: "salary", nameArabic: "راتب" },
    { ...base, _id: "gift", nameArabic: "هدية" },
    { ...base, _id: "custom", nameArabic: "عمل خاص", isDefault: false },
  ];
  render(
    <EntryEditor
      kind="income"
      data={{
        categories,
        accounts: { items: [], totals: [], unassigned: [] },
        currency: "SYP",
      }}
      run={async () => true}
      busy={false}
      close={() => {}}
    />,
  );
  const category = screen.getByLabelText("التصنيف") as HTMLSelectElement;
  const source = screen.getByLabelText("مصدر الدخل") as HTMLSelectElement;
  fireEvent.change(category, { target: { value: "gift" } });
  expect(source.value).toBe("gift");
  fireEvent.change(source, { target: { value: "salary" } });
  expect(category.value).toBe("salary");
  fireEvent.change(category, { target: { value: "custom" } });
  fireEvent.change(source, { target: { value: "gift" } });
  expect(category.value).toBe("custom");
  await waitFor(() => expect(source.value).toBe("gift"));
});

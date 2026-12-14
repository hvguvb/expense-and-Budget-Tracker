import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  NotificationsPage,
  SettingsPage,
  type Settings,
} from "../features/settings/SettingsPage";
import * as service from "../services/auth";
const settings: Settings = {
  name: "مستخدم",
  email: "user@example.com",
  emailVerified: true,
  preferredCurrency: "USD",
  firstDayOfWeek: 6,
  defaultAccountId: null,
  theme: "light",
  timezone: null,
  notifications: { budget: true, debt: true, recurring: true, savings: true },
  budget: { carryForward: false },
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("saves the selected preferences through the authenticated API", async () => {
  const call = vi
    .spyOn(service, "api")
    .mockResolvedValue({ ...settings, theme: "dark" });
  const saved = vi.fn();
  render(<SettingsPage accounts={[]} settings={settings} onSaved={saved} />);
  fireEvent.change(screen.getByLabelText("المظهر"), {
    target: { value: "dark" },
  });
  fireEvent.click(screen.getByRole("button", { name: "حفظ الإعدادات" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(call).toHaveBeenCalledWith(
    "/settings",
    "PATCH",
    { theme: "dark" },
    true,
    true,
    undefined,
  );
  expect(screen.getByRole("status").textContent).toContain("تم حفظ");
});
it("marks an alert read and refreshes the list", async () => {
  const call = vi.spyOn(service, "api").mockResolvedValue({});
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(
    <NotificationsPage
      list={{
        unreadCount: 1,
        notifications: [
          {
            id: "n1",
            type: "budget",
            title: "تنبيه",
            message: "رسالة",
            createdAt: "2026-01-01T00:00:00Z",
            read: false,
          },
        ],
      }}
      refresh={refresh}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "تحديد كمقروء" }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(call).toHaveBeenCalledWith(
    "/notifications/n1",
    "PATCH",
    { read: true },
    true,
    true,
    undefined,
  );
});

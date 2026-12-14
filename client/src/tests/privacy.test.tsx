import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { PrivacySection } from "../features/settings/PrivacySection";
import { AuthForm } from "../pages/AuthForm";
import * as service from "../services/auth";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("requires password and exact confirmation before deletion", async () => {
  const call = vi
    .spyOn(service, "api")
    .mockRejectedValue(new service.ApiError(401, "كلمة المرور غير صحيحة"));
  render(<PrivacySection userId="u1" />);
  expect(
    (
      screen.getByRole("button", {
        name: "مراجعة طلب الحذف",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.change(screen.getByLabelText("كلمة المرور الحالية"), {
    target: { value: "bad" },
  });
  fireEvent.click(screen.getByRole("button", { name: "مراجعة طلب الحذف" }));
  expect(call).not.toHaveBeenCalled();
  const button = screen.getByRole("button", {
    name: "تأكيد حذف الحساب",
  }) as HTMLButtonElement;
  fireEvent.change(screen.getByLabelText("اكتب «حذف حسابي» للتأكيد"), {
    target: { value: "حذف" },
  });
  expect(button.disabled).toBe(true);

  fireEvent.change(screen.getByLabelText("اكتب «حذف حسابي» للتأكيد"), {
    target: { value: "حذف حسابي" },
  });
  fireEvent.click(button);
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      "/account",
      "DELETE",
      {
        password: "bad",
        confirmation: "حذف حسابي",
        recoverable: true,
        expectedUserId: "u1",
      },
      false,
      true,
    ),
  );
  expect((await screen.findByRole("alert")).textContent).toContain("غير صحيحة");
});
it("submits restoration credentials to the public endpoint", async () => {
  const call = vi.spyOn(service, "api").mockResolvedValue(null);
  render(<AuthForm path="/restore" token="" />);
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني"), {
    target: { value: "user@example.com" },
  });
  fireEvent.change(screen.getByLabelText("كلمة المرور"), {
    target: { value: "password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "استعادة الحساب" }));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith("/restore", "POST", {
      email: "user@example.com",
      password: "password",
    }),
  );
  expect((await screen.findByRole("status")).textContent).toContain(
    "تسجيل الدخول",
  );
});

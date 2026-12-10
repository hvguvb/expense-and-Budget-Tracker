import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { AuthForm } from "../pages/AuthForm";
import * as service from "../services/auth";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("keeps entered credentials after a recoverable error", async () => {
  vi.spyOn(service, "api").mockRejectedValue(
    new service.ApiError(401, "تعذّر تسجيل الدخول."),
  );
  render(<AuthForm path="/login" token="" />);
  const email = screen.getByLabelText("البريد الإلكتروني") as HTMLInputElement;
  fireEvent.change(email, { target: { value: "test@example.test" } });
  fireEvent.change(screen.getByLabelText("كلمة المرور"), {
    target: { value: "password12345" },
  });
  fireEvent.submit(email.form!);
  expect((await screen.findByRole("alert")).textContent).toContain("تعذّر");
  expect(email.value).toBe("test@example.test");
});
it("guides users who opened reset without an email link", () => {
  render(<AuthForm path="/reset-password" token="" />);
  expect(screen.getByRole("alert").textContent).toContain("افتح الرابط");
  expect(screen.queryByRole("button")).toBeNull();
});

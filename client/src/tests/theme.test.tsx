import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  getThemePreference,
  initializeTheme,
  setThemePreference,
  ThemeToggle,
} from "../theme";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("uses the system theme until a toggle choice is stored", () => {
  let onChange: (() => void) | undefined;
  const media = {
    matches: true,
    addEventListener: (_: string, listener: () => void) => {
      onChange = listener;
    },
  };
  vi.stubGlobal("matchMedia", () => media);
  initializeTheme();
  render(<ThemeToggle />);
  expect(document.documentElement.dataset.theme).toBe("dark");
  fireEvent.click(screen.getByRole("button", { name: "تفعيل المظهر الفاتح" }));
  expect(localStorage.getItem("tracker-theme")).toBe("light");
  expect(document.documentElement.dataset.theme).toBe("light");
  onChange?.();
  expect(document.documentElement.dataset.theme).toBe("light");
  setThemePreference("system");
  expect(getThemePreference()).toBe("system");
  expect(document.documentElement.dataset.theme).toBe("dark");
});

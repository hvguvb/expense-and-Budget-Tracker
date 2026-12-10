import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ServiceStatus } from "../pages/ServiceStatus";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it.each([
  [200, "الخادم متصل"],
  [503, "تعذّر الاتصال بالخادم"],
] as const)("renders the service response %i", async (status, label) => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ status: "ok" }), { status }),
      ),
  );
  render(<ServiceStatus />);
  expect(await screen.findByText(label)).toBeTruthy();
});

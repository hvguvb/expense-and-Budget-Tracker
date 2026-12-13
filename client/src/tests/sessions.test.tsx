import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Sessions } from "../pages/Sessions";
import * as service from "../services/auth";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("refreshes sessions on return and ignores older responses", async () => {
  const row = (id: string) => ({
    id,
    current: false,
    userAgent: id,
    ipAddress: "127.0.0.1",
    lastUsedAt: "2026-01-01T00:00:00Z",
  });
  let resolveOld!: (value: unknown) => void;
  const old = new Promise((resolve) => {
    resolveOld = resolve;
  });
  const api = vi
    .spyOn(service, "api")
    .mockResolvedValueOnce([row("first")])
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce([row("latest")]);
  render(<Sessions />);
  await screen.findByText("first");
  fireEvent.focus(window);
  fireEvent.focus(window);
  await screen.findByText("latest");
  await act(async () => resolveOld([row("stale")]));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
  expect(screen.queryByText("stale")).toBeNull();
  expect(screen.getByText("latest")).toBeTruthy();
});

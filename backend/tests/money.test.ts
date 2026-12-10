import { describe, it, expect } from "vitest";
import {
  currencyDecimals,
  formatMinorUnits,
  toMinorUnits,
  maxMinorUnits,
  type Currency,
} from "../src/utils/money.js";
describe("money in minor units", () => {
  it.each(Object.keys(currencyDecimals) as Currency[])(
    "round trips exact amounts in %s",
    (currency) => {
      for (const n of [0n, 1n, 10n, 101n, maxMinorUnits])
        expect(toMinorUnits(formatMinorUnits(n, currency), currency)).toBe(n);
    },
  );
  it.each([
    ["1.005", "USD", 101n],
    ["1.0049", "EUR", 100n],
    ["0.5", "SYP", 1n],
    ["19.999", "SAR", 2000n],
  ] as const)("rounds %s %s half up", (text, currency, expected) =>
    expect(toMinorUnits(text, currency)).toBe(expected),
  );
  it.each([
    "NaN",
    "Infinity",
    "1e3",
    "-1",
    "1,50",
    "1.2.3",
    "",
    "12\n",
    "10000000000000000",
  ])("rejects invalid amount %j", (value) =>
    expect(() => toMinorUnits(value, "USD")).toThrow(),
  );
  it("rejects numeric JSON and unknown currencies", () => {
    expect(() => toMinorUnits(1 as unknown as string, "USD")).toThrow();
    expect(() => toMinorUnits("1", "GBP" as Currency)).toThrow();
  });
  it("formats a signed balance", () =>
    expect(formatMinorUnits(-1n, "USD")).toBe("-0.01"));
});

// SYP uses the application's whole-pound convention.
export const currencyDecimals = {
  SYP: 0,
  USD: 2,
  EUR: 2,
  TRY: 2,
  SAR: 2,
  AED: 2,
} as const;
export type Currency = keyof typeof currencyDecimals;
export const supportedCurrencies = Object.keys(currencyDecimals) as Currency[];
export const maxMinorUnits = 999_999_999_999_999n;
function decimalsFor(currency: Currency) {
  if (!Object.hasOwn(currencyDecimals, currency))
    throw new RangeError("Unsupported currency");
  return currencyDecimals[currency];
}
// Parse decimal text directly; no conversion through binary floating point.
export function toMinorUnits(value: string, currency: Currency): bigint {
  const scale = decimalsFor(currency);
  if (
    typeof value !== "string" ||
    value.length > 40 ||
    !/^[0-9]+(?:\.[0-9]+)?$/.test(value) ||
    value.trim() !== value
  )
    throw new RangeError("Expected an unsigned decimal string");
  const [whole, fraction = ""] = value.split(".");
  const digits = fraction.padEnd(scale, "0").slice(0, scale);
  const amount =
    BigInt(whole! + digits) + ((fraction[scale] ?? "0") >= "5" ? 1n : 0n);
  if (amount > maxMinorUnits) throw new RangeError("Amount exceeds maximum");
  return amount;
}
export function formatMinorUnits(amount: bigint, currency: Currency): string {
  const scale = decimalsFor(currency);
  const digits = (amount < 0n ? -amount : amount)
    .toString()
    .padStart(scale + 1, "0");
  const sign = amount < 0n ? "-" : "";
  return (
    sign +
    (scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits)
  );
}

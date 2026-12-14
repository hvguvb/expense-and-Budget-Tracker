import { invalid } from "../finance/common.js";

export function todayIn(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function monthWindow(month: string, today: string, firstDayOfWeek = 6) {
  if (month > today.slice(0, 7))
    throw invalid("اختر الشهر الحالي أو شهراً سابقاً.");
  const first = month + "-01";
  const start = new Date(first + "T00:00:00Z");
  const previousLast = new Date(start.getTime() - 86400000)
    .toISOString()
    .slice(0, 10);
  const previous = previousLast.slice(0, 7);
  const days = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const current = month === today.slice(0, 7);
  const end = current ? today : month + "-" + days;
  const elapsed = Number(end.slice(-2));
  const week = new Date(end + "T00:00:00Z");
  week.setUTCDate(
    week.getUTCDate() - ((week.getUTCDay() - firstDayOfWeek + 7) % 7),
  );
  const comparisonEnd =
    current && elapsed < Number(previousLast.slice(-2))
      ? previous + "-" + end.slice(-2)
      : previousLast;
  return {
    month,
    first,
    end,
    days,
    elapsed,
    current,
    weekStart: week.toISOString().slice(0, 10),
    previous,
    previousLast,
    comparisonEnd,
  };
}
export type Window = ReturnType<typeof monthWindow>;
export function rounded(n: bigint, d: bigint): bigint {
  if (n < 0n) return -rounded(-n, d);
  return (n + d / 2n) / d;
}
export function percent(n: bigint, d: bigint) {
  if (!d) return null;
  const units = rounded(n * 1000n, d);
  const digits = (units < 0n ? -units : units).toString().padStart(2, "0");
  return (
    (units < 0n ? "-" : "") +
    digits.slice(0, -1) +
    (digits.endsWith("0") ? "" : "." + digits.slice(-1))
  );
}

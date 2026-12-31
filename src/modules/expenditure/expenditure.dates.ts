import type { ReportFilter } from "./expenditure.schema.js";

const DAY_MS = 86_400_000;
export const asDate = (value: string) => new Date(value + "T00:00:00Z");
export const isoDate = (value: Date) => value.toISOString().slice(0, 10);
const shift = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);
const startOfMonth = (date: Date, offset = 0) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));

export function expensePeriods(now = new Date()) {
  const india = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const today = asDate(india.format(now));
  const yesterday = shift(today, -1);
  const monday = shift(today, -((today.getUTCDay() + 6) % 7));
  return {
    today: { start: today, end: today },
    yesterday: { start: yesterday, end: yesterday },
    thisWeek: { start: monday, end: shift(monday, 6) },
    lastWeek: { start: shift(monday, -7), end: shift(monday, -1) },
    thisMonth: { start: startOfMonth(today), end: shift(startOfMonth(today, 1), -1) },
    lastMonth: { start: startOfMonth(today, -1), end: shift(startOfMonth(today), -1) },
    thisYear: {
      start: new Date(Date.UTC(today.getUTCFullYear(), 0, 1)),
      end: new Date(Date.UTC(today.getUTCFullYear(), 11, 31)),
    },
  };
}

export type Period = { start: Date; end: Date };
export function resolvePeriod(filter: ReportFilter, periods = expensePeriods()): Period | null {
  if (filter.range === "all") return null;
  if (filter.range === "custom") return { start: asDate(filter.from!), end: asDate(filter.to!) };
  return periods[filter.range];
}

export function periodLength(period: Period) {
  return (period.end.getTime() - period.start.getTime()) / DAY_MS + 1;
}

export function precedingPeriod(period: Period): Period {
  return { start: shift(period.start, -periodLength(period)), end: shift(period.start, -1) };
}

export function displayPeriod(period: Period | null) {
  return period && { from: isoDate(period.start), to: isoDate(period.end) };
}

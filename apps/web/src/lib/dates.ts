// Timezone-safe, date-only arithmetic. All calendar maths happens on `YYYY-MM-DD`
// strings interpreted as UTC midnight, so DST and the host machine's TZ never shift a day.
import type { ISODate, ISODateTime } from "./types";

const DAY_MS = 86_400_000;

export function parseISODate(d: ISODate): { y: number; m: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!match) throw new Error(`Invalid date: ${d}`);
  return { y: +match[1], m: +match[2], day: +match[3] };
}

export function isValidISODate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const { y, m, day } = parseISODate(d);
  return m >= 1 && m <= 12 && day >= 1 && day <= daysInMonth(y, m);
}

function toUTC(d: ISODate): number {
  const { y, m, day } = parseISODate(d);
  return Date.UTC(y, m - 1, day);
}

function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * DAY_MS);
}

/** Adds months, clamping to the last day of the target month (Jan 31 + 1 → Feb 28/29). */
export function addMonthsClamped(d: ISODate, n: number): ISODate {
  const { y, m, day } = parseISODate(d);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const td = Math.min(day, daysInMonth(ty, tm));
  return `${ty}-${String(tm).padStart(2, "0")}-${String(td).padStart(2, "0")}`;
}

/**
 * Inclusive end date of a membership.
 * Months: `start + n months − 1 day`, unless the start day does not exist in the target month,
 * in which case the membership ends on that month's last day (Jan 31 → Feb 28; Feb 29 2028 +12 → Feb 28 2029).
 * Days: `start + n − 1`.
 */
export function membershipEndDate(start: ISODate, unit: "month" | "day", value: number): ISODate {
  if (value < 1) throw new Error("Duration must be at least 1");
  if (unit === "day") return addDays(start, value - 1);
  const { day } = parseISODate(start);
  const target = addMonthsClamped(start, value);
  const t = parseISODate(target);
  if (day > daysInMonth(t.y, t.m) || t.day < day) return target; // clamped → end on last day
  return addDays(target, -1);
}

/** Whole days from `a` to `b` (b − a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(key: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = fmtCache.get(key);
  if (!f) fmtCache.set(key, (f = make()));
  return f;
}

/** Today's calendar date in a given IANA timezone. */
export function todayIn(timeZone: string, now: Date = new Date()): ISODate {
  return dateInTz(now.toISOString(), timeZone);
}

/** The calendar date an instant falls on in the given timezone. */
export function dateInTz(instant: ISODateTime, timeZone: string): ISODate {
  // en-CA formats as YYYY-MM-DD
  return fmt(`d|${timeZone}`, () =>
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
  ).format(new Date(instant));
}

export function hourInTz(instant: ISODateTime, timeZone: string): number {
  const h = fmt(`h|${timeZone}`, () => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" })).format(
    new Date(instant),
  );
  return Number(h);
}

/** Offset (minutes) of a timezone at a given instant, e.g. +330 for Asia/Kolkata. */
function tzOffsetMinutes(timeZone: string, at: Date): number {
  const parts = fmt(`o|${timeZone}`, () =>
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  ).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUTC = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUTC - at.getTime()) / 60000);
}

/** Converts a gym-local wall-clock time to a UTC instant. */
export function zonedTimeToUtc(date: ISODate, hour: number, minute: number, timeZone: string): ISODateTime {
  const { y, m, day } = parseISODate(date);
  const guess = Date.UTC(y, m - 1, day, hour, minute);
  const offset = tzOffsetMinutes(timeZone, new Date(guess));
  const result = guess - offset * 60000;
  // Second pass handles DST transitions where the first offset guess was on the other side.
  const offset2 = tzOffsetMinutes(timeZone, new Date(result));
  return new Date(guess - offset2 * 60000).toISOString();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(d: ISODate | undefined): string {
  if (!d) return "—";
  const { y, m, day } = parseISODate(d);
  return `${String(day).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

export function formatDateTime(instant: ISODateTime, timeZone: string): string {
  return fmt(`dt|${timeZone}`, () =>
    new Intl.DateTimeFormat("en-IN", { timeZone, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
  ).format(new Date(instant));
}

export function formatTime(instant: ISODateTime, timeZone: string): string {
  return fmt(`t|${timeZone}`, () => new Intl.DateTimeFormat("en-IN", { timeZone, hour: "2-digit", minute: "2-digit" })).format(
    new Date(instant),
  );
}

export function relativeDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/**
 * Calendar helpers in the ISP's timezone, independent of the server's own.
 * Each ISP chooses its zone in the settings (Tenant.timezone, see tenantZone);
 * without a choice it is APP_TIMEZONE, by default Asia/Jakarta. The zone is a
 * required argument so that no calculation can silently use another ISP's.
 *
 * Billing days, due dates and report boundaries are calendar concepts in
 * the ISP's local time; computing them with `new Date(y, m, d)` or
 * getUTCDate() gives wrong results on servers running in UTC (e.g. an
 * activation at 00:30 WIB counted as the previous day).
 */
import { intlLocale, type Language } from '@/lib/i18n';

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number;
}

/** The zone of an ISP that has not chosen one. */
export function appTimezone(): string {
  return process.env.APP_TIMEZONE || 'Asia/Jakarta';
}

/** Whether `tz` is a timezone name ("America/New_York", "UTC"); offsets such as "+07:00" are not. */
export function isTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !/^[A-Za-z]/.test(tz)) return false;
  try { return !!new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { return false; }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

function wallClock(date: Date, tz: string) {
  const parts = Object.fromEntries(formatter(tz).formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

/** Calendar date of `date` in the timezone. */
export function zonedParts(date: Date, tz: string): DateParts {
  const w = wallClock(date, tz);
  return { year: w.year, month: w.month, day: w.day };
}

/** "10 Mei 2031" or "10 May 2031", the calendar date in the ISP's timezone. */
export function formatLongDate(date: Date, tz: string, lang: Language = 'id'): string {
  return date.toLocaleDateString(intlLocale(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz });
}

/** Offset (ms) of the timezone from UTC at the given instant. */
function offsetMs(date: Date, tz: string): number {
  const w = wallClock(date, tz);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant of the given local wall-clock time in the timezone. */
export function zonedTime(year: number, month: number, day: number, [h = 0, m = 0, s = 0, ms = 0]: number[], tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, h, m, s, ms);
  let result = guess - offsetMs(new Date(guess), tz);
  // Re-evaluate once in case the offset differs at the target instant (DST zones).
  result = guess - offsetMs(new Date(result), tz);
  return new Date(result);
}

/** First moment of the day; 01:00 where the clock goes forward at midnight. */
export function startOfZonedDay(p: DateParts, tz: string): Date {
  const at = zonedTime(p.year, p.month, p.day, [], tz);
  const w = wallClock(at, tz);
  if (w.day === p.day) return at;
  // Midnight does not exist on this day: the day begins when the skipped hour ends.
  return new Date(at.getTime() + ((24 - w.hour) * 60 - w.minute) * 60_000 - w.second * 1000);
}

/** Last moment of the day, up to the start of the next one. */
export const endOfZonedDay = (p: DateParts, tz: string) => new Date(startOfZonedDay(addDays(p, 1), tz).getTime() - 1);

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Calendar arithmetic on dates (no timezone involved). */
export function addDays(p: DateParts, days: number): DateParts {
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function addMonths(p: Pick<DateParts, 'year' | 'month'>, months: number): { year: number; month: number } {
  const d = new Date(Date.UTC(p.year, p.month - 1 + months, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** "YYYY-MM" */
export function periodOf(p: Pick<DateParts, 'year' | 'month'>): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}

/** The date typed as "2026-12-10"; null if it is not one, undefined if it is no real day. */
function typedDate(raw: unknown): DateParts | null | undefined {
  const m = typeof raw === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim()) : null;
  if (!m) return null;
  const p = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return p.month < 1 || p.month > 12 || p.day < 1 || p.day > daysInMonth(p.year, p.month) ? undefined : p;
}

/**
 * A deadline typed as a date ("2026-12-10") lasts until the end of that day in
 * the ISP's timezone; `new Date()` would end it at 07:00 WIB. Null if invalid.
 */
export function parseDeadline(raw: unknown, tz: string): Date | null {
  const p = typedDate(raw);
  if (p) return endOfZonedDay(p, tz);
  const d = new Date(raw as string);
  return p === null && raw && !Number.isNaN(d.getTime()) ? d : null;
}

/**
 * Something that happened on a typed date: that morning in the ISP's timezone.
 * `new Date("2026-12-10")` is midnight UTC, still the 9th in America.
 */
export function parseDay(raw: unknown, tz: string): Date | null {
  const p = typedDate(raw);
  if (p) return zonedTime(p.year, p.month, p.day, [7], tz);
  const d = new Date(raw as string);
  return p === null && raw && !Number.isNaN(d.getTime()) ? d : null;
}

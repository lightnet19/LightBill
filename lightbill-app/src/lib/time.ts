/**
 * Calendar helpers in the ISP's timezone (APP_TIMEZONE, default
 * Asia/Jakarta), independent of the server's own timezone.
 *
 * Billing days, due dates and report boundaries are calendar concepts in
 * the ISP's local time; computing them with `new Date(y, m, d)` or
 * getUTCDate() gives wrong results on servers running in UTC (e.g. an
 * activation at 00:30 WIB counted as the previous day).
 */

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number;
}

export function appTimezone(): string {
  return process.env.APP_TIMEZONE || 'Asia/Jakarta';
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
export function zonedParts(date: Date, tz = appTimezone()): DateParts {
  const w = wallClock(date, tz);
  return { year: w.year, month: w.month, day: w.day };
}

/** "10 Mei 2031", the calendar date in the ISP's timezone. */
export function formatDateIndonesian(date: Date, tz = appTimezone()): string {
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz });
}

/** Offset (ms) of the timezone from UTC at the given instant. */
function offsetMs(date: Date, tz: string): number {
  const w = wallClock(date, tz);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant of the given local wall-clock time in the timezone. */
export function zonedTime(year: number, month: number, day: number, h = 0, m = 0, s = 0, ms = 0, tz = appTimezone()): Date {
  const guess = Date.UTC(year, month - 1, day, h, m, s, ms);
  let result = guess - offsetMs(new Date(guess), tz);
  // Re-evaluate once in case the offset differs at the target instant (DST zones).
  result = guess - offsetMs(new Date(result), tz);
  return new Date(result);
}

export const startOfZonedDay = (p: DateParts, tz = appTimezone()) => zonedTime(p.year, p.month, p.day, 0, 0, 0, 0, tz);
export const endOfZonedDay = (p: DateParts, tz = appTimezone()) => zonedTime(p.year, p.month, p.day, 23, 59, 59, 999, tz);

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

/**
 * A deadline typed as a date ("2026-12-10") lasts until the end of that day in
 * the ISP's timezone; `new Date()` would end it at 07:00 WIB. Null if invalid.
 */
export function parseDeadline(raw: unknown, tz = appTimezone()): Date | null {
  const m = typeof raw === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim()) : null;
  if (m) {
    const p = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    if (p.month < 1 || p.month > 12 || p.day < 1 || p.day > daysInMonth(p.year, p.month)) return null;
    return endOfZonedDay(p, tz);
  }
  const d = new Date(raw as string);
  return raw && !Number.isNaN(d.getTime()) ? d : null;
}

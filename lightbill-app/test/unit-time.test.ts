import { describe, it, expect } from 'vitest';
import { zonedParts, startOfZonedDay, endOfZonedDay, addDays, addMonths, daysInMonth, periodOf } from '@/lib/time';

describe('lib/time (Asia/Jakarta)', () => {
  it('reads the local calendar date regardless of server timezone', () => {
    // 2026-03-01 00:30 WIB = 2026-02-28 17:30 UTC
    expect(zonedParts(new Date('2026-02-28T17:30:00Z'), 'Asia/Jakarta')).toEqual({ year: 2026, month: 3, day: 1 });
  });
  it('computes local day boundaries as UTC instants', () => {
    expect(startOfZonedDay({ year: 2026, month: 3, day: 1 }, 'Asia/Jakarta').toISOString()).toBe('2026-02-28T17:00:00.000Z');
    expect(endOfZonedDay({ year: 2026, month: 3, day: 1 }, 'Asia/Jakarta').toISOString()).toBe('2026-03-01T16:59:59.999Z');
  });
  it('does calendar arithmetic', () => {
    expect(addDays({ year: 2026, month: 2, day: 27 }, 3)).toEqual({ year: 2026, month: 3, day: 2 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(periodOf({ year: 2026, month: 7 })).toBe('2026-07');
  });
  it('supports other zones', () => {
    expect(zonedParts(new Date('2026-02-28T17:30:00Z'), 'Asia/Makassar')).toEqual({ year: 2026, month: 3, day: 1 });
    expect(startOfZonedDay({ year: 2026, month: 3, day: 1 }, 'Asia/Jayapura').toISOString()).toBe('2026-02-28T15:00:00.000Z');
  });
});

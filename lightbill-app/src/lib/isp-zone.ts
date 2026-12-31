/**
 * Dates on a page are the ISP's dates. A due date is stored as the last moment
 * of its day in the ISP's timezone; on a phone set to WITA or WIT that moment
 * already falls on the next day, so the device's own timezone must not be used.
 */
import { appTimezone, zonedParts } from '@/lib/time';

/** The ISP's timezone. The browser gets it from the root layout (data-tz). */
export function ispZone(): string {
  return (typeof document === 'undefined' ? undefined : document.documentElement.dataset.tz) || appTimezone();
}

/** Options for toLocaleDateString and its siblings, set to the ISP's timezone. */
export const zoned = (options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormatOptions => ({ ...options, timeZone: ispZone() });

/** Calendar date in the ISP's timezone. */
export const ispDate = (date: Date = new Date()) => zonedParts(date, ispZone());

/** What one staff member earned in a month: base salary, days worked, incentives. */
import { tenantZone } from '@/lib/tenant-zone';
import type { Attendance, PayrollProfile } from '@prisma/client';
import prisma from '@/lib/prisma';
import { addMonths, daysInMonth, endOfZonedDay, periodOf, startOfZonedDay, zonedParts } from '@/lib/time';

const HOUR = 3600_000;
/** A check-out later than this after the check-in belongs to another, forgotten one. */
const LONGEST_SHIFT = 18 * HOUR;

/**
 * The days worked, each with the moment it counted. A shift belongs to the day
 * it began on, so one that ends the next morning is still a day worked.
 * `attendances` oldest first.
 */
function workedDays(attendances: Pick<Attendance, 'type' | 'createdAt'>[], mode: string, tz: string): Date[] {
  const days = new Map<string, Date>();
  const add = (began: Date, counted: Date) => {
    const d = zonedParts(began, tz);
    const key = `${d.year}-${d.month}-${d.day}`;
    if (!days.has(key)) days.set(key, counted);
  };
  let open: Date | null = null;
  for (const { type, createdAt } of attendances) {
    if (type === 'in') {
      open = createdAt;
      if (mode !== 'IN_AND_OUT') add(createdAt, createdAt);
    } else if (open) {
      if (mode === 'IN_AND_OUT' && createdAt.getTime() - open.getTime() <= LONGEST_SHIFT) add(open, createdAt);
      open = null;
    }
  }
  return [...days.values()];
}

/** Allowance and incentives of a month; with `after`, only what was earned since then. */
async function earned(profile: PayrollProfile, period: string, mode: string, tz: string, after?: Date) {
  const [year, month] = period.split('-').map(Number);
  // The month is counted in the ISP's time zone.
  const start = startOfZonedDay({ year, month, day: 1 }, tz);
  const end = endOfZonedDay({ year, month, day: daysInMonth(year, month) }, tz);
  const own = { tenantId: profile.tenantId, staffId: profile.staffId };

  const attendances = await prisma.attendance.findMany({
    // Check-outs run on past the month's end: the last shift may end then.
    where: { ...own, OR: [{ createdAt: { gte: start, lte: end } }, { type: 'out', createdAt: { gt: end, lte: new Date(end.getTime() + LONGEST_SHIFT) } }] },
    orderBy: { createdAt: 'asc' },
  });
  const days = workedDays(attendances, mode, tz).filter((counted) => !after || counted > after).length;
  const incentives = await prisma.incentiveLog.aggregate({
    where: { ...own, createdAt: { gte: start, lte: end, ...(after ? { gt: after } : {}) } },
    _sum: { amount: true },
  });
  return { allowance: days * profile.dailyAllowance, incentive: incentives._sum.amount ?? 0 };
}

/** The automatic deduction: 5% of the base salary, or nothing. */
export const automaticDeduction = (setting: string, baseSalary: number) => (setting === 'PERCENTAGE' ? Math.round(baseSalary * 0.05) : 0);

/**
 * The slip's amounts as of now. Salaries are often paid before the month is
 * over: what was earned after that (`carried`) is part of the next slip.
 */
export async function payrollAmounts(profile: PayrollProfile, period: string, mode: string) {
  const [year, month] = period.split('-').map(Number);
  const tz = await tenantZone(profile.tenantId);
  const own = await earned(profile, period, mode, tz);
  const previous = periodOf(addMonths({ year, month }, -1));
  // A paid slip is not edited any more, so updatedAt is when it was paid.
  const paid = await prisma.payroll.findFirst({ where: { staffId: profile.staffId, period: previous, status: 'PAID' } });
  const late = paid ? await earned(profile, previous, mode, tz, paid.updatedAt) : { allowance: 0, incentive: 0 };
  return {
    baseSalary: profile.baseSalary,
    totalAllowance: own.allowance + late.allowance,
    totalIncentive: own.incentive + late.incentive,
    carried: late.allowance + late.incentive,
  };
}

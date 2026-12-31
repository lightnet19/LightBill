import { zonedParts, daysInMonth } from '@/lib/time';

export interface ProrataResult {
  factor: number;
  baseAmount: number;
  note: string;
}

export interface PPNResult {
  taxAmount: number;
  baseAmount: number; // net amount excluding tax
  totalWithTax: number; // amount including tax
}

export interface AdminFeeResult {
  adminFee: number;
}

export interface BillingBreakdown {
  amount: number;         // Original package price
  prorataFactor: number;  // Prorata factor (0.0 to 1.0)
  prorataNote: string;    // Explanation text
  baseAmount: number;     // Amount after prorata, excluding tax (net)
  taxRate: number;        // Tax percentage (e.g. 11%)
  taxType: 'inclusive' | 'exclusive' | 'none';
  taxAmount: number;      // PPN amount in the ISP's currency
  adminFee: number;       // Payment gateway fee in the ISP's currency
  totalAmount: number;    // Final payable amount (baseAmount + taxAmount + adminFee)
}

/**
 * Calculates the prorata factor and prorated amount for a billing period.
 * Period format: "YYYY-MM" (e.g. "2026-06")
 */
export function calculateProrata(
  packagePrice: number,
  activationDate: Date,
  period: string,
  tz: string
): ProrataResult {
  const [yearStr, monthStr] = period.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10); // 1-12
  const totalDaysInMonth = daysInMonth(year, month);

  // Compare calendar dates in the ISP's timezone (not the server's).
  const act = zonedParts(new Date(activationDate), tz);
  const actKey = act.year * 100 + act.month;
  const periodKey = year * 100 + month;

  // Case 1: Activation is before this period -> Full billing
  if (actKey < periodKey) {
    return {
      factor: 1.0,
      baseAmount: packagePrice,
      note: 'Bulan penuh (aktif sebelum awal periode)'
    };
  }

  // Case 2: Activation is after this period -> No billing (0 amount)
  if (actKey > periodKey) {
    return {
      factor: 0.0,
      baseAmount: 0,
      note: `Belum aktif pada periode ${period}`
    };
  }

  // Case 3: Activation is inside this period -> Prorated billing
  const activeDays = totalDaysInMonth - act.day + 1;
  const factor = activeDays / totalDaysInMonth;
  const proratedAmount = Math.round(packagePrice * factor);

  const formattedDate = `${String(act.day).padStart(2, '0')}/${String(act.month).padStart(2, '0')}/${act.year}`;

  return {
    factor: parseFloat(factor.toFixed(4)),
    baseAmount: proratedAmount,
    note: `Prorata: aktif sejak ${formattedDate}, sisa ${activeDays} dari ${totalDaysInMonth} hari`
  };
}

/**
 * Calculates the PPN tax breakdown.
 */
export function calculatePPN(
  amountAfterProrata: number,
  ppnRate: number,
  ppnType: 'inclusive' | 'exclusive' | 'none'
): PPNResult {
  if (ppnType === 'none' || ppnRate <= 0) {
    return {
      taxAmount: 0,
      baseAmount: amountAfterProrata,
      totalWithTax: amountAfterProrata
    };
  }

  if (ppnType === 'inclusive') {
    // PPN is already inside the amount
    // baseAmount (net) = amountAfterProrata * 100 / (100 + ppnRate)
    const taxAmount = Math.round(amountAfterProrata * (ppnRate / (100 + ppnRate)));
    const baseAmount = amountAfterProrata - taxAmount;
    return {
      taxAmount,
      baseAmount,
      totalWithTax: amountAfterProrata
    };
  } else {
    // PPN is exclusive (added on top)
    const taxAmount = Math.round(amountAfterProrata * (ppnRate / 100));
    const totalWithTax = amountAfterProrata + taxAmount;
    return {
      taxAmount,
      baseAmount: amountAfterProrata,
      totalWithTax
    };
  }
}

/**
 * Calculates the payment gateway admin fee.
 */
export function calculateAdminFee(
  amountWithTax: number,
  feeType: 'flat' | 'percent',
  feeValue: number
): AdminFeeResult {
  if (feeValue <= 0) {
    return { adminFee: 0 };
  }

  if (feeType === 'percent') {
    const adminFee = Math.round(amountWithTax * (feeValue / 100));
    return { adminFee };
  } else {
    const adminFee = Math.round(feeValue);
    return { adminFee };
  }
}

/**
 * Builds a complete breakdown of the billing invoice.
 */
export function buildInvoiceBreakdown(
  packagePrice: number,
  activationDate: Date,
  period: string,
  options: {
    timezone: string; // the ISP's
    enableProrata: boolean;
    enableTax: boolean;
    taxRate: number;
    taxType: 'inclusive' | 'exclusive';
    enableAdminFee: boolean;
    adminFeeType: 'flat' | 'percent';
    adminFeeValue: number;
  }
): BillingBreakdown {
  // 1. Calculate Prorata
  let factor = 1.0;
  let proratedAmount = packagePrice;
  let prorataNote = 'Bulan penuh';

  if (options.enableProrata) {
    const prorataResult = calculateProrata(packagePrice, activationDate, period, options.timezone);
    factor = prorataResult.factor;
    proratedAmount = prorataResult.baseAmount;
    prorataNote = prorataResult.note;
  }

  // 2. Calculate PPN
  const ppnType = options.enableTax ? options.taxType : 'none';
  const ppnResult = calculatePPN(proratedAmount, options.taxRate, ppnType);

  // 3. Calculate Admin Fee
  let adminFee = 0;
  if (options.enableAdminFee) {
    const adminFeeResult = calculateAdminFee(
      ppnResult.totalWithTax,
      options.adminFeeType,
      options.adminFeeValue
    );
    adminFee = adminFeeResult.adminFee;
  }

  const totalAmount = ppnResult.totalWithTax + adminFee;

  return {
    amount: packagePrice,
    prorataFactor: factor,
    prorataNote,
    baseAmount: ppnResult.baseAmount,
    taxRate: options.enableTax ? options.taxRate : 0,
    taxType: ppnType,
    taxAmount: ppnResult.taxAmount,
    adminFee,
    totalAmount
  };
}

/**
 * Note of a bill that comes on top of the month's subscription (installation,
 * equipment). It never stands in for the monthly bill. Manual bills without it
 * do: staff also write the month's bill by hand.
 */
export const EXTRA_BILL_NOTE = 'Tagihan tambahan';
export const isExtraBill = (inv: { prorataNote: string | null }) => inv.prorataNote === EXTRA_BILL_NOTE;
/** Prisma filter: bills that count as a month of the subscription. */
export const notExtraBill = { OR: [{ prorataNote: null }, { prorataNote: { not: EXTRA_BILL_NOTE } }] };

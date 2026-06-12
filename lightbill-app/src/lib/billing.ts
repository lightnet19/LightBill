import { Tenant, Customer, Package } from '@prisma/client';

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
  taxAmount: number;      // PPN amount in IDR
  adminFee: number;       // Payment gateway fee in IDR
  totalAmount: number;    // Final payable amount (baseAmount + taxAmount + adminFee)
}

/**
 * Calculates the prorata factor and prorated amount for a billing period.
 * Period format: "YYYY-MM" (e.g. "2026-06")
 */
export function calculateProrata(
  packagePrice: number,
  activationDate: Date,
  period: string
): ProrataResult {
  const [yearStr, monthStr] = period.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10) - 1; // 0-indexed in JS

  // First day of billing month
  const periodStart = new Date(year, month, 1);
  // Last day of billing month
  const periodEnd = new Date(year, month + 1, 0); // Day 0 of next month is last day of current month
  const totalDaysInMonth = periodEnd.getDate();

  // Reset times to midnight for accurate day calculations
  periodStart.setHours(0, 0, 0, 0);
  periodEnd.setHours(23, 59, 59, 999);
  
  const actDate = new Date(activationDate);
  actDate.setHours(0, 0, 0, 0);

  // Case 1: Activation is before this period -> Full billing
  if (actDate < periodStart) {
    return {
      factor: 1.0,
      baseAmount: packagePrice,
      note: 'Bulan penuh (aktif sebelum awal periode)'
    };
  }

  // Case 2: Activation is after this period -> No billing (0 amount)
  if (actDate > periodEnd) {
    return {
      factor: 0.0,
      baseAmount: 0,
      note: `Belum aktif pada periode ${period}`
    };
  }

  // Case 3: Activation is inside this period -> Prorated billing
  const activeDays = totalDaysInMonth - actDate.getDate() + 1;
  const factor = activeDays / totalDaysInMonth;
  const proratedAmount = Math.round(packagePrice * factor);

  const formattedDate = actDate.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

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
    const prorataResult = calculateProrata(packagePrice, activationDate, period);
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

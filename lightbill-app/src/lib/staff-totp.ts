import prisma from '@/lib/prisma';
import { consumeRecoveryCode, verifyTotp } from '@/lib/totp';

export type SecondFactorResult = { ok: true; method: 'totp' | 'recovery'; remainingRecoveryCodes?: number } | { ok: false };

/**
 * Check a TOTP code (replay-protected via Staff.totpLastStep) or, when
 * allowed, a single-use recovery code for an account with 2FA enabled.
 */
export async function checkStaffSecondFactor(
  staff: { id: string; totpSecret: string | null; totpLastStep: number | null; totpRecoveryCodes: string | null },
  code: string,
  opts: { allowRecovery?: boolean } = { allowRecovery: true },
): Promise<SecondFactorResult> {
  const input = (code || '').trim();
  if (!input || !staff.totpSecret) return { ok: false };

  if (/^\d[\d\s]*$/.test(input)) {
    const step = verifyTotp(staff.totpSecret, input);
    if (step === null || (staff.totpLastStep !== null && step <= staff.totpLastStep)) return { ok: false };
    // Conditional update so two parallel requests cannot both use one code.
    const updated = await prisma.staff.updateMany({
      where: { id: staff.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    return updated.count === 1 ? { ok: true, method: 'totp' } : { ok: false };
  }

  if (!opts.allowRecovery) return { ok: false };
  const remaining = consumeRecoveryCode(staff.id, staff.totpRecoveryCodes, input);
  if (!remaining) return { ok: false };
  const updated = await prisma.staff.updateMany({
    where: { id: staff.id, totpRecoveryCodes: staff.totpRecoveryCodes },
    data: { totpRecoveryCodes: JSON.stringify(remaining) },
  });
  return updated.count === 1 ? { ok: true, method: 'recovery', remainingRecoveryCodes: remaining.length } : { ok: false };
}

export function recoveryCodesLeft(json: string | null): number {
  try { return json ? (JSON.parse(json) as unknown[]).length : 0; } catch { return 0; }
}

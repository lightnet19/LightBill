import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/client-ip';

/**
 * Security audit trail, stored in ActivityLog with a `security.` prefix so it
 * can be filtered from ordinary activity. Never pass secrets in `detail`.
 * Logging failures never break the request that triggered them.
 */
export type SecurityEvent =
  | 'login.success' | 'login.failure' | 'logout.all'
  | 'staff.create' | 'staff.update' | 'staff.delete'
  | 'settings.payment' | 'settings.tenant'
  | 'backup.export' | 'backup.restore'
  | 'payment.verify'
  | 'secrets.view'
  | 'totp.enable' | 'totp.disable' | 'totp.recovery_regenerate' | 'totp.reset' | 'settings.require_totp';

export async function auditSecurity(
  req: Request | null,
  event: SecurityEvent,
  actor: { tenantId: string; staffId?: string | null },
  detail?: string,
): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        tenantId: actor.tenantId,
        staffId: actor.staffId ?? null,
        action: `security.${event}`,
        detail: detail ? detail.slice(0, 500) : null,
        ip: req ? getClientIp(req) : null,
      },
    });
  } catch (err) {
    console.error('[audit] failed to record', event, err instanceof Error ? err.message : err);
  }
}

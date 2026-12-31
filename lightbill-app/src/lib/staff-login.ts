import { localeOf } from '@/lib/tenant-zone';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { auditSecurity } from '@/lib/audit';
import { issueStaffToken, needsTotpSetup, STAFF_COOKIE, staffCookieOptions } from '@/lib/staff-session';

type LoginStaff = Parameters<typeof issueStaffToken>[0] & {
  name: string;
  avatar: string | null;
  totpEnabledAt: Date | null;
  tenant: { slug: string; name: string; requireAdminTotp: boolean; timezone: string | null; country: string; currency: string; language: string };
};

/** Issue the session after all factors passed (password, and TOTP when enabled). */
export async function completeStaffLogin(req: Request, staff: LoginStaff, opts: { issueToken?: boolean; detail?: string } = {}) {
    await auditSecurity(req, 'login.success', { tenantId: staff.tenantId, staffId: staff.id }, opts.detail);
    // Owners/admins of an ISP that requires 2FA but who have not set it up get
    // a session limited to the 2FA setup endpoints.
    const mfaSetup = needsTotpSetup(staff, staff.tenant);
    const token = await issueStaffToken(staff, undefined, { mfaSetup });

    await prisma.activityLog.create({
      data: {
        tenantId: staff.tenantId,
        staffId: staff.id,
        action: 'login',
        detail: `${staff.name} login sebagai ${staff.role}`,
      },
    });

    const response = NextResponse.json({
      // Browsers rely on the HttpOnly cookie only. API clients that need a
      // Bearer token must ask for it explicitly with { "issueToken": true }.
      ...(opts.issueToken ? { token } : {}),
      ...(mfaSetup ? { mfaSetupRequired: true } : {}),
      user: {
        id: staff.id,
        name: staff.name,
        username: staff.username,
        role: staff.role,
        avatar: staff.avatar,
        tenantId: staff.tenantId,
        tenantName: staff.tenant.name,
        ...localeOf(staff.tenant),
        tenantSlug: staff.tenant.slug,
        isPlatformAdmin: false
      },
    });

    response.cookies.set(STAFF_COOKIE, token, staffCookieOptions(60 * 60 * 12));
    return response;
}

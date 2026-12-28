import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getRouterClient } from '@/lib/mikrotik';
import { accountState } from '@/lib/router-account';
import { errorMessage } from '@/lib/errors';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.MANAGE_NETWORK);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const router = await prisma.router.findFirst({
    where: { id: id, tenantId: user.tenantId },
  });

  if (!router) {
    return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
  }

  try {
    const client = getRouterClient(router);
    
    // 1. Fetch PPPoE Secrets from MikroTik
    const secrets = await client.getPPPoESecrets();

    // 2. Fetch Customers connected to this router from Database
    const customers = await prisma.customer.findMany({
      where: { routerId: router.id, tenantId: user.tenantId },
      include: { package: true },
    });

    // 3. Fetch Packages to help with profile mappings
    const packages = await prisma.package.findMany({
      where: { tenantId: user.tenantId, type: 'pppoe' },
    });

    // 4. Compare and categorize
    const match: Record<string, unknown>[] = [];
    const onlyInDb: Record<string, unknown>[] = [];
    const onlyInMikrotik: Record<string, unknown>[] = [];
    const mismatched: Record<string, unknown>[] = [];

    const dbMap = new Map(customers.map((c) => [c.pppoeUser?.toLowerCase(), c]));
    const mkMap = new Map(secrets.map((s) => [s.name.toLowerCase(), s]));

    // Find "Only in DB" and "Mismatched" / "Match" from DB perspective
    for (const customer of customers) {
      if (!customer.pppoeUser) continue;
      const usernameLower = customer.pppoeUser.toLowerCase();
      const secret = mkMap.get(usernameLower);

      if (!secret) {
        onlyInDb.push({
          id: customer.id,
          name: customer.name,
          username: customer.pppoeUser,
          password: customer.pppoePass,
          profile: customer.package?.profileName || 'default',
          status: customer.status,
          phone: customer.phone,
        });
      } else {
        // Compare profile, password and active/disable state
        // Isolated accounts stay enabled on the "isolir" profile; inactive ones are disabled.
        const expected = accountState(customer.status, customer.package?.profileName);
        const actualDisabled = secret.disabled;

        const profileMismatch = expected.profile !== secret.profile;
        const passwordMismatch = customer.pppoePass !== secret.password;
        const statusMismatch = expected.disabled !== actualDisabled;

        const record = {
          dbId: customer.id,
          name: customer.name,
          username: customer.pppoeUser,
          dbPassword: customer.pppoePass,
          mkPassword: secret.password,
          dbProfile: expected.profile,
          mkProfile: secret.profile,
          dbStatus: customer.status,
          mkDisabled: secret.disabled,
          comment: secret.comment,
        };

        if (profileMismatch || passwordMismatch || statusMismatch) {
          mismatched.push({
            ...record,
            mismatches: {
              profile: profileMismatch,
              password: passwordMismatch,
              status: statusMismatch,
            }
          });
        } else {
          match.push(record);
        }
      }
    }

    // Find "Only in MikroTik" from MikroTik perspective
    for (const secret of secrets) {
      const nameLower = secret.name.toLowerCase();
      if (!dbMap.has(nameLower)) {
        onlyInMikrotik.push({
          id: secret.id,
          username: secret.name,
          password: secret.password,
          profile: secret.profile,
          comment: secret.comment,
          disabled: secret.disabled,
        });
      }
    }

    return Response.json({
      routerName: router.name,
      packages: packages.map((p) => ({ id: p.id, name: p.name, profileName: p.profileName })),
      summary: {
        totalDb: customers.length,
        totalMikrotik: secrets.length,
        match: match.length,
        onlyInDb: onlyInDb.length,
        onlyInMikrotik: onlyInMikrotik.length,
        mismatched: mismatched.length,
      },
      categories: {
        match,
        onlyInDb,
        onlyInMikrotik,
        mismatched,
      }
    });

  } catch (error) {
    return Response.json({
      success: false,
      error: errorMessage(error) || 'Gagal menyinkronkan data dari MikroTik.',
    }, { status: 502 });
  }
}

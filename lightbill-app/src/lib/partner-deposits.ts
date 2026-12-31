import { parseMoney } from '@/lib/money';
import { prisma } from '@/lib/prisma';

/** A partner's transfer report (api/reseller/deposit): Rp 0 until staff answer it. */
export const pendingDeposit = { type: 'deposit', amount: 0, description: { startsWith: '[PENDING]' } };

/** The reported amount. The route writes it first, before any text typed by the partner. */
export function requestedAmount(description: string | null, currency: string): number | null {
  const m = /^\[PENDING\] Konfirmasi (.+?) via /.exec(description ?? '');
  return (m && parseMoney(m[1], currency)) || null;
}

/** Transfers reported by partners that nobody has answered yet, oldest first. */
export async function openDepositRequests(tenantId: string, currency: string) {
  const requests = await prisma.mitraTransaction.findMany({
    where: { tenantId, ...pendingDeposit },
    orderBy: { createdAt: 'asc' },
    include: { mitra: { select: { name: true } } },
  });
  return requests.map((r) => ({
    id: r.id, mitraName: r.mitra.name, amount: requestedAmount(r.description, currency), description: r.description, createdAt: r.createdAt,
  }));
}

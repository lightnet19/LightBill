import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { errorMessage } from '@/lib/errors';

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireStaff(req, Action.VIEW_CUSTOMERS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const customer = await prisma.customer.findFirst({
    where: { id: id, tenantId: user.tenantId },
  });

  if (!customer) {
    return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
  }

  try {
    // Fetch last 12 months of usage data
    const records = await prisma.monthlyUsage.findMany({
      where: {
        customerId: id,
        tenantId: user.tenantId,
      },
      orderBy: [
        { year: 'desc' },
        { month: 'desc' },
      ],
      take: 12,
    });

    const usage = records.reverse().map((r) => {
      const dGiB = Number(r.totalBytesIn) / (1024 * 1024 * 1024);
      const uGiB = Number(r.totalBytesOut) / (1024 * 1024 * 1024);
      return {
        id: r.id,
        year: r.year,
        month: r.month,
        monthName: MONTH_NAMES[r.month - 1] || String(r.month),
        label: `${MONTH_NAMES[r.month - 1]?.substring(0, 3)} ${r.year}`,
        downloadBytes: r.totalBytesIn.toString(),
        uploadBytes: r.totalBytesOut.toString(),
        downloadGiB: Math.round(dGiB * 100) / 100, // round to 2 decimals
        uploadGiB: Math.round(uGiB * 100) / 100,
        totalGiB: Math.round((dGiB + uGiB) * 100) / 100,
      };
    });

    return Response.json({
      success: true,
      usage,
    });
  } catch (error) {
    console.error(`[Customer Usage API Error] Failed to get usage history for customer ID: ${id}`);
    console.error(`  Error Message: ${errorMessage(error)}`);
    return serverError(error, 'api/customers/[id]/usage', 'Gagal mengambil data historis pemakaian.');
  }
}

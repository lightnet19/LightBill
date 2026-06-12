import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const now = new Date();
    const month = now.getMonth() + 1; // 1-12
    const year = now.getFullYear();

    const usage = await prisma.monthlyUsage.findUnique({
      where: {
        customerId_month_year: {
          customerId: client.id,
          month: month,
          year: year,
        },
      },
    });

    const bytesIn = usage ? Number(usage.totalBytesIn) : 0;
    const bytesOut = usage ? Number(usage.totalBytesOut) : 0;

    const downloadGiB = parseFloat((bytesIn / (1024 * 1024 * 1024)).toFixed(2));
    const uploadGiB = parseFloat((bytesOut / (1024 * 1024 * 1024)).toFixed(2));
    const totalGiB = parseFloat(((bytesIn + bytesOut) / (1024 * 1024 * 1024)).toFixed(2));

    return NextResponse.json({
      success: true,
      totalGiB,
      downloadGiB,
      uploadGiB,
      month,
      year,
    });
  } catch (err: any) {
    console.error('[Client Usage API Error]', err);
    return NextResponse.json({ error: 'Gagal mengambil data penggunaan bulanan.' }, { status: 500 });
  }
}

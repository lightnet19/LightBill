import { NextRequest, NextResponse } from 'next/server';
import { monthlyUsage } from '@/lib/radius-usage';
import { zonedParts } from '@/lib/time';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    // Same month as the bandwidth cron books usage to (APP_TIMEZONE, default WIB).
    const { month, year } = zonedParts(new Date());

    const usage = await monthlyUsage(client.id);
    const bytesIn = Number(usage.download);
    const bytesOut = Number(usage.upload);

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
  } catch (err) {
    console.error('[Client Usage API Error]', err);
    return NextResponse.json({ error: 'Gagal mengambil data penggunaan bulanan.' }, { status: 500 });
  }
}

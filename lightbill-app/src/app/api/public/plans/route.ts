import { NextResponse } from 'next/server';
import { PLANS } from '@/lib/plans';

export async function GET() {
  try {
    return NextResponse.json({
      success: true,
      plans: PLANS
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'Gagal memuat data paket.' },
      { status: 500 }
    );
  }
}

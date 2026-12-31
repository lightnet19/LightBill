import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getUnreadCountForStaff } from '@/lib/chat-service';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.USE_LIVECHAT);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const unreadCount = await getUnreadCountForStaff(user.tenantId);
    return NextResponse.json({ unreadCount });
  } catch (err) {
    console.error('Error fetching unread count:', err);
    return NextResponse.json({ error: 'Gagal memuat jumlah pesan belum dibaca.' }, { status: 500 });
  }
}

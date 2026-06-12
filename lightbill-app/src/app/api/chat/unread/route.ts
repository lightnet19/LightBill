import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { getUnreadCountForStaff } from '@/lib/chat-service';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  try {
    const unreadCount = await getUnreadCountForStaff(user.tenantId);
    return NextResponse.json({ unreadCount });
  } catch (err: any) {
    console.error('Error fetching unread count:', err);
    return NextResponse.json({ error: 'Failed to fetch unread count', details: err.message }, { status: 500 });
  }
}

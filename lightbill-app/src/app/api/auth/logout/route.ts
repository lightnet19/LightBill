import { NextResponse } from 'next/server';

export async function POST() {
  // Stateless logout (usually the client clears the local storage or cookie)
  return NextResponse.json({ success: true, message: 'Logged out successfully' });
}

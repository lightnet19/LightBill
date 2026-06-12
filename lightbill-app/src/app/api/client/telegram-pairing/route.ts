import { NextRequest, NextResponse } from 'next/server';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import prisma from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const customer = await prisma.customer.findUnique({
      where: { id: client.id },
      select: { telegramChatId: true, tenant: { select: { telegramBotName: true } } }
    });

    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    if (customer.telegramChatId) {
      return NextResponse.json({ linked: true, chatId: customer.telegramChatId });
    }

    // Check if there is already an active token
    let linkToken = await prisma.telegramLinkToken.findFirst({
      where: {
        customerId: client.id,
        expiresAt: { gt: new Date() }
      }
    });

    // If no active token, generate a new one
    if (!linkToken) {
      const randomPart = Math.random().toString(36).substring(2, 7).toUpperCase();
      const tokenVal = `LNB-${randomPart}`;

      linkToken = await prisma.telegramLinkToken.create({
        data: {
          customerId: client.id,
          token: tokenVal,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000) // 15 mins
        }
      });
    }

    return NextResponse.json({
      linked: false,
      token: linkToken.token,
      botName: customer.tenant?.telegramBotName || 'LightBillBot',
      expiresAt: linkToken.expiresAt
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const body = await req.json();
    const { action } = body;

    if (action === 'unlink') {
      await prisma.customer.update({
        where: { id: client.id },
        data: { telegramChatId: null }
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

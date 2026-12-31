import { randomInt } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import prisma from '@/lib/prisma';
import { serverError } from '@/lib/http';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    const customer = await prisma.customer.findUnique({
      where: { id: client.id },
      select: { telegramChatId: true, tenant: { select: { telegramBotName: true } } }
    });

    if (!customer) {
      return NextResponse.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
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
      // 10 characters from a 32-symbol alphabet (~50 bits), crypto RNG.
      const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let randomPart = '';
      for (let i = 0; i < 10; i++) randomPart += alphabet[randomInt(alphabet.length)];
      const tokenVal = `LNB-${randomPart}`;

      linkToken = await prisma.telegramLinkToken.create({
        data: {
          customerId: client.id,
          token: tokenVal,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000) // 10 mins
        }
      });
    }

    return NextResponse.json({
      linked: false,
      token: linkToken.token,
      botName: customer.tenant?.telegramBotName || 'LightBillBot',
      expiresAt: linkToken.expiresAt
    });
  } catch (error) {
    return serverError(error, 'api/client/telegram-pairing');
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

    return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  } catch (error) {
    return serverError(error, 'api/client/telegram-pairing');
  }
}

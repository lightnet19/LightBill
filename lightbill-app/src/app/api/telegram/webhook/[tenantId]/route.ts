import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { safeEqual } from '@/lib/payment/verify';
import { serverError } from '@/lib/http';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await params;

    // Only Telegram knows the secret_token registered with setWebhook.
    const tenantSecret = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { telegramWebhookSecret: true },
    });
    if (!tenantSecret?.telegramWebhookSecret ||
        !safeEqual(request.headers.get('x-telegram-bot-api-secret-token'), tenantSecret.telegramWebhookSecret)) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }

    const body = await request.json();

    const message = body.message;
    if (!message || !message.text) {
      return NextResponse.json({ ok: true });
    }

    const text = message.text.trim();
    const chatId = String(message.chat.id);

    // Check if the command starts with /start
    if (text.startsWith('/start')) {
      const parts = text.split(' ');
      if (parts.length > 1) {
        const tokenVal = parts[1].trim();

        // Find the token in DB
        const linkToken = await prisma.telegramLinkToken.findFirst({
          where: {
            token: tokenVal,
            expiresAt: { gt: new Date() },
            customer: { tenantId }
          },
          include: { customer: true }
        });

        if (linkToken) {
          // Update Customer telegramChatId
          await prisma.customer.update({
            where: { id: linkToken.customerId },
            data: { telegramChatId: chatId }
          });

          // Delete the token so it can't be reused
          await prisma.telegramLinkToken.delete({
            where: { id: linkToken.id }
          });

          // Send confirmation message back to customer via Telegram API
          const tenant = await prisma.tenant.findUnique({
            where: { id: tenantId }
          });

          const botToken = tenant?.telegramBotToken;
          if (botToken) {
            const replyText = `✅ *Penautan Berhasil!*\n\nHalo *${linkToken.customer.name}*,\nAkun Anda berhasil ditautkan dengan bot notifikasi *${tenant.name}*.\n\nAnda akan menerima informasi tagihan, pemberitahuan isolir, dan status layanan langsung di sini.`;
            
            await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                text: replyText,
                parse_mode: 'Markdown'
              })
            });
          }
        } else {
          // Token invalid or expired
          const tenant = await prisma.tenant.findUnique({
            where: { id: tenantId }
          });
          const botToken = tenant?.telegramBotToken;
          if (botToken) {
            await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                text: `❌ *Tautan tidak valid atau telah kedaluwarsa.*\n\nSilakan buat kode penautan baru dari Portal Klien dan coba lagi.`,
                parse_mode: 'Markdown'
              })
            });
          }
        }
      } else {
        // Just /start without token
        const tenant = await prisma.tenant.findUnique({
          where: { id: tenantId }
        });
        const botToken = tenant?.telegramBotToken;
        if (botToken) {
          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: `👋 *Halo!*\n\nBot ini digunakan untuk mengirimkan notifikasi resmi dari *${tenant?.name || 'Light.Bill'}*.\n\nUntuk menghubungkan akun Anda, silakan masuk ke Portal Pelanggan, pilih profil Anda, lalu klik "Hubungkan Telegram".`,
              parse_mode: 'Markdown'
            })
          });
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error('[Telegram Webhook Error]', error);
    return serverError(error, 'api/telegram/webhook/[tenantId]');
  }
}

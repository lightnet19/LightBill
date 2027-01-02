import { tenantLocale } from '@/lib/tenant-zone';
import { say, isLanguage } from '@/lib/i18n';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { safeEqual } from '@/lib/payment/verify';
import { serverError } from '@/lib/http';
import { sendTelegramMessage } from '@/lib/telegram-engine';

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

    // Staff setting up notifications need the id of their chat or group ("/idchat@bot" in groups).
    if (/^\/idchat(@\w+)?$/i.test(text)) {
      const { language } = await tenantLocale(tenantId);
      await sendTelegramMessage(tenantId, chatId, say(language, `ID chat ini: ${chatId}`, `This chat's id: ${chatId}`));
      return NextResponse.json({ ok: true });
    }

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

          // Send confirmation message back to customer via Telegram API.
          // sendTelegramMessage retries unformatted when a name breaks Markdown.
          const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, language: true } });
          await sendTelegramMessage(tenantId, chatId, say(isLanguage(tenant?.language) ? tenant.language : 'id',
            `✅ *Penautan Berhasil!*\n\nHalo *${linkToken.customer.name}*,\nAkun Anda berhasil ditautkan dengan bot notifikasi *${tenant?.name}*.\n\nAnda akan menerima informasi tagihan, pemberitahuan isolir, dan status layanan langsung di sini.`,
            `✅ *Linked!*\n\nHello *${linkToken.customer.name}*,\nYour account is now linked to the notification bot of *${tenant?.name}*.\n\nYou will get your bills, suspension notices and service status here.`));
        } else {
          // Token invalid or expired
          const { language } = await tenantLocale(tenantId);
          await sendTelegramMessage(tenantId, chatId, say(language,
            `❌ *Tautan tidak valid atau telah kedaluwarsa.*\n\nSilakan buat kode penautan baru dari Portal Klien dan coba lagi.`,
            `❌ *This link is invalid or has expired.*\n\nPlease create a new one in the customer portal and try again.`));
        }
      } else {
        // Just /start without token
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, language: true } });
        const isp = tenant?.name || 'Light.Bill';
        await sendTelegramMessage(tenantId, chatId, say(isLanguage(tenant?.language) ? tenant.language : 'id',
          `👋 *Halo!*\n\nBot ini digunakan untuk mengirimkan notifikasi resmi dari *${isp}*.\n\nUntuk menghubungkan akun Anda, silakan masuk ke Portal Pelanggan, pilih profil Anda, lalu klik "Hubungkan Telegram".`,
          `👋 *Hello!*\n\nThis bot sends official notices from *${isp}*.\n\nTo link your account, sign in to the customer portal, open your profile and choose "Connect Telegram".`));
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[Telegram Webhook Error]', error);
    return serverError(error, 'api/telegram/webhook/[tenantId]');
  }
}

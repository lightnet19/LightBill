import { sendWhatsAppMessage, isWhatsAppReady, ensureWhatsAppSettings } from '@/lib/whatsapp-engine';
import { sendTelegramMessage } from '@/lib/telegram-engine';
import { sendEmail } from '@/lib/email-engine';
import prisma from '@/lib/prisma';

interface NotificationPayload {
  subject: string;
  text: string;
  html?: string;
}

/** The text holds names typed by the public: it must not become markup. */
function textToHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>');
}

/**
 * Mengirim notifikasi ke pelanggan dengan logika routing & fallback otomatis.
 */
export async function sendNotification(
  customerId: string,
  payload: NotificationPayload
): Promise<{ success: boolean; channelUsed: 'whatsapp' | 'telegram' | 'email' | 'none' }> {
  try {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: { tenant: true }
    });

    if (!customer) {
      console.error(`[Notification Service] Customer not found: ${customerId}`);
      return { success: false, channelUsed: 'none' };
    }

    const tenant = customer.tenant;
    const routing = tenant.notificationRouting || 'wa_primary_telegram_fallback';

    await ensureWhatsAppSettings(tenant.id);
    const hasWA = isWhatsAppReady(tenant.id) && customer.phone;
    const hasTelegram = customer.telegramChatId && tenant.telegramBotToken;
    const hasEmail = customer.email && tenant.emailProvider !== 'none';

    console.log(`[Notification Service] Routing for customer ${customer.name} (${customerId}): ${routing}`);
    console.log(`[Notification Service] Available channels - WA: ${!!hasWA}, Telegram: ${!!hasTelegram}, Email: ${!!hasEmail}`);

    const emailHtml = payload.html || textToHtml(payload.text);

    if (routing === 'wa_primary_telegram_fallback') {
      // 1. Jalur Utama: WhatsApp
      if (hasWA && customer.phone) {
        console.log(`[Notification Service] Trying WhatsApp primary...`);
        const sent = await sendWhatsAppMessage(tenant.id, customer.phone, payload.text);
        if (sent) {
          return { success: true, channelUsed: 'whatsapp' };
        }
        console.warn(`[Notification Service] WhatsApp delivery failed. Trying fallback...`);
      }

      // 2. Fallback Pertama: Telegram Bot
      if (hasTelegram && customer.telegramChatId) {
        console.log(`[Notification Service] Trying Telegram fallback...`);
        const sent = await sendTelegramMessage(tenant.id, customer.telegramChatId, payload.text);
        if (sent) {
          return { success: true, channelUsed: 'telegram' };
        }
        console.warn(`[Notification Service] Telegram delivery failed. Trying next fallback...`);
      }

      // 3. Fallback Kedua: Email
      if (hasEmail && customer.email) {
        console.log(`[Notification Service] Trying Email fallback...`);
        const sent = await sendEmail({
          tenantId: tenant.id,
          to: customer.email,
          subject: payload.subject,
          html: emailHtml
        });
        if (sent) {
          return { success: true, channelUsed: 'email' };
        }
      }
    } else if (routing === 'send_all') {
      let sentAny = false;
      const channels: ('whatsapp' | 'telegram' | 'email')[] = [];

      if (hasWA && customer.phone) {
        const sent = await sendWhatsAppMessage(tenant.id, customer.phone, payload.text);
        if (sent) {
          sentAny = true;
          channels.push('whatsapp');
        }
      }

      if (hasTelegram && customer.telegramChatId) {
        const sent = await sendTelegramMessage(tenant.id, customer.telegramChatId, payload.text);
        if (sent) {
          sentAny = true;
          channels.push('telegram');
        }
      }

      if (hasEmail && customer.email) {
        const sent = await sendEmail({
          tenantId: tenant.id,
          to: customer.email,
          subject: payload.subject,
          html: emailHtml
        });
        if (sent) {
          sentAny = true;
          channels.push('email');
        }
      }

      if (sentAny) {
        return { success: true, channelUsed: channels[0] };
      }
    }

    return { success: false, channelUsed: 'none' };
  } catch (error) {
    console.error('[Notification Service] Error routing notification:', error);
    return { success: false, channelUsed: 'none' };
  }
}

/**
 * Mengirim notifikasi langsung ke tujuan spesifik (biasanya untuk staf/admin).
 */
export async function sendDirectNotification(
  tenantId: string,
  targets: { phone?: string | null; email?: string | null; telegramChatId?: string | null },
  payload: NotificationPayload
): Promise<{ success: boolean; channelUsed: 'whatsapp' | 'telegram' | 'email' | 'none' }> {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId }
    });

    if (!tenant) {
      console.error(`[Notification Service] Tenant not found: ${tenantId}`);
      return { success: false, channelUsed: 'none' };
    }

    await ensureWhatsAppSettings(tenantId);
    const hasWA = isWhatsAppReady(tenantId) && targets.phone;
    const hasTelegram = targets.telegramChatId && tenant.telegramBotToken;
    const hasEmail = targets.email && tenant.emailProvider !== 'none';

    const emailHtml = payload.html || textToHtml(payload.text);

    // Coba kirim via WhatsApp
    if (hasWA && targets.phone) {
      const sent = await sendWhatsAppMessage(tenantId, targets.phone, payload.text);
      if (sent) return { success: true, channelUsed: 'whatsapp' };
    }

    // Coba kirim via Telegram
    if (hasTelegram && targets.telegramChatId) {
      const sent = await sendTelegramMessage(tenantId, targets.telegramChatId, payload.text);
      if (sent) return { success: true, channelUsed: 'telegram' };
    }

    // Coba kirim via Email
    if (hasEmail && targets.email) {
      const sent = await sendEmail({
        tenantId,
        to: targets.email,
        subject: payload.subject,
        html: emailHtml
      });
      if (sent) return { success: true, channelUsed: 'email' };
    }

    return { success: false, channelUsed: 'none' };
  } catch (error) {
    console.error('[Notification Service] Error sending direct notification:', error);
    return { success: false, channelUsed: 'none' };
  }
}

import { randomBytes } from 'crypto';
import prisma from './prisma';

const TIMEOUT_MS = 15_000;

/**
 * Mengirim pesan teks ke Telegram Chat ID spesifik menggunakan Bot Token tenant.
 */
export async function sendTelegramMessage(
  tenantId: string,
  chatId: string,
  text: string
): Promise<boolean> {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId }
    });

    const botToken = tenant?.telegramBotToken;
    if (!botToken) {
      console.warn(`[Telegram Engine] Bot token not found for tenant: ${tenantId}`);
      return false;
    }

    const send = (markdown: boolean) => fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, ...(markdown ? { parse_mode: 'Markdown' } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    let response = await send(true);
    // Telegram refuses text with an unpaired _ or * (a username, for one).
    // Unformatted text is better than no message.
    if (response.status === 400) response = await send(false);

    const data = await response.json();
    if (!response.ok || !data.ok) {
      console.error(`[Telegram Engine] Failed to send message to ${chatId}:`, data);
      return false;
    }

    return true;
  } catch (error) {
    console.error('[Telegram Engine] Error sending message:', error);
    return false;
  }
}

/**
 * Mendaftarkan / mengatur webhook bot Telegram agar mengarah ke endpoint dynamic route aplikasi.
 */
export async function setupTelegramWebhook(
  tenantId: string,
  botToken: string,
  appUrl: string
): Promise<boolean> {
  try {
    const webhookUrl = `${appUrl}/api/telegram/webhook/${tenantId}`;
    console.log(`[Telegram Webhook Setup] Setting webhook for tenant ${tenantId} to: ${webhookUrl}`);
    // Telegram sends this value in X-Telegram-Bot-Api-Secret-Token on every
    // call; the webhook route rejects requests without it.
    const secretToken = randomBytes(32).toString('hex');

    const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secretToken,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const data = await response.json();
    if (!response.ok || !data.ok) {
      console.error(`[Telegram Webhook Setup] Failed to set webhook:`, data);
      return false;
    }

    await prisma.tenant.update({ where: { id: tenantId }, data: { telegramWebhookSecret: secretToken } });
    console.log(`[Telegram Webhook Setup] Webhook set successfully for tenant ${tenantId}`);
    return true;
  } catch (error) {
    console.error('[Telegram Webhook Setup] Error:', error);
    return false;
  }
}

/**
 * Menghapus webhook bot Telegram.
 */
export async function deleteTelegramWebhook(botToken: string): Promise<boolean> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/deleteWebhook`, {
      method: 'POST',
    });

    const data = await response.json();
    if (!response.ok || !data.ok) {
      console.error(`[Telegram Webhook Delete] Failed to delete webhook:`, data);
      return false;
    }

    console.log(`[Telegram Webhook Delete] Webhook deleted successfully:`, data);
    return true;
  } catch (error) {
    console.error('[Telegram Webhook Delete] Error:', error);
    return false;
  }
}

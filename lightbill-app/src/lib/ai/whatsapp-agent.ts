/**
 * Glue between an incoming WhatsApp message and the AI agent: ISP settings,
 * usage limits, history, saving the reply and handing over to staff.
 *
 * Returns { handled: false } whenever the agent should not or could not
 * answer (switched off, daily budget spent, AI service down), so the caller
 * falls back to the number-menu bot. An empty reply means staff answered while
 * the agent was still thinking: nothing is sent. It never throws.
 */
import { say, isLanguage, type Language } from '@/lib/i18n';
import { zoneOf } from '@/lib/tenant-zone';
import prisma from '@/lib/prisma';
import { rateLimitShared } from '@/lib/rate-limit';
import { getServerBaseUrl } from '@/lib/server-url';
import { errorMessage } from '@/lib/errors';
import { heldByStaff } from '@/lib/chat-conversation';
import { alertChatWaiting } from '@/lib/staff-alerts';
import { AiProviderError, createAiProvider, type AiProvider } from './provider';
import { runAgent } from './agent';

export type AgentOutcome = { handled: false } | { handled: true; reply: string; handedOff: boolean };

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const HISTORY_LIMIT = 10;

const limitReply = (lang: Language) => say(lang,
  'Kak, pesan kita hari ini sudah cukup banyak untuk saya tangani sendiri. Saya teruskan ke tim kami ya, mereka akan membalas di sini.',
  'We have exchanged quite a few messages today, more than I can handle on my own. I am passing you to our team; they will reply here.');

/** Test seam: replaces the real provider (which calls the AI service). */
let providerOverride: ((config: { provider: string; model: string; apiKey: string; baseUrl?: string | null }) => AiProvider) | null = null;
export function setAiProviderFactoryForTests(f: typeof providerOverride) { providerOverride = f; }

export async function agentReply(
  customer: { id: string; tenantId: string; name: string },
  conversationId: string,
  text: string,
  log: (line: string) => void = () => {},
): Promise<AgentOutcome> {
  const startedAt = new Date();
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: customer.tenantId },
      select: {
        name: true, timezone: true, currency: true, language: true, lnbServerUrl: true, paymentGateway: true,
        aiAgentEnabled: true, aiProvider: true, aiModel: true, aiApiKey: true, aiBaseUrl: true,
        aiPersonaName: true, aiInfo: true, aiHourlyLimit: true, aiDailyLimit: true,
      },
    });
    if (!tenant?.aiAgentEnabled || !tenant.aiApiKey || !tenant.aiModel) return { handled: false };
    const lang: Language = isLanguage(tenant.language) ? tenant.language : 'id';
    const assistant = tenant.aiPersonaName?.trim() || say(lang, 'Asisten', 'Assistant');

    // Daily budget per ISP: when spent, the cheaper menu bot answers.
    const daily = await rateLimitShared(`ai-agent:tenant:${customer.tenantId}`, tenant.aiDailyLimit, DAY);
    if (!daily.success) {
      log(`[AI] Batas harian ISP tercapai, memakai bot menu.`);
      return { handled: false };
    }
    // Per customer per hour: past it, a person takes over (and no AI call is made).
    const hourly = await rateLimitShared(`ai-agent:customer:${customer.id}`, tenant.aiHourlyLimit, HOUR);
    if (!hourly.success) {
      const reply = limitReply(lang);
      await handOver(customer, conversationId, 'Pelanggan melewati batas pesan AI per jam.', reply, assistant);
      return { handled: true, reply, handedOff: true };
    }

    const messages = await prisma.chatMessage.findMany({
      where: { conversationId, senderType: { in: ['customer', 'bot', 'staff'] } },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
      select: { senderType: true, content: true },
    });
    const history: { role: 'user' | 'assistant'; text: string }[] = [];
    for (const m of messages.reverse()) {
      const role = m.senderType === 'customer' ? 'user' : 'assistant';
      const last = history.at(-1);
      if (last && last.role === role) last.text += `\n${m.content}`;
      else history.push({ role, text: m.content });
    }
    // The engine saves the customer's message before calling us; make sure it is the last turn.
    if (history.at(-1)?.role !== 'user' || !history.at(-1)!.text.endsWith(text)) history.push({ role: 'user', text });

    const config = { provider: tenant.aiProvider, model: tenant.aiModel, apiKey: tenant.aiApiKey, baseUrl: tenant.aiBaseUrl };
    const result = await runAgent({
      provider: (providerOverride ?? createAiProvider)(config),
      tools: {
        tenantId: customer.tenantId,
        customerId: customer.id,
        timezone: zoneOf(tenant),
        currency: tenant.currency,
        language: lang,
        baseUrl: getServerBaseUrl(null, tenant),
        paymentGateway: tenant.paymentGateway,
      },
      isp: { name: tenant.name, personaName: tenant.aiPersonaName, info: tenant.aiInfo, language: lang },
      customerName: customer.name,
      history,
      onTool: (name) => {
        // Audit trail of what the agent did; no message text or personal data.
        prisma.activityLog.create({ data: { tenantId: customer.tenantId, action: 'ai_agent_tool', detail: `${name} untuk pelanggan ${customer.id}` } }).catch(() => {});
      },
    });

    if (await prisma.chatConversation.count({ where: { id: conversationId, staffActiveAt: { gte: startedAt } } })) {
      log('[AI] Staf sudah membalas lebih dulu; jawaban agen tidak dikirim.');
      return { handled: true, reply: '', handedOff: false };
    }
    await prisma.chatMessage.create({
      data: { conversationId, senderType: 'bot', senderName: assistant, content: result.reply, contentType: 'text' },
    });
    if (result.handoff) await handOver(customer, conversationId, result.handoff.summary, null, assistant);
    return { handled: true, reply: result.reply, handedOff: !!result.handoff };
  } catch (err) {
    log(`[AI] Agen gagal, memakai bot menu: ${errorMessage(err)}`);
    // The menu bot answers quietly, so keep a count the dashboard can show.
    await prisma.activityLog.create({
      data: { tenantId: customer.tenantId, action: 'ai_agent_failed', detail: err instanceof AiProviderError ? err.message.slice(0, 200) : 'Galat di aplikasi (lihat log mesin WhatsApp).' },
    }).catch(() => {});
    return { handled: false };
  }
}

/** From now on staff answer: the same "livechat" mode the menu bot uses. */
async function handOver(customer: { id: string; tenantId: string }, conversationId: string, summary: string, notice: string | null, assistant: string) {
  if (notice) {
    await prisma.chatMessage.create({ data: { conversationId, senderType: 'bot', senderName: assistant, content: notice, contentType: 'text' } });
  }
  await prisma.chatMessage.create({
    data: { conversationId, senderType: 'system', senderName: 'Sistem', content: `Diteruskan ke staf oleh asisten. Ringkasan: ${summary}`, contentType: 'text' },
  });
  await prisma.chatConversation.update({
    where: { id: conversationId },
    data: { ...heldByStaff(), unreadByStaff: { increment: 1 }, lastMessageAt: new Date() },
  });
  await prisma.activityLog.create({
    data: { tenantId: customer.tenantId, action: 'ai_agent_handoff', detail: `Percakapan pelanggan ${customer.id} diteruskan ke staf` },
  });
  void alertChatWaiting(conversationId, summary);
}

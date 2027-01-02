/**
 * Tells staff about things that wait for a person, since nobody keeps the app
 * open all day: a chat handed over, a new ticket, a ticket assigned to them,
 * and whatever is still unanswered after a while. Each ISP chooses who hears
 * what, by WhatsApp (a number or a group) or Telegram (a chat or a group).
 * Sending never fails or delays the work that caused it.
 */
import { say, type Language } from '@/lib/i18n';
import prisma from '@/lib/prisma';
import { localeOf } from '@/lib/tenant-zone';
import { getServerBaseUrl } from '@/lib/server-url';
import { rateLimitShared } from '@/lib/rate-limit';
import { sendWhatsAppMessage } from '@/lib/whatsapp-engine';
import { sendTelegramMessage } from '@/lib/telegram-engine';
import { ticketCode } from '@/lib/codes';
import { waNumber } from '@/lib/phone-format';
import { pushToStaff } from '@/lib/push';
import { Action, can } from '@/lib/permissions';

export const ALERT_KINDS = ['chat', 'gangguan', 'tagihan', 'lainnya'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export const ALERT_CHANNELS = ['whatsapp', 'telegram'] as const;

export interface AlertRecipient {
  name: string;
  channel: (typeof ALERT_CHANNELS)[number];
  /** WhatsApp number or group id (…@g.us), or Telegram chat id. */
  to: string;
  kinds: AlertKind[];
  /** Also told when something is still unanswered. */
  escalation: boolean;
}
export interface StaffAlertConfig { recipients: AlertRecipient[]; escalateMinutes: number }

const MAX_RECIPIENTS = 20;
const HOUR = 60 * 60 * 1000;
/** A ceiling per ISP, so a flood of tickets cannot get the number blocked. */
const PER_HOUR = 60;
const CHAT_REPEAT = 30 * 60 * 1000;

/** A clean configuration, or why it cannot be saved. */
export function validateStaffAlerts(raw: unknown): StaffAlertConfig | string {
  const r = (raw ?? {}) as { recipients?: unknown; escalateMinutes?: unknown };
  const minutes = r.escalateMinutes ?? 0;
  if (!Number.isInteger(minutes) || (minutes as number) < 0 || (minutes as number) > 1440) return 'Waktu eskalasi harus 0–1440 menit.';
  if (!Array.isArray(r.recipients) || r.recipients.length > MAX_RECIPIENTS) return 'Penerima pemberitahuan maksimal 20.';
  const recipients: AlertRecipient[] = [];
  for (const item of r.recipients as Record<string, unknown>[]) {
    const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 60) : '';
    const channel = ALERT_CHANNELS.find((c) => c === item?.channel);
    const to = typeof item?.to === 'string' ? item.to.trim() : '';
    if (!name || !channel || !to) return 'Isi nama, saluran, dan tujuan setiap penerima.';
    const valid = channel === 'telegram' ? /^-?\d{4,20}$/.test(to) : /^[\d-]{5,40}@g\.us$/.test(to) || /^\+?[\d\s().-]{7,20}$/.test(to);
    if (!valid) return channel === 'telegram' ? 'ID chat Telegram berupa angka (grup diawali tanda minus).' : 'Tujuan WhatsApp berupa nomor atau ID grup.';
    const kinds = ALERT_KINDS.filter((k) => Array.isArray(item.kinds) && item.kinds.includes(k));
    const escalation = item.escalation === true;
    if (!kinds.length && !escalation) return 'Pilih minimal satu jenis pemberitahuan untuk setiap penerima.';
    recipients.push({ name, channel, to, kinds, escalation });
  }
  return { recipients, escalateMinutes: minutes as number };
}

export function parseStaffAlerts(json: string | null | undefined): StaffAlertConfig {
  try {
    const parsed = validateStaffAlerts(JSON.parse(json || '{}'));
    if (typeof parsed !== 'string') return parsed;
  } catch { /* unreadable or empty: nobody is configured */ }
  return { recipients: [], escalateMinutes: 0 };
}

const TENANT = { id: true, name: true, phone: true, country: true, timezone: true, currency: true, language: true, lnbServerUrl: true, staffAlerts: true } as const;
const tenantOf = (id: string) => prisma.tenant.findUnique({ where: { id }, select: TENANT });
type Tenant = NonNullable<Awaited<ReturnType<typeof tenantOf>>>;
const linkTo = (tenant: Tenant, path: string) => `${getServerBaseUrl(null, tenant)}${path}`;
const short = (text: string) => { const one = text.replace(/\s+/g, ' ').trim(); return one.length > 200 ? `${one.slice(0, 199)}…` : one; };

async function deliver(tenant: Tenant, targets: Pick<AlertRecipient, 'channel' | 'to'>[], text: string): Promise<number> {
  let sent = 0;
  for (const target of targets) {
    if (!(await rateLimitShared(`staff-alert:${tenant.id}`, PER_HOUR, HOUR)).success) break;
    const ok = target.channel === 'telegram'
      ? await sendTelegramMessage(tenant.id, target.to, text)
      : await sendWhatsAppMessage(tenant.id, target.to, text).catch(() => false);
    if (ok) sent++;
  }
  return sent;
}

/** Whose phones ring for each kind; nothing to set up beyond allowing notifications. */
const PUSH_ROLES: Record<AlertKind | 'eskalasi', string[]> = {
  chat: ['owner', 'admin', 'noc', 'kasir', 'teknisi', 'kolektor'].filter((role) => can(role, Action.USE_LIVECHAT)),
  gangguan: ['owner', 'admin', 'noc', 'teknisi'],
  tagihan: ['owner', 'admin', 'kasir'],
  lainnya: ['owner', 'admin'],
  eskalasi: ['owner', 'admin'],
};

/** The message as a notification: its first line, the rest, and the page its link opens. */
function asPush(text: string, tag: string) {
  const lines = text.split('\n').filter(Boolean);
  const link = lines.at(-1)?.startsWith('http') ? lines.pop()! : '';
  return { title: lines[0].replace(/\*/g, ''), body: lines.slice(1).join('\n'), url: link ? new URL(link).pathname : '/dashboard', tag };
}

/** To everyone who asked for this kind of event, and to the devices of the staff it concerns. */
async function announce(tenant: Tenant, kind: AlertKind, tag: string, text: (lang: Language) => string): Promise<number> {
  const targets = parseStaffAlerts(tenant.staffAlerts).recipients.filter((r) => r.kinds.includes(kind));
  const message = text(localeOf(tenant).language);
  const [pushed, sent] = await Promise.all([
    pushToStaff(tenant.id, { roles: PUSH_ROLES[kind] }, asPush(message, tag)),
    deliver(tenant, targets, message),
  ]);
  return pushed + sent;
}

const quietly = (work: Promise<unknown>) => work.then(() => {}, (err) => console.error('[Staff alert]', err));

/** A customer is waiting for a person in live chat. Said once per half hour, and not while staff are answering. */
export function alertChatWaiting(conversationId: string, summary: string): Promise<void> {
  return quietly((async () => {
    const conversation = await prisma.chatConversation.findUnique({
      where: { id: conversationId },
      select: { tenantId: true, customer: { select: { name: true } } },
    });
    if (!conversation) return;
    const tenant = await tenantOf(conversation.tenantId);
    if (!tenant) return;
    const answering = await prisma.chatMessage.count({ where: { conversationId, senderType: 'staff', createdAt: { gte: new Date(Date.now() - CHAT_REPEAT) } } });
    if (answering || !(await rateLimitShared(`staff-chat:${conversationId}`, 1, CHAT_REPEAT)).success) return;
    const name = conversation.customer.name;
    await announce(tenant, 'chat', `chat:${conversationId}`, (lang) => say(lang,
      `💬 *Pelanggan menunggu balasan*\n${name}\n${short(summary)}\n\n${linkTo(tenant, '/dashboard/livechat')}`,
      `💬 *A customer is waiting for a reply*\n${name}\n${short(summary)}\n\n${linkTo(tenant, '/dashboard/livechat')}`));
  })());
}

const kindOfTicket = (category: string): AlertKind => category === 'GANGGUAN' ? 'gangguan' : category === 'TAGIHAN' ? 'tagihan' : 'lainnya';

const ticketOf = (id: string) => prisma.ticket.findUnique({
  where: { id },
  select: { id: true, tenantId: true, subject: true, category: true, customer: { select: { name: true, address: true } } },
});

export function alertNewTicket(ticketId: string): Promise<void> {
  return quietly((async () => {
    const t = await ticketOf(ticketId);
    const tenant = t && await tenantOf(t.tenantId);
    if (!t || !tenant) return;
    await announce(tenant, kindOfTicket(t.category), `ticket:${t.id}`, (lang) => say(lang,
      `🎫 *Tiket baru ${ticketCode(t.id)}* (${t.category})\n${t.customer.name}\n${short(t.subject)}\n\n${linkTo(tenant, '/dashboard/tickets')}`,
      `🎫 *New ticket ${ticketCode(t.id)}* (${t.category})\n${t.customer.name}\n${short(t.subject)}\n\n${linkTo(tenant, '/dashboard/tickets')}`));
  })());
}

/** To the technician a ticket was given to, on the contacts of their own account. */
export function alertAssigned(ticketId: string, staffId: string): Promise<void> {
  return quietly((async () => {
    const t = await ticketOf(ticketId);
    const tenant = t && await tenantOf(t.tenantId);
    const staff = t && await prisma.staff.findFirst({ where: { id: staffId, tenantId: t.tenantId, isActive: true }, select: { phone: true, telegramChatId: true } });
    if (!t || !tenant || !staff) return;
    const targets: Pick<AlertRecipient, 'channel' | 'to'>[] = [
      ...(staff.phone ? [{ channel: 'whatsapp' as const, to: staff.phone }] : []),
      ...(staff.telegramChatId ? [{ channel: 'telegram' as const, to: staff.telegramChatId }] : []),
    ];
    const lang = localeOf(tenant).language;
    const where = t.customer.address ? `\n${short(t.customer.address)}` : '';
    const message = say(lang,
      `🛠️ *Tiket ${ticketCode(t.id)} ditugaskan kepada Anda*\n${t.customer.name}${where}\n${short(t.subject)}\n\n${linkTo(tenant, '/dashboard/tickets')}`,
      `🛠️ *Ticket ${ticketCode(t.id)} is assigned to you*\n${t.customer.name}${where}\n${short(t.subject)}\n\n${linkTo(tenant, '/dashboard/tickets')}`);
    await Promise.all([pushToStaff(tenant.id, { staffId }, asPush(message, `ticket:${t.id}`)), deliver(tenant, targets, message)]);
  })());
}

const ESCALATED = 'staff_alert_escalated';

/** Run by the cron: open tickets and chats nobody has answered within the ISP's limit. Each is raised once. */
export async function escalateWaiting(now = new Date()): Promise<number> {
  let raised = 0;
  const tenants = await prisma.tenant.findMany({ where: { staffAlerts: { not: null } }, select: TENANT });
  for (const tenant of tenants) {
    try {
      const config = parseStaffAlerts(tenant.staffAlerts);
      if (!config.escalateMinutes) continue;
      const chosen = config.recipients.filter((r) => r.escalation);
      // Nobody picked for it: the ISP's own number.
      const targets = chosen.length ? chosen : tenant.phone ? [{ channel: 'whatsapp' as const, to: tenant.phone }] : [];
      const cutoff = new Date(now.getTime() - config.escalateMinutes * 60 * 1000);
      // Older than a day is a backlog, not news.
      const oldest = new Date(cutoff.getTime() - 24 * HOUR);
      const lang = localeOf(tenant).language;
      const raise = async (key: string, text: string) => {
        if (await prisma.activityLog.count({ where: { tenantId: tenant.id, action: ESCALATED, detail: key } })) return;
        const [pushed, sent] = await Promise.all([
          pushToStaff(tenant.id, { roles: PUSH_ROLES.eskalasi }, asPush(text, key)),
          deliver(tenant, targets, text),
        ]);
        if (!pushed && !sent) return;
        await prisma.activityLog.create({ data: { tenantId: tenant.id, action: ESCALATED, detail: key } });
        raised++;
      };

      const tickets = await prisma.ticket.findMany({
        where: { tenantId: tenant.id, status: 'OPEN', createdAt: { lt: cutoff, gte: oldest } },
        select: { id: true, subject: true, customer: { select: { name: true } } },
        take: 20,
      });
      for (const t of tickets) {
        await raise(`ticket:${t.id}`, say(lang,
          `⏰ *Tiket ${ticketCode(t.id)} belum ditanggapi* (${config.escalateMinutes} menit)\n${t.customer.name}\n${short(t.subject)}\n\n${linkTo(tenant, '/dashboard/tickets')}`,
          `⏰ *Ticket ${ticketCode(t.id)} has had no response* (${config.escalateMinutes} minutes)\n${t.customer.name}\n${short(t.subject)}\n\n${linkTo(tenant, '/dashboard/tickets')}`));
      }

      const chats = await prisma.chatConversation.findMany({
        where: { tenantId: tenant.id, subject: 'livechat', lastMessageAt: { gte: oldest } },
        select: { id: true, customer: { select: { name: true } }, messages: { where: { senderType: { in: ['customer', 'staff'] } }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, senderType: true, content: true, createdAt: true } } },
        take: 50,
      });
      for (const c of chats) {
        // Waiting since the first customer message after the last staff one.
        const answered = c.messages.findIndex((m) => m.senderType === 'staff');
        const waiting = (answered === -1 ? c.messages : c.messages.slice(0, answered)).at(-1);
        if (!waiting || waiting.createdAt >= cutoff || waiting.createdAt < oldest) continue;
        await raise(`chat:${waiting.id}`, say(lang,
          `⏰ *Chat belum dibalas* (${config.escalateMinutes} menit)\n${c.customer.name}\n${short(waiting.content)}\n\n${linkTo(tenant, '/dashboard/livechat')}`,
          `⏰ *A chat has had no reply* (${config.escalateMinutes} minutes)\n${c.customer.name}\n${short(waiting.content)}\n\n${linkTo(tenant, '/dashboard/livechat')}`));
      }
    } catch (err) {
      console.error(`[Staff alert] eskalasi ${tenant.id}:`, err);
    }
  }
  return raised;
}

/** Whether this number is a colleague's: the bot must not answer them as an unknown customer. */
export async function isStaffNumber(tenantId: string, number: string): Promise<boolean> {
  const tenant = await tenantOf(tenantId);
  if (!tenant) return false;
  const staff = await prisma.staff.findMany({ where: { tenantId, phone: { not: null } }, select: { phone: true } });
  const known = [
    ...parseStaffAlerts(tenant.staffAlerts).recipients.filter((r) => r.channel === 'whatsapp' && !r.to.endsWith('@g.us')).map((r) => r.to),
    ...staff.map((s) => s.phone!),
  ];
  const wanted = waNumber(number, tenant.country);
  return known.some((phone) => waNumber(phone, tenant.country) === wanted);
}

/** "Send a test" in the settings. */
export async function sendTestAlert(tenantId: string, recipient: Pick<AlertRecipient, 'channel' | 'to'>): Promise<boolean> {
  const tenant = await tenantOf(tenantId);
  if (!tenant) return false;
  return (await deliver(tenant, [recipient], say(localeOf(tenant).language,
    `✅ Uji pemberitahuan staf dari ${tenant.name}.`,
    `✅ Test of staff notifications from ${tenant.name}.`))) === 1;
}

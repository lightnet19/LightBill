/**
 * Proactive outage notices. Staff confirm each send; the server composes the
 * message from a fixed template (staff never type free text to customers),
 * and delivery goes through the existing blast queue, so the anti-ban limits
 * (random delays, batches and cooldowns, daily cap) apply unchanged.
 */
import { say, intlLocale, type Language } from '@/lib/i18n';
import { phoneNumbers } from '@/lib/phone-format';
import { tenantLocale } from '@/lib/tenant-zone';
import prisma from '@/lib/prisma';
import { affectedWhere, type IncidentScope } from '@/lib/network-incidents';

export type NoticeKind = 'start' | 'resolved';

/**
 * More recipients than this are refused rather than sent in part: a router
 * outage can reach thousands, and a half-sent notice (the blast pauses at the
 * daily cap) is worse than none. The incident still answers the agent.
 */
export const MAX_NOTICE_RECIPIENTS = 500;

export interface Recipient { customerId: string; name: string; phone: string }

/**
 * Customers to tell: those under the incident's target whose service is
 * active (an isolated customer is offline for billing, not for the outage) and
 * who have a usable number. One message per number, however many accounts share it.
 */
export async function noticeRecipients(
  tenantId: string,
  incident: { scope: string; routerId: string | null; odcId: string | null; odpId: string | null },
): Promise<{ recipients: Recipient[]; skippedNoPhone: number; skippedInactive: number }> {
  const id = (incident.routerId ?? incident.odcId ?? incident.odpId)!;
  const customers = await prisma.customer.findMany({
    where: affectedWhere(tenantId, { scope: incident.scope as IncidentScope, id }),
    select: { id: true, name: true, phone: true, status: true },
    orderBy: { name: 'asc' },
  });
  const { country } = await tenantLocale(tenantId);
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  let skippedNoPhone = 0;
  let skippedInactive = 0;
  for (const c of customers) {
    if (c.status !== 'active') { skippedInactive++; continue; }
    const phone = phoneNumbers(c.phone, country)[0];
    if (!phone) { skippedNoPhone++; continue; }
    if (seen.has(phone)) continue;
    seen.add(phone);
    recipients.push({ customerId: c.id, name: c.name, phone });
  }
  return { recipients, skippedNoPhone, skippedInactive };
}

/** Free text from staff goes into a customer's chat: one line, no control characters. */
export const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

const clock = (d: Date, tz: string, lang: Language) => d.toLocaleString(intlLocale(lang), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz });

export function noticeMessage(
  kind: NoticeKind,
  p: { isp: string; timezone: string; language?: Language; customerName: string; title: string; estimatedEnd: Date | null },
): string {
  const lang = p.language ?? 'id';
  const name = oneLine(p.customerName) || say(lang, 'Pelanggan', 'Customer');
  const title = oneLine(p.title);
  const isp = oneLine(p.isp);
  const greeting = say(lang, `Halo ${name}, ini pesan otomatis dari ${isp}.`, `Hello ${name}, this is an automatic message from ${isp}.`);
  if (kind === 'resolved') {
    return [
      greeting,
      '',
      say(lang, `Gangguan "${title}" di area Anda sudah ditangani, jadi internet seharusnya sudah kembali normal.`, `The outage "${title}" in your area has been dealt with, so your internet should be back to normal.`),
      say(lang, 'Bila masih bermasalah, balas pesan ini dan kami bantu. Terima kasih atas kesabarannya.', 'If you still have a problem, reply to this message and we will help. Thank you for your patience.'),
    ].join('\n');
  }
  // An estimate that has passed would tell customers the outage is over.
  const eta = p.estimatedEnd && p.estimatedEnd.getTime() > Date.now()
    ? say(lang, `Perkiraan selesai: ${clock(p.estimatedEnd, p.timezone, lang)}.`, `Expected to be fixed: ${clock(p.estimatedEnd, p.timezone, lang)}.`)
    : say(lang, 'Perkiraan selesai belum dapat kami pastikan.', 'We cannot give an estimated time yet.');
  return [
    greeting,
    '',
    say(lang,
      `Saat ini ada gangguan "${title}" di area Anda, sehingga internet bisa lambat atau terputus. Tim kami sedang menanganinya. ${eta}`,
      `There is an outage "${title}" in your area, so your internet may be slow or cut off. Our team is working on it. ${eta}`),
    say(lang, 'Mohon maaf atas ketidaknyamanannya. Anda tidak perlu membalas pesan ini; kami kabari lagi bila sudah pulih.', 'Sorry for the trouble. There is no need to reply; we will tell you when it is fixed.'),
  ].join('\n');
}

/**
 * Proactive outage notices. Staff confirm each send; the server composes the
 * message from a fixed template (staff never type free text to customers),
 * and delivery goes through the existing blast queue, so the anti-ban limits
 * (random delays, batches and cooldowns, daily cap) apply unchanged.
 */
import { phoneNumbers } from '@/lib/phone';
import prisma from '@/lib/prisma';
import { appTimezone } from '@/lib/time';
import { affectedWhere, type IncidentScope } from '@/lib/network-incidents';

export type NoticeKind = 'start' | 'resolved';

/**
 * More recipients than this are refused rather than sent in part: a router
 * outage can reach thousands, and a half-sent notice (the blast pauses at the
 * daily cap) is worse than none. The incident still answers the agent.
 */
export const MAX_NOTICE_RECIPIENTS = 500;

export interface Recipient { customerId: string; name: string; phone: string }

/** Digits only, local 0 prefix turned into 62, as the WhatsApp engine addresses numbers. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const p = phoneNumbers(raw)[0] ?? raw.replace(/[^0-9]/g, '');
  return p.length >= 9 && p.length <= 15 ? p : null;
}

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
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  let skippedNoPhone = 0;
  let skippedInactive = 0;
  for (const c of customers) {
    if (c.status !== 'active') { skippedInactive++; continue; }
    const phone = normalizePhone(c.phone);
    if (!phone) { skippedNoPhone++; continue; }
    if (seen.has(phone)) continue;
    seen.add(phone);
    recipients.push({ customerId: c.id, name: c.name, phone });
  }
  return { recipients, skippedNoPhone, skippedInactive };
}

/** Free text from staff goes into a customer's chat: one line, no control characters. */
export const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

const clock = (d: Date) => d.toLocaleString('id-ID', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: appTimezone() });

export function noticeMessage(
  kind: NoticeKind,
  p: { isp: string; customerName: string; title: string; estimatedEnd: Date | null },
): string {
  const name = oneLine(p.customerName) || 'Pelanggan';
  const title = oneLine(p.title);
  const isp = oneLine(p.isp);
  if (kind === 'resolved') {
    return [
      `Halo ${name}, ini pesan otomatis dari ${isp}.`,
      '',
      `Gangguan "${title}" di area Anda sudah ditangani, jadi internet seharusnya sudah kembali normal.`,
      'Bila masih bermasalah, balas pesan ini dan kami bantu. Terima kasih atas kesabarannya.',
    ].join('\n');
  }
  // An estimate that has passed would tell customers the outage is over.
  const eta = p.estimatedEnd && p.estimatedEnd.getTime() > Date.now() ? `Perkiraan selesai: ${clock(p.estimatedEnd)}.` : 'Perkiraan selesai belum dapat kami pastikan.';
  return [
    `Halo ${name}, ini pesan otomatis dari ${isp}.`,
    '',
    `Saat ini ada gangguan "${title}" di area Anda, sehingga internet bisa lambat atau terputus. Tim kami sedang menanganinya. ${eta}`,
    'Mohon maaf atas ketidaknyamanannya. Anda tidak perlu membalas pesan ini; kami kabari lagi bila sudah pulih.',
  ].join('\n');
}

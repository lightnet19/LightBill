import type { Language } from '@/lib/i18n';
import { localeOf } from '@/lib/tenant-zone';
import prisma from '@/lib/prisma';
import { signToken, verifyToken } from '@/lib/jwt';

export interface AuthClient {
  id: string;
  name: string;
  pppoeUser: string;
  phone: string;
  tenantId: string;
  /** The ISP's timezone. */
  timezone: string;
  country: string;
  currency: string;
  language: Language;
}

const CLIENT_TOKEN_TYPE = 'client';
const CLIENT_TOKEN_TTL = '30d';

/**
 * Issue a signed customer-portal token. The payload is typed so a client token
 * can never be accepted as a staff token and vice versa (staff tokens carry
 * type 'staff' and are resolved against the Staff table).
 */
export async function signClientToken(customerId: string, tenantId: string, version = 0): Promise<string> {
  return signToken({ type: CLIENT_TOKEN_TYPE, cid: customerId, tid: tenantId, ver: version }, CLIENT_TOKEN_TTL);
}

export async function getAuthClient(request: Request): Promise<AuthClient | null> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const payload = await verifyToken(authHeader.slice(7));
    if (!payload || payload.type !== CLIENT_TOKEN_TYPE) return null;
    if (typeof payload.cid !== 'string' || typeof payload.tid !== 'string') return null;

    const customer = await prisma.customer.findFirst({
      where: { id: payload.cid, tenantId: payload.tid },
      include: { tenant: { select: { timezone: true, country: true, currency: true, language: true } } },
    });
    if (!customer) return null;
    // Revoked by bumping Customer.clientTokenVersion (e.g. phone number changed).
    if ((typeof payload.ver === 'number' ? payload.ver : 0) !== customer.clientTokenVersion) return null;

    return {
      id: customer.id,
      name: customer.name,
      pppoeUser: customer.pppoeUser || '',
      phone: customer.phone || '',
      tenantId: customer.tenantId,
      ...localeOf(customer.tenant),
    };
  } catch {
    return null;
  }
}

export function unauthorizedClient() {
  return Response.json({ error: 'Unauthorized Client' }, { status: 401 });
}

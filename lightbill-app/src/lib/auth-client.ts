import prisma from '@/lib/prisma';

export interface AuthClient {
  id: string;
  name: string;
  pppoeUser: string;
  phone: string;
  tenantId: string;
}

export async function getAuthClient(request: Request): Promise<AuthClient | null> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const token = authHeader.slice(7);
    const decoded = Buffer.from(token, 'base64').toString();
    if (!decoded.startsWith('client_')) return null;
    
    // Format is client_customerId:tenantId
    const [clientPart, tenantId] = decoded.split(':');
    const customerId = clientPart.replace('client_', '');
    
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, tenantId },
    });
    if (!customer) return null;
    
    return {
      id: customer.id,
      name: customer.name,
      pppoeUser: customer.pppoeUser || '',
      phone: customer.phone || '',
      tenantId: customer.tenantId
    };
  } catch {
    return null;
  }
}

export function unauthorizedClient() {
  return Response.json({ error: 'Unauthorized Client' }, { status: 401 });
}

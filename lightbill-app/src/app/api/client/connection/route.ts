import { NextRequest } from 'next/server';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { connectionStatus } from '@/lib/connection-status';
import { serverError } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();
  try {
    return Response.json(await connectionStatus(client.tenantId, client.id));
  } catch (error) {
    return serverError(error, 'api/client/connection');
  }
}

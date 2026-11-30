import { signToken } from '@/lib/jwt';
import { signClientToken } from '@/lib/auth-client';
import { FX } from '../setup/fixtures';
import type { Role } from '../setup/constants';

export function staffToken(role: Role): Promise<string> {
  return signToken(
    { id: FX.staffId(role), username: role, role, tenantId: FX.tenantId, type: 'staff' },
    '1h'
  );
}

export function clientToken(customerId: string = FX.customerActive): Promise<string> {
  return signClientToken(customerId, FX.tenantId);
}

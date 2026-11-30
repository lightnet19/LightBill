import { describe, it, expect } from 'vitest';
import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';

describe('test harness', () => {
  it('connects to the seeded test database', async () => {
    const staff = await prisma.staff.count({ where: { tenantId: FX.tenantId } });
    expect(staff).toBe(6);
  });
});

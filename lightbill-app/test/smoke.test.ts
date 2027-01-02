import { describe, it, expect } from 'vitest';
import prisma from '@/lib/prisma';
import { FX } from './setup/fixtures';
import { ROLES } from './setup/constants';

describe('test harness', () => {
  it('connects to the seeded test database', async () => {
    const staff = await prisma.staff.count({ where: { id: { in: ROLES.map(FX.staffId) } } });
    expect(staff).toBe(ROLES.length);
  });
});

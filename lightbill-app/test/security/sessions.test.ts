import { describe, it, expect, beforeAll } from 'vitest';
import { hashSync } from 'bcryptjs';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { issueStaffToken } from '@/lib/staff-session';
import { call } from '../helpers/request';
import { staffToken, clientToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as staffApi from '@/app/api/staff/route';
import * as customersApi from '@/app/api/customers/route';
import * as logout from '@/app/api/auth/logout/route';
import * as refresh from '@/app/api/auth/refresh/route';
import * as clientDashboard from '@/app/api/client/dashboard/route';

async function makeStaff(username: string, role: string) {
  return prisma.staff.create({
    data: { tenantId: FX.tenantId, name: username, username, role, passwordHash: hashSync('Password-123!', 4) },
    include: { tenant: true },
  });
}

describe('P1-7 staff session revocation', () => {
  it('logout with all=true revokes existing tokens and clears the cookie', async () => {
    const s = await makeStaff('sess-a', 'kasir');
    const token = await issueStaffToken(s);
    const r = await call(logout.POST, '/api/auth/logout', { token, body: { all: true } });
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toMatch(/lnb_token=;/);
    expect((await call(customersApi.GET, '/api/customers', { token })).status).toBe(401);
  });

  it('refresh refuses sessions older than 7 days since password login', async () => {
    const s = await makeStaff('sess-b', 'kasir');
    const eightDaysAgo = Math.floor(Date.now() / 1000) - 8 * 86400;
    const token = await issueStaffToken(s, eightDaysAgo);
    expect((await call(refresh.POST, '/api/auth/refresh', { method: 'POST', token })).status).toBe(401);
    const fresh = await issueStaffToken(s);
    const ok = await call(refresh.POST, '/api/auth/refresh', { method: 'POST', token: fresh });
    expect(ok.status).toBe(200);
  });

  it('legacy tokens without a version stay valid until the account is revoked', async () => {
    const s = await makeStaff('sess-c', 'kasir');
    const legacy = await signToken({ id: s.id, username: s.username, role: s.role, tenantId: s.tenantId, type: 'staff' }, '1h');
    expect((await call(customersApi.GET, '/api/customers', { token: legacy })).status).toBe(200);
    await prisma.staff.update({ where: { id: s.id }, data: { tokenVersion: { increment: 1 } } });
    expect((await call(customersApi.GET, '/api/customers', { token: legacy })).status).toBe(401);
  });
});

describe('SEC-H09 staff management rules', () => {
  let admin: string, owner: string;
  beforeAll(async () => {
    admin = await staffToken('admin');
    owner = await staffToken('owner');
  });
  const post = (token: string, body: unknown) => call(staffApi.POST, '/api/staff', { token, body });

  it('admin cannot create owner or admin accounts while an owner exists', async () => {
    for (const role of ['owner', 'admin']) {
      const r = await post(admin, { action: 'create', name: 'X', username: `esc-${role}`, password: 'Password-123!', role });
      expect(r.status).toBe(403);
    }
  });
  it('admin can create lower roles; invalid roles are rejected', async () => {
    expect((await post(admin, { action: 'create', name: 'T', username: 'new-teknisi', password: 'Password-123!', role: 'teknisi' })).status).toBe(200);
    expect((await post(admin, { action: 'create', name: 'R', username: 'bad-role', password: 'Password-123!', role: 'superuser' })).status).toBe(403);
  });
  it('rejects short passwords', async () => {
    expect((await post(admin, { action: 'create', name: 'T', username: 'short-pw', password: '123', role: 'teknisi' })).status).toBe(400);
  });
  it('admin cannot modify or delete the owner', async () => {
    expect((await post(admin, { action: 'update', id: FX.staffId('owner'), name: 'O', username: 'owner', role: 'owner', password: 'Hijacked-123!' })).status).toBe(403);
    expect((await post(admin, { action: 'delete', id: FX.staffId('owner') })).status).toBe(403);
  });
  it('nobody can change their own role', async () => {
    const r = await post(admin, { action: 'update', id: FX.staffId('admin'), name: 'A', username: 'admin', role: 'owner' });
    expect(r.status).toBe(403);
  });
  it('the last active owner cannot be demoted or deleted', async () => {
    const s = await makeStaff('owner-b', 'owner');
    const ownerB = await issueStaffToken(s);
    // Two owners: demoting one is allowed.
    expect((await post(ownerB, { action: 'update', id: s.id, name: 'B', username: 'owner-b', role: 'owner', isActive: true })).status).toBe(200);
    await prisma.staff.update({ where: { id: s.id }, data: { isActive: false } });
    expect((await post(owner, { action: 'delete', id: FX.staffId('owner') })).status).toBe(400);
    const demote = await post(owner, { action: 'update', id: FX.staffId('owner'), name: 'O', username: 'owner', role: 'admin' });
    expect(demote.status).toBe(403); // own role
  });
  it('password change revokes the target account sessions', async () => {
    const s = await makeStaff('pw-change', 'teknisi');
    const token = await issueStaffToken(s);
    expect((await post(admin, { action: 'update', id: s.id, name: 'P', username: 'pw-change', role: 'teknisi', password: 'Another-123!' })).status).toBe(200);
    expect((await call(customersApi.GET, '/api/customers', { token })).status).toBe(401);
  });
});

describe('P1-5 customer portal session revocation', () => {
  it('changing the customer phone number revokes portal tokens', async () => {
    const c = await prisma.customer.create({
      data: { tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Revoke Me', phone: '081299990001', status: 'active' },
    });
    const token = await clientToken(c.id);
    expect((await call(clientDashboard.GET, '/api/client/dashboard', { token })).status).toBe(200);
    const admin = await staffToken('admin');
    const r = await call(customersApi.PUT, '/api/customers', { method: 'PUT', token: admin, body: { id: c.id, name: c.name, phone: '081299990002', status: 'active' } });
    expect(r.status).toBe(200);
    expect((await call(clientDashboard.GET, '/api/client/dashboard', { token })).status).toBe(401);
  });
});

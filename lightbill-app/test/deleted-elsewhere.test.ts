/** Deleting something a colleague has just deleted says so instead of breaking off. */
import { beforeAll, describe, expect, it } from 'vitest';
import * as packages from '@/app/api/packages/route';
import * as routers from '@/app/api/routers/route';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';

let token: string;
beforeAll(async () => { token = await staffToken('owner'); });

describe('deleting a record that is already gone', () => {
  it.each([['packages', packages.DELETE], ['routers', routers.DELETE]] as const)('%s', async (name, handler) => {
    const res = await call(handler, `/api/${name}`, { method: 'DELETE', token, body: { id: 'sudah-dihapus' } });
    expect(res.status).toBe(404);
    expect(res.json.error).toMatch(/sudah dihapus/);
  });
});

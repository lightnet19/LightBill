/**
 * Migration 0007: one open live-chat conversation per customer, guaranteed by
 * the database (unique openKey), not by an in-process lock, so it also holds
 * across several server processes.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { findOrOpenConversation, openConversationKey, resolvedConversation } from '@/lib/chat-conversation';
import { closeConversation } from '@/lib/chat-service';
import { FX } from './setup/fixtures';

const C = FX.customerIsolir;

const clean = async () => {
  const ids = (await prisma.chatConversation.findMany({ where: { customerId: C }, select: { id: true } })).map((c) => c.id);
  await prisma.chatMessage.deleteMany({ where: { conversationId: { in: ids } } });
  await prisma.chatConversation.deleteMany({ where: { id: { in: ids } } });
};
beforeEach(clean);
afterAll(clean);

describe('one open conversation per customer', () => {
  it('many first messages at once open exactly one conversation', async () => {
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => findOrOpenConversation(FX.tenantId, C, i % 2 ? 'web' : 'whatsapp')));
    expect(new Set(all.map((c) => c.id)).size).toBe(1);
    expect(await prisma.chatConversation.count({ where: { customerId: C, status: 'open' } })).toBe(1);
  });

  it('the database itself refuses a second open conversation', async () => {
    await findOrOpenConversation(FX.tenantId, C, 'web');
    await expect(prisma.chatConversation.create({
      data: { tenantId: FX.tenantId, customerId: C, status: 'open', openKey: openConversationKey(FX.tenantId, C) },
    })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('after resolving, the next message opens a new conversation', async () => {
    const first = await findOrOpenConversation(FX.tenantId, C, 'web');
    await closeConversation(first.id, FX.staffId('admin'));
    expect(await prisma.chatConversation.findUnique({ where: { id: first.id } })).toMatchObject({ status: 'resolved', openKey: null });
    const second = await findOrOpenConversation(FX.tenantId, C, 'web');
    expect(second.id).not.toBe(first.id);
    expect(resolvedConversation.openKey).toBeNull();
  });
});

describe('upgrading a database that already has duplicate open conversations', () => {
  it('keys only the most recent open conversation of each customer', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lnb-chat-'));
    try {
      const db = new Database(path.join(dir, 'old.db'));
      db.exec(`CREATE TABLE "ChatConversation" ("id" TEXT PRIMARY KEY, "tenantId" TEXT, "customerId" TEXT, "status" TEXT, "lastMessageAt" DATETIME)`);
      const ins = db.prepare(`INSERT INTO "ChatConversation" VALUES (?, 't1', ?, ?, ?)`);
      ins.run('old', 'c1', 'open', '2031-01-01');
      ins.run('new', 'c1', 'open', '2031-02-01');
      ins.run('done', 'c1', 'resolved', '2031-03-01');
      ins.run('other', 'c2', 'open', '2031-01-15');
      const sql = fs.readFileSync(path.resolve(__dirname, '../prisma/migrations/0007_one_open_conversation/migration.sql'), 'utf8');
      db.exec(sql);
      const rows = db.prepare(`SELECT id, openKey FROM "ChatConversation" ORDER BY id`).all();
      expect(rows).toEqual([
        { id: 'done', openKey: null },
        { id: 'new', openKey: 't1:c1' },
        { id: 'old', openKey: null },
        { id: 'other', openKey: 't1:c2' },
      ]);
      db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

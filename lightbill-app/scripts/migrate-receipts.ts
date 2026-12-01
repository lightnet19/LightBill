/**
 * Move payment-receipt images from public/uploads/receipts (publicly
 * reachable) into protected storage, re-encoding each one, and update the
 * records that point to them.
 *
 *   npx tsx scripts/migrate-receipts.ts          # dry run
 *   npx tsx scripts/migrate-receipts.ts --apply  # migrate
 *
 * After a successful run, delete public/uploads/receipts.
 */
import fs from 'fs';
import path from 'path';
import prisma from '../src/lib/prisma';
import { saveReceiptImage } from '../src/lib/receipt-storage';

const apply = process.argv.includes('--apply');
const LEGACY_PREFIX = '/uploads/receipts/';

async function migrateUrl(url: string, cache: Map<string, string>): Promise<string | null> {
  if (cache.has(url)) return cache.get(url)!;
  const rel = url.slice(1); // strip leading slash
  const file = path.join(process.cwd(), 'public', rel);
  if (!path.resolve(file).startsWith(path.resolve(process.cwd(), 'public', 'uploads', 'receipts'))) return null;
  if (!fs.existsSync(file)) {
    console.warn(`  ! file not found: ${file}`);
    return null;
  }
  if (!apply) return '(dry-run)';
  try {
    const saved = await saveReceiptImage(fs.readFileSync(file));
    cache.set(url, saved.url);
    return saved.url;
  } catch (err) {
    console.warn(`  ! not a valid image, left in place: ${file} (${err instanceof Error ? err.message : err})`);
    return null;
  }
}

async function main() {
  const cache = new Map<string, string>();
  let moved = 0;
  let skipped = 0;

  const verifications = await prisma.manualPaymentVerification.findMany({
    where: { imageUrl: { startsWith: LEGACY_PREFIX } },
    select: { id: true, imageUrl: true },
  });
  console.log(`Payment verifications with public receipts: ${verifications.length}`);
  for (const v of verifications) {
    const url = await migrateUrl(v.imageUrl, cache);
    if (!url) { skipped++; continue; }
    if (apply) await prisma.manualPaymentVerification.update({ where: { id: v.id }, data: { imageUrl: url } });
    moved++;
  }

  const messages = await prisma.chatMessage.findMany({
    where: { content: { startsWith: LEGACY_PREFIX } },
    select: { id: true, content: true },
  });
  console.log(`Chat messages with public receipts: ${messages.length}`);
  for (const m of messages) {
    const url = await migrateUrl(m.content, cache);
    if (!url) { skipped++; continue; }
    if (apply) await prisma.chatMessage.update({ where: { id: m.id }, data: { content: url } });
    moved++;
  }

  console.log(`${apply ? 'Migrated' : 'Would migrate'}: ${moved}, skipped: ${skipped}`);
  if (apply && skipped === 0) {
    console.log('All references migrated. You can now delete public/uploads/receipts.');
  }
}

main().finally(() => prisma.$disconnect());

/**
 * Fill Invoice.periodKey for existing recurring invoices so the
 * one-invoice-per-period rule also covers data created before it existed.
 *
 *   npx tsx scripts/backfill-invoice-period-key.ts          # report only
 *   npx tsx scripts/backfill-invoice-period-key.ts --apply  # write
 *
 * Hotspot voucher invoices are skipped (they legitimately repeat within a
 * month). When a customer has several invoices for the same period, none of
 * them is changed and the group is listed for manual review: keep the paid
 * one (or the earliest) and cancel the others.
 */
import prisma from '../src/lib/prisma';

const apply = process.argv.includes('--apply');

async function main() {
  const rows = await prisma.invoice.findMany({
    where: { periodKey: null },
    select: { id: true, customerId: true, period: true, status: true, notes: true, totalAmount: true, amount: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const recurring = rows.filter((r) => !r.notes?.startsWith('HOTSPOT_VOUCHER:'));

  const groups = new Map<string, typeof recurring>();
  for (const r of recurring) {
    const key = `${r.customerId}|${r.period}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  // Periods that already have an invoice with periodKey set.
  const taken = new Set(
    (await prisma.invoice.findMany({ where: { periodKey: { not: null } }, select: { customerId: true, periodKey: true } }))
      .map((r) => `${r.customerId}|${r.periodKey}`)
  );

  let updated = 0;
  const duplicates: string[] = [];
  for (const [key, list] of groups) {
    if (list.length > 1 || taken.has(key)) {
      duplicates.push(`${key}: ${list.map((i) => `${i.id} (${i.status}, Rp ${i.totalAmount ?? i.amount})`).join(', ')}${taken.has(key) ? ' + existing keyed invoice' : ''}`);
      continue;
    }
    if (apply) await prisma.invoice.update({ where: { id: list[0].id }, data: { periodKey: list[0].period } });
    updated++;
  }

  console.log(`${apply ? 'Updated' : 'Would update'} ${updated} invoice(s).`);
  if (duplicates.length) {
    console.log(`\n${duplicates.length} customer/period group(s) need manual review:`);
    for (const d of duplicates) console.log(`  - ${d}`);
  }
}

main().finally(() => prisma.$disconnect());

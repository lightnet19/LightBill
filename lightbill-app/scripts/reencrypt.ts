/**
 * Encrypt every stored credential with the current ENCRYPTION_KEY.
 *
 *   npx tsx scripts/reencrypt.ts            # report only
 *   npx tsx scripts/reencrypt.ts --apply    # write changes
 *
 * Use it after upgrading (to encrypt legacy plaintext secrets) and after a key
 * rotation: set ENCRYPTION_KEY to the new key and ENCRYPTION_KEY_PREVIOUS to
 * the old one, run with --apply, then remove ENCRYPTION_KEY_PREVIOUS.
 *
 * Covered: Tenant gateway/bot/SMTP secrets, Customer.pppoePass,
 * CustomerRegistration.pppoePass, the staff 2FA secrets, Router.password and OltDevice
 * username/password/enablePass/agentToken.
 *
 * Values that cannot be decrypted with either key are reported and left
 * untouched; fix them by re-entering the credential in the dashboard.
 */
import prisma, { ENCRYPTED_FIELDS } from '../src/lib/prisma';
import { encrypt, decrypt, isEncrypted, DecryptionError } from '../src/lib/crypto';

const APPLY = process.argv.includes('--apply');
const stats = { scanned: 0, rewritten: 0, failed: 0 };

/** Returns the value re-encrypted with the current key, or null when unchanged/unreadable. */
function reencrypt(value: string | null, label: string): string | null {
  if (!value) return null;
  stats.scanned++;
  let plain: string;
  try {
    plain = decrypt(value); // legacy plaintext passes through unchanged
  } catch (err) {
    if (err instanceof DecryptionError) {
      stats.failed++;
      console.warn(`  ! ${label}: tidak bisa didekripsi dengan ENCRYPTION_KEY maupun ENCRYPTION_KEY_PREVIOUS`);
      return null;
    }
    throw err;
  }
  const fresh = encrypt(plain);
  // Plaintext always needs rewriting; ciphertext only if it was made with an older key.
  if (isEncrypted(value)) {
    try {
      const withCurrentOnly = decryptCurrentKeyOnly(value);
      if (withCurrentOnly !== null) return null;
    } catch { /* fall through: rewrite */ }
  }
  stats.rewritten++;
  console.log(`  ${APPLY ? '✓' : '·'} ${label}: ${isEncrypted(value) ? 'kunci lama → kunci baru' : 'plaintext → terenkripsi'}`);
  return fresh;
}

function decryptCurrentKeyOnly(value: string): string | null {
  const prev = process.env.ENCRYPTION_KEY_PREVIOUS;
  delete process.env.ENCRYPTION_KEY_PREVIOUS;
  try {
    return decrypt(value);
  } catch {
    return null;
  } finally {
    if (prev !== undefined) process.env.ENCRYPTION_KEY_PREVIOUS = prev;
  }
}

async function main() {
  if (!process.env.ENCRYPTION_KEY) {
    console.error('Set ENCRYPTION_KEY (nilai yang sama dengan aplikasi) sebelum menjalankan skrip ini.');
    process.exit(1);
  }
  console.log(APPLY ? 'Mode: --apply (menulis perubahan)' : 'Mode: laporan saja (tambahkan --apply untuk menulis)');

  const tables: Array<{ model: 'tenant' | 'customer' | 'customerRegistration' | 'staff'; table: string; fields: readonly string[] }> = [
    { model: 'tenant', table: 'Tenant', fields: ENCRYPTED_FIELDS.tenant },
    { model: 'customer', table: 'Customer', fields: ENCRYPTED_FIELDS.customer },
    { model: 'customerRegistration', table: 'CustomerRegistration', fields: ENCRYPTED_FIELDS.customerRegistration },
    { model: 'staff', table: 'Staff', fields: ENCRYPTED_FIELDS.staff },
  ];
  for (const { model, table, fields } of tables) {
    console.log(`\n${table}`);
    // Raw read: the client would hand back decrypted values.
    const cols = ['id', ...fields].map((c) => `"${c}"`).join(', ');
    const rows = await prisma.$queryRawUnsafe<Array<Record<string, string | null>>>(`SELECT ${cols} FROM "${table}"`);
    for (const row of rows) {
      const updates: Record<string, string> = {};
      for (const f of fields) {
        const next = reencrypt(row[f], `${table}.${f} [${row.id}]`);
        if (next) updates[f] = next;
      }
      if (APPLY && Object.keys(updates).length) {
        // Already-encrypted values pass through the client's write extension unchanged.
        await (prisma[model] as unknown as { update(a: object): Promise<unknown> })
          .update({ where: { id: row.id }, data: updates });
      }
    }
  }

  console.log('\nRouter');
  for (const r of await prisma.router.findMany({ select: { id: true, name: true, password: true } })) {
    const next = reencrypt(r.password, `Router.password [${r.name}]`);
    if (APPLY && next) await prisma.router.update({ where: { id: r.id }, data: { password: next } });
  }

  console.log('\nOltDevice');
  const olts = await prisma.oltDevice.findMany({
    select: { id: true, name: true, username: true, password: true, enablePass: true, agentToken: true },
  });
  for (const o of olts) {
    const data: Record<string, string> = {};
    for (const f of ['username', 'password', 'enablePass', 'agentToken'] as const) {
      const next = reencrypt(o[f], `OltDevice.${f} [${o.name}]`);
      if (next) data[f] = next;
    }
    if (APPLY && Object.keys(data).length) await prisma.oltDevice.update({ where: { id: o.id }, data });
  }

  console.log(`\nSelesai. Dipindai ${stats.scanned}, ${APPLY ? 'ditulis ulang' : 'perlu ditulis ulang'} ${stats.rewritten}, gagal ${stats.failed}.`);
  if (stats.failed) process.exitCode = 2;
}

main().finally(() => prisma.$disconnect());

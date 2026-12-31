/**
 * Create an ISP (tenant) and its first owner account on a production
 * database, without the demo data that `prisma db seed` adds.
 *
 *   npx tsx scripts/create-tenant.ts --name "Nama ISP" --slug nama-isp \
 *     --owner-username owner --owner-name "Nama Pemilik" [--phone 0812...] [--address "..."] \
 *     [--country US] [--currency USD] [--timezone America/New_York] [--language en]
 *
 * --country takes a two-letter code (default ID, Indonesia) and decides how
 * phone numbers are read; its currency and main timezone are used unless given.
 * The currency cannot be changed once there are packages or transactions.
 * --language is that of the customer pages: id or en (default id for Indonesia, else en).
 * --timezone takes any IANA name; without a country or timezone the ISP is in APP_TIMEZONE
 * (default Asia/Jakarta, WIB). It can be changed later in the settings.
 *
 * The owner password is read from OWNER_PASSWORD (at least 12 characters);
 * when it is not set, a random password is generated and printed once.
 * Change it after the first login.
 */
import { randomBytes } from 'crypto';
import { hashSync } from 'bcryptjs';
import prisma from '../src/lib/prisma';
import { COUNTRIES, DEFAULT_COUNTRY, isCountry } from '../src/lib/countries';
import { isLanguage } from '../src/lib/i18n';
import { isCurrency } from '../src/lib/money';
import { isTimezone } from '../src/lib/time';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const name = arg('name');
  const slug = arg('slug');
  const ownerUsername = (arg('owner-username') || 'owner').trim().toLowerCase();
  const ownerName = arg('owner-name') || 'Owner';
  if (!name || !slug) {
    console.error('Wajib: --name "Nama ISP" --slug nama-isp. Lihat komentar di awal skrip.');
    process.exit(1);
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,48}[a-z0-9]$/.test(slug)) {
    console.error('Slug hanya huruf kecil, angka, titik, dan tanda hubung (3-50 karakter). Slug dipakai di URL /bayar/<slug>.');
    process.exit(1);
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(ownerUsername)) {
    console.error('Username owner: 3-32 karakter huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
    process.exit(1);
  }

  const country = (arg('country') ?? DEFAULT_COUNTRY).toUpperCase();
  if (!isCountry(country)) {
    console.error('Negara tidak dikenal. Pakai kode dua huruf, misalnya ID, MY, SG, SA, US.');
    process.exit(1);
  }
  const currency = (arg('currency') ?? COUNTRIES.get(country)!.currency).toUpperCase();
  if (!isCurrency(currency)) {
    console.error('Mata uang tidak dikenal. Contoh: IDR, MYR, SGD, SAR, USD.');
    process.exit(1);
  }
  const language = arg('language') ?? (country === DEFAULT_COUNTRY ? 'id' : 'en');
  if (!isLanguage(language)) {
    console.error('--language harus id atau en');
    process.exit(1);
  }
  const timezone = arg('timezone') ?? (arg('country') ? COUNTRIES.get(country)!.timezone : undefined);
  if (timezone !== undefined && !isTimezone(timezone)) {
    console.error('Zona waktu tidak dikenal. Contoh: Asia/Makassar, Asia/Riyadh, America/New_York.');
    process.exit(1);
  }

  let password = process.env.OWNER_PASSWORD;
  const generated = !password;
  if (!password) password = randomBytes(12).toString('base64url');
  if (password.length < 12) {
    console.error('OWNER_PASSWORD minimal 12 karakter.');
    process.exit(1);
  }

  if (await prisma.tenant.findUnique({ where: { slug } })) {
    console.error(`Slug "${slug}" sudah dipakai.`);
    process.exit(1);
  }
  if (await prisma.staff.findFirst({ where: { username: ownerUsername } })) {
    console.error(`Username "${ownerUsername}" sudah dipakai.`);
    process.exit(1);
  }

  const tenant = await prisma.tenant.create({
    data: { name, slug, phone: arg('phone') || null, address: arg('address') || null, timezone: timezone ?? null, country, currency, language },
  });
  await prisma.staff.create({
    data: { tenantId: tenant.id, name: ownerName, username: ownerUsername, role: 'owner', passwordHash: hashSync(password, 10) },
  });

  console.log(`ISP "${name}" dibuat (slug: ${slug}).`);
  console.log(`Akun owner: ${ownerUsername}`);
  if (generated) console.log(`Password awal (catat sekarang, tidak ditampilkan lagi): ${password}`);
}

main().finally(() => prisma.$disconnect());

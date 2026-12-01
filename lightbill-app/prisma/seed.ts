import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { Pool } from 'pg';
import { hashSync } from 'bcryptjs';
import { randomBytes } from 'crypto';

// Demo passwords are only used outside production (or when explicitly
// requested for a public demo). In production every seeded account gets a
// random password, printed once at the end.
const useDemoPasswords = process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_PASSWORDS === 'true';
const seedPassword = (demo: string) => (useDemoPasswords ? demo : randomBytes(9).toString('base64url'));
const passwords = {
  admin: seedPassword('admin123'),
  kasir: seedPassword('kasir123'),
  teknisi: seedPassword('teknisi123'),
};

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
let prisma: PrismaClient;

if (databaseUrl.startsWith('file:') || databaseUrl.startsWith('sqlite:')) {
  const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
  prisma = new PrismaClient({ adapter });
} else {
  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  prisma = new PrismaClient({ adapter });
}

async function main() {
  console.log('🌱 Seeding Light.Bill database...');



  // Create Tenant
  const tenant = await prisma.tenant.upsert({
    where: { slug: 'light.bill-isp' },
    update: {},
    create: {
      name: 'Light.Bill ISP',
      slug: 'light.bill-isp',
      address: 'Jl. Fiber Optik No. 1, Jember, Jawa Timur',
      phone: '08123456789',
    },
  });

  console.log('  ✅ Tenant:', tenant.name);

  // Create Staff
  const admin = await prisma.staff.upsert({
    where: { tenantId_username: { tenantId: tenant.id, username: 'admin' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Administrator',
      username: 'admin',
      passwordHash: hashSync(passwords.admin, 10),
      role: 'admin',
    },
  });

  const kasir = await prisma.staff.upsert({
    where: { tenantId_username: { tenantId: tenant.id, username: 'kasir' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Siti Rahayu',
      username: 'kasir',
      passwordHash: hashSync(passwords.kasir, 10),
      role: 'kasir',
    },
  });

  const teknisi = await prisma.staff.upsert({
    where: { tenantId_username: { tenantId: tenant.id, username: 'teknisi' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Budi Santoso',
      username: 'teknisi',
      passwordHash: hashSync(passwords.teknisi, 10),
      role: 'teknisi',
    },
  });

  console.log('  ✅ Staff: admin, kasir, teknisi');

  // Create Routers
  const router1 = await prisma.router.upsert({
    where: { id: 'router-rb750gr3' },
    update: {},
    create: {
      id: 'router-rb750gr3',
      tenantId: tenant.id,
      name: 'RB750Gr3 - Pusat',
      host: '192.168.88.1',
      port: 443,
      username: 'admin',
      password: 'rahasia123',
      version: 'v7',
      location: 'NOC Pusat - Jember',
      isOnline: true,
      lastCheck: new Date(),
    },
  });

  const router2 = await prisma.router.upsert({
    where: { id: 'router-ccr1036' },
    update: {},
    create: {
      id: 'router-ccr1036',
      tenantId: tenant.id,
      name: 'CCR1036 - Cabang Utara',
      host: '10.0.0.1',
      port: 8728,
      username: 'admin',
      password: 'mikrotik2024',
      version: 'v6',
      bridgeUrl: 'https://myhost.com/mikrotik-bridge.php',
      location: 'POP Cabang Utara - Bondowoso',
      isOnline: true,
      lastCheck: new Date(),
    },
  });

  const router3 = await prisma.router.upsert({
    where: { id: 'router-hex-s' },
    update: {},
    create: {
      id: 'router-hex-s',
      tenantId: tenant.id,
      name: 'hEX S - Cabang Selatan',
      host: '10.0.1.1',
      port: 443,
      username: 'api-user',
      password: 'secure456',
      version: 'v7',
      location: 'POP Cabang Selatan - Lumajang',
      isOnline: false,
      lastCheck: new Date(Date.now() - 86400000),
    },
  });

  console.log('  ✅ Routers: 3 nodes');

  // Create Packages
  const packages = await Promise.all([
    prisma.package.upsert({
      where: { id: 'pkg-10m' },
      update: {},
      create: {
        id: 'pkg-10m',
        tenantId: tenant.id,
        name: 'Paket 10 Mbps',
        speed: '10M/10M',
        price: 100000,
        profileName: 'pppoe-10m',
        type: 'pppoe',
        description: 'Paket internet rumah 10Mbps simetris',
      },
    }),
    prisma.package.upsert({
      where: { id: 'pkg-20m' },
      update: {},
      create: {
        id: 'pkg-20m',
        tenantId: tenant.id,
        name: 'Paket 20 Mbps',
        speed: '20M/20M',
        price: 150000,
        profileName: 'pppoe-20m',
        type: 'pppoe',
        description: 'Paket internet rumah 20Mbps simetris',
      },
    }),
    prisma.package.upsert({
      where: { id: 'pkg-50m' },
      update: {},
      create: {
        id: 'pkg-50m',
        tenantId: tenant.id,
        name: 'Paket 50 Mbps',
        speed: '50M/50M',
        price: 250000,
        profileName: 'pppoe-50m',
        type: 'pppoe',
        description: 'Paket internet bisnis 50Mbps simetris',
      },
    }),
    prisma.package.upsert({
      where: { id: 'pkg-100m' },
      update: {},
      create: {
        id: 'pkg-100m',
        tenantId: tenant.id,
        name: 'Paket 100 Mbps',
        speed: '100M/100M',
        price: 400000,
        profileName: 'pppoe-100m',
        type: 'pppoe',
        description: 'Paket internet premium 100Mbps simetris',
      },
    }),
    prisma.package.upsert({
      where: { id: 'pkg-hotspot-3h' },
      update: {},
      create: {
        id: 'pkg-hotspot-3h',
        tenantId: tenant.id,
        name: 'Voucher 3 Jam',
        speed: '5M/5M',
        price: 5000,
        profileName: 'hs-3jam',
        type: 'hotspot',
        validDays: 0,
        description: 'Voucher hotspot 3 jam',
      },
    }),
  ]);

  console.log('  ✅ Packages: 5 items');

  // Create ODC
  const odc = await prisma.odc.upsert({
    where: { id: 'odc-pusat-01' },
    update: {},
    create: {
      id: 'odc-pusat-01',
      tenantId: tenant.id,
      name: 'ODC-Pusat-01',
      location: 'NOC Pusat - Jember',
      capacity: 48,
      lat: -8.1721,
      lng: 113.7003,
      notes: 'Kabin utama distribusi pusat'
    }
  });

  // Create ODPs
  const odpPatrang = await prisma.odp.upsert({
    where: { id: 'odp-patrang-01' },
    update: {},
    create: {
      id: 'odp-patrang-01',
      tenantId: tenant.id,
      odcId: odc.id,
      name: 'ODP-Patrang-01',
      location: 'Jl. Mawar - Patrang',
      capacity: 8,
      lat: -8.1582,
      lng: 113.7029,
      notes: 'ODP Area Utara Patrang'
    }
  });

  const odpSumbersari = await prisma.odp.upsert({
    where: { id: 'odp-sumbersari-01' },
    update: {},
    create: {
      id: 'odp-sumbersari-01',
      tenantId: tenant.id,
      odcId: odc.id,
      name: 'ODP-Sumbersari-01',
      location: 'Jl. Melati - Sumbersari',
      capacity: 8,
      lat: -8.1844,
      lng: 113.7171,
      notes: 'ODP Area Timur Sumbersari'
    }
  });

  const odpKaliwates = await prisma.odp.upsert({
    where: { id: 'odp-kaliwates-01' },
    update: {},
    create: {
      id: 'odp-kaliwates-01',
      tenantId: tenant.id,
      odcId: odc.id,
      name: 'ODP-Kaliwates-01',
      location: 'Jl. Kenanga - Kaliwates',
      capacity: 8,
      lat: -8.1795,
      lng: 113.6822,
      notes: 'ODP Area Barat Kaliwates'
    }
  });

  console.log('  ✅ ODC/ODP: 1 ODC and 3 ODPs created');

  // Create demo Customers
  const customerNames = [
    { name: 'Ahmad Fauzi', phone: '081234567001', address: 'Jl. Mawar No. 12, RT 03/RW 01, Patrang' },
    { name: 'Dewi Lestari', phone: '081234567002', address: 'Jl. Melati No. 5, RT 01/RW 02, Sumbersari' },
    { name: 'Eko Prasetyo', phone: '081234567003', address: 'Jl. Kenanga No. 8, RT 02/RW 03, Kaliwates' },
    { name: 'Fitri Handayani', phone: '081234567004', address: 'Jl. Anggrek No. 15, RT 04/RW 01, Patrang' },
    { name: 'Gunawan Wibowo', phone: '081234567005', address: 'Jl. Dahlia No. 20, RT 01/RW 04, Sumbersari' },
    { name: 'Hendra Saputra', phone: '081234567006', address: 'Jl. Flamboyan No. 3, RT 03/RW 02, Kaliwates' },
    { name: 'Indah Permata', phone: '081234567007', address: 'Jl. Teratai No. 9, RT 02/RW 01, Patrang' },
    { name: 'Joko Widodo', phone: '081234567008', address: 'Jl. Bougenville No. 7, RT 05/RW 03, Sumbersari' },
    { name: 'Kartika Sari', phone: '081234567009', address: 'Jl. Cempaka No. 11, RT 01/RW 02, Kaliwates' },
    { name: 'Lukman Hakim', phone: '081234567010', address: 'Jl. Sakura No. 14, RT 03/RW 04, Patrang' },
    { name: 'Maya Anggraini', phone: '081234567011', address: 'Jl. Tulip No. 6, RT 02/RW 01, Sumbersari' },
    { name: 'Nugroho Adi', phone: '081234567012', address: 'Jl. Lavender No. 22, RT 04/RW 03, Kaliwates' },
    { name: 'Oktavia Rahma', phone: '081234567013', address: 'Jl. Kamboja No. 17, RT 01/RW 02, Patrang' },
    { name: 'Putra Ramadhan', phone: '081234567014', address: 'Jl. Edelweiss No. 4, RT 03/RW 01, Sumbersari' },
    { name: 'Ratna Dewi', phone: '081234567015', address: 'Jl. Krisan No. 10, RT 02/RW 04, Kaliwates' },
    { name: 'Surya Wijaya', phone: '081234567016', address: 'Jl. Magnolia No. 19, RT 05/RW 02, Patrang' },
    { name: 'Tina Marlina', phone: '081234567017', address: 'Jl. Gardenia No. 13, RT 01/RW 03, Sumbersari' },
    { name: 'Umar Faruq', phone: '081234567018', address: 'Jl. Jasmine No. 21, RT 04/RW 01, Kaliwates' },
    { name: 'Vina Amelia', phone: '081234567019', address: 'Jl. Lili No. 16, RT 02/RW 02, Patrang' },
    { name: 'Wahyu Hidayat', phone: '081234567020', address: 'Jl. Peony No. 8, RT 03/RW 04, Sumbersari' },
  ];

  const routerPool = [router1, router2, router3];
  const packagePool = [packages[0], packages[1], packages[2], packages[3]];
  const statuses = ['active', 'active', 'active', 'active', 'active', 'active', 'active', 'isolir', 'isolir', 'nonaktif'];

  let patrangPort = 1;
  let sumbersariPort = 1;
  let kaliwatesPort = 1;

  for (let i = 0; i < customerNames.length; i++) {
    const c = customerNames[i];
    const router = routerPool[i % routerPool.length];
    const pkg = packagePool[i % packagePool.length];
    const status = statuses[i % statuses.length];
    const pppoeUser = `pppoe-${c.name.toLowerCase().replace(/\s+/g, '').substring(0, 10)}`;

    let odpId: string | null = null;
    let odpPort: number | null = null;
    let attenuation: number | null = null;
    let lat: number | null = null;
    let lng: number | null = null;

    if (c.address?.includes('Patrang')) {
      odpId = odpPatrang.id;
      odpPort = patrangPort <= 8 ? patrangPort++ : null;
      attenuation = odpPort ? parseFloat((-17.5 - Math.random() * 5).toFixed(1)) : null;
      lat = -8.1582 + (Math.random() - 0.5) * 0.005;
      lng = 113.7029 + (Math.random() - 0.5) * 0.005;
    } else if (c.address?.includes('Sumbersari')) {
      odpId = odpSumbersari.id;
      odpPort = sumbersariPort <= 8 ? sumbersariPort++ : null;
      attenuation = odpPort ? parseFloat((-18.0 - Math.random() * 5).toFixed(1)) : null;
      lat = -8.1844 + (Math.random() - 0.5) * 0.005;
      lng = 113.7171 + (Math.random() - 0.5) * 0.005;
    } else if (c.address?.includes('Kaliwates')) {
      odpId = odpKaliwates.id;
      odpPort = kaliwatesPort <= 8 ? kaliwatesPort++ : null;
      attenuation = odpPort ? parseFloat((-17.0 - Math.random() * 5).toFixed(1)) : null;
      lat = -8.1795 + (Math.random() - 0.5) * 0.005;
      lng = 113.6822 + (Math.random() - 0.5) * 0.005;
    }

    await prisma.customer.upsert({
      where: { id: `cust-${String(i + 1).padStart(3, '0')}` },
      update: {},
      create: {
        id: `cust-${String(i + 1).padStart(3, '0')}`,
        tenantId: tenant.id,
        routerId: router.id,
        packageId: pkg.id,
        name: c.name,
        phone: c.phone,
        address: c.address,
        lat: lat,
        lng: lng,
        pppoeUser: pppoeUser,
        pppoePass: 'pelanggan123',
        ipAddress: `10.${i < 10 ? '10' : '20'}.0.${(i % 254) + 1}`,
        status: status,
        paymentType: i % 3 === 0 ? 'prabayar' : 'pascabayar',
        installDate: new Date(2025, Math.floor(Math.random() * 12), Math.floor(Math.random() * 28) + 1),
        odpId: odpId,
        odpPort: odpPort,
        attenuation: attenuation,
      },
    });
  }

  console.log('  ✅ Customers: 20 demo pelanggan (ODP mapped)');

  // Create demo Invoices
  const customers = await prisma.customer.findMany({ where: { tenantId: tenant.id } });
  const now = new Date();
  const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  for (const cust of customers.slice(0, 15)) {
    const pkg = packagePool.find(p => p.id === cust.packageId);
    const status = cust.status === 'active' ? (Math.random() > 0.3 ? 'lunas' : 'terbit') : 'jatuh_tempo';

    await prisma.invoice.create({
      data: {
        tenantId: tenant.id,
        customerId: cust.id,
        period: currentPeriod,
        amount: pkg?.price || 100000,
        status: status,
        dueDate: new Date(now.getFullYear(), now.getMonth(), 20),
        paidDate: status === 'lunas' ? new Date(now.getFullYear(), now.getMonth(), Math.floor(Math.random() * 15) + 1) : null,
        paidAmount: status === 'lunas' ? (pkg?.price || 100000) : null,
        method: status === 'lunas' ? ['tunai', 'transfer', 'qris'][Math.floor(Math.random() * 3)] : null,
      },
    });
  }

  console.log('  ✅ Invoices: 15 demo tagihan');

  // Create Templates in an idempotent way
  const defaultTemplates = [
    {
      title: 'Reminder Tagihan',
      content: 'Assalamualaikum {nama},\n\nIni adalah pengingat bahwa tagihan internet Anda sebesar *Rp {tagihan}* untuk periode {periode} akan jatuh tempo pada *{jatuh_tempo}*.\n\nPaket: {paket}\nID Pelanggan: {id}\n\nBayar tagihan praktis di Portal Pelanggan:\n🔗 {link_portal}\n\nSilakan lakukan pembayaran sebelum tanggal jatuh tempo.\n\nTerima kasih,\n{isp_name}',
      type: 'reminder',
    },
    {
      title: 'Notifikasi Isolir',
      content: 'Yth. {nama},\n\nLayanan internet Anda telah *diisolir* karena tagihan periode {periode} sebesar *Rp {tagihan}* belum dibayar.\n\nSilakan segera lakukan pembayaran melalui Portal Pelanggan untuk reaktivasi otomatis:\n🔗 {link_portal}\n\nHubungi kami: {isp_phone}\n\n{isp_name}',
      type: 'isolir',
    },
    {
      title: 'Aktivasi Layanan',
      content: 'Assalamualaikum {nama},\n\nSelamat! Layanan internet Anda telah *diaktifkan kembali*.\n\nPaket: {paket}\nKecepatan: {speed}\n\nBuka Portal Pelanggan untuk cek status layanan:\n🔗 {link_portal}\n\nTerima kasih atas pembayarannya.\n\n{isp_name}',
      type: 'aktivasi',
    },
  ];

  for (const t of defaultTemplates) {
    const existing = await prisma.template.findFirst({
      where: {
        tenantId: tenant.id,
        type: t.type,
      },
    });

    if (existing) {
      await prisma.template.update({
        where: { id: existing.id },
        data: {
          title: t.title,
          content: t.content,
        },
      });
    } else {
      await prisma.template.create({
        data: {
          tenantId: tenant.id,
          title: t.title,
          content: t.content,
          type: t.type,
        },
      });
    }
  }

  console.log('  ✅ Templates: Idempotent message templates verified');

  // Create Activity Logs
  await prisma.activityLog.createMany({
    data: [
      { tenantId: tenant.id, staffId: admin.id, action: 'login', detail: 'Admin login berhasil' },
      { tenantId: tenant.id, staffId: admin.id, action: 'customer_create', detail: 'Menambah pelanggan Ahmad Fauzi' },
      { tenantId: tenant.id, staffId: kasir.id, action: 'payment_record', detail: 'Pembayaran Dewi Lestari - Rp 150.000 (Transfer)' },
      { tenantId: tenant.id, staffId: teknisi.id, action: 'router_check', detail: 'Ping router RB750Gr3 - OK (2ms)' },
      { tenantId: tenant.id, staffId: admin.id, action: 'isolir', detail: 'Isolir otomatis: 2 pelanggan' },
      { tenantId: tenant.id, staffId: kasir.id, action: 'invoice_generate', detail: 'Generate tagihan Juni 2026: 20 pelanggan' },
      { tenantId: tenant.id, staffId: admin.id, action: 'broadcast', detail: 'Broadcast WA reminder: 15 pelanggan' },
      { tenantId: tenant.id, staffId: teknisi.id, action: 'sync', detail: 'Sync PPPoE secrets: 20 matched, 0 missing' },
    ],
  });

  console.log('  ✅ Activity Logs: 8 entries');

  console.log('\n🎉 Seeding complete! Login credentials:');
  console.log(`   Admin      : admin / ${passwords.admin}`);
  console.log(`   Kasir      : kasir / ${passwords.kasir}`);
  console.log(`   Teknisi    : teknisi / ${passwords.teknisi}`);
  if (!useDemoPasswords) console.log('   (Password acak — simpan sekarang, tidak ditampilkan lagi.)');
}

main()
  .catch((e) => {
    console.error('❌ Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

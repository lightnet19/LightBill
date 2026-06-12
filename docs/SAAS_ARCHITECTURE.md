# 🏗️ Light.Bill SaaS Platform Architecture

Dokumen ini menjelaskan arsitektur sistem, strategi isolasi data multi-tenant, model keamanan, pembatasan rate limiting, sistem audit log, dan hierarki peran (role) pada platform SaaS ISP Billing **Light.Bill**.

---

## 1. Strategi Multi-Tenant & Routing

Platform Light.Bill mengadopsi model **Single Database, Shared Schema, Row-Level Isolation (Logical Multi-Tenancy)**. Data semua tenant disimpan di dalam satu database PostgreSQL yang sama (via Supabase), namun diisolasi secara logis menggunakan pengidentifikasi tenant (`tenantId`).

### A. Routing Berbasis Path (Path-Based Routing)
Sistem routing dirancang sebagai berikut:
- **Landing Page & Registrasi Publik**: `lightbill.my.id/`, `lightbill.my.id/register`, `lightbill.my.id/pricing`.
- **Portal Super Admin**: `lightbill.my.id/superadmin/`
- **Dashboard Operator Tenant**: `lightbill.my.id/t/{slug}/login` dan `lightbill.my.id/dashboard/` (setelah login, token menyimpan payload tenant).
- **Portal Reseller Tenant**: `lightbill.my.id/t/{slug}/reseller` dan `/t/{slug}/reseller/...`
- **Referral Reseller**: `lightbill.my.id/ref/{resellerSlug}`

### B. Isolasi Data (Tenant Isolation)
Setiap entitas data milik tenant (seperti `Customer`, `Invoice`, `Router`, `Package`, `Staff`, dll.) wajib menyertakan kolom `tenantId` yang berelasi ke model `Tenant`.
Di tingkat backend API, otorisasi dilakukan dengan memverifikasi `tenantId` dari token JWT pengguna:
```typescript
// Contoh query isolasi tenant wajib di Prisma
const customers = await prisma.customer.findMany({
  where: { tenantId: user.tenantId }
});
```

---

## 2. Hierarki Hak Akses & Matriks Peran (7 Peran)

Sistem Light.Bill memiliki 7 level peran (roles) untuk melayani berbagai operasi dari administrator platform hingga staf lapangan dan reseller eksternal.

```
┌─────────────────────────────────────────────────┐
│  SUPER_ADMIN (Pemilik Platform Light.Bill)       │
│  - Kelola semua tenant ISP & Subscription       │
│  - Global settings & Announcements & Audit Logs │
├─────────────────────────────────────────────────┤
│  Per-Tenant (ISP):                               │
│  ┌─────────────────────────────────────────────┐ │
│  │ OWNER (Pemilik ISP / Tenant Owner)           │ │
│  │ - Full access ke tenant sendiri             │ │
│  ├─────────────────────────────────────────────┤ │
│  │ ADMIN                                       │ │
│  │ - Manajemen harian minus hapus tenant       │ │
│  ├─────────────────────────────────────────────┤ │
│  │ NOC (Network Operations Center)             │ │
│  │ - Kelola Router, OLT, Monitoring            │ │
│  │ - Blokir akses keuangan & billing           │ │
│  ├─────────────────────────────────────────────┤ │
│  │ KASIR                                       │ │
│  │ - Invoice, Payment, Verifikasi bukti bayar   │ │
│  │ - Blokir akses jaringan/router              │ │
│  ├─────────────────────────────────────────────┤ │
│  │ TEKNISI                                     │ │
│  │ - Job order, instalasi lapangan             │ │
│  ├─────────────────────────────────────────────┤ │
│  │ RESELLER                                    │ │
│  │ - Portal mandiri: jual voucher, deposit     │ │
│  └─────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

### Matriks Akses Peran

| Modul | SUPER_ADMIN | OWNER | ADMIN | NOC | KASIR | TEKNISI | RESELLER |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Kelola Tenant** | ✅ All | ✅ Own | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Subscription SaaS** | ✅ | 👁️ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Staf/Karyawan** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Pelanggan** | ✅ | ✅ | ✅ | 👁️ | 👁️ | 👁️ | ❌ |
| **Billing & Invoice** | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| **Konfigurasi Router** | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| **OLT & GPON (ZTP)** | ✅ | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ |
| **Reseller Portal** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |

---

## 3. Sistem Audit Log Super Admin (Immutable Platform Log)

Semua aksi penting yang dilakukan oleh Super Admin (Platform Admin) tercatat secara permanen di database pada tabel `PlatformLog`. Tabel ini berfungsi sebagai *immutable ledger* yang berguna untuk keperluan audit keamanan dan penelusuran masalah.

### A. Skema Database (`PlatformLog`)
```prisma
model PlatformLog {
  id         String   @id @default(cuid())
  adminId    String?
  action     String   // "impersonate", "suspend", "delete_tenant", "create_tenant", etc.
  targetId   String?  // ID dari tenant atau entitas yang terdampak
  targetType String?  // "tenant", "announcement", dll.
  details    String?  // JSON detail parameter/payload
  ipAddress  String?
  createdAt  DateTime @default(now())

  admin PlatformAdmin? @relation(fields: [adminId], references: [id], onDelete: SetNull)
}
```

### B. Tindakan yang Diaudit
- **Impersonasi Tenant (`impersonate`)**: Mencatat saat Super Admin masuk ke dalam akun ISP Tenant sebagai "Owner" untuk tujuan bantuan/debugging.
- **Manajemen Tenant (`create_tenant`, `suspend`, `activate`, `delete_tenant`)**: Setiap perubahan status penangguhan atau penghapusan permanen data tenant.
- **Pengumuman Global (`create_announcement`, `update_announcement`, `delete_announcement`)**: Pembuatan dan perubahan pengumuman pemeliharaan/maintenance platform.

---

## 4. Keamanan & Kebijakan Rate Limiting

Untuk mencegah penyalahgunaan platform, serangan brute-force, serta kelebihan beban (*resource exhaustion*), platform menerapkan kebijakan **Rate Limiting** cerdas berbasis memori dengan isolasi kunci (keys).

### A. Strategi Kunci Rate Limiting (`getRateLimitKey`)
Sistem tidak hanya membatasi berdasarkan IP Address publik, melainkan mengisolasi berdasarkan konteks permintaan:
1. **Tenant ID Header**: Menggunakan `x-tenant-id` header jika diakses dari dalam dashboard tenant.
2. **JWT Token Payload**: Jika token JWT tersedia, mengekstrak `tenantId` sehingga rate limit berlaku per tenant terlepas dari berapa banyak IP Address yang digunakan oleh staf mereka.
3. **Public API Path**: Mengekstrak slug tenant dari rute API publik seperti `/api/public/{tenantSlug}/...`.
4. **IP Address (Fallback)**: Digunakan jika rute benar-benar bersifat anonim dan umum (seperti halaman landing utama).

### B. Enforce Rate Limiting di Endpoint Kritis
- **Login (`/api/auth/login`)**: Dibatasi maksimal **10 permintaan per menit** per IP/tenant key untuk mencegah brute-force kata sandi.
- **Registrasi Tenant Baru (`/api/platform/register`)**: Maksimal **5 pendaftaran per menit** per IP untuk menghindari spam tenant baru.
- **Pengecekan Ketersediaan Slug (`/api/public/check-slug`)**: Maksimal **30 pengecekan per menit**.
- **Lookup Tenant Publik (`/api/platform/lookup-tenant`)**: Maksimal **30 lookup per menit**.
- **Checkout Invoices Publik (`/api/public/[tenantSlug]/checkout`)**: Maksimal **10 checkout per menit** per customer/IP untuk menghindari duplikasi transaksi atau spam gateway pembayaran.

---

## 5. Subscription Guard & Batasan Layanan (SaaS Limits)

Setiap tenant dibatasi oleh paket langganan (Subscription Plan) aktif mereka. Pengecekan limitasi dilakukan secara otomatis sebelum pembuatan data baru:

```typescript
// Logika Subscription Guard
export async function checkTenantLimits(tenantId: string, type: 'customers' | 'staff' | 'routers') {
  const subscription = await prisma.subscription.findUnique({
    where: { tenantId }
  });
  
  if (!subscription || subscription.status !== 'active' && subscription.status !== 'trial') {
    throw new Error('Langganan Anda tidak aktif.');
  }

  const counts = await getTenantCounts(tenantId);
  if (type === 'customers' && counts.customers >= subscription.maxCustomers) {
    throw new Error('Batas jumlah pelanggan untuk paket Anda telah tercapai.');
  }
  // ... checks for staff and routers ...
}
```

### Penangguhan Otomatis (Trial Expiry & Suspensions)
Sistem memiliki mekanisme pengecekan berkala (daily cron) untuk mendeteksi:
1. Masa trial berakhir (`trialEndsAt` terlewati).
2. Keterlambatan pembayaran tagihan subscription bulanan.

Jika terdeteksi, status subscription diubah menjadi `suspended` dan bendera `isActive` pada model `Tenant` diubah menjadi `false`. Ketika tenant ditangguhkan, semua staf tenant tersebut tidak dapat login dan pelanggan tidak dapat melakukan pembayaran lewat portal publik sampai pembayaran subscription dilunasi.

# 🚀 Transformasi Light.Bill → Platform SaaS ISP Billing

> **Goal:** Mengubah Light.Bill dari self-hosted single-tenant menjadi SaaS multi-tenant yang bisa disewakan, setara dengan Radboox, RLRadius, BillingRadius, dan Beatcom.

## ✅ Keputusan Teknis (Confirmed)

| Aspek | Keputusan |
|-------|-----------|
| **Database** | PostgreSQL via **Supabase** (free tier) |
| **Domain** | `your-lightbill-domain.com` — routing berbasis **path** (`/t/{slug}/`) |
| **Tenant URL** | `your-lightbill-domain.com/t/namaISP/dashboard` |
| **Migrasi Data** | **Fresh start** — tidak ada data lama yang perlu dimigrasikan |
| **Pricing** | Dummy CRUD dulu — 3 paket hardcoded, nanti bisa diubah |
| **Prioritas** | Sprint 1 → 6 sesuai urutan rekomendasi |
| **Deployment** | Vercel (existing) + Supabase PostgreSQL |

---

## 📊 Analisis Kondisi Saat Ini

### Yang Sudah Ada
- Model `Tenant` sudah ada dengan relasi ke semua entitas
- Model `Staff` dengan role: `admin`, `kasir`, `teknisi`
- Model `Mitra` (reseller voucher hotspot)
- Auth sederhana: Base64 token (staffId:tenantId)
- Semua data sudah tenant-scoped

### Gap Kritis untuk SaaS
| Aspek | Status | Kebutuhan |
|-------|--------|-----------|
| Database | SQLite (single file) | PostgreSQL (cloud-ready) |
| Super Admin | ❌ Tidak ada | Platform owner dashboard |
| Role NOC | ❌ Tidak ada | Network operations staff |
| Reseller sebagai User | ❌ Mitra = data saja | Portal login + self-service |
| Subscription/Billing SaaS | ❌ Tidak ada | Paket langganan per ISP |
| Tenant Onboarding | ❌ Manual seed | Self-registration + trial |
| Domain/Slug Routing | Partial (slug ada) | Subdomain/slug routing |
| Auth | Base64 token | JWT + refresh token |

---

## 🏗️ Arsitektur SaaS Multi-Tenant

### Hierarki Role (7 Level)

```
┌─────────────────────────────────────────────────┐
│  SUPER_ADMIN (Pemilik Platform Light.Bill)       │
│  - Kelola semua tenant ISP                       │
│  - Subscription & billing SaaS                   │
│  - Global settings & announcements               │
├─────────────────────────────────────────────────┤
│  Per-Tenant (ISP):                               │
│  ┌─────────────────────────────────────────────┐ │
│  │ OWNER (Pemilik ISP)                         │ │
│  │ - Full access ke tenant-nya                 │ │
│  │ - Kelola staff, billing, settings           │ │
│  ├─────────────────────────────────────────────┤ │
│  │ ADMIN                                       │ │
│  │ - Sama seperti owner minus delete tenant    │ │
│  ├─────────────────────────────────────────────┤ │
│  │ NOC (Network Operations Center)             │ │
│  │ - Router, OLT, monitoring, topology         │ │
│  │ - Tidak akses keuangan/billing              │ │
│  ├─────────────────────────────────────────────┤ │
│  │ KASIR                                       │ │
│  │ - Invoice, payment, verifikasi bukti bayar  │ │
│  │ - Tidak akses network/router                │ │
│  ├─────────────────────────────────────────────┤ │
│  │ TEKNISI                                     │ │
│  │ - Job order, registrasi lapangan, absensi   │ │
│  │ - Read-only pelanggan                       │ │
│  ├─────────────────────────────────────────────┤ │
│  │ RESELLER                                    │ │
│  │ - Portal mandiri: jual voucher, deposit     │ │
│  │ - Lihat komisi & transaksi sendiri          │ │
│  │ - Referral link + slug unik                 │ │
│  └─────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

### Matriks Akses Per Role

| Modul | SUPER_ADMIN | OWNER | ADMIN | NOC | KASIR | TEKNISI | RESELLER |
|-------|:-----------:|:-----:|:-----:|:---:|:-----:|:-------:|:--------:|
| Tenant Management | ✅ All | ✅ Own | ❌ | ❌ | ❌ | ❌ | ❌ |
| SaaS Subscription | ✅ | 👁️ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Staff CRUD | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Pelanggan CRUD | ✅ | ✅ | ✅ | 👁️ | 👁️ | 👁️ | ❌ |
| Billing & Invoice | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Payment Verify | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Router & MikroTik | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| OLT & GPON | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| Network Topology | ✅ | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ |
| Monitoring | ✅ | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ |
| Helpdesk Tickets | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| Voucher & Hotspot | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ✅ |
| Keuangan/Kas | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ | ❌ |
| Analytics & Churn | ✅ | ✅ | ✅ | 👁️ | ❌ | ❌ | ❌ |
| Staff & Payroll | ✅ | ✅ | ✅ | ❌ | ❌ | 👁️Own | ❌ |
| Inventaris | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ |
| Settings ISP | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Reseller Portal | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Referral Link | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |

---

## 🗄️ Perubahan Database Schema

### Fase 1: Migrasi SQLite → PostgreSQL (Supabase)

> [!IMPORTANT]
> **Keputusan:** Pakai **Supabase** free tier. Langkah setup:
> 1. Buat project baru di supabase.com
> 2. Copy `DATABASE_URL` (connection pooling via Supavisor port 6543)
> 3. Copy `DIRECT_URL` (direct connection port 5432, untuk `prisma migrate`)
> 4. Update `.env` di lightbill-app
> 5. Ubah Prisma provider: `sqlite` → `postgresql`
> 6. Jalankan `npx prisma migrate dev --name init_saas`

**`.env` yang dibutuhkan:**
```env
DATABASE_URL="postgresql://postgres.[ref]:[password]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres.[ref]:[password]@aws-0-ap-southeast-1.supabase.com:5432/postgres"
JWT_SECRET="your-super-secret-jwt-key-min-32-chars"
NEXT_PUBLIC_APP_URL="https://your-lightbill-domain.com"
```

**Prisma datasource update:**
```prisma
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}
```

### Fase 2: Model Baru & Modifikasi

#### [NEW] Model `PlatformAdmin` — Super Admin Platform
```prisma
model PlatformAdmin {
  id           String   @id @default(cuid())
  name         String
  email        String   @unique
  username     String   @unique
  passwordHash String
  role         String   @default("super_admin") // super_admin, support
  isActive     Boolean  @default(true)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}
```

#### [NEW] Model `Subscription` — Langganan SaaS per ISP
```prisma
model Subscription {
  id              String    @id @default(cuid())
  tenantId        String    @unique
  plan            String    @default("trial") // trial, starter, pro, enterprise
  maxCustomers    Int       @default(50)       // Batas pelanggan
  maxStaff        Int       @default(3)
  maxRouters      Int       @default(2)
  monthlyPrice    Int       @default(0)        // IDR
  status          String    @default("active") // active, suspended, cancelled, trial
  trialEndsAt     DateTime?
  currentPeriodStart DateTime @default(now())
  currentPeriodEnd   DateTime?
  lastPaymentAt   DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  tenant          Tenant    @relation(fields: [tenantId], references: [id])
  payments        SubscriptionPayment[]
}

model SubscriptionPayment {
  id              String   @id @default(cuid())
  subscriptionId  String
  amount          Int
  method          String?  // transfer, qris, va
  status          String   @default("pending") // pending, paid, failed
  period          String   // "2026-07"
  paidAt          DateTime?
  createdAt       DateTime @default(now())

  subscription    Subscription @relation(fields: [subscriptionId], references: [id])
}
```

#### [NEW] Model `PlatformAnnouncement` — Pengumuman Global
```prisma
model PlatformAnnouncement {
  id        String   @id @default(cuid())
  title     String
  content   String
  type      String   @default("info") // info, warning, maintenance
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
}
```

#### [MODIFY] Model `Tenant` — Tambah field SaaS
```prisma
// Tambahan field di model Tenant:
  // SaaS metadata
  isActive        Boolean  @default(true)
  domain          String?  @unique    // custom domain (opsional)
  trialStartedAt  DateTime @default(now())
  onboardedBy     String?  // PlatformAdmin ID yang approve

  // Branding / Whitelabel
  brandColor      String?  @default("#3b82f6")
  faviconUrl      String?
  loginBannerUrl  String?

  subscription    Subscription?
```

#### [MODIFY] Model `Staff` — Extend role enum
```prisma
// Ubah role dari "admin, kasir, teknisi" menjadi:
  role String @default("admin")
  // Values: "owner", "admin", "noc", "kasir", "teknisi", "reseller"
```

#### [MODIFY] Model `Mitra` → Integrasi ke `Staff`
```prisma
// Mitra sekarang punya userId (Staff) agar bisa login
model Mitra {
  // ... existing fields ...
  staffId    String?  @unique  // Link ke Staff dengan role=reseller
  slug       String?  @unique  // URL referral: /ref/{slug}

  staff      Staff?   @relation(fields: [staffId], references: [id])
}
```

---

## 🔄 Alur Bisnis Utama

### 1. Onboarding ISP Baru (Tenant Registration)

```mermaid
sequenceDiagram
    participant ISP as ISP Owner
    participant LP as Landing Page
    participant API as Light.Bill API
    participant SA as Super Admin
    participant DB as Database

    ISP->>LP: Kunjungi lightbill.id
    LP->>ISP: Tampilkan pricing & fitur
    ISP->>LP: Klik "Mulai Trial Gratis"
    LP->>API: POST /api/platform/register
    API->>DB: Create Tenant + Owner Staff + Subscription(trial)
    API->>ISP: Email aktivasi + kredensial
    ISP->>API: Login ke {slug}.lightbill.id
    Note over ISP: Trial 14 hari aktif
    SA->>DB: Monitor trial tenants
    alt Trial habis & belum bayar
        API->>DB: Subscription.status = "suspended"
        API->>ISP: Notifikasi WA/Email
    else ISP bayar
        ISP->>API: Upgrade ke paket berbayar
        API->>DB: Subscription.status = "active"
    end
```

### 2. Alur Login Multi-Role dengan Tenant Routing

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend
    participant API as Auth API
    participant DB as Database

    U->>FE: Akses lightbill.id/login atau {slug}.lightbill.id
    FE->>FE: Deteksi slug dari URL/subdomain
    U->>FE: Input username + password
    FE->>API: POST /api/auth/login {username, password, slug?}
    API->>DB: Find Staff by username
    alt Staff ditemukan
        API->>API: Verify password (bcrypt)
        API->>API: Check tenant.isActive & subscription.status
        alt Tenant suspended
            API->>FE: 403 "Langganan tidak aktif"
        else OK
            API->>FE: JWT token + user info + role + permissions
            FE->>FE: Route ke dashboard sesuai role
        end
    else PlatformAdmin
        API->>DB: Find PlatformAdmin
        API->>FE: JWT + redirect /superadmin
    end
```

### 3. Alur Reseller Self-Service

```mermaid
sequenceDiagram
    participant R as Reseller
    participant RP as Reseller Portal
    participant API as API
    participant C as Customer/Buyer

    Note over R: Login dengan role "reseller"
    R->>RP: Dashboard reseller
    RP->>API: GET /api/reseller/dashboard
    API->>R: Saldo, komisi, stok voucher

    R->>RP: Generate referral link
    RP->>API: GET /api/reseller/referral-link
    API->>R: lightbill.id/ref/{reseller-slug}

    C->>API: Kunjungi referral link
    API->>C: Landing page ISP + kode referral auto-fill

    R->>RP: Request deposit top-up saldo
    RP->>API: POST /api/reseller/deposit
    API->>API: Generate VA/QRIS
    R->>API: Bayar deposit
    API->>R: Saldo bertambah

    R->>RP: Beli voucher hotspot
    RP->>API: POST /api/reseller/purchase-voucher
    API->>API: Cek saldo, potong, generate voucher
    API->>R: Voucher codes (print/share)
```

### 4. Alur NOC Monitoring

```mermaid
sequenceDiagram
    participant NOC as Staff NOC
    participant D as Dashboard NOC
    participant API as API
    participant RT as Router/OLT

    NOC->>D: Login (role: noc)
    D->>D: Sidebar hanya tampilkan menu network

    D->>API: GET /api/routers (tenant-scoped)
    D->>API: GET /api/olt (tenant-scoped)
    D->>API: GET /api/network/topology
    D->>API: GET /api/dashboard/monitor

    Note over NOC: NOC TIDAK bisa akses:
    Note over NOC: - Billing/Invoice
    Note over NOC: - Keuangan/Kas
    Note over NOC: - Staff management
    Note over NOC: - Settings ISP

    NOC->>D: Lihat alert router offline
    NOC->>API: POST /api/tickets (create gangguan)
    NOC->>D: Assign ke teknisi
```

---

## 📁 Proposed Changes

### Komponen 1: Database & Auth Foundation

#### [MODIFY] [schema.prisma](file:///c:/Projects/LightNetBill/lightbill-app/prisma/schema.prisma)
- Ubah `provider = "sqlite"` → `provider = "postgresql"`
- Tambah model: `PlatformAdmin`, `Subscription`, `SubscriptionPayment`, `PlatformAnnouncement`
- Extend `Tenant`: field `isActive`, `domain`, `brandColor`, `subscription`
- Extend `Staff.role`: tambah `"owner"`, `"noc"`, `"reseller"`
- Extend `Mitra`: field `staffId`, `slug`

#### [MODIFY] [auth.ts](file:///c:/Projects/LightNetBill/lightbill-app/src/lib/auth.ts)
- Ganti Base64 token → JWT (jsonwebtoken / jose)
- Tambah `getAuthPlatformAdmin()` untuk super admin
- Tambah field `permissions[]` di `AuthUser`
- Tambah middleware `requireRole(...roles)`
- Tambah pengecekan `tenant.isActive` dan `subscription.status`

#### [NEW] `src/lib/permissions.ts`
- Definisi RBAC: mapping role → allowed actions
- Helper `can(user, action, resource)` → boolean
- Enum semua actions: `MANAGE_STAFF`, `VIEW_BILLING`, `MANAGE_NETWORK`, dll

#### [NEW] `src/lib/jwt.ts`
- `signToken(payload)`, `verifyToken(token)`
- Refresh token logic
- Token expiry: access 1h, refresh 7d

---

### Komponen 2: Super Admin Dashboard

#### [NEW] `src/app/superadmin/layout.tsx`
- Layout khusus super admin (beda dari tenant dashboard)
- Sidebar: Tenants, Subscriptions, Announcements, Analytics

#### [NEW] `src/app/superadmin/page.tsx`
- Overview: total tenants, total pelanggan across tenants, MRR, active trials

#### [NEW] `src/app/superadmin/tenants/page.tsx`
- Tabel semua tenant: nama, slug, plan, status, jumlah pelanggan, created
- Filter: active/suspended/trial
- Actions: suspend, activate, delete, login-as

#### [NEW] `src/app/superadmin/subscriptions/page.tsx`
- Kelola paket langganan, payment tracking

#### [NEW] `src/app/superadmin/announcements/page.tsx`
- CRUD pengumuman global (maintenance, update, dll)

#### [NEW] `src/app/api/platform/` (routes)
- `register/route.ts` — Self-registration ISP baru
- `tenants/route.ts` — CRUD tenants (super admin only)
- `subscriptions/route.ts` — Subscription management
- `announcements/route.ts` — Announcements CRUD
- `analytics/route.ts` — Platform-wide metrics
- `login-as/route.ts` — Impersonate tenant (super admin debug)

---

### Komponen 3: Tenant Routing & Branding

#### [NEW] `src/middleware.ts` (Next.js Middleware)
- **Path-based routing**: `/t/{slug}/dashboard`, `/t/{slug}/billing` dll
- Extract slug dari URL path → query DB untuk tenantId
- Inject `x-tenant-id` dan `x-tenant-slug` ke request headers
- Redirect ke `/suspended` jika tenant inactive/expired

**URL Structure:**
```
your-lightbill-domain.com/                    → Landing page publik
your-lightbill-domain.com/register            → Self-registration ISP baru
your-lightbill-domain.com/login               → Login Super Admin
your-lightbill-domain.com/superadmin/         → Super Admin dashboard
your-lightbill-domain.com/t/{slug}/login      → Login ISP tenant
your-lightbill-domain.com/t/{slug}/dashboard  → Dashboard ISP
your-lightbill-domain.com/t/{slug}/billing    → Billing ISP
your-lightbill-domain.com/ref/{slug}          → Referral reseller publik
```

#### [MODIFY] Login page & dashboard layout
- Dynamic branding: logo, warna, nama ISP dari tenant config
- Tampilkan pengumuman platform (banner atas)

---

### Komponen 4: Role-Based Sidebar & Navigation

#### [MODIFY] [layout.tsx](file:///c:/Projects/LightNetBill/lightbill-app/src/app/dashboard/layout.tsx)
- Filter `NAV_ITEMS` berdasarkan role user (bukan hanya `adminOnly`)
- Setiap item punya `allowedRoles: string[]`
- Role `noc` → hanya lihat menu Jaringan + Monitoring + Tickets
- Role `kasir` → hanya lihat Billing, Payment, Verifikasi
- Role `reseller` → redirect ke `/reseller/dashboard`

---

### Komponen 5: Reseller Portal

#### [NEW] `src/app/reseller/layout.tsx` & `src/app/reseller/page.tsx`
- Dashboard mandiri reseller: saldo, komisi, voucher terjual

#### [NEW] `src/app/reseller/vouchers/page.tsx`
- Beli voucher dari saldo, lihat stok, print/share

#### [NEW] `src/app/reseller/deposit/page.tsx`
- Top-up saldo via payment gateway

#### [NEW] `src/app/reseller/referral/page.tsx`
- Lihat referral link + slug, statistik referral

#### [NEW] `src/app/api/reseller/` (routes)
- `dashboard/route.ts` — Stats reseller
- `purchase-voucher/route.ts` — Beli voucher
- `deposit/route.ts` — Top-up saldo
- `referral-link/route.ts` — Generate/view referral

#### [NEW] `src/app/ref/[slug]/page.tsx`
- Landing page referral publik → redirect ke pendaftaran ISP dengan kode referral

---

### Komponen 6: Landing Page & Self-Registration

#### [NEW] `src/app/page.tsx` (public landing)
- Landing page publik: fitur, pricing dummy, testimonial
- Tombol "Mulai Trial Gratis" dan "Login Super Admin"

#### [NEW] `src/app/pricing/page.tsx`
- Tabel paket dummy (bisa diubah via Super Admin):

| Paket | Harga | Pelanggan | Staff | Router |
|-------|-------|-----------|-------|--------|
| **Trial** | Gratis 14 hari | 50 | 3 | 2 |
| **Starter** | Rp 200.000/bln | 200 | 5 | 3 |
| **Pro** | Rp 500.000/bln | 1.000 | 15 | 10 |
| **Enterprise** | Custom | Unlimited | Unlimited | Unlimited |

#### [NEW] `src/app/register/page.tsx`
- Form registrasi ISP: nama ISP, slug (auto-suggest), email owner, password, no. telepon
- Validasi slug unik (realtime check)
- Setelah submit → trial 14 hari langsung aktif, redirect ke `/t/{slug}/login`

---

### Komponen 7: Subscription Guard

#### [NEW] `src/lib/subscription-guard.ts`
- Middleware cek limit: jumlah customer, staff, router vs subscription plan
- Block create jika over limit → tampilkan upgrade prompt
- Cek trial expiry → suspend otomatis

#### [NEW] `src/app/api/cron/subscription-check/route.ts`
- Cron harian: cek trial expired, suspend, kirim reminder

---

## 🔐 Alur Keamanan

### JWT Auth Flow
```
Login → Server verify credentials → Issue JWT (access + refresh)
  ↓
Every API call → Middleware verify JWT → Extract role + tenantId
  ↓
Permission check → can(user.role, action) → Allow/Deny
  ↓
Data query → Always filter by tenantId (row-level isolation)
```

### Tenant Isolation Enforcement
```typescript
// Setiap query WAJIB include tenantId
const customers = await prisma.customer.findMany({
  where: { tenantId: user.tenantId } // MANDATORY
});
```

---

## 📅 Tahapan Implementasi

### Sprint 1: Foundation (Est. 5-7 hari) (Status: **COMPLETED**)
- [x] Migrasi SQLite → PostgreSQL (schema + data migration script)
- [x] Implementasi JWT auth (ganti Base64)
- [x] Model `PlatformAdmin`, `Subscription`, `SubscriptionPayment`
- [x] RBAC permission system (`permissions.ts`)
- [x] Extend `Staff.role` dengan owner, noc, reseller

### Sprint 2: Super Admin (Est. 3-4 hari) (Status: **COMPLETED**)
- [x] Super Admin layout + dashboard
- [x] Tenant management CRUD
- [x] Subscription management
- [x] Platform announcements
- [x] Login-as (impersonate) feature
- [x] Done in Sprint 2.

### Sprint 3: Role-Based Access (Est. 3-4 hari) (Status: **COMPLETED**)
- [x] Refactor sidebar NAV_ITEMS per role
- [x] NOC role: filter hanya network modules
- [x] Kasir role: filter hanya billing modules
- [x] API endpoint authorization per role
- [x] Extend `Mitra` → link ke `Staff` (reseller login)

### Sprint 4: Reseller Portal (Est. 3-4 hari) (Status: **COMPLETED**)
- [x] Reseller dashboard + layout
- [x] Voucher purchase dari saldo
- [x] Deposit top-up flow
- [x] Referral link + slug system
- [x] Referral landing page publik

### Sprint 5: Tenant Onboarding (Est. 3-4 hari) (Status: **COMPLETED**)
- [x] Landing page publik (fitur, pricing)
- [x] Self-registration form + trial activation
- [x] Tenant routing middleware (subdomain/slug)
- [x] Dynamic branding (logo, warna per tenant)
- [x] Subscription guard & limit enforcement

### Sprint 6: Polish & Security (Est. 2-3 hari) (Status: **COMPLETED**)
- [x] Cron subscription check (trial expiry, auto-suspend)
- [x] Rate limiting per tenant
- [x] Audit log untuk super admin actions
- [x] E2E testing multi-role
- [x] Documentation & API docs

---

## ✅ Open Questions — SEMUA TERJAWAB

| Pertanyaan | Jawaban |
|------------|---------|
| Database hosting | ✅ **Supabase** (free tier) |
| Domain strategy | ✅ **Path-based**: `your-lightbill-domain.com/t/{slug}/` |
| Migrasi data | ✅ **Fresh start** |
| Pricing model | ✅ **Dummy CRUD** — 3 paket hardcoded, bisa di-edit Super Admin |
| Prioritas | ✅ **Sprint 1→6** sesuai rekomendasi |

---

## Verification Plan

### Automated Tests
- Build check: `npm run build` harus zero errors
- Prisma migrate: `npx prisma migrate dev` sukses ke PostgreSQL
- Login test: semua 7 role bisa login dan mendapat sidebar sesuai permission
- Tenant isolation: query cross-tenant harus return empty

### Manual Verification
- Register ISP baru → trial aktif → dashboard accessible
- Super admin bisa lihat semua tenant dan impersonate
- Reseller bisa login, beli voucher, lihat referral link
- NOC bisa akses network tapi TIDAK bisa akses billing
- Subscription expired → tenant otomatis suspended

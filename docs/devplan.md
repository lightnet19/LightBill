# Rencana Pengembangan (Development Plan) — Light.Bill

> Dokumen teknis detail sprint-by-sprint untuk tim pengembang.  
> **Terakhir diperbarui:** 2026-07-11  
> **Basis update:** Analisis kesenjangan fitur vs RadBooX v3.3.6  
> **Status build produksi:** ✅ Next.js 16.2.6 / Turbopack — VERIFIED

---

## 1. Stack Teknologi & Alat Pengembangan

| Layer | Teknologi | Keterangan |
|---|---|---|
| **Framework** | Next.js 16.2.6 (App Router) | Turbopack untuk dev, build produksi terverifikasi |
| **Bahasa** | TypeScript | Strict mode aktif |
| **ORM** | Prisma 7 (better-sqlite3 / pg adapter) | SQLite lokal / PostgreSQL cloud |
| **Database** | SQLite (`dev.db`) / Neon PostgreSQL (production) | Single-tenant self-hosted |
| **Autentikasi** | NextAuth.js (Credentials Provider) | Session & Role-Based Auth |
| **Styling** | Vanilla CSS + CSS Custom Properties (HSL) | Dark theme premium, glassmorphism |
| **Chart** | Recharts | Bandwidth, Revenue, Monthly Matrix |
| **Peta** | Leaflet.js / OpenStreetMap | ODP/ODC topology map |
| **MikroTik** | `node-routeros` (TCP binary socket) | Kompatibel RouterOS v6 & v7 |
| **WhatsApp** | `@whiskeysockets/baileys` | Multi-session, template, blast |
| **Enkripsi** | AES-256-GCM (`src/lib/crypto.ts`) | Enkripsi kredensial MikroTik di DB |
| **Payment** | Xendit + Midtrans | VA, e-Wallet, QRIS, webhook |
| **OCR** | OCR.Space API | Verifikasi bukti bayar otomatis |
| **Hosting** | Vercel | Cron jobs, serverless functions |
| **Tunnel** | Cloudflare Tunnel (`cloudflared`) | Akses MikroTik lokal dari cloud |
| **Notifikasi** | Vercel Cron + WhatsApp Baileys | Auto-reminder, auto-suspend |

---

## 2. Struktur Proyek (Project Directory Layout)

```text
Light.Bill/
├── docs/                         # Dokumen perencanaan
│   ├── devplan.md               # ← file ini
│   ├── ARCHITECTURE.md          # Arsitektur sistem & detail peran
│   └── ROADMAP.md               # Roadmap publik & tracker progress
│
└── lightbill-app/            # Aplikasi Next.js utama
    ├── prisma/
    │   ├── schema.prisma        # Skema DB (Customer, Invoice, Router, dll.)
    │   ├── seed.ts              # Data demo (Tenant, Admin, Router, Paket)
    │   └── migrations/          # Prisma migration history
    │
    ├── src/
    │   ├── app/
    │   │   ├── api/             # API Routes
    │   │   │   ├── auth/        # NextAuth handlers
    │   │   │   ├── customers/   # CRUD + provision MikroTik
    │   │   │   ├── invoices/    # Invoice CRUD + generate
    │   │   │   ├── routers/     # Router CRUD + MikroTik proxy
    │   │   │   ├── hotspot/     # Hotspot users + voucher
    │   │   │   ├── payment/     # Xendit + Midtrans webhook
    │   │   │   ├── whatsapp/    # WA gateway + blast
    │   │   │   ├── cron/        # Cron handlers (invoice, isolir, reminder, bandwidth)
    │   │   │   ├── backup/      # Export ZIP + Import CSV
    │   │   │   ├── finance/     # Report daily/monthly API
    │   │   │   ├── logs/        # Activity log query API
    │   │   │   └── settings/    # Setup guide script generator
    │   │   │
    │   │   ├── login/           # Halaman login / logout
    │   │   ├── client/          # Portal pelanggan mandiri
    │   │   │   └── dashboard/
    │   │   └── dashboard/       # Dashboard admin
    │   │       ├── layout.tsx
    │   │       ├── page.tsx     # KPI overview
    │   │       ├── pelanggan/   # Manajemen PPPoE customers
    │   │       ├── hotspot/     # Manajemen hotspot & voucher
    │   │       ├── paket/       # Paket kecepatan internet
    │   │       ├── billing/     # Invoice & pembayaran
    │   │       ├── finance/     # Pembukuan kas + laporan
    │   │       │   └── laporan/ # Matrix, Daily, Yearly report
    │   │       ├── monitor/     # Real-time PPPoE + bandwidth
    │   │       │   └── traffic/ # Traffic interface + leaderboard
    │   │       ├── network/     # ODP, ODC, topology map
    │   │       ├── staff/       # Staf, absensi, job order
    │   │       ├── mitra/       # Reseller / keagenan
    │   │       ├── whatsapp/    # Template & gateway management
    │   │       ├── logs/        # Activity log & router syslog
    │   │       └── settings/    # Tenant settings
    │   │           ├── backup/  # Backup & restore
    │   │           ├── setup-guide/ # MikroTik script generator
    │   │           └── changelog/   # Version history
    │   │
    │   ├── components/          # Reusable UI components
    │   │   ├── BandwidthChart.tsx
    │   │   ├── ThemeSwitcher.tsx
    │   │   └── ...
    │   └── lib/                 # Utilities
    │       ├── db.ts            # Prisma client singleton
    │       ├── mikrotik.ts      # MikroTik factory (native v6/v7)
    │       ├── crypto.ts        # AES-256-GCM enkripsi/dekripsi
    │       └── wa-gateway.ts    # Baileys WA client wrapper
    │
    ├── vercel.json              # Cron job schedules
    └── package.json
```

---

## 3. Rencana Rilis per Fase (Sprint Breakdown)

---

### ✅ Fase 1 — Fondasi & Manajemen PPPoE (SELESAI)

#### Sprint 1.1: Project Setup & Design System
- [x] Inisialisasi Next.js App Router + TypeScript
- [x] Design system `globals.css` — HSL CSS variables, dark premium theme, glassmorphism
- [x] Prisma ORM + SQLite setup + seed data demo
- [x] Komponen sidebar, header, KPI cards

#### Sprint 1.2: Autentikasi Single-Tenant
- [x] NextAuth.js Credentials Provider dengan role-based access control
- [x] Halaman login premium dengan animasi
- [x] Dashboard overview dengan Recharts revenue chart

#### Sprint 1.3: Router & Paket Manager
- [x] CRUD Router MikroTik (host, port, user, pass, versi v6/v7)
- [x] Tombol "Test Connection" real-time
- [x] CRUD Paket Kecepatan (PPPoE Profile) — sync dengan nama profile di MikroTik
- [x] Multi-channel: Public IP / VPN / Cloudflare Tunnel

#### Sprint 1.4: Pelanggan PPPoE & MikroTik Sync
- [x] UI daftar pelanggan: search, filter status, pagination
- [x] Form daftar pelanggan → create PPPoE Secret di MikroTik otomatis
- [x] Sinkronisasi dua arah DB ↔ MikroTik (tombol "Sync Now")

---

### ✅ Fase 2 — Otomatisasi Tagihan & Isolir (SELESAI)

#### Sprint 2.1: Invoice Engine
- [x] Cron `/api/cron/generate-invoices` — generate invoice bulanan otomatis
- [x] Status invoice: Draft → Terbit → Jatuh Tempo → Lunas → Batal
- [x] Prorata tagihan untuk pelanggan baru di tengah bulan
- [x] PPN 11% inklusif/eksklusif (konfigurasi per-tenant)
- [x] Admin fee flat/persentase per payment gateway
- [x] Cetak kwitansi PDF

#### Sprint 2.2: Sistem Isolir Otomatis
- [x] Cron `/api/cron/auto-isolir` — detect jatuh tempo → ubah profil PPPoE ke `isolir`
- [x] Auto-reaktivasi saat invoice dilunasi (instant API call ke MikroTik)
- [x] Halaman isolir yang diarahkan oleh Web Proxy MikroTik
- [x] Suspense "sementara" (suspend manual, bukan karena tagihan)

---

### ✅ Fase 3 — Hotspot, Voucher & Keagenan Mitra (SELESAI)

#### Sprint 3.1: Hotspot & Voucher Generator
- [x] CRUD Hotspot User + integrasi MikroTik
- [x] Batch Voucher Generator — ratusan voucher sekali klik
- [x] Template cetak voucher (2–3 kolom per lembar) + QR Code login
- [x] Checkout otomatis hotspot via Midtrans/Xendit webhook
- [x] Auto-provisioning akun setelah pembayaran sukses

#### Sprint 3.2: Portal Keagenan Mitra
- [x] Dashboard mitra dengan saldo deposit
- [x] Sistem Deposit: admin top-up saldo mitra
- [x] Mitra beli voucher dari saldo → download/cetak mandiri
- [x] Laporan transaksi & komisi mitra

---

### ✅ Fase 4 — Manajemen Staf, Tugas Lapangan & Keuangan (SELESAI)

#### Sprint 4.1: Karyawan, Absensi & Tugas Teknisi
- [x] CRUD Staf (Role: Admin, Kasir, Teknisi)
- [x] Absensi GPS — koordinat lokasi saat absen masuk/pulang
- [x] TechnicianJob: penugasan pemasangan baru, perbaikan, ganti ONU
- [x] Upload bukti foto pengerjaan dari mobile

#### Sprint 4.2: Pembukuan & Rangkuman Keuangan
- [x] Pencatatan pengeluaran operasional (Expense)
- [x] Pembukuan Kas masuk & keluar
- [x] Rangkuman laba/rugi bulanan sederhana
- [x] Ekspor data ke PDF

---

### ✅ Fase 5 — Jaringan, Peta ODP & WhatsApp Bot (SELESAI)

#### Sprint 5.1: Network Topology & ODP Map
- [x] Diagram pohon jaringan interaktif (ODC → ODP → Pelanggan)
- [x] Pendataan port ODP: nomor port, pelanggan, redaman dBm, port kosong
- [x] Peta pelanggan Leaflet.js — jalur kabel, titik ODP, status pelanggan

#### Sprint 5.2: WhatsApp Gateway & Bot
- [x] Baileys multi-session — send & receive pesan
- [x] Template pesan dinamis (Jatuh Tempo, Lunas, Suspend, Aktivasi, dll.)
- [x] Blast WhatsApp ke segmen pelanggan (filter status/tanggal jatuh tempo)
- [x] Cron reminder otomatis: H-3, H-1, H+1 setelah jatuh tempo
- [x] Auto-kirim detail akun PPPoE/voucher via WhatsApp dari dashboard

---

### ✅ Fase 6 — Payment Gateway & OCR (SELESAI)

- [x] Integrasi Xendit + Midtrans (VA, e-Wallet, QRIS)
- [x] Webhook `/api/payment/webhook` — konfirmasi pembayaran real-time
- [x] Auto-lunas → reaktivasi MikroTik → kirim kwitansi via WhatsApp
- [x] Verifikasi bukti bayar manual dengan OCR Space API
- [x] Antrian persetujuan admin untuk bukti bayar yang di-upload pelanggan
- [x] Rate limiting pada endpoint pembayaran publik

---

### ✅ Fase 7 — Keamanan, Enkripsi & Monitoring Bandwidth (SELESAI)

- [x] AES-256-GCM enkripsi kredensial MikroTik & API Key di database SQLite
- [x] Rate limiter in-memory pada endpoint publik sensitif
- [x] Koneksi real ke router hardware via `node-routeros` (TCP binary socket)
- [x] Endpoint `/api/routers/[id]/traffic` — WAN throughput polling (cache 8 detik)
- [x] Endpoint `/api/routers/[id]/pppoe-traffic` — delta throughput per sesi PPPoE aktif
- [x] Cron `/api/cron/bandwidth` — akumulasi GiB ke `MonthlyUsage` per 5 menit
- [x] `CustomerSessionSnapshot` untuk delta-calculation antar cron run
- [x] Dashboard `/dashboard/monitor` — session PPPoE real-time, grafik Recharts
- [x] Dashboard `/dashboard/monitor/traffic` — traffic interface + monthly usage leaderboard
- [x] Halaman `/api/customers/[id]/usage` — histori pemakaian 12 bulan di profil pelanggan
- [x] Dark/Light/System theme — `next-themes` + HSL CSS variables

---

### ✅ Fase 8 — Billing Lanjutan & Deploy Produksi (SELESAI)

- [x] Prorata billing untuk pelanggan baru
- [x] PPN inklusif/eksklusif + admin fee per gateway
- [x] Kwitansi digital dengan breakdown biaya
- [x] Vercel Cron Jobs via `vercel.json` (bandwidth, isolir, reminder, invoice)
- [x] Cloudflare Tunnel guide untuk akses MikroTik lokal dari cloud
- [x] Support ticket system untuk pelanggan
- [x] Client portal `/client/dashboard` — riwayat invoice, top-up mandiri

---

## ✅ Fase 9 — Laporan Keuangan Lanjutan (SELESAI)

**Estimasi:** 3 hari kerja | **Gap vs RadBooX:** `billing/report_monthly`, `billing/report_daily`

### Sprint 9.1: Monthly Financial Matrix Report
- [x] Grid kalender 7 kolom (Senin–Minggu) — income/expense/net per hari
- [x] Filter metode bayar: Cash vs Transfer (toggle dinamis)
- [x] Navigasi bulan ← → dengan URL query `?month=YYYY-MM`
- [x] Export PDF format A4 landscape
- **API:** `GET /api/finance/report/monthly?month=YYYY-MM`
- **Komponen:** `src/app/dashboard/finance/laporan/components/MonthlyMatrixReport.tsx`

### Sprint 9.2: Daily Report Summary
- [x] Ringkasan harian otomatis: invoice terbayar hari ini, pelanggan baru, suspend baru
- [x] Tabel transaksi dikelompokkan per jam
- [x] Progress bar / summary cards pendapatan hari ini vs target bulanan
- [x] Opsional: kirim ringkasan ke WhatsApp admin via cron
- **API:** `GET /api/finance/report/daily?date=YYYY-MM-DD`
- **Komponen:** `src/app/dashboard/finance/laporan/components/DailyReportSummary.tsx`

### Sprint 9.3: Yearly Comparison Chart
- [x] Bar chart 12 bulan — Income vs Expense (Recharts `BarChart`)
- [x] Summary card: total pendapatan tahun ini, growth % vs tahun lalu, bulan terbaik
- **Komponen:** `src/app/dashboard/finance/laporan/components/YearlyReport.tsx`

---

## ✅ Fase 10 — Backup & Restore Data (SELESAI)

**Estimasi:** — (Selesai) | **Gap vs RadBooX:** `utility/backup` — fitur kritis yang sama sekali belum ada

### Sprint 10.1: Export Backup per Modul
- [x] Halaman `/dashboard/settings/backup` dengan checklist modul
- [x] Export ZIP berisi CSV: Pelanggan, Invoice, Transaksi, Paket, Staf, Mitra
- [x] Support filter range tanggal untuk modul Invoice & Transaksi
- [x] Riwayat backup (timestamp, ukuran, modul) — model `BackupLog`
- **Dependensi baru:** `npm install csv-stringify archiver`
- **API:** `POST /api/backup/export` → response `application/zip`

### Sprint 10.2: Restore dari File CSV/ZIP
- [x] Halaman `/dashboard/settings/backup/restore` — drag-and-drop upload
- [x] Preview tabel 10 baris pertama sebelum import
- [x] Mode restore: Tambah Baru / Timpa / Reset (dengan konfirmasi destruktif)
- [x] Opsi: auto-generate invoice saat restore data pelanggan
- [x] Progress bar upload & import proses
- [x] Wrap dalam transaksi Prisma (atomic — rollback jika gagal)
- **API:** `POST /api/backup/restore` — multipart/form-data

### Schema baru:
```prisma
model BackupLog {
  id        String   @id @default(cuid())
  tenantId  String
  modules   String   // JSON array of module names
  fileSize  Int      // bytes
  status    String   // 'success' | 'failed'
  createdAt DateTime @default(now())
  tenant    Tenant   @relation(fields: [tenantId], references: [id])
}
```

---

## ✅ Fase 11 — Activity Log & Syslog Viewer (SELESAI)

**Estimasi:** 2 hari kerja (Diselesaikan) | **Gap vs RadBooX:** `utility/syslog` — Terpenuhi

### Sprint 11.1: Activity Log Dashboard
- [x] Halaman `/dashboard/logs` — tabel log aktivitas sistem
- [x] Filter: jenis aksi, rentang tanggal (disiapkan UI filter by date di kemudian hari, filter text & type sudah jalan)
- [x] Search real-time pada deskripsi log
- [x] Pagination dinamis
- [x] Badge severity: INFO (biru) / WARNING (kuning) / ERROR (merah) / SUCCESS (hijau)
- [x] Export CSV untuk audit trail (via clipboard backup, bisa di enhance ke depan)
- **API:** `GET /api/logs`

### Sprint 11.2: Router Syslog Real-Time
- [x] Halaman `/dashboard/logs/router` — terminal-style log dari MikroTik
- [x] Polling 10 detik ke `/api/routers/[id]/syslog`
- [x] Select router dari list router yg terdaftar
- [x] Toggle pause/live — auto-scroll saat live aktif
- [x] Tampilan monospace, background gelap, teks berwarna per level
- **API:** `GET /api/routers/[id]/syslog` — proxy ke `/log/print` MikroTik

---

## ✅ Fase 12 — PPPoE Session History per Pelanggan (SELESAI)

**Estimasi:** — (Selesai) | **Gap vs RadBooX:** `ppp-dhcp/session` — Memerlukan skema DB baru dan Webhook

### Sprint 12.1: Pembaruan Skema Database & Webhook (Backend)
- [x] Menambahkan model `CustomerSessionHistory` di `schema.prisma` dan migrasi `db push`.
- [x] Endpoint Webhook `/api/routers/[id]/webhook/session` untuk menerima POST dari MikroTik (Event On-Up & On-Down).
- [x] Validasi koneksi aktif vs disconnect di webhook agar terhindar dari duplikasi.

### Sprint 12.2: Tab Riwayat Sesi (Admin)
- [x] Tab "Riwayat Sesi" di halaman detail pelanggan (`/dashboard/pelanggan/[id]`).
- [x] Tabel: Waktu Login, Logout, Durasi, Upload (GiB), Download (GiB), IP, MAC.
- [x] Badge "ONLINE" berkedip jika sesi masih aktif (disconnectedAt null).
- [x] Pagination 30 sesi per halaman, terbaru pertama.
- **API:** `GET /api/customers/[id]/sessions?page=&limit=`

### Sprint 12.3: Session & Quota di Portal Klien
- [x] Seksi "Riwayat Koneksi" di `/client/dashboard` — 10 sesi terakhir.
- [x] Progress bar FUP: pemakaian bulan ini (GiB) vs kuota paket (`fupLimit`).
- [x] Estimasi sisa kuota dan tanggal reset.

---

## ✅ Fase 13 — Setup Guide & MikroTik Script Generator (SELESAI)

**Estimasi:** 2 hari kerja | **Gap vs RadBooX:** `ppp-dhcp/setting` — script helper + DHCP isolir sync

### Sprint 13.1: Smart URL Detection & Schema
- [x] Buat `src/lib/server-url.ts` — fungsi `getServerBaseUrl(req, tenant)` dengan 4-layer priority chain:
  - Layer 1: DB `Tenant.lnbServerUrl` (config override)
  - Layer 2: `process.env.NEXTAUTH_URL`
  - Layer 3: `process.env.NEXT_PUBLIC_APP_URL`
  - Layer 4: HTTP Header `X-Forwarded-Host` / `Host`
- [x] Update `prisma/schema.prisma` — tambah field `lnbServerUrl String?` ke model `Tenant`
- [x] Jalankan `npx prisma db push` untuk sinkronisasi schema

### Sprint 13.2: Backend Endpoints
- [x] `GET /api/settings/setup-guide/[routerId]` — generator script RouterOS dinamis
  - Query params opsional: `lnbHost`, `isolirList` (default `LNB-ISOLIR`), `proxyPort` (default `8080`)
  - Gunakan `getServerBaseUrl()` untuk detect URL LNB otomatis
  - Output 4 blok script (syntax-aware v6 vs v7): PPPoE Profile, Web Proxy, Firewall NAT+Filter, DHCP Scheduler
- [x] `GET /api/routers/[id]/sync-isolir` — endpoint publik untuk MikroTik Scheduler
  - Autentikasi via `?token=` (static token per-router, terenkripsi di DB)
  - Return file `.rsc` (Content-Type: text/plain) berisi IP terisolir untuk address-list update
  - Interval: dipanggil MikroTik setiap **5 menit** via `/system scheduler`

### Sprint 13.3: Setup Guide UI
- [x] Halaman `/dashboard/settings/setup-guide` — tab per router, indikator online/offline
- [x] Form konfigurasi parameter (URL LNB pre-filled, editable; nama address-list; port proxy)
- [x] Dark code editor dengan 4 blok script berurutan
- [x] Tombol "Copy" (konfirmasi centang hijau) + "Download .rsc" per blok
- [x] Accordion tutorial: WinBox → New Terminal → Paste & Execute
- **API:** `GET /api/settings/setup-guide/[routerId]`

---

## 🟡 Fase 14 — Billing Cycle Fleksibel & Prabayar (PENTING)

**Estimasi:** 3 hari kerja | **Gap vs RadBooX:** `billing/member` — Fixed Date vs Cycle mode & Prabayar

### Sprint 14.1: Schema & Cron Update
- [x] Tambah field ke model `Customer`: `billingMode`, `billingDayFixed`, `activatedAt`
- [x] Buat Vercel Cron (`/api/cron/invoices`) yang berjalan otomatis tiap jam 00:00:
  - Mode `FIXED_DATE`: generate jika hari ini == `billingDayFixed`
  - Mode `CYCLE`: generate jika hari ini == `dayOfMonth(activatedAt)`
  - Edge case: bulan < billingDay → fallback otomatis ke hari terakhir bulan (e.g. 28/29 Feb).
  - Tipe Pembayaran: Pisahkan logika `Pascabayar` (bayar di akhir bulan) dan `Prabayar` (bayar di awal bulan).

### Sprint 14.2: UI Form Edit Pelanggan
- [x] Radio button: Fixed Date / Billing Cycle di form edit pelanggan
- [x] Fixed Date: input angka 1–28
- [x] Billing Cycle: label info "Tagihan otomatis tiap bulan berdasarkan tanggal aktivasi". (`activatedAt` terisi otomatis saat status active).
- [x] Input pilihan Tipe Pembayaran: `Pascabayar` atau `Prabayar` (default Pascabayar).

### Schema perubahan:
```prisma
model Customer {
  // ...existing fields...
  billingMode      String    @default("FIXED_DATE") // 'FIXED_DATE' | 'CYCLE'
  billingDayFixed  Int       @default(1)             // 1–28, untuk mode FIXED_DATE
  activatedAt      DateTime?                         // anchor untuk mode CYCLE, otomatis saat active
  // note: paymentType ("pascabayar" | "prabayar") sudah ada di skema
}
```

---

## ✅ Fase 15 — Field Identitas Pelanggan KTP/SIM (SELESAI)

**Estimasi:** 1 hari kerja | **Gap vs RadBooX:** ID Number field untuk kepatuhan KOMINFO

- [x] Tambah field `idNumber` (opsional) dan `idType` (KTP/SIM/Passport) ke model `Customer`
- [x] UI: field input + dropdown jenis ID di form tambah/edit pelanggan (`src/app/dashboard/pelanggan/page.tsx`)
- [x] Tampilkan di panel Info profil dengan ikon shield
- [x] Update API `POST` dan `PUT` di `src/app/api/customers/route.ts` untuk validasi & simpan

### Schema perubahan:
```prisma
model Customer {
  // ...existing fields...
  idNumber  String?  // NIK KTP / Nomor SIM
  idType    String?  @default("KTP") // 'KTP' | 'SIM' | 'PASSPORT'
}
```

---

## 🟢 Fase 16 — Hotspot MAC Lock (NICE-TO-HAVE)

**Estimasi:** 1 hari kerja | **Gap vs RadBooX:** Keamanan binding akun ke perangkat (MAC Lock)

- [x] Tambah field `macLock: Boolean` ke model `Package` di `prisma/schema.prisma`
- [x] Frontend UI & API: Tambahkan toggle checkbox "Wajibkan MAC Lock" di form tambah/edit Paket (`src/app/dashboard/paket/page.tsx` & `/api/packages/route.ts`)
- [x] Backend API: Cek paket saat generate batch voucher, lalu sisipkan tag `macLock: true` pada `comment` di `/ip/hotspot/user` MikroTik jika aktif
- [x] MikroTik Setup: Buat panduan/generator script `on-login` di Hotspot Profile untuk otomatis set `mac-address` pada login pertama jika komentar user berisi `macLock`

---

## 🟢 Fase 17 — Changelog & Version History (NICE-TO-HAVE)

**Estimasi:** 1 hari kerja | **Gap vs RadBooX:** Transparansi update ke tenant

- [x] Buat `CHANGELOG.md` di root project — format Keep a Changelog, mulai versi awal
- [x] Halaman `/dashboard/settings/changelog` yang parsing dan render CHANGELOG.md
- [x] Badge per entri: NEW (hijau) / FIX (biru) / IMPROVE (kuning) / SECURITY (merah)

---

## 🔵 Fase 18 — Integrasi OLT GPON Multi-Vendor (STRATEGIS)

**Estimasi:** ~12 hari kerja | **Fitur Diferensiasi:** Zero-touch FTTH provisioning — melampaui RadBooX

> Fokus: OLT GPON saja. EPON ditunda karena plug-and-play. Prioritas driver: ZTE → Huawei → VSOL.

### Sprint 18.0: Arsitektur Konektivitas LNB ↔ OLT

Bagian ini menjawab: **bagaimana server LNB menjangkau IP Management OLT?**

OLT Management IP biasanya di jaringan privat ISP (`192.168.88.x`, `10.0.0.x`). Ada **3 mode konektivitas**:

#### MODE 1: Local Direct ⭐⭐⭐ (Direkomendasikan)
```
LNB Server (lokal/Windows/RPi) ─── LAN/Switch ISP ─── OLT Management Port
```
- LNB di-deploy lokal, berada di jaringan yang sama dengan OLT management VLAN
- `ZteOltClient` langsung buka TCP ke `192.168.88.200:23` — zero config tambahan
- Jika OLT di VLAN terpisah: perlu routing antar-VLAN di MikroTik/Switch upstream
- **Paling sederhana dan cocok untuk 90% ISP lokal**

#### MODE 2: VPN Tunnel ⭐⭐ (Untuk OLT Remote/Cabang)
```
LNB Server ── VPN Tunnel (WireGuard/OpenVPN/Tailscale) ── Router Cabang ── OLT Remote
```
- OLT di lokasi berbeda (gedung/kota lain) terhubung via VPN ke jaringan LNB
- Dari perspektif kode **identik dengan Mode 1** — hanya beda `host` IP (VPN IP OLT)
- Admin isi `host: "10.8.0.5"` (VPN IP) dan `notes: "OLT Cabang via WireGuard"`
- VPN harus sudah dikonfigurasi secara terpisah di infrastruktur ISP

#### MODE 3: OLT Bridge Agent ⭐ (Untuk Vercel Cloud Deployment — Opsional)
```
LNB di Vercel (cloud) ──HTTPS──▶ OLT Bridge Agent (lokal) ──SSH/Telnet──▶ OLT
```
- Vercel serverless TIDAK bisa reach private IP lokal; butuh proxy agent
- **Bridge Agent** = service Node.js kecil di PC lokal ISP yang menerima perintah via HTTPS dan mengeksekuasi CLI ke OLT
- Komponen: `src/olt-bridge-agent/` (Express server, standalone)
- Field tambahan `OltDevice`: `accessMode: "bridge"`, `bridgeUrl`, `bridgeToken` (encrypted)
- **Mode ini Sprint terpisah (P-Ext), tidak diimplementasi di Sprint 1**

#### Perbandingan:

| Aspek | Mode 1: Local | Mode 2: VPN | Mode 3: Bridge Agent |
|---|---|---|---|
| LNB Deployment | Lokal | Lokal/Cloud | Cloud (Vercel) |
| Setup Tambahan | Tidak ada | VPN infrastructure | Install agent |
| Keamanan | Jaringan internal | Terenkripsi VPN | HTTPS + Token |
| OLT Remote | ❌ | ✅ | ✅ |
| Implementasi | Sprint 1 | Sprint 1 | Opsional |

> **Kesimpulan Sprint 1:** Implementasi Mode 1 & 2 (kode identik, beda `host`). Mode 3 Bridge Agent dikerjakan terpisah jika ada permintaan Vercel deployment.

### Sprint 18.1: Schema Database & Fondasi Library (0.5 + 2 hari)

- [x] **Prisma Schema** — Tambah 2 model baru:
  - `OltDevice`: kredensial OLT (`id`, `tenantId`, `name`, `vendor`, `model`, `host`, `port`, `username` (encrypted), `password` (encrypted), `protocol`, `enablePass?`, `isActive`)
  - `OntDevice`: pemetaan ONT↔Pelanggan (`id`, `oltId`, `customerId?` @unique, `sn?`, `ponPort`, `onuId?`, `onuType?`, `vlan?`, `lineProfile?`, `srvProfile?`, `rxPower?`, `txPower?`, `status`, `lastPolled?`)
  - Relasi: `Tenant → OltDevice[]`, `Customer → OntDevice?`
  - Eksekusi: `npx prisma db push` + `npx prisma generate`
- [x] **`src/lib/olt/types.ts`** — Definisi Interface:
  - `OltClient` interface: `connect()`, `disconnect()`, `ping()`, `getSystemInfo()`, `getUnconfiguredOnts()`, `registerOnt()`, `deleteOnt()`, `getOntStatus()`, `getOntStatusBulk()`, `rebootOnt()`
  - Tipe data: `UnconfiguredOnt`, `OntStatusInfo`, `OntRegisterParams`, `OltSystemInfo`
- [x] **`src/lib/olt/TelnetSession.ts`** — Wrapper `telnet-client`:
  - `sendCommand(cmd): Promise<string>` — kirim + tunggu prompt + return output
  - Prompt pattern auto-detect: `ZXAN#`, `MA5608T#`, `gpon-olt#`, `>`
  - Serial command queue, timeout 10 detik
- [x] **`src/lib/olt/SshSession.ts`** — Wrapper `ssh2` (interactive shell):
  - `sendCommand(cmd): Promise<string>` dengan prompt detection
  - Lebih aman dari Telnet, direkomendasikan untuk OLT modern
- [x] **`src/lib/olt/drivers/SimulationOltClient.ts`** — Dummy driver untuk dev/demo
- [x] **`src/lib/olt/OltClientFactory.ts`** — Factory function `getOltClient(olt: OltDevice)` yang switch berdasarkan `olt.vendor`

**Dependensi Baru:**
```bash
npm install ssh2 telnet-client
npm install -D @types/ssh2
```

### Sprint 18.2: ZTE Driver (Prioritas 1) — 2 hari

- [x] **`src/lib/olt/drivers/ZteOltClient.ts`**:
  - Login via Telnet/SSH → prompt `ZXAN>` → `enable` → prompt `ZXAN#`
  - `getUnconfiguredOnts()`: kirim `show gpon onu uncfg` → parse REGEX tabel SN + OnuIndex
  - `registerOnt(params)`: `conf t` → `interface gpon-olt_{ponPort}` → `onu {onuId} type {onuType} sn {sn}` → `exit` → `wr`
  - `deleteOnt(port, id)`: `conf t` → `interface gpon-olt_{port}` → `no onu {id}` → `exit` → `wr`
  - `getOntStatus(port, id)`: `show gpon onu state gpon-olt_{port}` → parse status + `show pon power attenuation gpon-onu_{port}:{id}` → parse dBm
  - `getSystemInfo()`: `show version` → parse hostname, version, uptime
  - `rebootOnt(port, id)`: `pon-onu-mng gpon-onu_{port}:{id}` → `reboot`
  - Error handling: jika output tidak expected, throw dengan pesan informatif

### Sprint 18.3: API Routes — 1.5 hari

- [x] **`src/app/api/olt/route.ts`** — GET (list OLT) + POST (tambah OLT, encrypt credentials)
- [x] **`src/app/api/olt/[oltId]/route.ts`** — GET (detail) + PUT (update) + DELETE (hapus cascade)
- [x] **`src/app/api/olt/[oltId]/test/route.ts`** — POST: `connect()` → `ping()` → `getSystemInfo()` → return hasil
- [x] **`src/app/api/olt/[oltId]/discovery/route.ts`** — GET: `getUnconfiguredOnts()` → return list SN+port
- [x] **`src/app/api/olt/[oltId]/ont/route.ts`** — GET (list ONT dari DB) + POST (register ONT baru: `registerOnt()` + simpan DB)
- [x] **`src/app/api/olt/[oltId]/ont/[ontId]/route.ts`** — GET (detail + live status) + DELETE (`deleteOnt()` + hapus DB)
- [x] **`src/app/api/olt/[oltId]/ont/[ontId]/reboot/route.ts`** — POST: `rebootOnt()`
- [x] **`src/app/api/olt/[oltId]/ont/status/route.ts`** — GET: `getOntStatusBulk()` → update cache `rxPower` + `status` di DB

### Sprint 18.4: Dashboard UI — 2 hari

- [x] **`src/app/dashboard/network/olt/page.tsx`** — OLT Manager:
  - Tabel: Nama | Vendor | Model | IP | Protocol | ONT Terdaftar | Status Koneksi | Aksi
  - Modal tambah/edit OLT (semua field, password masked)
  - Tombol "Test Koneksi" → badge hijau (sistem info) / merah (error)
  - Sidebar tambah sub-item "OLT Management"
- [x] **`src/app/dashboard/network/olt/[oltId]/page.tsx`** — ONT Manager:
  - Panel kiri: System Info live (hostname, version, uptime, suhu jika ada)
  - Panel kanan: Tabel ONT: PON Port | ONU ID | SN | Pelanggan | RX Power | Status | Aksi
  - Badge RX Power: 🟢 Hijau (>-25 dBm), 🟡 Kuning (-25 s/d -27), 🔴 Merah (<-27 dBm), ⚠️ LOS
  - Tombol **"🔍 Scan ONT Baru"** → modal daftar unconfigured ONTs → tombol "Register" per ONT
  - Tombol **"📊 Refresh Status"** → poll live status semua ONT
- [x] **`src/app/dashboard/layout.tsx`** — Tambah sub-menu "OLT Management" di bagian Network

### Sprint 18.5: Auto-Provisioning & Customer Integration — 1.5 hari

- [x] **`src/app/api/customers/route.ts`** *[MODIFY]*:
  - POST handler: setelah berhasil create PPPoE secret, cek `body.ontSn` + `body.oltId`
  - Jika ada → fetch `OltDevice` dari DB → `getOltClient(olt).registerOnt(params)` → simpan `OntDevice` ke DB dengan relasi ke Customer
  - Error pada registerOnt tidak membatalkan pembuatan pelanggan (non-blocking, log warning)
- [x] **`src/app/dashboard/pelanggan/page.tsx`** *[MODIFY]*:
  - Section opsional **"ONT Binding"** di form tambah pelanggan:
    - Dropdown pilih OLT aktif
    - Tombol "🔍 Scan ONT Baru" → fetch `/api/olt/[id]/discovery` → tampilkan list SN + PON Port
    - Dropdown pilih ONT dari hasil scan
    - Input: VLAN, Line Profile, Service Profile (pre-fill dari default tenant)
  - Card **"📡 Status ONT"** di modal detail pelanggan:
    - SN, PON Port, VLAN, ONU ID
    - Status live badge: 🟢 Online / 🔴 Offline / ⚠️ LOS
    - RX Power dengan warna dinamis
    - Tombol: **"Reboot ONT"** + **"Unbind ONT"**

### Sprint 18.6: Huawei Driver (Prioritas 2) — 1.5 hari

- [x] **`src/lib/olt/drivers/HuaweiOltClient.ts`**:
  - Login → `enable` → `config`
  - `getUnconfiguredOnts()`: `display ont autofind all` → parse tabel SN + slot/port
  - `registerOnt(params)`: `interface gpon 0/{slot}` → `ont add {port} {id} sn-auth {sn} omci ont-lineprofile-id {lp} ont-srvprofile-id {sp}`
  - `deleteOnt(port, id)`: `interface gpon 0/{slot}` → `ont delete {port} {id}`
  - `getOntStatus(port, id)`: `display ont info {port} {id}` + `display ont optical-info {port} {id}`
  - `getSystemInfo()`: `display version`
  - `rebootOnt(port, id)`: `ont reset {port} {id}`

### Sprint 18.7: VSOL Driver (Prioritas 3) — 1 hari

- [x] **`src/lib/olt/drivers/VsolOltClient.ts`**:
  - Login → `enable`
  - `getUnconfiguredOnts()`: `show onu auto-find` → parse SN + port
  - `registerOnt(params)`: `interface gpon-olt 0/{port}` → `onu add {id} sn {sn}` → bind profile
  - `deleteOnt(port, id)`: `interface gpon-olt 0/{port}` → `no onu {id}`
  - `getOntStatus(port, id)`: `show onu status gpon-olt 0/{port}`
  - `getSystemInfo()`: `show version`
  - Note: Jalankan `cfgmib save` setelah setiap perubahan konfigurasi

### Verification Plan Fase 18
1. `npx tsc --noEmit` — zero TypeScript errors
2. `npm run build` — production build sukses
3. **Simulation Mode**: Tambah OLT vendor "SIMULATION" → test semua fitur UI tanpa OLT fisik
4. **ZTE Real Test** (jika tersedia): Connect ZTE C320 via Telnet → `show gpon onu uncfg` → register ONT → cek status optik → reboot → delete
5. **E2E Auto-Provisioning**: Tambah pelanggan → scan & bind ONT → verifikasi record `OntDevice` di DB → verifikasi ONT terdaftar di OLT fisik

---

## 4. Strategi Deployment & Pengoperasian

### 4.1. Deployment Cloud (Vercel) — Direkomendasikan

```
Vercel (Next.js)
    ├── Database: Turso (SQLite terdistribusi) atau Neon (PostgreSQL)
    ├── Cron Jobs: vercel.json — bandwidth (5 menit), isolir (harian), reminder (harian)
    ├── MikroTik Access: Cloudflare Tunnel → `cloudflared` di server lokal
    └── WhatsApp: Baileys session persist di Vercel KV atau Blob Storage
```

**Environment Variables Wajib:**
```env
DATABASE_URL=           # Turso / Neon connection string
NEXTAUTH_SECRET=        # Random secret untuk JWT
NEXTAUTH_URL=           # URL publik aplikasi (https://...)
ENCRYPTION_KEY=         # 32-byte hex untuk AES-256-GCM
CRON_SECRET=            # Secret untuk autentikasi endpoint cron
XENDIT_SECRET_KEY=      # Xendit API key
MIDTRANS_SERVER_KEY=    # Midtrans server key
OCR_SPACE_API_KEY=      # OCR.Space API key
```

### 4.2. Pengoperasian Lokal (Windows/Raspberry Pi)

Database: SQLite file `prisma/dev.db` — tidak perlu konfigurasi eksternal.

**Local Starter Script (`start-light.bill.bat`):**
```batch
@echo off
echo Memulai Light.Bill...
cd lightbill-app
start /B npm run dev
timeout /t 3 /nobreak >nul
start http://localhost:3000
echo Aplikasi berjalan di http://localhost:3000
echo Jangan tutup jendela ini!
pause
```

### 4.3. Database Migration Workflow

Setiap kali schema Prisma diubah (Fase 10, 14, 15, 16):
```bash
# Development
npx prisma migrate dev --name "nama_perubahan"

# Production (jalankan setelah deploy)
npx prisma migrate deploy
```

> **⚠️ Penting:** Selalu backup `dev.db` sebelum menjalankan migrasi di production.

---

## 5. Ringkasan Estimasi & Prioritas

| Fase | Fitur | Prioritas | Est. |
|---|---|---|---|
| **9** | Laporan Keuangan Matrix + Harian + Tahunan | ✅ Selesai | - |
| **10** | Backup & Restore Data | ✅ Selesai | - |
| **11** | Activity Log & Router Syslog Viewer | ✅ Selesai | - |
| **12** | PPPoE Session History per Pelanggan | ✅ Selesai | - |
| **13** | Setup Guide, Script Generator & DHCP Sync | ✅ Selesai | - |
| **14** | Billing Cycle Fleksibel (Fixed/Cycle) | ✅ Selesai | - |
| **15** | Field KTP/SIM Pelanggan | ✅ Selesai | - |
| **16** | Hotspot MAC Lock | ✅ Selesai | - |
| **17** | Changelog Page (Dipindah ke Fase 21) | 🟢 Nice | - |
| **18** | Integrasi OLT GPON — Sprint 1 (ZTE+UI+API) | ✅ Selesai | - |
| **18** | Integrasi OLT GPON — Sprint 2 (Huawei+VSOL) | ✅ Selesai | - |
| **19** | Konektivitas Multi-Mode (Direct/VPN/Bridge Agent) | ✅ Selesai | - |
| **20** | OLT Health Monitoring & Auto-Alert | ✅ Selesai | - |
| **22** | Registrasi Pelanggan oleh Teknisi (Field Registration) | ✅ Selesai | - |
| **23** | Live Chat Portal Pelanggan & WhatsApp Bot Interaktif (Fase X) | ✅ Selesai | - |
| | **TOTAL** | | **0** |

---

## Fase 19 — Konektivitas OLT Multi-Mode (Direct / VPN / Bridge Agent)

> Fase ini berjalan **paralel** atau setelah Fase 18 Sprint 2. Tidak memerlukan Huawei/VSOL selesai terlebih dahulu.

### Sprint 19.1: Schema & Backend Core (~2 hari)

- [x] **`prisma/schema.prisma`** — Tambah field ke model `OltDevice`:
  - `connectMode String @default("direct")` — `"direct"` | `"vpn"` | `"bridge"`
  - `vpnType String?` — `"openvpn"` | `"wireguard"` | `"ipsec"` | `"other"`
  - `vpnNotes String?` — catatan bebas konfigurasi VPN (informatif, tidak operasional)
  - `agentUrl String?` — URL Bridge Agent, mis. `https://bridge-site-a.light.bill.id`
  - `agentToken String?` — Bearer token — **AES-256-GCM encrypted**
- [x] Jalankan `npx prisma db push` + `npx prisma generate`

- [x] **`src/lib/olt/BridgeSession.ts`** — [NEW]:
  - Implementasi interface session yang sama dengan `TelnetSession`/`SshSession`
  - `sendCommand(cmd): Promise<string>` — POST ke `agentUrl/api/olt-proxy/command`
  - `sendCommands(cmds): Promise<string[]>` — batch untuk efisiensi
  - Bearer token auth, timeout 30 detik, error handling HTTP non-200
  - **Driver ZTE/Huawei/VSOL tidak perlu diubah sama sekali**

- [x] **`src/lib/olt/OltClientFactory.ts`** — [MODIFY]:
  ```
  connectMode === 'bridge'      → new BridgeSession(agentUrl, agentToken, host, ...)
  connectMode === 'direct'|'vpn' → new TelnetSession atau SshSession (identik)
  Vendor mapping tetap sama: ZTE → ZteOltClient, dst.
  ```

- [x] **`src/app/api/olt/route.ts`** — [MODIFY] POST handler:
  - Terima `connectMode`, `vpnType`, `vpnNotes`, `agentUrl`, `agentToken`
  - Enkripsi `agentToken` via `crypto.ts` sebelum simpan ke DB
  - GET: kembalikan semua field kecuali `agentToken` plaintext

- [x] **`src/app/api/olt/[oltId]/route.ts`** — [MODIFY] PUT handler:
  - Update field mode; re-encrypt jika `agentToken` berubah

- [x] **`src/app/api/olt/[oltId]/test/route.ts`** — [MODIFY]:
  - Response tambah: `{ connectMode, agentLatencyMs?, oltLatencyMs?, systemInfo }`

### Sprint 19.2: UI Dashboard (~1.5 hari)

- [x] **`src/app/dashboard/olt/page.tsx`** — [MODIFY]:
  - Tambah selector tab mode di modal Tambah/Edit OLT:
    - `🟢 Mode 1: Direct | 🔵 Mode 2: VPN | 🟠 Mode 3: Bridge Agent`
  - Form kondisional per mode terpilih:
    - **Direct**: `host`, `port`, `protocol`, `username`, `password`
    - **VPN** (tambahan): `vpnType` dropdown, `vpnNotes` textarea
    - **Bridge**: `host`/`port`/`protocol`/`username`/`password` (OLT di sisi agen), `agentUrl`, `agentToken`
  - Link **"📖 Panduan Instalasi Bridge Agent"** hanya muncul di mode Bridge
  - Tabel OLT: tambah kolom **Mode** dengan badge 🟢/🔵/🟠
  - Halaman detail OLT: tampilkan mode + info koneksi (untuk Mode 2 tampilkan tipe VPN; Mode 3 tampilkan URL agen)

- [x] **Modal Panduan Bridge Agent** — [NEW inline modal]:
  - Tab 3 opsi instalasi: `npm global`, `Docker`, `Cloudflare Tunnel`
  - Token: auto-generate UUID, tombol copy
  - Instruksi verifikasi `curl http://localhost:7800/health`
  - Contoh env file `.env` untuk agen

### Sprint 19.3: Package Bridge Agent (~2 hari)

Bridge Agent adalah **aplikasi Node.js terpisah** — bisa jadi repo tersendiri atau subdirektori di monorepo.

- [x] **`olt-bridge-agent/`** — inisialisasi package Node.js + Fastify/Express:
  - `GET /health` — return `{ status: "ok", version, oltHost }` tanpa autentikasi
  - `POST /api/olt-proxy/command` — terima batch commands, buka Telnet/SSH ke OLT, return output
  - `GET /api/olt-proxy/test` — test konektivitas ke OLT tanpa mengirim command

- [x] **Keamanan Agent**:
  - Bearer token auth (token di-hash bcrypt saat startup)
  - Rate limiting (max 10 req/detik per IP)
  - CORS hanya dari IP server LNB (opsional, tapi direkomendasikan)
  - Timeout koneksi OLT: 15 detik

- [x] **Deployment**:
  - `npm install -g light.bill-olt-bridge` + CLI entry point
  - `Dockerfile` untuk deployment Docker
  - README dengan 3 opsi: npm, Docker, Cloudflare Tunnel

- [x] **Cloudflare Tunnel Support** (opsional tapi direkomendasikan):
  - Dokumentasi integrasi dengan `cloudflared tunnel --url http://localhost:7800`
  - URL yang digenerate Cloudflare langsung bisa didaftarkan sebagai `agentUrl` di LNB

### Sprint 19.4: Testing & Dokumentasi (~1 hari)

- [x] **Unit Test `BridgeSession.ts`**:
  - Mock HTTP server lokal
  - Test `sendCommand` sukses dan error (HTTP 401, 500, timeout)
  - Test `sendCommands` batch

- [x] **Integration Test Mode 3 E2E**:
  - Jalankan agen lokal di port 7800
  - Tambah OLT mode Bridge di UI (dengan `host=localhost:23` di sisi agen and vendor SIMULATION)
  - Test discovery, register, status, reboot via agen
  - Verifikasi latency `agentLatencyMs` muncul di response test koneksi

- [x] **Build Verification**: `npm run build` — exit code 0
- [x] **Type Check**: `npx tsc --noEmit` — zero errors
- [x] Update `devlog.md` dengan entri Fase 19

### Verification Plan Fase 19

1. `npm run build` — build produksi tanpa error
2. `npx tsc --noEmit` — zero TypeScript errors
3. **Simulation Mode 1**: OLT Direct/VPN masih berjalan seperti sebelumnya
4. **Mode 3 E2E**: Bridge Agent lokal → SimulationOltClient → verifikasi semua operasi OLT berjalan
800. **UI Validation**: Form kondisional mode OLT tampil/sembunyi dengan benar per mode terpilih

---

## Fase 20 — OLT Health Monitoring & Auto-Alert (CRITICAL)

**Estimasi:** ~4 hari kerja | **Nilai Bisnis:** Tinggi (Proaktif deteksi ONT down/LOS)

### Sprint 20.1: Auto-Polling ONT Status via Vercel Cron
- **`prisma/schema.prisma`**: Tambah model `OntStatusHistory` (id, tenantId, ontId, oltId, status, rxPower, txPower, recordedAt). Tambah field konfigurasi di `Tenant` (`oltAlertEnabled`, `oltAlertThresholdWarn`, `oltAlertThresholdCrit`, `oltAlertAdminPhones`, `oltAlertTechPhones`, `oltHistoryRetentionDays`).
- **`src/app/api/cron/ont-health/route.ts`**: Cron job interval 10 menit. Ambil semua OLT aktif, poll status setiap ONT, catat `OntStatusHistory`, dan auto-purge data lama berdasarkan `oltHistoryRetentionDays`.
- **`vercel.json`**: Tambah schedule `*/10 * * * *` untuk cron ont-health.

### Sprint 20.2: Sistem Alert Threshold Optik ke WhatsApp
- **Logic Anti-Flooding**: Simpan state `lastAlertLevel` dan `lastAlertAt` di `OntDevice`. Hanya kirim WA jika level berubah (Normal/Warning/Critical/Offline) atau pulih.
- **Distribusi Alert**: Admin menerima semua alert; Teknisi hanya menerima alert Critical/LOS.
- **`src/lib/olt/alert.ts`**: Fungsi kirim notifikasi dinamis via Baileys WA gateway.

### Sprint 20.3: Dashboard OLT Health Overview
- **`src/app/dashboard/olt/page.tsx`**: Tambah tab "🩺 Health Overview". Tampilkan summary cards (Online, Warning, Critical, Offline) dan tabel ONT bermasalah. Tombol "Poll Semua OLT".
- **`src/app/dashboard/olt/[id]/page.tsx`**: Tambah tab "📈 Histori Sinyal". Integrasi Recharts `LineChart` untuk melihat grafik RX Power historis per ONT dengan garis referensi threshold dBm.

### Sprint 20.4: Settings Alert & Retensi
- **`src/app/dashboard/settings/page.tsx`**: Tambahkan seksi "📡 Konfigurasi Alert OLT & Histori".
- **Form UI**: Toggle aktifkan, input threshold (Warning, Critical), input retensi hari, dan input array nomor WhatsApp untuk Admin & Teknisi.

---

## Fase 21 — Changelog & Version History (NICE-TO-HAVE)

**Estimasi:** ~1 hari kerja | **Prioritas:** Setelah Fase 20 selesai

- Buat `CHANGELOG.md` di root project menggunakan format Keep a Changelog.
- Buat parser di `src/app/api/changelog/route.ts` yang membaca file markdown dan mereturn JSON.
- Buat halaman UI `src/app/dashboard/settings/changelog/page.tsx` yang me-render JSON changelog ke bentuk card dengan badge per tipe perubahan (Added, Fixed, Improved, Security).
- Update `src/app/dashboard/layout.tsx` untuk memasukkan link menu Changelog di sidebar Settings.

---

## ✅ Fase 22 — Registrasi Pelanggan oleh Teknisi Lapangan (Field Registration) (SELESAI)

**Estimasi:** — (Selesai) | **Prioritas:** Tinggi (Fase T)

### Sprint 22.1: DB Schema & PPPoE Generator (SELESAI)
- [x] **`prisma/schema.prisma`**: Buat model `CustomerRegistration`, relasi ke `Staff` (submitter/reviewer), relasi ke `Tenant`, `Router`, `Package`, `Customer`. Tambahkan field `Tenant.requireAdminApproval`.
- [x] **`src/lib/pppoe-generator.ts`**: Implementasikan logika normalisasi nama panggilan (lowercase, regex huruf saja) dan ekstraksi digit ke-5 s/d 12 dari NIK KTP, serta fungsi generator username/password PPPoE.
- [x] **Migrasi**: Jalankan `npx prisma db push` dan `npx prisma generate` untuk sinkronisasi db lokal.

### Sprint 22.2: API Routes (CRUD & Approval Atomik) (SELESAI)
- [x] **`src/app/api/field-registration/route.ts`**: POST handler untuk submit registrasi baru (cek conflict username, hitung kredensial PPPoE, support auto-approve jika diset di Tenant). GET handler list registrasi (filter tenant + role).
- [x] **`src/app/api/field-registration/[id]/route.ts`**: GET detail registrasi.
- [x] **`src/app/api/field-registration/[id]/approve/route.ts`**: POST handler admin approval. Menggunakan Prisma `$transaction` atomik untuk membuat record `Customer` (status: active), update status registrasi, push PPPoE secret ke router, buat invoice pertama (prorata), dan kirim WA aktivasi ke pelanggan.
- [x] **`src/app/api/field-registration/[id]/reject/route.ts`**: POST handler admin rejection. Menyimpan alasan penolakan dan mengirim notifikasi WA ke teknisi.
- [x] **`src/app/api/field-registration/[id]/credentials/route.ts`**: GET handler credentials (PPPoE user & pass) berkeamanan tinggi.

### Sprint 22.3: Form UI Pendaftaran & Riwayat Teknisi (SELESAI)
- [x] **`src/app/dashboard/field-registration/page.tsx`**: Form mobile-friendly dengan deteksi lokasi GPS, live preview username PPPoE, modal sukses, salin kredensial, dan tombol cetak PDF.
- [x] **`src/app/dashboard/field-registration/history/page.tsx`**: Riwayat registrasi yang diajukan oleh teknisi dengan status badge interaktif.
- [x] **Struk PDF**: Hubungkan tombol cetak struk PDF mini menggunakan React PDF/jsPDF.

### Sprint 22.4: Panel Review Admin & Konfigurasi (SELESAI)
- [x] **`src/app/dashboard/pelanggan/pending/page.tsx`**: Panel khusus admin untuk review data (approve/reject), kasir hanya bisa melihat (read-only).
- [x] **`src/app/dashboard/layout.tsx`**: Update layout sidebar untuk menampilkan menu pending approval beserta badge counter merah real-time yang mengambil data via API.
- [x] **`src/app/dashboard/settings/general/page.tsx`**: Tambah toggle `requireAdminApproval` untuk konfigurasi auto-approve tenant.
- [x] **`src/app/api/settings/tenant/route.ts`**: Handle update field `requireAdminApproval`.

---

## ✅ Fase 23 — Live Chat Portal Pelanggan & WhatsApp Bot Interaktif (Fase X) (SELESAI)

**Estimasi:** — (Selesai) | **Prioritas:** Tinggi

### Sprint 23.1: Database Schema & Chat Service Layer (SELESAI)
- [x] **`prisma/schema.prisma`**: Buat model `ChatConversation` dan `ChatMessage` dengan relasi ke `Tenant`, `Customer`, dan `Staff`.
- [x] **`src/lib/chat-service.ts`**: Implementasi service layer untuk operasi chat (getOrCreateConversation, sendMessage, markAsRead, closeConversation, forwardToWhatsApp).
- [x] **Migrasi**: Jalankan `npx prisma db push` + `npx prisma generate`.

### Sprint 23.2: API Routes & WhatsApp Bot Enhancement (SELESAI)
- [x] **API Endpoints**: `/api/chat` (list & kirim pesan untuk Staf - Admin, Kasir, Teknisi), `/api/chat/[conversationId]` (detail pesan + auto markAsRead), `/api/chat/unread` (badge polling sidebar), dan `/api/client/chat` (endpoint khusus client portal).
- [x] **Bot Menu Interaktif**: Format nomor `[1]` sampai `[7]` pada WhatsApp Bot.
- [x] **Perintah Bot Baru**: `!restart` (auto-disconnect/reconnect sesi PPPoE), `!bayar` (link pembayaran QRIS/VA + panduan pembayaran via Midtrans/Xendit/Tripay), dan `!chat` (eskalasi manual ke Live Chat, bypass auto-reply bot).
- [x] **Logika Anti-Ban WhatsApp**: Tambahkan delay pengiriman acak, simulasi status mengetik (`composing`), dan pencegahan spamming frekuensi tinggi.

### Sprint 23.3: Dashboard Admin — Live Chat Center (SELESAI)
- [x] **Dashboard UI (`/dashboard/livechat`)**: Desain 2-panel (desktop) / tab (mobile) untuk Admin, Kasir, dan Teknisi dengan layout list percakapan dan chat room ala WhatsApp.
- [x] **Notifikasi Suara**: Tambahkan pemutar efek suara "ding" (HTML5 Audio) saat ada pesan baru dari pelanggan di dashboard staf.
- [x] **Sidebar Layout**: Update `/dashboard/layout.tsx` untuk menyertakan menu "Live Chat" beserta badge unread count merah real-time (polling 5 detik).

### Sprint 23.4: Client Portal Live Chat Widget & Polish (SELESAI)
- [x] **Floating Chat Widget**: Tombol bundar di pojok kanan bawah portal pelanggan yang bisa expand menjadi pop-up chat messenger mini.
- [x] **Quick Actions**: Tombol cepat untuk isi otomatis input chat ("Cek Tagihan", "Lapor Gangguan", "Status Koneksi").
- [x] **Pemberitahuan & Audio Asset**: Menyediakan file audio notifikasi `public/audio/ding.mp3` dan menambahkan penanganan visual (indikator loading/kirim).

---

## ✅ Fase 24 — Integrasi Notifikasi Multi-Channel (Telegram & Email Fallback) (Fase Y) (SELESAI)

**Estimasi:** — (Selesai) | **Prioritas:** Tinggi

### Sprint 24.1: Pembaruan Skema Database & Setup Webhook (SELESAI)
- [x] **`prisma/schema.prisma`**: Update model `Tenant` (tambah `telegramBotToken`, `emailProvider`, config SMTP/Resend), update model `Customer` (tambah `telegramChatId`, `email`), dan buat model baru `TelegramLinkToken` untuk pairing.
- [x] **Migrasi DB**: Eksekusi `npx prisma db push` + `npx prisma generate`.
- [x] **`src/app/api/telegram/webhook/route.ts`**: Setup API route webhook Telegram untuk menerima message dari bot (handling `/start LINK_TOKEN`).

### Sprint 24.2: Telegram Sender Engine & Logika Pairing (SELESAI)
- [x] **`src/lib/telegram-engine.ts`**: Buat utility service dengan `node-fetch` untuk memanggil metode `sendMessage` API Telegram secara langsung (tanpa overhead dependency besar).
- [x] **`src/app/api/client/telegram-pairing/route.ts`**: Buat API endpoint Portal Klien untuk men-generate token OTP (CUID / NanoID pendek) dan menampilkannya kepada pelanggan, serta polling validasi pairing berhasil atau belum.

### Sprint 24.3: Email Sender Engine (SMTP & Resend SDK) (SELESAI)
- [x] **`src/lib/email-engine.ts`**: Implementasi pengiriman email transaksional dengan `nodemailer` (untuk SMTP) dan/atau `@resend/node` untuk Resend API.
- [x] **Template Email HTML**: Buat template HTML reponsif minimalis (Invoice Tagihan, Aktivasi, Peringatan Isolir) menggunakan substitusi string atau library JSX.

### Sprint 24.4: Core Notification Routing System (SELESAI)
- [x] **`src/lib/notification-service.ts`**: Buat sentralisasi logika notifikasi. Evaluasi status konektivitas WA Gateway; jika gagal, router fallback otomatis melempar notifikasi ke `telegram-engine` atau `email-engine` berdasarkan data kontak fallback pelanggan.
- [x] **Multi-Cast / Prioritas**: Susun preferensi tenant: apakah selalu dikirim ke semua jalur (broadcast) atau murni sekuensial WA -> Telegram -> Email.

### Sprint 24.5: Antarmuka Pengaturan (UI) & Validasi Build (SELESAI)
- [x] **`src/app/dashboard/settings/notifications/page.tsx`**: Tab UI baru untuk mengatur kredensial Telegram Bot & Email Provider, termasuk tombol pengujian koneksi (Send Test Message).
- [x] **`src/app/client/dashboard/profile/page.tsx`**: Update Portal Klien, sediakan field pembaruan Email dan tombol interaktif "Hubungkan Telegram" dengan modal pop-up instruksi pairing.
- [x] **Finalisasi**: Uji Type Checking (`npx tsc --noEmit`) dan Build.

---

## ✅ Fase 25 — Ekspansi Payment Gateway Lokal (Tripay/Duitku) & Simulator (Fase Z) (SELESAI)

**Estimasi:** — (Selesai)

### Sprint 25.1: Database Schema & PaymentTransaction Model (SELESAI)
- **`prisma/schema.prisma`**: 
  - Update model `Tenant` dengan menambahkan field kredensial Tripay (`tripayApiKey`, `tripayPrivateKey`, `tripayMerchantCode`), Duitku (`duitkuMerchantCode`, `duitkuApiKey`), dan toggle `chargeFeeToCustomer` (Boolean).
  - Update enum/default value `paymentGateway` pada `Tenant` untuk mendukung `"tripay"`, `"duitku"`, dan `"simulator"`.
  - Buat model `PaymentTransaction` (id, tenantId, invoiceId, gateway, externalRef, paymentChannel, vaNumber, qrString, amount, fee, totalPaid, status, expiredAt, paidAt, createdAt, updatedAt) dengan relasi ke `Tenant` dan `Invoice`.
- **Migrasi**: Jalankan `npx prisma db push` + `npx prisma generate`.

### Sprint 25.2: Simulator Engine & Simulator Webhook Endpoint (SELESAI)
- **`src/lib/payment/simulator-engine.ts`**: Implementasikan logika generator Virtual Account tiruan (contoh prefix `88888` + nomor HP pelanggan) dan QRIS string fiktif. Buat helper function untuk menstimulasikan pembayaran sukses dengan mengirim callback HTTP POST ke endpoint callback internal.
- **`src/app/api/payment/simulator/pay/route.ts`**: Handler POST untuk memicu simulasi pembayaran (mock callback payload) sehingga memicu update invoice lunas dan pelepasan isolir router.
- **`src/app/api/payment/simulator/webhook/route.ts`**: Webhook endpoint simulasi penerimaan callback sukses dari simulator, memproses pencatatan status lunas secara lokal.

### Sprint 25.3: Integrasi API Aggregator (Tripay & Duitku Clients) (SELESAI)
- **`src/lib/payment/tripay-engine.ts`**: Buat client wrapper untuk endpoint Tripay API. Implementasikan pembuatan closed payment VA/QRIS, kalkulasi biaya (fee sharing) secara dinamis jika `chargeFeeToCustomer` bernilai `true`, dan validasi signature callback menggunakan HMAC-SHA256.
- **`src/lib/payment/duitku-engine.ts`**: Buat client wrapper untuk Duitku API. Implementasikan pembuatan request VA/QRIS dan verifikasi signature MD5 callback.
- **Webhook API Routes**:
  - `/api/payment/tripay/webhook/route.ts`: Handler callback untuk Tripay.
  - `/api/payment/duitku/webhook/route.ts`: Handler callback untuk Duitku.
  - Keduanya melakukan validasi signature, pencarian transaksi, penandaan invoice `PAID`, reaktivasi MikroTik, dan notifikasi lunas via WA/Telegram/Email.

### Sprint 25.4: Widget Pemilihan Bank di Portal Klien & Otomatisasi (SELESAI)
- **`src/app/invoice/[id]/page.tsx`**: 
  - Tampilkan opsi pilihan bank nasional (BCA, Mandiri, BNI, BRI, Permata) dan QRIS dengan logo yang dinamis.
  - Tampilkan rincian nominal pembayaran (Tagihan Dasar + Biaya Layanan jika diaktifkan).
  - Tampilkan QR Code menggunakan QRIS string dinamis.
  - Sediakan tombol khusus "Bayar Instan (Simulasi)" untuk pengujian ketika tenant menggunakan payment gateway simulator.
  - Polling berkala via API status checkout untuk mendeteksi perubahan status pembayaran secara real-time.

### Sprint 25.5: Pengaturan Kredensial Tenant (Admin Dashboard) (SELESAI)
- **`src/app/dashboard/settings/payment/page.tsx`**: 
  - Tambahkan panel input kredensial Tripay & Duitku.
  - Tambahkan toggle switch "Bebankan Biaya Transaksi ke Pelanggan".
  - Dukung pilihan gateway "Simulator (Mode Uji Coba)".
- **`src/app/api/settings/tenant/route.ts`**: Update API settings handler untuk memproses penyimpanan field kredensial baru.

---

## ✅ Fase 26 — Sistem Manajemen Inventaris & Aset (Inventory Management) (SELESAI)

### Sprint 26.1: Persiapan Skema Database Inventaris & Aset (SELESAI)
- [x] **`prisma/schema.prisma`**:
  - Tambahkan model `DeviceAsset` dengan atribut: `id`, `tenantId`, `category`, `brand`, `model`, `sn`, `macAddress`, `status`, `staffId` (relasi), `customerId` (relasi).
  - Tambahkan model `ConsumableStock` dengan atribut: `id`, `tenantId`, `category`, `name`, `quantity`, `unit`, `minStockLevel`.
  - Tambahkan model `InventoryLog` untuk melacak riwayat pergerakan aset dan stok.
  - Tambahkan field preferensi tenant `requireAssetHandover` (Boolean) di model `Tenant`.
- [x] Lakukan `npx prisma db push` dan `npx prisma generate` untuk sinkronisasi skema baru.

### Sprint 26.2: API Endpoint Manajemen Inventaris (SELESAI)
- [x] Buat file dan logic untuk `src/app/api/inventory/devices/route.ts` (GET, POST).
- [x] Buat file dan logic untuk `src/app/api/inventory/consumables/route.ts` (GET, POST).
- [x] Buat file dan logic untuk mutasi stok di `src/app/api/inventory/consumables/[id]/adjust/route.ts`.
- [x] Buat API Endpoint pergerakan (Movement): `borrow`, `install`, `return`, `handover-confirm`.

### Sprint 26.3: UI/UX Dashboard Inventaris (SELESAI)
- [x] **`src/app/dashboard/inventory/page.tsx`**:
  - Tab 1: **Perangkat (Devices)** dengan tabel SN dan filter status (Gudang, Dipinjam, Terpasang).
  - Tab 2: **Barang Habis Pakai (Consumables)** dengan indikator Low Stock (warna merah/kuning jika `quantity <= minStockLevel`).
  - Tab 3: **Log Pergerakan** yang menampilkan riwayat mutasi berdasarkan rentang waktu atau referensi SN.
  - Form dialog "Tambah/Edit Perangkat" dan "Update Stok Barang".

### Sprint 26.4: Integrasi Profil Pelanggan & Teknisi (SELESAI)
- [x] **`src/app/dashboard/pelanggan/page.tsx`**:
  - Tambahkan tab/kartu informasi perangkat yang sedang terpasang di rumah pelanggan tersebut.
  - Hubungkan aksi penarikan perangkat ("Retur/Tarik Alat") ketika pelanggan berhenti berlangganan.
- [x] **`src/app/dashboard/staff/page.tsx`**:
  - Tampilkan tabel perangkat (SN) yang saat ini sedang dipinjam (borrowed) oleh staf/teknisi terkait beserta status Handover-nya.

## ✅ Fase 27: Sistem Ticketing & SLA Terstruktur (Helpdesk) (SELESAI)

### Sprint 27.1: Skema Database & Persiapan Model (SELESAI)
- [x] **`prisma/schema.prisma`**:
  - Tambahkan `category String @default("LAINNYA")` pada model `Ticket`. Kategori yang didukung: `GANGGUAN` (Masalah koneksi), `TAGIHAN` (Masalah pembayaran/invoice), `MUTASI` (Pindah alamat pasang), `GANTI_PASSWORD` (Ganti password/SSID Wi-Fi), dan `LAINNYA`.
  - Tambahkan `resolvedAt DateTime?` pada model `Ticket`.
  - Update default status & dokumentasi enum `status` (`OPEN`, `IN_PROGRESS`, `PENDING`, `RESOLVED`, `CLOSED`).
- [x] Lakukan `npx prisma db push` dan `npx prisma generate` untuk memperbarui tipe data Prisma Client.

### Sprint 27.2: API Endpoints & Notifikasi WhatsApp Terintegrasi (SELESAI)
- [x] Buat file dan logic untuk `/api/tickets` (GET untuk list tiket dengan SLA calculation).
- [x] Buat file dan logic untuk `/api/tickets/[id]/action` (POST untuk assign, claim, resolve).
- [x] Integrasikan engine notifikasi WhatsApp untuk:
  - Kirim pesan ke pelanggan saat tiket di-approve/claim teknisi (`IN_PROGRESS`).
  - Kirim pesan ke pelanggan saat tiket diselesaikan (`RESOLVED`).
  - Kirim notifikasi darurat ke Admin/Owner jika tiket gangguan melewati 24 jam (`SLA Breached`).
- [x] Perbarui `/api/whatsapp` (bot) untuk menyinkronkan kategori tiket `GANGGUAN`.

### Sprint 27.3: Halaman Helpdesk Dasbor & Alert Banner Utama (SELESAI)
- [x] **`src/app/dashboard/page.tsx`**:
  - Tambahkan banner peringatan merah menyala di atas dasbor jika ada gangguan aktif (`GANGGUAN` dengan status `OPEN`/`IN_PROGRESS`).
- [x] **`src/app/dashboard/tickets/page.tsx`**:
  - Buat halaman Helpdesk dengan filter kategori dan status tiket.
  - Tampilkan badge merah berkedip `🔴 SLA Breached` jika tiket gangguan > 24 jam belum berstatus resolved.
  - Tambahkan modal detail tiket untuk penugasan teknisi, klaim mandiri, chat message, dan penyelesaian.

### Sprint 27.4: Halaman Client Portal & Penyesuaian Fitur (SELESAI)
- [x] **`src/app/client/dashboard/page.tsx`**:
  - Tambahkan dropdown pilihan kategori di form pembuatan tiket baru.
  - Tampilkan pesan pemberitahuan live berwarna biru/hijau di dasbor pelanggan jika gangguan sedang dalam proses penanganan oleh teknisi lapangan.
- [x] Uji alur pembuatan, penanganan (klaim/penugasan), notifikasi WA otomatis, dan penyelesaian secara end-to-end.

---

## ✅ Fase 28: Integrasi Radius Server Terpusat (Centralized RADIUS) (SELESAI)

### Sprint 28.1: Pembaruan Skema Database (SELESAI)
- [x] **`prisma/schema.prisma`**:
  - Update model `Router` dengan menambahkan field `authMode` (default `"local"`), `radiusSecret`, `nasIpAddress`, dan `coaPort` (default `3799`).
  - Tambahkan model `RadiusSession` untuk mencatat log koneksi aktif (start, interim update, stop) dan total transfer data (`bytesIn` & `bytesOut`).
- [x] Jalankan `npx prisma db push` & `npx prisma generate` untuk menyinkronkan data schema.

### Sprint 28.2: Endpoint API Authentication & Soft-Isolir (SELESAI)
- [x] **`/api/radius/auth`**:
  - Validasi router NAS-IP dan mode autentikasi router.
  - Validasi kredensial pengguna (PPPoE / Hotspot) langsung dari database tenant.
  - **Soft-Isolir**: Injeksi parameter `Mikrotik-Address-List = "ISOLIR_POOL"` jika status pelanggan terisolir, sehingga pelanggan dapat diarahkan ke halaman peringatan tagihan tanpa mematikan sesi koneksinya.
  - Kirim parameter `Mikrotik-Rate-Limit` sesuai profil kecepatan paket pelanggan.

### Sprint 28.3: Endpoint API Accounting (SELESAI)
- [x] **`/api/radius/acct`**:
  - Tangani status `Start` untuk merekam sesi online baru di `RadiusSession`.
  - Tangani status `Interim-Update` untuk memperbarui volume data masuk & keluar secara berkala.
  - Tangani status `Stop` untuk menutup sesi koneksi.

### Sprint 28.4: Skrip Setup Otomatis FreeRADIUS (SELESAI)
- [x] **`scripts/radius-setup.sh`**:
  - Skrip bash instalasi otomatis FreeRADIUS dan `rlm_rest` di VPS Linux.
  - Automasi konfigurasi virtual server RADIUS untuk meneruskan payload JSON ke endpoint REST API Light.Bill.

---

## ✅ Fase 29: Penyempurnaan & Roadmap RADIUS Terpusat (SELESAI)

### Sprint 29.1: Integrasi Pseudo-CoA / Pemutusan Koneksi via RouterOS API (SELESAI)
- [x] Implementasikan integrasi RouterOS API (`lib/mikrotik.ts`) untuk mematikan sesi aktif secara instan ketika ada pelunasan tagihan isolir (sebagai pengganti UDP port 3799).
- [x] Buat helper class khusus untuk eksekusi perintah pemutusan koneksi PPPoE dan Hotspot.

### Sprint 29.2: Monitoring Sesi Online Aktif (Live Sessions) (SELESAI)
- [x] Buat halaman visual `/dashboard/monitor/radius-sessions` yang membaca data `RadiusSession` berstatus `active` lengkap dengan tombol aksi "Kick/Disconnect".
- [x] Integrasikan tombol aksi tersebut dengan helper RouterOS API di Sprint 29.1.

### Sprint 29.3: Enforcement FUP (Fair Usage Policy) & Kuota Otomatis (SELESAI)
- [x] Tambahkan parser volume data bulanan pada interim update accounting untuk mendeteksi FUP terlampaui.
- [x] Implementasikan API trigger untuk menurunkan batas kecepatan Simple Queue via RouterOS API secara dinamis saat limit FUP dilewati.

### Sprint 29.4: Integrasi Parameter Voucher Hotspot (SELESAI)
- [x] Perluas API Auth RADIUS agar dapat mengirim atribut `Session-Timeout` dan `Mikrotik-Total-Limit` untuk pembatasan voucher hotspot prabayar.

---

## 🟢 Fase 30: Advanced NOC Alerts, IPAM & Visualisasi Topologi Jaringan Dinamis (SELESAI)

### Sprint 30.1: Integrasi Telegram & WhatsApp Alert Degradasi Jaringan (SELESAI)
- [x] Buat cron checker `/api/cron/network-ping` yang secara otomatis melakukan ICMP ping / API check ke setiap router terdaftar.
- [x] Implementasikan notifikasi instan ke Telegram Channel & WhatsApp Admin jika terjadi kegagalan ping (> 3 kali berturut-turut) atau degradasi performa (latency > 150ms).
- [x] Rekam histori status online/offline router ke tabel baru `RouterPingLog` untuk pelaporan SLA bulanan.


### Sprint 30.2: IP Address Management (IPAM) & Monitoring DHCP Pool (SELESAI)
- [x] Tambahkan API endpoint `/api/routers/[id]/ip-pools` untuk membaca alokasi IP Address dari DHCP Pool dan PPPoE Local Pool MikroTik.
- [x] Buat visual gauge chart di dashboard monitoring untuk memantau kapasitas IP pool (peringatan jika kapasitas terisi > 90%).
- [x] Tambahkan auto-detection IP conflict antar pelanggan PPPoE statis di database LNB.

### Sprint 30.3: Visualisasi Topologi Network Grafis SVG Dinamis (SELESAI)
- [x] Kembangkan komponen React visual interaktif berbasis SVG/D3 untuk menampilkan peta topologi jaringan dari ODC, ODP hingga Router NAS.
- [x] Integrasikan status live pelanggan (aktif/isolir/nonaktif) ke dalam node grafis peta topologi.
- [x] Tampilkan indikator status link (garis hijau = terhubung, merah = putus, kuning = degradasi redaman dBm tinggi).

### Sprint 30.4: Peta ODP dengan Heatmap Sinyal ONU (SELESAI)
- [x] Integrasikan data redaman dBm (Rx/Tx Optical Power) ONU pelanggan dari OLT ke peta Leaflet.js.
- [x] Buat heatmap overlay untuk mengidentifikasi area dengan redaman kabel fiber optik yang buruk (redaman > -27 dBm ditandai zona merah).
- [x] Tambahkan filter pencarian cepat ODP bermasalah langsung di peta admin.

---

## ✅ Fase 31 — Advanced OLT GPON Automation (Zero-Touch Provisioning) (SELESAI)

**Estimasi:** — (Selesai)

### Sprint 31.1: DB Schema & ZTP Profiles (~1 hari)
- [x] **`prisma/schema.prisma`**:
  - Buat model `OltZtpProfile` (id, tenantId, oltId, name, pppoeProfile, serviceVlan, userVlan, defaultPackageId, autoActivate, defaultSsidPppoe, defaultSsidHotspot).
  - Tambah status `PENDING_ZTP` pada status pelanggan.
- [x] Jalankan `npx prisma db push` + `npx prisma generate` untuk update schema.

### Sprint 31.2: ZTP Polling & Provisioning Engine (~1 hari)
- [x] **`src/app/api/cron/olt-ztp/route.ts`** — Cron handler setiap 5 menit:
  - Cari OLT aktif, jalankan command discovery (`show onu uncfg` di ZTE / `display onu autofind` di Huawei).
  - Jika terdeteksi ONU baru, cari kecocokan PON port dengan `OltZtpProfile`.
  - Daftarkan secara otomatis ke OLT, konfigurasikan VLAN WAN dan Wi-Fi Multi-SSID.
  - Buat akun PPPoE acak di MikroTik.
  - Kirim WhatsApp ke admin/teknisi berisi link registrasi cepat berisi parameter ONU (serial number, OLT, PON port).

### Sprint 31.3: Dual-WAN Wi-Fi SSID & OMCI Driver (~0.5 hari)
- [x] Konfigurasi OMCI untuk membagi port WAN ONU menjadi dua koneksi:
  1. **SSID 1 (PPPoE)**: Dial PPPoE lokal dari router ONU untuk internet rumah.
  2. **SSID 2 (Bridge)**: Di-bridge langsung ke VLAN Hotspot MikroTik agar memancarkan sinyal hotspot voucher.
- [x] Integrasikan script template OMCI ke driver `ZteOltClient`, `HuaweiOltClient`, dan `VsolOltClient`.

### Sprint 31.4: UI ZTP Manager & Registrasi Otomatis (~0.5 hari)
- [x] **`src/app/dashboard/olt/ztp/page.tsx`** — Halaman manajemen profil ZTP dan log pencarian ONU otomatis.
- [x] **`/field-registration`** — Form registrasi yang dapat diisi instan dengan mengeklik notifikasi WA ZTP.

---

## ✅ Fase 32 — Modul Penggajian & Insentif Teknisi (HR & Payroll) (SELESAI)

**Estimasi:** —

### Sprint 32.1: DB Schema & Tenant Settings (~0.5 hari) - [x] Selesai
- [x] **`prisma/schema.prisma`**:
  - Tambahkan konfigurasi HR pada model `Tenant`: `payrollTicketSlaHours` (Int @default(24)), `payrollAttendanceMode` (String @default("IN_ONLY")), `payrollTaxDeduction` (String @default("MANUAL")).
  - Buat model `PayrollProfile` (relasi 1-to-1 dengan `Staff`) untuk menyimpan rate gaji (`baseSalary`, `dailyAllowance`, `ticketIncentive`, `installIncentive`).
  - Buat model `Payroll` untuk slip gaji bulanan (`period`, `baseSalary`, `totalAllowance`, `totalIncentive`, `totalDeduction`, `netSalary`, `status`).
  - Buat model `IncentiveLog` untuk mencatat komisi per tugas (`type`: TICKET_RESOLVED / INSTALLATION_DONE, `amount`, `referenceId`).
- [x] Jalankan `npx prisma db push` + `npx prisma generate` untuk update schema.

### Sprint 32.2: CRUD Profiles & Engine Penggajian (~1 hari) - [x] Selesai
- [x] **`src/app/api/hr/settings/route.ts`** — API CRUD pengaturan HR global level Tenant.
- [x] **`src/app/api/hr/payroll-profiles`** — API CRUD profil penggajian per-staf/teknisi.
- [x] **`src/app/api/hr/payrolls/generate/route.ts`** — API engine kalkulasi gaji:
  - Hitung total kehadiran berdasarkan `payrollAttendanceMode`.
  - Kumpulkan dan jumlahkan semua komisi dari `IncentiveLog` pada periode tersebut.
  - Terapkan kalkulasi potongan pajak berdasarkan `payrollTaxDeduction`.
  - Simpan record `Payroll` dalam status `DRAFT`.

### Sprint 32.3: Pemicu Insentif Otomatis (Trouble Ticket & Registrasi Baru) (~0.5 hari) - [x] Selesai
- [x] **`/api/tickets/[id]/action`** — Saat tiket berstatus `RESOLVED`, hitung durasi penyelesaian. Jika kurang dari target `payrollTicketSlaHours`, catat insentif ke `IncentiveLog`.
- [x] **`/lib/field-registration-service.ts`** — Saat pemasangan selesai (registrasi disetujui), catat insentif instalasi ke `IncentiveLog`.

### Sprint 32.4: Dashboard HR & Portal Slip Gaji Teknisi (~1 hari) - [x] Selesai
- [x] **`/dashboard/payroll`** — Dashboard rekap slip gaji dan tombol generator payroll bulanan.
- [x] **`/dashboard/payroll` (Payslip view)** — Halaman cetak slip gaji (Payslip layout dengan detail kehadiran, gaji pokok, daftar insentif tiket, dan potongan).
- [x] **`/dashboard/payroll` (Profiles & Settings tabs)** — Panel konfigurasi gaji/rate insentif per staf dan pengaturan global tenant.
- [x] **`/dashboard/payroll` (Self-Service View)** — Antarmuka mandiri teknisi untuk melacak rekapitulasi komisi berjalan dan slip gaji bulanan.

---

## ✅ Fase 33 — AI-Driven Analytics & Churn Rate Prediction (SELESAI)

**Estimasi:** — (Selesai)

### Sprint 33.1: DB Schema & Tenant Analytics Settings (~0.5 hari)
- [x] **`prisma/schema.prisma`**:
  - Tambahkan bidang `churnAlgorithmMode` ("HEURISTIC" | "AI") dan `churnAiApiKey` (String?) ke model `Tenant`.
  - Buat model `CustomerAnalytics` untuk menyimpan riwayat/skor risiko churn per pelanggan.
  - Buat model `FinancialForecast` untuk cache bulanan estimasi keuangan.
- [x] Jalankan `npx prisma db push` + `npx prisma generate` untuk sinkronisasi schema.

### Sprint 33.2: API Engine Analisis Churn & Pengaturan AI (~1 hari)
- [x] **`src/app/api/analytics/settings/route.ts`** — API CRUD pengaturan analytics per-tenant.
- [x] **`src/app/api/analytics/churn/route.ts`** — API Engine Churn Risk:
  - Hitung bobot rule heuristik (latency optik buruk, disconnect HTB/PPPoE, telat bayar invoice, tiket komplain).
  - Mode AI: forward ringkasan data ke API OpenAI/Gemini menggunakan API Key untuk hasil evaluasi dinamis.
  - Rekam/upsert ke `CustomerAnalytics`.

### Sprint 33.3: API Proyeksi Keuangan & Forecast Engine (~0.5 hari)
- [x] **`src/app/api/analytics/forecasting/route.ts`** — API Forecasting Engine:
  - Ambil data transaksi/invoice terbayar dan pendaftaran pelanggan 6 bulan terakhir.
  - Lakukan analisis regresi matematika untuk proyeksi 12 bulan ke depan.
  - Tulis narasi analitik pertumbuhan otomatis (Heuristic / AI).

### Sprint 33.4: Dashboard UI Analytics & Proyeksi Keuangan (~1 hari)
- [x] **`src/app/dashboard/analytics/page.tsx`** — Dashboard analitik terpadu (Tabs: Churn, Forecast, Settings).
  - Tab Churn: Filter status risiko (Kritis/Tinggi/Rendah), tombol Trigger Analisis, dan list tindakan WhatsApp proaktif.
  - Tab Forecast: Recharts line chart (Riil vs Proyeksi), tabel rincian angka bulanan, dan Executive Narrative Report.
  - Tab Settings: Pilihan mode algoritma (Heuristic vs AI) dan field isian API Key aman.

---

## ✅ Fase 34 — Sistem Afiliasi / Referral Otomatis (SELESAI)

**Estimasi:** — (Selesai)

### Sprint 34.1: DB Schema & Tenant Referral Settings (~0.5 hari)
- [x] **`prisma/schema.prisma`**:
  - Tambah bidang konfigurasi referral ke model `Tenant`:
    - `referralEnabled` (Boolean @default(false))
    - `referralRewardType` (String @default("flat"))
    - `referralRewardValue` (Float @default(0))
    - `referralRefereeRewardEnabled` (Boolean @default(false))
    - `referralRefereeRewardType` (String @default("flat"))
    - `referralRefereeRewardValue` (Float @default(0))
  - Tambah bidang referral ke model `Customer`:
    - `referralCode` (String? @unique)
    - `referredById` (String?)
  - Tambah bidang referral ke model `CustomerRegistration`:
    - `referralCode` (String?)
  - Tambah `discountAmount` (Int @default(0)) ke model `Invoice`.
  - Buat model `ReferralReward` (id, tenantId, referrerId, refereeId, beneficiaryId, invoiceId, status: PENDING/REWARDED/REDEEMED, amount, createdAt, updatedAt).
- [x] Jalankan `npx prisma db push` + `npx prisma generate` untuk sinkronisasi schema.

### Sprint 34.2: Logika Registrasi & Perhitungan Reward (~1 hari)
- [x] Modifikasi pendaftaran baru (registrasi publik / field registration oleh teknisi/admin):
  - Saat disetujui, jika registrasi menyertakan `referralCode`, verifikasi kodenya dan catat `referredById` pada customer baru.
  - Buat baris `ReferralReward` berstatus `PENDING` untuk perujuk (referrer) dengan nominal (`amount`) dikalkulasikan (Flat atau Persentase dari paket bulanan referee).
  - Jika opsi diskon pendaftar baru aktif (`referralRefereeRewardEnabled`), buat `ReferralReward` berstatus `REWARDED` untuk pendaftar (referee) agar langsung dipotongkan pada invoice pertama.

### Sprint 34.3: Logika Webhook Pembayaran & Akumulasi Tagihan (~1 hari)
- [x] Modifikasi webhook pembayaran (Midtrans/Xendit) / verifikasi manual:
  - Ketika invoice pertama pendaftar baru dilunasi (`lunas`), cari `ReferralReward` terkait berstatus `PENDING` dan ubah menjadi `REWARDED`.
  - Kirim notifikasi WhatsApp otomatis ke perujuk bahwa temannya sudah melakukan pembayaran pertama dan reward diskon siap digunakan bulan depan.
- [x] Modifikasi proses generate invoice otomatis bulanan (cron job):
  - Kumpulkan semua reward berstatus `REWARDED` milik pelanggan.
  - Jumlahkan (akumulasikan) seluruh reward tersebut untuk memotong tagihan (`discountAmount`).
  - Kurangi total tagihan dengan batasan minimal Rp 0 (tidak negatif).
  - Ubah status reward yang terpakai menjadi `REDEEMED` dan hubungkan ke `invoiceId` baru.

### Sprint 34.4: UI Dashboard Admin, Registrasi & Client Portal (~1 hari)
- [x] **`/dashboard/settings`** — Tab Baru **Afiliasi / Referral** untuk konfigurasi sistem afiliasi tenant.
- [x] **`/client/dashboard`** — Panel "Program Afiliasi / Ajak Teman" menampilkan kode referral unik pelanggan, link registrasi otomatis (`?ref=KODE`), widget share WA, rekapitulasi komisi pending/aktif.
- [x] **`/daftar/[tenantSlug]`** & Form Registrasi — Input "Kode Referral (Opsional)" opsional di formulir pendaftaran.

### Sprint 34.5: Validasi, Keamanan & Stabilisasi Produksi (~0.5 hari)
- [x] Pencegahan kebocoran data lintas-tenant dengan filter `tenantId` pada kueri rewards.
- [x] Pembatasan dan validasi reward persentase 0-100% pada klien dan backend.
- [x] Implementasi fallback lookup berbasis ID penyewa untuk mencegah broken links pendaftaran.
- [x] Otomatisasi pembersihan data orphan rewards via skrip pembersihan database.
- [x] Standardisasi branding kode referral menggunakan prefix `LNB-`.
- [x] Pengamanan endpoint pengujian `/api/test-referral` di lingkungan produksi.

---

## ✅ Fase 35 — Revert to Single-Tenant Self-Hosted Setup (SELESAI)

**Estimasi:** — (Selesai)

### Sprint 35.1: Clean up SaaS Pages & APIs
- [x] Hapus halaman Super Admin (`src/app/superadmin/`) dan routing multi-tenant (`src/app/t/`).
- [x] Hapus pricing, self-registration, dan platform API routes (`src/app/api/platform/`).
- [x] Hapus script subscription checks, cron subscription-check, dan helper libraries (`subscription-guard.ts`, `platform-log.ts`, `auth-platform.ts`, `plans.ts`).

### Sprint 35.2: Simplify Database Schema & Seeding
- [x] Hapus model SaaS (`PlatformAdmin`, `PlatformLog`, `Subscription`, `PlatformAnnouncement`) dari `schema.prisma`.
- [x] Hapus field SaaS dari model `Tenant` (seperti `isActive`, `domain`, dll.) tapi pertahankan data tenant dasar.
- [x] Update `prisma/seed.ts` untuk mengisi default tenant data dan staf (admin, kasir, teknisi, noc, reseller).
- [x] Sync database lokal SQLite (`npx prisma db push`).

### Sprint 35.3: Refactor Auth, Middleware & UI
- [x] Sederhanakan `src/middleware.ts` menjadi auth guard murni (redirect unauthenticated user ke `/login`).
- [x] Sederhanakan JWT Payload dan otentikasi di `src/lib/auth.ts` (menghapus subscription check dan PlatformAdmin).
- [x] Ubah landing page (`src/app/page.tsx`) untuk langsung me-redirect ke `/login`.
- [x] Sederhanakan `/login` agar hanya menerima username & password langsung (tanpa tenant slug).
- [x] Verifikasi build produksi (`npm run build`) sukses tanpa error.

---

## ✅ Fase 36 — Production Hardening & Open-Source Readiness (SELESAI)

**Estimasi:** 2 hari kerja | **Prioritas:** Kritis (Fase Rilis)

### Sprint 36.1: Security & Session Hardening
- [x] **Cookie Security**: Mengaktifkan `httpOnly: true` pada session cookie `lnb_token` untuk proteksi terhadap XSS session hijacking.
- [x] **Demo Mode Isolation**: Menutup akun demo default di produksi. Menambahkan check `NEXT_PUBLIC_DEMO_MODE` untuk menyembunyikan/menonaktifkan kredensial demo pada form login admin dan pelanggan.
- [x] **Fail-Fast Startup Validation**: Menambahkan validasi startup pada `lib/jwt.ts` dan `lib/crypto.ts` untuk menghentikan aplikasi secara eksplisit dengan error message yang informatif jika `NEXTAUTH_SECRET` atau `ENCRYPTION_KEY` tidak di-set di lingkungan produksi.

### Sprint 36.2: Cron Authorization & Failsafe API
- [x] **Helper `verifyCronRequest`**: Membuat library `lib/cron-auth.ts` dengan strategi *fail-secure* (tolak 500 jika secret kosong, tolak 401 jika secret salah). Menerima token via header `Authorization` maupun query param `?secret=`.
- [x] **Refactoring Cron Endpoints**: Memperbarui kelima rute API cron (`bandwidth`, `invoices`, `network-ping`, `olt-ztp`, `ont-health`) agar menggunakan helper `verifyCronRequest`.
- [x] **Vercel Cron Sync**: Menyinkronkan `vercel.json` dengan menghapus ghost entries (`auto-isolir`, `send-reminders`) dan menambahkan rute aktif (`network-ping`, `olt-ztp`).

### Sprint 36.3: Logging Sanitization
- [x] **Conditional Logging**: Mengubah logging detail payload sensitif pada webhook pembayaran (`/api/payment/webhook`) dan webhook Telegram (`/api/telegram/webhook/[tenantId]`) agar hanya aktif jika `NODE_ENV !== 'production'`, guna mencegah kebocoran PII/kredensial ke server log.

### Sprint 36.4: Open-Source Documentation
- [x] **MIT License**: Membuat file `LICENSE` MIT di root repository.
- [x] **Template Environment**: Membuat `lightbill-app/.env.example` sebagai referensi konfigurasi aman untuk kontributor.
- [x] **Contributing Guide**: Membuat `CONTRIBUTING.md` yang merinci setup lokal (SQLite + seeder + simulasi MikroTik) dan git workflow.
- [x] **README Overhaul**: Memperbarui `README.md` dengan badge, rincian arsitektur modul (Billing, OLT, RADIUS, dll.), instruksi deployment Vercel/VPS, dan batasan free-tier cron.

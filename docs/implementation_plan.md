# Rencana Implementasi: Light.Bill — Master Plan

> Dokumen ini adalah rencana implementasi terpadu yang mencakup semua fase pengembangan aktif, dengan prioritas yang didasarkan pada analisis kesenjangan fitur terhadap kompetitor RadBooX v3.3.6.
>
> **Terakhir diperbarui:** 2026-06-05  
> **Basis analisis:** [Analisis Fitur RadBooX vs Light.Bill](../../Users/yppnu/.gemini/antigravity/brain/a4570355-b5cd-4b5e-992f-a14876b15fe2/radbooX_vs_light.bill.md)

---

## Status Fitur Saat Ini (Selesai ✅)

Fitur-fitur berikut telah diimplementasikan dan terverifikasi pada build produksi:

| Modul | Fitur | Status |
|---|---|---|
| PPPoE & Hotspot | Manajemen pelanggan, paket, batch voucher | ✅ Selesai |
| Billing | Invoice auto-generate, prorata, PPN 11%, admin fee | ✅ Selesai |
| Pembayaran | Xendit + Midtrans, OCR bukti bayar, webhook auto | ✅ Selesai |
| Suspense/Isolir | Auto-isolir via cron + MikroTik provisioning | ✅ Selesai |
| WhatsApp | Gateway Baileys, template, blast, notifikasi otomatis | ✅ Selesai |
| Monitoring | PPPoE session real-time, bandwidth delta, grafik Recharts | ✅ Selesai |
| Bandwidth Kumulatif | Cron 5 menit → `MonthlyUsage` + `CustomerSessionSnapshot` | ✅ Selesai |
| Keamanan | AES-256-GCM enkripsi kredensial, rate limiting | ✅ Selesai |
| Jaringan | ODP/ODC topology map, FTTH management | ✅ Selesai |
| Portal Klien | Client dashboard, riwayat invoice, pembayaran mandiri | ✅ Selesai |
| Staf & SDM | Role admin/kasir/teknisi, absensi GPS, job order | ✅ Selesai |
| Mitra/Reseller | Deposit, komisi, laporan transaksi mitra | ✅ Selesai |
| Multi-Router | Failover multi-channel, enkripsi koneksi MikroTik | ✅ Selesai |
| Dark/Light Theme | Adaptif HSL CSS variables + `next-themes` | ✅ Selesai |
| Backup & Restore | Ekspor ZIP modul data, restore atomik transaksi, log aktivitas | ✅ Selesai |
| Session History | Riwayat Sesi PPPoE per Pelanggan & Webhook | ✅ Selesai |
| Laporan Keuangan | Laporan Matrix, Harian & Tahunan | ✅ Selesai |
| Setup Guide & Generator | Script generator RouterOS, Halaman redirect isolir | ✅ Selesai |
| Field Identitas Pelanggan | Opsional idType dan idNumber NIK di profil | ✅ Selesai |
| Hotspot MAC Lock | Penguncian perangkat di profil hotspot MikroTik | ✅ Selesai |
| OLT GPON Sprint 1 | ZTE Driver, API routes, Dashboard OLT Manager, Card ONT di profil pelanggan | ✅ Selesai |
| OLT GPON Sprint 2 | Driver Huawei & VSOL | ✅ Selesai |
| OLT Konektivitas | Konektivitas OLT Multi-Mode (Direct/VPN/Bridge) | ✅ Selesai |
| OLT Health Monitor | Polling ONT Health & WhatsApp Alert | ✅ Selesai |
| Changelog | Parser CHANGELOG.md & Settings Changelog UI | ✅ Selesai |
| Field Registration | Registrasi teknisi lapangan & Alur Persetujuan Admin | ✅ Selesai |
| Live Chat & Bot | Floating Chat Widget Pelanggan & WhatsApp Bot Interaktif | ✅ Selesai |
| Inventaris & Aset | Sistem Manajemen Inventaris & Aset (Inventory Management) | ✅ Selesai |
| Modul Penggajian | Gaji & komisi teknisi harian, slip gaji HR | ✅ Selesai |
| AI-Driven Analytics | Prediksi churn rate & forecasting keuangan | ✅ Selesai |


---

## Fase G — Laporan Keuangan Lanjutan (✅ SELESAI)

### Latar Belakang
RadBooX memiliki dua jenis laporan keuangan yang belum ada di LNB: laporan **harian terstruktur** dan laporan **bulanan berbasis kalender/matrix**. Saat ini LNB hanya menyajikan daftar transaksi flat di `/dashboard/finance`.

---

### G-1: Monthly Financial Matrix Report

**Deskripsi:** Laporan bulanan berbasis kalender yang menampilkan pendapatan, pengeluaran, dan net revenue per hari dalam tampilan grid kalender. Mendukung filter metode bayar (Cash vs Transfer) dan export PDF.

#### File yang Dimodifikasi / Dibuat

##### [NEW] `src/app/dashboard/finance/laporan/page.tsx`
- Halaman utama laporan keuangan dengan tab navigasi: **Harian**, **Bulanan**, **Tahunan**
- Default menampilkan tab **Bulanan** dengan komponen `MonthlyMatrixReport`

##### [NEW] `src/app/dashboard/finance/laporan/components/MonthlyMatrixReport.tsx`
- Grid kalender 7 kolom (Senin–Minggu) dengan data per hari
- Setiap cell kalender menampilkan:
  - `Income`: total pembayaran masuk (Cash + Transfer)
  - `Expense`: total pengeluaran (Kas keluar)
  - `Net`: Income − Expense (merah jika negatif)
- Summary baris total di bawah (footer kalender)
- Tombol **Export PDF** untuk print laporan bulan ini
- Kontrol navigasi bulan (← →) dengan URL query `?month=YYYY-MM`

##### [NEW] `src/app/api/finance/report/monthly/route.ts`
- Query Prisma: `PaymentTransaction.groupBy(date)` + `Expense.groupBy(date)` untuk bulan & tahun tertentu
- Return: array 31 elemen per hari `{ date, income_cash, income_transfer, expense_cash, expense_transfer, net }`
- Query dilindungi dengan session auth middleware

##### [NEW] `src/app/dashboard/finance/laporan/components/DailyReportSummary.tsx`
- Tampilan laporan harian otomatis: total invoice terbayar hari ini, pelanggan baru, suspense baru
- Tabel rincian transaksi yang dikelompokkan per jam
- Badge status: hari kerja, pendapatan vs target bulanan (progress bar %)

##### [NEW] `src/app/api/finance/report/daily/route.ts`
- Query transaksi hari ini (00:00–23:59 WIB)
- Agregasi: `sumPaid`, `countInvoice`, `countNewCustomer`, `countSuspended`
- Opsional: kirim ringkasan ke WhatsApp admin jika dipanggil dari cron (`?cron=1`)

**Skema Database:**
> Tidak memerlukan model baru. Menggunakan `PaymentTransaction`, `Invoice`, `Expense`, `Customer` yang sudah ada.

**Verifikasi:**
- [x] Grid kalender menampilkan data real dari DB
- [x] Navigasi bulan berfungsi tanpa reload penuh
- [x] Export PDF menghasilkan file A4 landscape
- [x] Filter Cash/Transfer mengubah angka secara dinamis

---

### G-2: Tahunan & Perbandingan Antar-Bulan

##### [NEW] `src/app/dashboard/finance/laporan/components/YearlyReport.tsx`
- Bar chart 12 bulan (Recharts `BarChart`) untuk Income vs Expense per bulan
- Summary card: total pendapatan tahun ini, growth % vs tahun lalu, bulan terbaik

---

## Fase H — Backup & Restore Data (SELESAI ✅)

### Latar Belakang
LNB saat ini memiliki mekanisme backup dan restore lengkap. Ini meminimalisasi risiko kritis kehilangan data pelanggan dan billing. Pihak admin bisa mengekspor data per-modul dan mengimpor kembali secara terintegrasi.

---

### H-1: Backup Data per Modul

##### [NEW] `src/app/dashboard/settings/backup/page.tsx`
- Halaman Settings → Backup & Restore
- Daftar modul yang bisa di-backup (checklist):
  - Pelanggan (PPPoE + Hotspot)
  - Invoice (semua / range tanggal)
  - Transaksi Pembayaran
  - Paket Internet
  - Data Staf & Mitra
- Tombol **Backup Sekarang** → download file `.zip` berisi CSV per modul
- Riwayat backup terakhir (timestamp, ukuran file, modul)

##### [NEW] `src/app/api/backup/export/route.ts`
- Terima payload `{ modules: string[] }`
- Query Prisma per modul → serialize ke CSV (pakai `csv-stringify`)
- Zip semua CSV menggunakan `archiver` → stream ke response sebagai `application/zip`
- Header: `Content-Disposition: attachment; filename="lnb-backup-YYYY-MM-DD.zip"`

**Dependensi baru:** `npm install csv-stringify archiver`

---

### H-2: Restore dari File CSV

##### [NEW] `src/app/dashboard/settings/backup/restore/page.tsx`
- Upload area drag-and-drop untuk file `.zip` atau `.csv`
- Preview tabel 10 baris pertama sebelum import
- Opsi restore:
  - **Tambah baru saja** (skip jika sudah ada)
  - **Timpa yang ada** (update by ID)
  - **Hapus semua lalu import** (destructive, require konfirmasi)
- Opsi: **Auto-generate invoice saat restore pelanggan** (checkbox)
- Progress bar upload & import

##### [NEW] `src/app/api/backup/restore/route.ts`
- Terima `multipart/form-data` dengan file CSV
- Parse CSV → validasi kolom wajib → upsert Prisma
- Return: `{ success: N, skipped: N, errors: [...] }`
- Wrap dalam transaksi Prisma agar atomic

**Skema Database:**
##### [NEW] Model `BackupLog` di `schema.prisma`
```prisma
model BackupLog {
  id         String   @id @default(cuid())
  tenantId   String
  modules    String   // JSON array
  fileSize   Int
  status     String   // 'success' | 'failed'
  createdAt  DateTime @default(now())
  tenant     Tenant   @relation(fields: [tenantId], references: [id])
}
```

**Verifikasi:**
- [x] Export ZIP berisi CSV yang valid dan bisa dibuka di Excel
- [x] Import CSV pelanggan berhasil upsert ke DB
- [x] Opsi "Auto-generate invoice" membuat invoice untuk pelanggan yang di-restore
- [x] BackupLog tercatat di DB setelah setiap operasi

---

## Fase I — Activity Log & Syslog Viewer (🔴 PRIORITAS KRITIS)

### Latar Belakang
Model `ActivityLog` sudah ada di schema Prisma, namun tidak ada halaman UI untuk melihatnya. RadBooX memiliki halaman `utility/syslog` untuk melihat log aktivitas sistem secara real-time. Ini krusial untuk debugging dan audit keamanan.

---

### I-1: Activity Log Dashboard

##### [NEW] `src/app/dashboard/logs/page.tsx`
- Halaman `/dashboard/logs` dengan tabel log aktivitas
- Filter: jenis aksi (CREATE, UPDATE, DELETE, LOGIN, PAYMENT), user/admin, rentang tanggal
- Search real-time berdasarkan deskripsi log
- Pagination (50 item per halaman)
- Badge warna per severity: INFO (biru), WARNING (kuning), ERROR (merah), SUCCESS (hijau)
- Tombol **Export CSV** untuk audit trail

##### [NEW] `src/app/api/logs/route.ts`
- GET: Query `ActivityLog` dengan filter & pagination
- Mendukung query params: `?type=`, `?userId=`, `?from=`, `?to=`, `?search=`, `?page=`

---

### I-2: Router Syslog Real-Time

##### [NEW] `src/app/dashboard/logs/router/page.tsx`
- Halaman `/dashboard/logs/router` — log dari MikroTik via API
- Polling setiap 5 detik ke `/api/routers/[id]/syslog`
- Filter level: `info`, `warning`, `error`, `critical`
- Auto-scroll ke bawah saat log baru masuk (toggle pause/live)
- Warna terminal-style (background gelap, teks monospace)

##### [NEW] `src/app/api/routers/[id]/syslog/route.ts`
- Panggil MikroTik API: `/log/print` dengan filter terbaru (last N entries)
- Cache 4 detik (in-memory) agar tidak flood router
- Return: array `{ time, topics, message }`

**Verifikasi:**
- [x] ActivityLog muncul di tabel setelah aksi admin (login, edit pelanggan, dll.)
- [x] Router syslog menampilkan log real dari MikroTik
- [x] Filter tanggal mengubah hasil query
- [x] Export CSV menghasilkan file yang valid (bisa via select copy untuk sekarang)

---

## Fase J — PPPoE Session History per Pelanggan (SELESAI ✅)

### Latar Belakang
Model `CustomerSessionSnapshot` yang ada saat ini hanya dirancang untuk menyimpan 1 sesi aktif terakhir (unik per pelanggan) untuk penghitungan trafik bandwidth oleh Cron. Untuk menampilkan riwayat putus-nyambung sesi secara komprehensif seperti fitur `ppp-dhcp/session` di RadBooX, diperlukan pembuatan model historis baru dan endpoint Webhook untuk menangkap event dari MikroTik tanpa menggunakan sistem RADIUS yang berat.

---

### J-1: Pembaruan Skema Database & Webhook (Backend)

##### [MODIFY] `prisma/schema.prisma`
- Tambah model `CustomerSessionHistory`:
  `id`, `tenantId`, `customerId`, `routerId`, `sessionId`, `ipAddress`, `macAddress`, `bytesIn`, `bytesOut`, `connectedAt`, `disconnectedAt`, `terminateCause`.
- Jalankan sinkronisasi database: `npx prisma db push`.

##### [NEW] `src/app/api/routers/[id]/webhook/session/route.ts`
- Endpoint internal untuk MikroTik: memproses POST request untuk event `on-up` dan `on-down` PPPoE Profile.
- `on-up`: Menambahkan record baru di `CustomerSessionHistory` (status konek).
- `on-down`: Mengupdate record terakhir yang masih aktif dengan nilai `disconnectedAt` dan `terminateCause`.

---

### J-2: Session History di Modal Pelanggan (Admin)

##### [MODIFY] `src/app/dashboard/pelanggan/[id]/page.tsx`
- Tambah tab baru: **Riwayat Sesi** di samping tab Info, Invoice, Bandwidth
- Tabel: `connectedAt`, `disconnectedAt`, `durasi`, `Upload`, `Download`, `IP Address`, `MAC Address`, `Status`
- Pagination 30 sesi per halaman, sort terbaru pertama
- Highlight sesi yang sedang aktif (badge "ONLINE" hijau berkedip jika `disconnectedAt` null)

##### [NEW] `src/app/api/customers/[id]/sessions/route.ts`
- Query `CustomerSessionHistory` by `customerId` + `tenantId`
- Kalkulasi durasi realtime untuk baris yang masih online.
- Pagination: `?page=&limit=`

---

### J-3: Session History di Portal Pelanggan

##### [MODIFY] `src/app/client/dashboard/page.tsx`
- Tambah seksi "Riwayat Koneksi" di bawah info paket
- Tampilkan maksimal 10 sesi terakhir dalam format card ringkas
- Tampilkan total penggunaan bulan ini (dari `MonthlyUsage`) dalam progress bar vs kuota FUP

---

## Fase K — Setup Guide, Halaman Isolir & MikroTik Script Generator (✅ SELESAI)

### Latar Belakang
Admin ISP perlu mengkonfigurasi MikroTik mereka agar fitur isolir bekerja end-to-end. LNB sudah melakukan provisioning PPPoE via API (switch profile → `isolir`), tetapi belum ada **halaman tujuan redirect** saat pelanggan terisolir mencoba browsing, dan belum ada **panduan script** bagi admin. Fase ini menyelesaikan loop tersebut secara penuh.

---

### Mekanisme Isolir per Tipe Pelanggan

#### A. Pelanggan PPPoE (Sudah Berjalan ✅ — Diperkuat di Fase K)
Saat isolir, LNB sudah memanggil `updatePPPoESecret(username, { profile: 'isolir' })` via MikroTik API. **Tidak diperlukan firewall rule tambahan.** Yang perlu dikonfigurasi admin di MikroTik adalah:
1. **PPPoE Profile `isolir`** — rate-limit `64k/64k`, address-list `LNB-ISOLIR`
2. **Web Proxy** — redirect HTTP traffic dari address-list `LNB-ISOLIR` ke `[LNB_URL]/isolir`

> Saat pelanggan PPPoE terisolir konek ke internet → profil otomatis terbatas → Web Proxy MikroTik menangkap HTTP → redirect ke `/isolir`. **Tidak perlu firewall filter rules yang kompleks untuk PPPoE.**

#### B. Pelanggan DHCP / Static IP (Baru di Fase K)
Untuk pelanggan non-PPPoE, LNB menyediakan endpoint sinkronisasi yang di-poll MikroTik setiap 5 menit untuk memperbarui address-list `LNB-ISOLIR` berdasarkan data DB.

---

### Mekanisme Smart URL Detection (4-Layer Priority Chain)

URL Server LNB dideteksi secara bertingkat, dari yang paling spesifik ke yang paling generik:

1. **DB Config Override** — Field `lnbServerUrl` di model `Tenant`. Admin set sekali dari Settings → Profil. Wajib untuk deployment cloud di balik reverse proxy / domain custom.
2. **`NEXTAUTH_URL` env variable** — Fallback otomatis untuk deployment standar.
3. **`NEXT_PUBLIC_APP_URL` env variable** — Fallback sekunder untuk arsitektur frontend/backend terpisah.
4. **HTTP Host Header** — Fallback terakhir: `X-Forwarded-Host` → `Host`. Berguna saat development lokal.

Logika ini diimplementasikan di `src/lib/server-url.ts` sebagai fungsi `getServerBaseUrl(req, tenant)`.

---

##### [NEW] `src/lib/server-url.ts`
- Fungsi `getServerBaseUrl(req, tenant)` — implementasi 4-layer Smart Detection Chain
- Digunakan oleh Setup Guide API dan sync-isolir endpoint secara konsisten

##### [MODIFY] `prisma/schema.prisma`
- Tambah field `lnbServerUrl String?` ke model `Tenant`
- Tambah field `syncToken String?` ke model `Router` (token autentikasi DHCP sync endpoint)

##### [NEW] `src/app/isolir/page.tsx` ← **Halaman Baru (Publik)**
- **Halaman tujuan redirect Web Proxy MikroTik** — dapat diakses tanpa autentikasi
- Lookup pelanggan otomatis berdasarkan IP request (`X-Forwarded-For` / `X-Real-IP`)
- Konten halaman:
  - ⛔ Banner merah: "Layanan Internet Anda Diisolir"
  - Nama pelanggan + paket (jika terdeteksi dari IP)
  - Total tagihan yang belum dibayar + tanggal jatuh tempo
  - Tombol **"Bayar Sekarang"** → redirect ke `/client/login` atau URL pembayaran langsung
  - Nomor WhatsApp CS untuk konfirmasi pembayaran manual
- Jika IP tidak dikenali → tampilkan pesan generik "Hubungi administrator ISP Anda"
- Desain: full-screen, glassmorphism, warna merah/oranye tegas, responsif mobile

##### [NEW] `src/app/api/isolir/lookup/route.ts`
- Endpoint publik (tanpa auth): `GET /api/isolir/lookup`
- Ambil IP dari request header (`X-Forwarded-For`, `X-Real-IP`, atau socket `remoteAddress`)
- Query: cari `Customer WHERE ipAddress = clientIp AND status = 'isolir'` + join `Invoice WHERE status IN ['terbit', 'jatuh_tempo']`
- Return: `{ found: bool, customerName, packageName, totalUnpaid, invoices[], waNumber }`

##### [NEW] `src/app/dashboard/settings/setup-guide/page.tsx`
- Halaman `/dashboard/settings/setup-guide`
- Tab per router yang terdaftar dengan indikator status online/offline
- Form konfigurasi parameter sebelum generate:
  - LNB Server URL (pre-filled dari Smart Detection Chain, editable oleh admin)
  - Nama Address-List (default: `LNB-ISOLIR`)
  - Port Web Proxy (default: `8080`)
- Script di-generate dinamis berdasarkan parameter + versi RouterOS router terpilih
- Blok script dalam dark code editor dengan tombol **Copy to Clipboard** (konfirmasi centang hijau) dan **Download .rsc**
- Panduan langkah (accordion): WinBox → New Terminal → Paste & Run
- Kategori script (3 blok — disederhanakan karena PPPoE tidak butuh firewall filter):
  1. **PPPoE Profile `isolir`** — buat profile dengan rate-limit `64k/64k`, address-list `LNB-ISOLIR`
  2. **Web Proxy Redirect** — redirect HTTP dari `LNB-ISOLIR` → `[LNB_URL]/isolir`
  3. **DHCP/Static IP Sync Scheduler** — scheduler 5 menit fetch `.rsc` dari `/api/routers/[id]/sync-isolir`

##### [NEW] `src/app/api/settings/setup-guide/[routerId]/route.ts`
- Ambil info router dari DB (host, versi RouterOS, id)
- Panggil `getServerBaseUrl()` untuk mendapatkan URL LNB
- Terima query params opsional: `lnbHost` (override URL), `isolirList`, `proxyPort`
- Generate script RouterOS yang syntax-aware (v6 vs v7)
- Return: `{ routerName, version, lnbHost, scripts: [{ id, title, description, code }] }`

##### [NEW] `src/app/api/routers/[id]/sync-isolir/route.ts`
- Endpoint publik untuk MikroTik Scheduler (interval: **5 menit**)
- Autentikasi via query param `?token=` (per-router static token, terenkripsi AES-256-GCM di DB)
- Logic: ambil semua Customer dengan `routerId = id`, `status = 'isolir'`, `ipAddress != null`
- Generate file `.rsc` berisi:
  1. `remove` semua entri address-list `LNB-ISOLIR` dengan comment `LNB-DHCP-SYNC`
  2. `add` entri baru untuk setiap IP terisolir
- Response: `Content-Type: text/plain` (langsung di-import RouterOS via `/import`)

---

## Fase L — Billing Cycle Fleksibel & Sistem Prabayar (✅ SELESAI)

### Latar Belakang
LNB saat ini hanya mendukung billing tanggal 1 setiap bulan (dengan prorata untuk pelanggan baru) dan dominan pascabayar. RadBooX mendukung dua mode: **Fixed Date** (selalu tgl tertentu) dan **Billing Cycle** (berbasis tanggal aktivasi), serta mendukung **Prabayar (Prepaid)**.

---

##### [MODIFY] `prisma/schema.prisma`
```prisma
model Customer {
  // ...existing fields...
  billingMode      String    @default("FIXED_DATE") // 'FIXED_DATE' | 'CYCLE'
  billingDayFixed  Int       @default(1)  // untuk mode FIXED_DATE (1-28)
  activatedAt      DateTime? // tanggal aktivasi, otomatis terisi saat status 'active', anchor untuk CYCLE
  // note: field paymentType ("pascabayar", "prabayar") sudah ada di schema.
}
```

##### [NEW] `src/app/api/cron/invoices/route.ts` (Vercel Cron)
- Berjalan otomatis setiap malam jam 00:00 (via `vercel.json`).
- Loop pelanggan aktif: cek `billingMode`
  - `FIXED_DATE`: generate invoice jika hari ini == `billingDayFixed`
  - `CYCLE`: generate invoice jika hari ini == `dayOfMonth(activatedAt)`
- Handle bulan dengan hari < `billingDayFixed` (misal tgl 31 di bulan Februari) → otomatis fallback ambil hari terakhir bulan (misal 28/29 Februari).
- Logika Prabayar vs Pascabayar:
  - Pascabayar: Tagihan dicetak untuk pemakaian bulan lalu (atau awal bulan berjalan).
  - Prabayar: Tagihan dicetak di awal untuk pemakaian bulan depan. Jika tidak dibayar saat jatuh tempo, pelanggan langsung terisolir.

##### [MODIFY] `src/app/dashboard/pelanggan/[id]/page.tsx` & form edit
- Tambah field **Mode Billing**:
  - Radio: `Fixed Date` / `Billing Cycle`
  - Jika Fixed Date: input angka 1–28
  - Jika Billing Cycle: tampilkan "Tagihan otomatis tiap bulan berdasarkan tanggal aktivasi." (Field `activatedAt` terisi otomatis oleh sistem saat aktivasi).
- Field **Tipe Pembayaran**:
  - Dropdown/Radio: `Pascabayar` / `Prabayar`.

---

## Fase M — Field Identitas Pelanggan (KTP/SIM) (✅ SELESAI)

Fase ini bertujuan untuk menambahkan pengumpulan data Identitas Nasional Pelanggan (seperti NIK KTP, Nomor SIM, atau Passport) ke dalam profil pelanggan. Hal ini penting untuk mematuhi regulasi ISP (misalnya standar administrasi dan audit KOMINFO) dan pencatatan operasional yang legal.

> **Keputusan Bisnis:**
> Field identitas disepakati bersifat **opsional** agar proses pendaftaran tetap fleksibel dan tidak mengganggu kompatibilitas pelanggan lama.

### Database Layer

##### [MODIFY] `prisma/schema.prisma`
Menambahkan dua field baru pada model `Customer`:
```prisma
model Customer {
  // ...existing fields...
  idType      String?  @default("KTP") // 'KTP' | 'SIM' | 'PASSPORT'
  idNumber    String?  // misal: NIK 16 digit
}
```
*Aksi: Setelah ditambahkan, akan dijalankan `npx prisma db push` dan `npx prisma generate`.*

---

### Backend API (API Route)

##### [MODIFY] `src/app/api/customers/route.ts`
- **POST Handler**: Ekstrak `idType` dan `idNumber` dari request body dan simpan saat registrasi.
- **PUT Handler**: Ekstrak `idType` dan `idNumber` dari request body untuk pembaruan profil.

---

### Frontend UI (Dashboard Admin)

##### [MODIFY] `src/app/dashboard/pelanggan/page.tsx`
- **Interface & State Update**:
  - Update `Customer` interface dengan opsional `idType?: string` dan `idNumber?: string`.
  - Update initial state `form` dengan `idType: 'KTP'` dan `idNumber: ''`.
- **Form Edit & Registrasi Pelanggan**:
  - Tambahkan form grid baru di bawah input No. HP / Alamat.
  - Dropdown `<select>` untuk `Jenis Identitas` (KTP, SIM, Passport).
  - Text `<input>` untuk `Nomor Identitas`.
- **Detail Modal View (Profil Pelanggan)**:
  - Tampilkan `Jenis Identitas` dan `Nomor Identitas` di dalam modal info.
  - Tambahkan desain estetis yang selaras dengan data kontak.
- **Bulk Update Reliability**:
  - Perbarui payload pada fungsi `handleBulkStatusChange` untuk menyertakan `current.idType` dan `current.idNumber`. Hal ini memastikan bahwa data NIK tidak hilang (ter-overwrite menjadi undefined) saat admin melakukan aksi ubah status massal.

---

## Fase N — Hotspot MAC Lock (✅ SELESAI)

### Latar Belakang & Tujuan
Fase N bertujuan untuk memberikan lapisan keamanan tambahan pada manajemen Hotspot Voucher. Fitur **MAC Lock (Penguncian Perangkat)** memastikan bahwa satu voucher hanya dapat digunakan oleh satu perangkat fisik (MAC Address) yang pertama kali melakukan login. Hal ini mencegah penyalahgunaan di mana pengguna membagikan username dan password voucher mereka ke orang lain setelah login, meskipun `shared-users` sudah diatur ke 1 (karena jika logout, orang lain bisa login).

> [!NOTE]
> **Keputusan Arsitektur:**
> Berdasarkan arahan Anda, fitur penguncian perangkat akan dikonfigurasi pada level **Paket (Hotspot Profile)**. Dengan demikian, semua voucher yang digenerate menggunakan paket tersebut akan otomatis mewarisi kebijakan MAC Lock. 
> 
> Penguncian MAC dilakukan secara mandiri oleh MikroTik saat momen `on-login`. Sistem Light.Bill akan menyisipkan penanda khusus (misal di komentar) saat pembuatan *Voucher* via API, dan script di MikroTik (yang dilampirkan via Setup Guide) akan mengunci MAC address secara otomatis pada login perdana. Hal ini menjaga kinerja MikroTik tetap ringan karena tidak perlu selalu mengirim webhook login ke server radius/API eksternal.

### Proposed Changes

#### [MODIFY] `prisma/schema.prisma`
Menambahkan dukungan penguncian MAC ke model `Package`:
```prisma
model Package {
  // ...existing...
  macLock     Boolean  @default(false)
}

// Catatan: Pada model Voucher sudah ada field `usedBy` yang bisa digunakan untuk mencatat MAC address (opsional: bisa juga menambahkan `macAddress String?` ke Voucher jika dibutuhkan untuk pelaporan spesifik).
```
*Aksi: Setelah ditambahkan, akan dijalankan `npx prisma db push` dan `npx prisma generate`.*

---

#### [MODIFY] `src/app/api/packages/route.ts` & `src/app/dashboard/paket/page.tsx`
- **Dashboard UI**: Tambahkan *toggle switch* / checkbox berlabel **🔒 Wajibkan MAC Lock (1 Perangkat)** pada form tambah/edit Paket (hanya muncul/relevan jika tipe paket = `hotspot`).
- **API Handler**: Menerima argumen boolean `macLock` dan menyimpannya ke database `Package`.

---

#### [MODIFY] `src/app/api/hotspot/[batchId]/route.ts` & `src/app/api/hotspot/route.ts`
- **Injeksi API MikroTik**:
  - Saat men-generate batch voucher, sistem akan mengecek apakah paket yang dipilih memiliki `macLock = true`.
  - Jika ya, tambahkan tag khusus ke dalam parameter `comment` user MikroTik yang dibuat, misalnya: `LNB-VOUCHER | batch: <id> | macLock: true`.
  - Ini menjadi sinyal bagi script MikroTik bahwa user ini harus dikunci.

---

#### [MODIFY] `src/app/api/settings/setup-guide/[routerId]/route.ts` (Script Generator)
- **Script Generator Tambahan**:
  - Menambahkan blok script rekomendasi untuk `Hotspot User Profile` -> `on-login` agar pengguna dapat mem-paste script MAC Lock otomatis ke router mereka.
  - Contoh script yang akan di-generate:
    ```routeros
    :local username $user;
    :local mac $mac-address;
    :local ucomment [/ip hotspot user get [find name=$username] comment];
    :if (($ucomment ~ "macLock: true") || ($ucomment ~ "macLock:true")) do={
        :local currentMac [/ip hotspot user get [find name=$username] mac-address];
        :if ($currentMac = "") do={
            /ip hotspot user set [find name=$username] mac-address=$mac;
            :log info ("LNB MAC-LOCK: User " . $username . " locked to MAC " . $mac);
        }
    }
    ```

### Verification Plan
1. **Automated Tests**:
   - `npm run build` memastikan tidak ada error TypeScript pada modifikasi Prisma dan Form Component.
2. **Manual Verification**:
   - Generate batch voucher dengan `macLock = true`.
   - Pastikan di MikroTik, user tercipta dengan *comment* yang sesuai.
   - Verifikasi skrip `on-login` dapat dilampirkan dengan aman via Setup Guide.

---

## Fase O — Changelog & Version History (🟢 NICE-TO-HAVE)

##### [NEW] `src/app/dashboard/settings/changelog/page.tsx`
- Halaman statis berisi changelog versi aplikasi
- Format: versi → tanggal → daftar perubahan (dengan badge: NEW / FIX / IMPROVE)
- Data diambil dari file `CHANGELOG.md` yang diparsing saat build

##### [NEW] `CHANGELOG.md` (root project)
- File markdown standard dengan format Keep a Changelog
- Mulai dari versi awal hingga versi terkini

---

## Fase P — Integrasi OLT GPON Multi-Vendor (🔵 STRATEGIS)

### Latar Belakang & Tujuan
Fase P memungkinkan **zero-touch provisioning FTTH end-to-end**: saat pelanggan didaftarkan, sistem otomatis mendaftarkan ONT/ONU ke OLT, mengatur VLAN & service profile, serta memonitor status optik (RX Power, LOS) langsung dari dashboard. Ini merupakan fitur diferensiasi utama yang tidak dimiliki RadBooX dan menempatkan LNB setara dengan platform enterprise ISP.

---

### P-0: Arsitektur Konektivitas LNB ↔ OLT (WAJIB DIPAHAMI)

Ini adalah pertanyaan fundamental: **bagaimana server LNB bisa menjangkau IP Management OLT?**

OLT Management IP biasanya berada di jaringan privat ISP (misalnya `192.168.88.x`, `10.0.0.x`). LNB perlu membuka koneksi TCP (SSH port 22 atau Telnet port 23) ke IP tersebut.

Ada **3 mode konektivitas** tergantung skenario deployment ISP:

---

#### MODE 1: Local Direct (Paling Sederhana & Direkomendasikan)

```
LNB Server (lokal) ─── LAN/Switch ISP ─── OLT Management Port
 (Windows/RPi/Linux)      (L2/L3)           (192.168.88.200)
```

**Kondisi:** LNB di-deploy secara lokal (bukan di Vercel), berada di jaringan yang sama dengan OLT management VLAN.

**Cara Kerja:**
- Tidak ada konfigurasi tambahan
- `ZteOltClient` langsung membuka TCP ke `192.168.88.200:23`
- Koneksi native, latensi sangat rendah (<1ms)

**Persyaratan:**
- LNB Server harus berada di subnet yang bisa routing ke OLT Management IP
- Jika OLT di VLAN terpisah: perlu routing antar-VLAN di MikroTik/Switch

**Konfigurasi di LNB (field `OltDevice`):**
```
host: "192.168.88.200"   ← IP Management OLT
port: 23                  ← Telnet (atau 22 untuk SSH)
protocol: "telnet"
```

> [!TIP]
> **Ini mode yang paling direkomendasikan untuk sebagian besar ISP lokal.** Server LNB cukup diinstall di 1 PC/server lokal yang punya akses jaringan ke OLT.

---

#### MODE 2: VPN Tunnel (Untuk OLT di Lokasi Remote)

```
LNB Server (lokal/cloud) ── VPN Tunnel ── Router Cabang ── OLT Remote
                          (WireGuard/OpenVPN/Tailscale)
```

**Kondisi:** OLT berada di lokasi berbeda (gedung lain, kota lain) yang terhubung via VPN ke jaringan utama tempat LNB berjalan.

**Cara Kerja:**
- VPN membuat "tunnel" sehingga OLT Remote seolah berada di LAN yang sama
- LNB membuka TCP ke VPN IP OLT (misalnya `10.8.0.5:23`)
- Semua traffic management OLT lewat VPN (terenkripsi)

**Persyaratan:**
- VPN sudah terkonfigurasi antara site LNB dan site OLT
- Rekomendasi: **WireGuard** (ringan, cepat) atau **Tailscale** (zero-config)
- Routing ke subnet OLT harus melewati VPN interface

**Konfigurasi di LNB (field `OltDevice`):**
```
host: "10.8.0.5"         ← VPN IP OLT Remote
port: 23
protocol: "telnet"
notes: "OLT Cabang Timur via WireGuard VPN"
```

---

#### MODE 3: OLT Bridge Agent (Untuk Vercel Cloud Deployment)

```
LNB di Vercel (cloud) ──HTTPS──▶ OLT Bridge Agent (lokal) ──SSH/Telnet──▶ OLT
                       ◀─────────  (service kecil di PC ISP)
```

**Kondisi:** LNB di-deploy di Vercel (serverless) yang TIDAK bisa membuka koneksi TCP ke IP privat lokal. Ini karena:
- Vercel serverless function tidak bisa reach private IP (`192.168.x.x`)
- SSH/Telnet adalah persistent TCP connection; serverless punya time limit

**Cara Kerja:**
- **OLT Bridge Agent** = service Node.js kecil yang berjalan di PC/server lokal ISP
- LNB Cloud mengirim perintah via HTTPS ke Bridge Agent (polling atau WebSocket)
- Bridge Agent mengeksekusi CLI ke OLT dan mengembalikan output ke LNB
- Bridge Agent dikonfigurasi dengan secret token untuk autentikasi

**Komponen Bridge Agent (Sprint terpisah, opsional):**

```
src/olt-bridge-agent/          ← Service standalone (bukan bagian Next.js)
  ├── index.ts                 ← Express server, listen HTTPS
  ├── OltCommandExecutor.ts    ← Jalankan SSH/Telnet ke OLT
  └── package.json
```

**Flow detail:**
1. Admin klik "Scan ONT Baru" di LNB Dashboard
2. LNB Cloud `POST /api/olt/[id]/discovery` → cek `OltDevice.accessMode = "bridge"`
3. LNB Cloud kirim HTTP request ke `OltDevice.bridgeUrl` (e.g. `https://bridge.isp.com/execute`)
4. Bridge Agent terima request → buka Telnet ke OLT → jalankan `show gpon onu uncfg` → return output
5. LNB Cloud parse output → tampilkan di UI

**Konfigurasi di LNB (field tambahan `OltDevice`):**
```
accessMode: "bridge"              ← "direct" | "bridge"
bridgeUrl: "https://olt-bridge.isp.com"  ← URL Bridge Agent lokal
bridgeToken: "xxx"               ← Secret token (encrypted)
host: "192.168.88.200"           ← IP OLT (Bridge yang akses langsung)
```

> [!NOTE]
> **Mode 3 (Bridge Agent) adalah pengembangan lanjutan.** Untuk Sprint 1, fokus pada Mode 1 dan Mode 2 yang sudah cukup untuk 90% skenario ISP lokal. Bridge Agent bisa dikerjakan sebagai Sprint P-Ext jika dibutuhkan.

---

### Perbandingan Mode Konektivitas

| Aspek | Mode 1: Local Direct | Mode 2: VPN | Mode 3: Bridge Agent |
|---|---|---|---|
| **Setup** | Zero config | VPN harus ada | Install agent lokal |
| **LNB Deployment** | Lokal | Lokal atau Cloud | Cloud (Vercel) |
| **Keamanan** | Jaringan internal | Terenkripsi VPN | HTTPS + Token |
| **Latensi** | <1ms | Tergantung VPN | 50-200ms (HTTP overhead) |
| **OLT Remote** | ❌ Tidak support | ✅ Support | ✅ Support |
| **Rekomendasi** | ⭐⭐⭐ Utama | ⭐⭐ OLT Remote | ⭐ Cloud deployment |
| **Sprint** | Sprint 1 | Sprint 1 | Sprint Opsional |

---

### Penambahan Field Database untuk Connectivity

Model `OltDevice` perlu field tambahan untuk mendukung multi-mode konektivitas:

```prisma
model OltDevice {
  // ... field sebelumnya ...
  accessMode   String   @default("direct") // "direct" | "bridge"
  bridgeUrl    String?  // URL OLT Bridge Agent (mode bridge)
  bridgeToken  String?  // Secret token Bridge Agent (encrypted)
}
```

---

### Arsitektur Sistem (Diperbarui)

```
┌─────────────────────────────────────────────────────────┐
│                   LNB Server                            │
│  ┌─────────────┐   ┌────────────────────────────────┐  │
│  │ OLT Manager │──▶│  OltClientFactory               │  │
│  │ (API Routes)│   │  getOltClient(oltDevice)        │  │
│  └─────────────┘   └──────────┬─────────────────────┘  │
│                               │                         │
│            ┌──────────────────┼──────────────────┐      │
│            ▼                  ▼                  ▼      │
│   ┌──────────────┐  ┌──────────────┐  ┌───────────────┐│
│   │ ZteOltClient │  │HuaweiOltClient│  │VsolOltClient  ││
│   └──────┬───────┘  └──────┬───────┘  └──────┬────────┘│
└──────────┼────────────────┼─────────────────┼──────────┘
           │                │                 │
    ┌──────▼───────────────────────────────────▼───────┐
    │          Transport Layer                          │
    │  ┌──────────────┐      ┌──────────────────────┐  │
    │  │TelnetSession │      │    SshSession         │  │
    │  │(telnet-client)│     │    (ssh2 library)     │  │
    │  └──────┬───────┘      └──────────┬────────────┘  │
    └─────────┼───────────────────────────┼──────────────┘
              │     (TCP direct/VPN)      │
    ┌─────────▼───────────────────────────▼──────────┐
    │                OLT Hardware                    │
    │   ZTE C300/C320 │ Huawei MA5608T │ VSOL V1600G │
    └────────────────────────────────────────────────┘
```

> [!NOTE]
> **Keputusan Arsitektur Final:**
> - Fokus GPON (ZTE, Huawei, VSOL). EPON ditunda karena umumnya plug-and-play.
> - **Sprint 1 implementasi Mode 1 (Direct) dan Mode 2 (VPN)** — sama persis dari perspektif kode, hanya beda `host` IP yang diisi admin.
> - **Mode 3 (Bridge Agent) opsional** — Sprint terpisah jika ada kebutuhan cloud deployment.
> - Prioritas driver: **ZTE C300/C320** → **Huawei MA5608T** → **VSOL**.
> - Komunikasi via **SSH** (diutamakan) atau **Telnet** (fallback untuk OLT lama).

### P-1: Perluasan Database

#### [MODIFY] `prisma/schema.prisma`

**Model baru `OltDevice`** — Menyimpan kredensial OLT (terenkripsi AES-256-GCM):
```prisma
model OltDevice {
  id          String   @id @default(cuid())
  tenantId    String
  name        String
  vendor      String   // "ZTE" | "HUAWEI" | "VSOL"
  model       String?  // "C320" | "MA5608T" | "V1600G"
  host        String   // IP Management OLT
  port        Int      @default(23) // 23=Telnet, 22=SSH
  username    String   // Encrypted (AES-256-GCM)
  password    String   // Encrypted (AES-256-GCM)
  protocol    String   @default("telnet") // "telnet" | "ssh"
  enablePass  String?  // Enable password (encrypted, untuk ZTE/VSOL)
  isActive    Boolean  @default(true)
  notes       String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  tenant      Tenant      @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  onts        OntDevice[]
}
```

**Model baru `OntDevice`** — Pemetaan ONT fisik ke pelanggan:
```prisma
model OntDevice {
  id          String   @id @default(cuid())
  oltId       String
  customerId  String?  @unique // 1 ONT = 1 Pelanggan
  sn          String?          // Serial Number GPON
  ponPort     String           // "1/2/5" (rack/shelf/slot)
  onuId       Int?             // ONU ID pada PON port
  onuType     String?          // "ZTE-F660", "HG8245H5"
  vlan        Int?
  lineProfile String?          // Line profile di OLT
  srvProfile  String?          // Service profile di OLT
  rxPower     Float?           // Cached RX Power (dBm)
  txPower     Float?           // Cached TX Power (dBm)
  status      String   @default("offline") // "online"|"offline"|"los"
  lastPolled  DateTime?
  description String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  olt         OltDevice @relation(fields: [oltId], references: [id], onDelete: Cascade)
  customer    Customer? @relation(fields: [customerId], references: [id], onDelete: SetNull)

  @@index([oltId, ponPort])
  @@index([sn])
}
```

**Tambahkan relasi di model existing:**
- `Tenant`: tambah `oltDevices OltDevice[]`
- `Customer`: tambah `ontDevice OntDevice?`

### P-2: Backend Driver Library (`src/lib/olt/`)

#### [NEW] `src/lib/olt/types.ts` — Interfaces
- `UnconfiguredOnt { sn, ponPort, onuId?, vendorId? }`
- `OntStatusInfo { status, rxPower, txPower, distance?, uptime? }`
- `OntRegisterParams { sn, ponPort, onuId, onuType?, lineProfile?, srvProfile?, vlan?, description? }`
- `OltSystemInfo { hostname, version, uptime, temperature?, totalPonPorts? }`
- **Interface `OltClient`**: `connect()`, `disconnect()`, `ping()`, `getSystemInfo()`, `getUnconfiguredOnts()`, `registerOnt()`, `deleteOnt()`, `getOntStatus()`, `getOntStatusBulk()`, `rebootOnt()`

#### [NEW] `src/lib/olt/OltClientFactory.ts`
- Factory function `getOltClient(olt: OltDevice)` — memilih driver berdasarkan `olt.vendor`
- Decrypt credentials via `src/lib/crypto.ts` sebelum dioper ke driver

#### [NEW] `src/lib/olt/TelnetSession.ts`
- Wrapper atas library `telnet-client`
- `sendCommand(cmd): Promise<string>` — kirim command + tunggu prompt + return output teks
- Auto-detect prompt pattern per vendor (`ZXAN#`, `MA5608T#`, `gpon-olt#`)
- Queue serial agar tidak tumpang-tindih, timeout 10 detik per command

#### [NEW] `src/lib/olt/SshSession.ts`
- Wrapper atas library `ssh2` (interactive shell, bukan exec)
- `sendCommand(cmd): Promise<string>` dengan prompt detection

#### [NEW] `src/lib/olt/drivers/ZteOltClient.ts` — Driver Prioritas 1

Mapping CLI ZTE C300/C320:
| Metode | CLI ZTE |
|---|---|
| `getUnconfiguredOnts()` | `show gpon onu uncfg` |
| `registerOnt()` | `conf t` → `interface gpon-olt_{port}` → `onu {id} type {type} sn {sn}` → `exit` → `wr` |
| `deleteOnt()` | `conf t` → `interface gpon-olt_{port}` → `no onu {id}` → `exit` → `wr` |
| `getOntStatus()` | `show gpon onu state gpon-olt_{port}` + `show pon power attenuation gpon-onu_{port}:{id}` |
| `getSystemInfo()` | `show version` |
| `rebootOnt()` | `pon-onu-mng gpon-onu_{port}:{id}` → `reboot` |

#### [NEW] `src/lib/olt/drivers/HuaweiOltClient.ts` — Driver Prioritas 2

Mapping CLI Huawei MA5608T/MA5683T:
| Metode | CLI Huawei |
|---|---|
| `getUnconfiguredOnts()` | `display ont autofind all` |
| `registerOnt()` | `interface gpon 0/{slot}` → `ont add {port} {id} sn-auth {sn} omci ont-lineprofile-id {lp} ont-srvprofile-id {sp}` |
| `deleteOnt()` | `interface gpon 0/{slot}` → `ont delete {port} {id}` |
| `getOntStatus()` | `display ont info {port} {id}` + `display ont optical-info {port} {id}` |
| `getSystemInfo()` | `display version` |
| `rebootOnt()` | `ont reset {port} {id}` |

#### [NEW] `src/lib/olt/drivers/VsolOltClient.ts` — Driver Prioritas 3

Mapping CLI VSOL V1600G/V2802:
| Metode | CLI VSOL |
|---|---|
| `getUnconfiguredOnts()` | `show onu auto-find` |
| `registerOnt()` | `interface gpon-olt 0/{port}` → `onu add {id} sn {sn}` |
| `deleteOnt()` | `interface gpon-olt 0/{port}` → `no onu {id}` |
| `getOntStatus()` | `show onu status gpon-olt 0/{port}` |
| `getSystemInfo()` | `show version` |

#### [NEW] `src/lib/olt/drivers/SimulationOltClient.ts`
- Implementasi dummy seluruh interface `OltClient` dengan data mock
- Digunakan saat vendor = "SIMULATION" atau mode development

### P-3: API Routes

| Route | Method | Fungsi |
|---|---|---|
| `/api/olt` | GET, POST | List & tambah OLT |
| `/api/olt/[oltId]` | GET, PUT, DELETE | Detail, update, hapus OLT |
| `/api/olt/[oltId]/test` | POST | Test koneksi → `ping()` + `getSystemInfo()` |
| `/api/olt/[oltId]/discovery` | GET | Scan ONT belum terdaftar → `getUnconfiguredOnts()` |
| `/api/olt/[oltId]/ont` | GET, POST | List ONT + register ONT baru |
| `/api/olt/[oltId]/ont/[ontId]` | GET, DELETE | Detail + hapus ONT |
| `/api/olt/[oltId]/ont/[ontId]/reboot` | POST | Reboot ONT |
| `/api/olt/[oltId]/ont/status` | GET | Bulk poll status semua ONT di satu PON port |

### P-4: Auto-Provisioning Flow

Alur lengkap saat **pelanggan PPPoE baru didaftarkan**:

```
Admin isi form pelanggan
  → Pilih OLT + klik "Scan ONT Baru"
  → Sistem fetch /api/olt/[id]/discovery → daftar unconfigured ONTs
  → Admin pilih ONT dari daftar (SN + PON port)
  → Admin isi VLAN, Line Profile, Service Profile
  → Klik "Simpan Pelanggan"
  → API POST /api/customers:
      1. Buat PPPoE Secret di MikroTik (RouterClient) ← sudah ada
      2. Jalankan OltClient.registerOnt() → OLT mendaftar ONT
      3. Simpan OntDevice ke DB, relasi ke Customer
      4. Return success
```

**File yang dimodifikasi:**

#### [MODIFY] `src/app/api/customers/route.ts`
- POST handler: setelah buat PPPoE secret, cek apakah ada `ontSn` + `oltId` di request body
- Jika ada → jalankan `getOltClient(olt).registerOnt()` → simpan `OntDevice` ke DB

#### [MODIFY] `src/app/dashboard/pelanggan/page.tsx`
- Tambah section opsional **"ONT Binding"** di form tambah pelanggan:
  - Dropdown pilih OLT
  - Tombol "🔍 Scan ONT Baru" → fetch discovery → tampilkan list SN + PON port
  - Input VLAN, Line Profile, Service Profile (dengan nilai default)

### P-5: Dashboard UI

#### [NEW] `src/app/dashboard/network/olt/page.tsx` — OLT Manager
- Tabel: Nama | Vendor | Model | IP | Status Koneksi | Jumlah ONT | Aksi
- Modal tambah/edit OLT dengan semua field
- Tombol "Test Koneksi" real-time

#### [NEW] `src/app/dashboard/network/olt/[oltId]/page.tsx` — ONT Manager
- Panel kiri: system info live (hostname, version, uptime)
- Panel kanan: tabel ONT dengan kolom: PON Port | ONU ID | SN | Pelanggan | RX Power | Status | Aksi
- Badge RX Power berwarna: 🟢 Hijau (> -25 dBm) | 🟡 Kuning (-25 s/d -27) | 🔴 Merah (< -27 dBm)
- Tombol utama: **"🔍 Scan ONT Baru"** dan **"📊 Refresh Status"**

#### [MODIFY] `src/app/dashboard/pelanggan/page.tsx` — Card ONT di Profil Pelanggan
- Card **"📡 Status ONT"** di modal detail pelanggan:
  - SN, PON Port, VLAN, Line Profile
  - Status live: 🟢 Online / 🔴 Offline / ⚠️ LOS
  - Optical Power: `-21.5 dBm`
  - Tombol: Reboot ONT, Unbind ONT

#### [MODIFY] `src/app/dashboard/layout.tsx`
- Tambah sub-item **"OLT Management"** (ikon Server) di bawah menu Network

### Verification Plan
1. `npm run build` — build produksi tanpa error
2. `npx tsc --noEmit` — zero TypeScript errors
3. **Simulation Mode Test**: Tambah OLT vendor "SIMULATION" → test semua UI tanpa OLT fisik
4. **Real OLT Test**: Connect ZTE C320 via Telnet → scan → register → cek status → reboot → delete
5. **E2E Auto-Provisioning**: Buat pelanggan → bind ONT → verifikasi terdaftar di OLT fisik

---

## Ringkasan Prioritas & Estimasi

| Fase | Fitur | Prioritas | Est. Hari | Ketergantungan |
|---|---|---|---|---|
| **G** | Laporan Keuangan Matrix & Harian | ✅ Selesai | — | — |
| **H** | Backup & Restore Data | ✅ Selesai | — | — |
| **I** | Activity Log & Syslog Viewer | ✅ Selesai | — | ActivityLog schema |
| **J** | Session History per Pelanggan | ✅ Selesai | — | CustomerSessionSnapshot |
| **K** | Setup Guide & Script Generator | ✅ Selesai | — | Router API |
| **L** | Billing Cycle Fleksibel | ✅ Selesai | — | Cron invoice |
| **M** | Field KTP/SIM Pelanggan | ✅ Selesai | — | — |
| **N** | Hotspot MAC Lock | ✅ Selesai | — | Hotspot provision |
| **O** | Changelog Page | ✅ Selesai | — | — |
| **P** | Integrasi OLT GPON Multi-Vendor | ✅ Selesai | — | Schema, ssh2, telnet-client |
| **Q** | Konektivitas OLT Multi-Mode | ✅ Selesai | — | BridgeSession |
| **R** | OLT Health Monitoring & Auto-Alert | ✅ Selesai | — | OntStatusHistory schema |
| **S** | Changelog & Version History | ✅ Selesai | — | CHANGELOG.md |
| **T** | Registrasi Pelanggan oleh Teknisi | 🔴 Kritis | ~2 hari | Schema, Staff, Tenant, Baileys |

**Total estimasi:** ~2 hari kerja untuk Fase T.

---

## Urutan Eksekusi Rekomendasi

```
Fase G (Laporan Matrix)
    ↓
Fase H (Backup & Restore)   ← berjalan paralel dengan I
Fase I (Log Viewer)         ←
    ↓
Fase J (Session History)
    ↓
Fase K (Setup Guide) + Fase L (Billing Cycle) + Fase M (KTP)   ← bisa paralel
    ↓
Fase N (MAC Lock) + Fase O (Changelog)   ← opsional
    ↓
Fase P — Sprint 1 (P-1 s/d P-5): Schema DB + ZTE Driver + API + UI OLT Manager (~9.5 hari) ✅
    ↓
Fase P — Sprint 2 (P-9, P-10): Huawei Driver + VSOL Driver (~2.5 hari) ✅
    ↓
Fase Q — Sprint Q1-Q4: Konektivitas Multi-Mode (~6.5 hari) ✅
    ↓
Fase R: OLT Health Monitoring & Alert ✅
    ↓
Fase S: Changelog & Version History ✅
    ↓
Fase T: Registrasi Pelanggan oleh Teknisi (Field Registration) (~17 jam)
```

---

## Catatan Arsitektur

> [!IMPORTANT]
> **Database Migrations:** Setiap perubahan schema Prisma di Fase H, L, M, N, P, dan Q memerlukan `npx prisma db push` (development) atau `npx prisma migrate deploy` (production). Selalu backup database sebelum migrasi.

> [!IMPORTANT]
> **Dependensi Baru Fase P:** `npm install ssh2 telnet-client && npm install -D @types/ssh2`. Library ini memungkinkan komunikasi langsung ke OLT via SSH/Telnet dari server Node.js Next.js.

> [!NOTE]
> **Fase yang TIDAK Akan Diimplementasi:** TR-069/GenieACS (terlalu kompleks, memerlukan server terpisah) dan Radius Server Native (berbeda fundamental dari arsitektur MikroTik API yang digunakan LNB) tidak masuk roadmap karena LNB sudah lebih unggul dengan pendekatan MikroTik API langsung. EPON juga ditunda karena plug-and-play.

> [!TIP]
> **Keunggulan Kompetitif yang Harus Dijaga & Ditingkatkan:** Real-time bandwidth monitoring, OCR bukti bayar, portal pelanggan mandiri, job order teknisi, ODP/ODC topology, Integrasi OLT GPON, dan kini **Konektivitas Multi-Mode (Direct/VPN/Bridge Agent)** adalah fitur eksklusif LNB yang tidak ada di RadBooX. Ini menempatkan LNB di level platform ISP enterprise.

---

## Fase Q — Konektivitas OLT Multi-Mode (✅ SELESAI)

### Latar Belakang

Infrastruktur ISP nyata sangat bervariasi: OLT di gedung utama, OLT di cabang jauh via VPN, OLT di balik NAT yang tidak bisa diakses langsung dari server LNB. Fase Q menambahkan dukungan **tiga mode konektivitas** sehingga LNB dapat terhubung ke OLT dalam **semua skenario jaringan ISP**.

### Tiga Mode

| Mode | Cara Kerja | Perubahan Kode Driver |
|---|---|---|
| **1 — Local Direct** | SSH/Telnet langsung dari LNB ke OLT | ❌ Tidak ada (sudah berjalan) |
| **2 — VPN Tunnel** | VPN dihandle OS; driver identik dengan Mode 1 | ❌ Tidak ada (hanya metadata DB) |
| **3 — Bridge Agent** | Node.js agen lokal dekat OLT; LNB via HTTPS | ✅ `BridgeSession.ts` baru |

### Q-1: Schema Database

#### [MODIFY] `prisma/schema.prisma` — Model `OltDevice`

Tambah field baru:
```prisma
connectMode String  @default("direct")  // "direct" | "vpn" | "bridge"
vpnType     String? // "openvpn" | "wireguard" | "ipsec" | "other"
vpnNotes    String? // Catatan konfigurasi VPN (informatif, tidak operasional)
agentUrl    String? // URL Bridge Agent (mis. https://bridge.siteA.com)
agentToken  String? // Bearer token agen — AES-256-GCM encrypted
```

### Q-2: Backend Driver

#### [NEW] `src/lib/olt/BridgeSession.ts`

- Class yang mengimplementasikan interface session yang sama dengan `TelnetSession`/`SshSession`
- `sendCommand(cmd)`: POST ke `agentUrl/api/olt-proxy/command` dengan Bearer token
- `sendCommands(cmds)`: batch POST untuk efisiensi (kurangi round-trip)
- Timeout 30 detik, error handling untuk HTTP non-200
- **Driver ZTE/Huawei/VSOL tidak perlu diubah** — mereka hanya memanggil `session.sendCommand()`

#### [MODIFY] `src/lib/olt/OltClientFactory.ts`

```typescript
// connectMode 'bridge' → BridgeSession
// connectMode 'direct' | 'vpn' → TelnetSession atau SshSession
// Vendor → ZteOltClient | HuaweiOltClient | VsolOltClient
```

### Q-3: API Routes

#### [MODIFY] `src/app/api/olt/route.ts` (GET/POST)
- **POST**: Terima field mode baru, enkripsi `agentToken` via `crypto.ts`
- **GET**: Kembalikan `connectMode`, `vpnType`, `vpnNotes`, `agentUrl` — JANGAN kembalikan `agentToken`

#### [MODIFY] `src/app/api/olt/[oltId]/route.ts` (PUT)
- Update field mode; re-encrypt jika `agentToken` berubah

#### [MODIFY] `src/app/api/olt/[oltId]/test/route.ts` (POST)
- Response tambah: `{ connectMode, agentLatencyMs?, systemInfo }`

### Q-4: Dashboard UI

#### [MODIFY] `src/app/dashboard/olt/page.tsx`

**Form Modal Tambah/Edit OLT:**
- Tambah selector tab tiga mode: `🟢 Direct | 🔵 VPN | 🟠 Bridge Agent`
- Field yang muncul kondisional berdasarkan mode terpilih:
  - Direct/VPN: `host`, `port`, `protocol`, `username`, `password`
  - VPN tambahan: `vpnType` (dropdown), `vpnNotes` (textarea)
  - Bridge: `host`, `port`, `protocol`, `username`, `password` (untuk OLT di sisi agen), `agentUrl`, `agentToken`
- Link **"📖 Panduan Instalasi Agen"** di section Bridge

**Tabel OLT:**
- Kolom tambahan **Mode** dengan badge warna: 🟢/🔵/🟠

**Modal Panduan Bridge Agent:**
- Tab 3 opsi: npm global, Docker, Cloudflare Tunnel
- Token auto-generate dan copy button
- Instruksi verifikasi `curl /health`

### Q-5: Package Bridge Agent (Repo Terpisah)

**`light.bill-olt-bridge`** — Node.js + Fastify:
- `GET /health` — status tanpa auth
- `POST /api/olt-proxy/command` — batch commands ke OLT, Bearer auth
- `GET /api/olt-proxy/test` — test reachability OLT
- Dockerfile, README, opsi Cloudflare Tunnel

### Verification Plan Fase Q
1. `npm run build` — build produksi tanpa error
2. `npx tsc --noEmit` — zero TypeScript errors
3. **Unit Test BridgeSession**: Mock HTTP server → verifikasi request/response
4. **Integration Test Mode 3**: Jalankan agen lokal → connect SimulationOltClient via bridge → scan/register/status
5. **UI Test Mode Selector**: Verifikasi form kondisional benar per mode yang dipilih

---

## Ringkasan Prioritas & Estimasi (Diperbarui)

| Fase | Fitur | Prioritas | Est. Hari | Ketergantungan |
|---|---|---|---|---|
| **G** | Laporan Keuangan Matrix & Harian | ✅ Selesai | — | — |
| **H** | Backup & Restore Data | ✅ Selesai | — | — |
| **I** | Activity Log & Syslog Viewer | ✅ Selesai | — | ActivityLog schema |
| **J** | Session History per Pelanggan | ✅ Selesai | — | CustomerSessionSnapshot |
| **K** | Setup Guide & Script Generator | ✅ Selesai | — | Router API |
| **L** | Billing Cycle Fleksibel | ✅ Selesai | — | Cron invoice |
| **M** | Field KTP/SIM Pelanggan | ✅ Selesai | — | — |
| **N** | Hotspot MAC Lock | ✅ Selesai | — | Hotspot provision |
| **O** | Changelog Page | ✅ Selesai | — | — |
| **P Sprint 1** | OLT GPON ZTE + UI + API + Profil Pelanggan | ✅ Selesai | — | Schema, ssh2, telnet-client |
| **P Sprint 2** | Driver Huawei + VSOL | ✅ Selesai | — | P Sprint 1 |
| **Q** | Konektivitas Multi-Mode (Direct/VPN/Bridge Agent) | ✅ Selesai | — | P Sprint 1, BridgeSession |
| **R** | OLT Health Monitoring & Auto-Alert | ✅ Selesai | — | OntStatusHistory schema |
| **S** | Changelog & Version History | ✅ Selesai | — | CHANGELOG.md |
| **T** | Registrasi Pelanggan oleh Teknisi (Field Registration) | 🔴 Kritis | ~2 hari | Schema, Staff, Tenant, Baileys |

**Total estimasi:** ~2 hari kerja untuk Fase T (Field Registration).

---

## Fase T — Registrasi Pelanggan oleh Teknisi Lapangan (Field Registration)

> **Versi:** 2.0 (diperbarui 2026-06-06)  
> **Tujuan:** Teknisi lapangan mendaftarkan pelanggan baru → sistem auto-generate PPPoE credentials dari **nama panggilan + digit NIK KTP** → admin review & approve → MikroTik push → WA wajib terkirim ke pelanggan.

### 🔄 Alur Lengkap (End-to-End Flow)

```mermaid
sequenceDiagram
    actor T as 👷 Teknisi Lapangan
    actor A as 🔑 Admin
    actor P as 📱 Pelanggan
    participant S as 💻 Light.Bill System
    participant M as 🔧 MikroTik Router
    participant W as 📲 WhatsApp Gateway

    T->>S: Login sebagai role "teknisi"
    T->>S: Buka /dashboard/field-registration
    T->>S: Isi form: Nama KTP, Nama Panggilan, NIK, HP, Alamat, Paket, dll.
    S->>S: Auto-generate PPPoE: username = namaHuruf(panggilan) + digit_5_12(NIK)
    S->>S: Password = Username (identik)
    S->>S: Simpan CustomerRegistration (status: pending_approval)
    S-->>T: Tampilkan credentials + tombol Salin & Cetak PDF
    T->>M: Teknisi input manual username+password ke modem/router pelanggan
    S->>W: Kirim notif WA ke semua Admin: "Ada pendaftaran baru"

    alt Tenant: requireAdminApproval = true (DEFAULT)
        A->>S: Buka /dashboard/pelanggan/pending
        A->>S: Review data → klik "✅ Setujui"
    else Tenant: requireAdminApproval = false (auto-approve)
        S->>S: Langsung proses approve setelah submit
    end

    S->>S: Create Customer (status: active)
    S->>M: Push PPPoE Secret ke MikroTik
    S->>S: Generate Invoice bulan pertama (prorata)
    S->>W: ✉️ Kirim WA WAJIB ke pelanggan (akun + portal link)
    S-->>A: Konfirmasi aktivasi berhasil
```

### 🔑 Logika Auto-Generate PPPoE Credentials

#### Formula Utama
```
PPPoE Username = huruf(nama_panggilan) + digit_ke_5_sampai_12(NIK_KTP)
PPPoE Password = PPPoE Username (identik)
```

#### Implementasi Detail
```typescript
// src/lib/pppoe-generator.ts

export function normalizeNickname(nickname: string): string {
  return nickname
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")  // hapus aksen (é→e, ü→u)
    .replace(/[^a-z]/g, "")           // hanya huruf a-z
    .trim();
}

export function extractNikDigits(nik: string): string {
  const cleaned = nik.replace(/\D/g, ""); // hanya angka
  if (cleaned.length < 12) {
    return cleaned.padEnd(8, "0").slice(0, 8);
  }
  return cleaned.slice(4, 12); // index 4 s/d 11 inklusif (8 digit)
}

export function generatePppoeCredentials(nickname: string, nik: string): {
  username: string;
  password: string;
} {
  const nickPart = normalizeNickname(nickname);
  const nikPart = extractNikDigits(nik);
  const username = `${nickPart}${nikPart}`;
  return { username, password: username };
}
```

### 🗄️ Perubahan Database (Prisma Schema)

#### Model Baru: `CustomerRegistration`
```prisma
model CustomerRegistration {
  id           String   @id @default(cuid())
  tenantId     String
  submittedBy  String   // staffId teknisi yang submit

  // Data Calon Pelanggan
  nameKtp      String   // Nama sesuai KTP/KK (untuk dokumen resmi)
  nickname     String   // Nama panggilan (basis PPPoE username)
  phone        String
  address      String
  lat          Float?
  lng          Float?
  idType       String   @default("KTP")   // KTP, SIM, PASSPORT
  idNumber     String   // NIK (wajib — untuk generate username)
  notes        String?
  odpId        String?
  odpPort      Int?

  // Layanan
  packageId    String
  routerId     String

  // PPPoE Credentials (generated dari nickname+NIK)
  pppoeUser    String   // e.g. "siti23456789"
  pppoePass    String   // identik dengan pppoeUser

  // Billing
  billingMode     String  @default("FIXED_DATE")  // FIXED_DATE | CYCLE
  billingDayFixed Int     @default(1)              // 1–28
  paymentType     String  @default("pascabayar")   // pascabayar | prabayar

  // Status & Review
  status          String    @default("pending")   // pending | approved | rejected
  reviewedBy      String?   // staffId admin yang approve/reject
  reviewedAt      DateTime?
  rejectionReason String?

  // Link ke Customer setelah disetujui
  customerId      String?   @unique

  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  tenant    Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  submitter Staff     @relation("SubmittedRegistrations", fields: [submittedBy], references: [id])
  reviewer  Staff?    @relation("ReviewedRegistrations", fields: [reviewedBy], references: [id])
  package   Package   @relation(fields: [packageId], references: [id])
  router    Router    @relation(fields: [routerId], references: [id])
  customer  Customer? @relation(fields: [customerId], references: [id])
}
```

#### Modifikasi Model `Tenant`
```prisma
model Tenant {
  // ...existing fields...
  registrations        CustomerRegistration[]
  requireAdminApproval Boolean @default(true) // false = auto-approve setelah teknisi submit
}
```

#### Modifikasi Model `Staff`
```prisma
model Staff {
  // ...existing fields...
  submittedRegistrations CustomerRegistration[] @relation("SubmittedRegistrations")
  reviewedRegistrations  CustomerRegistration[] @relation("ReviewedRegistrations")
}
```

### 📋 Form Pendaftaran — Field Lengkap

| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| **Nama sesuai KTP/KK** | Text | ✅ | Nama resmi untuk dokumen & billing |
| **Nama Panggilan** | Text | ✅ | Basis PPPoE username (e.g. "Siti", "Budi") |
| **No. HP / WhatsApp** | Tel | ✅ | Untuk notifikasi WA setelah aktif |
| **Alamat Pemasangan** | Textarea | ✅ | Lokasi fisik pelanggan |
| **Koordinat GPS** | Auto | — | Tombol "Deteksi Lokasi" dari browser geolocation |
| **Jenis ID** | Select | ✅ | KTP / SIM / Passport |
| **Nomor NIK/ID** | Text | ✅ | 16 digit NIK — basis generate password |
| **Paket Internet** | Select | ✅ | Dropdown paket aktif |
| **Router** | Select | ✅ | Dropdown router yang tersedia |
| **ODP** | Select | — | Opsional, terhubung ke sistem network topology |
| **Port ODP** | Number | — | Port yang digunakan di ODP |
| **Mode Tagihan** | Radio | ✅ | Fixed Date / Billing Cycle |
| **Tanggal Tagihan** | Number | ✅ | Muncul jika Fixed Date (1–28) |
| **Tipe Bayar** | Radio | ✅ | Pascabayar / Prabayar |
| **Catatan Pemasangan** | Textarea | — | Catatan teknisi (kondisi kabel, dll.) |

### 🌐 API Routes

#### `POST /api/field-registration`
**Actor:** Teknisi / Admin  
**Logic:**
1. Validasi role session (`teknisi` | `admin`)
2. Validasi format NIK (minimal 12 digit angka)
3. Jalankan `generatePppoeCredentials(nickname, nik)`
4. Cek konflik: `pppoeUser` tidak boleh ada di tabel `Customer` maupun `CustomerRegistration` (status pending)
5. Simpan `CustomerRegistration` dengan status `pending`
6. **Jika `tenant.requireAdminApproval === false`** → langsung jalankan logika approve (atomik)
7. **Jika perlu approval** → kirim notifikasi WA ke semua Admin

#### `GET /api/field-registration`
**Actor:** Admin/Kasir → semua data | Teknisi → hanya miliknya  

#### `POST /api/field-registration/[id]/approve`
**Actor:** Admin saja  
**Logic (Prisma $transaction):**
1. Validasi status masih "pending" & role admin
2. Re-check duplikasi pppoeUser
3. Jalankan $transaction:
   a. Create Customer (status: active, pppoeUser, pppoePass, ...)
   b. Update CustomerRegistration (status: approved, customerId, reviewedBy, reviewedAt)
4. Push PPPoE Secret ke MikroTik
5. Generate Invoice bulan pertama (prorata)
6. Kirim WA WAJIB ke pelanggan (template aktivasi)
7. Log ke ActivityLog

#### `POST /api/field-registration/[id]/reject`
**Actor:** Admin saja  
**Body:** `{ "reason": "..." }`

#### `GET /api/field-registration/[id]/credentials`
**Actor:** Admin + Teknisi pemilik saja  

### 📱 UI Pages & Components

#### A. Form Pendaftaran `/dashboard/field-registration` (Teknisi)
- Mobile-first, card-based, single-page scroll.
- Preview Credentials Live (Username & Password terupdate realtime saat NIK/Nickname diketik).
- Modal Sukses setelah Submit dengan tombol "Salin Kredensial" & "Cetak PDF Struk".
- Struk PDF dalam format termal mini A6.

#### B. Riwayat Pendaftaran `/dashboard/field-registration/history` (Teknisi)
- Tabel status dengan badge status interaktif (Menunggu Persetujuan, Disetujui, Ditolak + Alasan).

#### C. Panel Review Admin `/dashboard/pelanggan/pending` (Admin + Kasir read-only)
- Kasir hanya bisa melihat list registrasi tanpa tombol tindakan.
- Admin memiliki tombol penuh `✅ Setujui` dan `❌ Tolak` (+ input alasan).

#### D. Pengaturan Tenant `/dashboard/settings/general`
- Toggle Mode Aktivasi Pelanggan Baru: Manual (wajib approval) atau Otomatis (auto-approve).

#### E. Badge Sidebar
- Navigasi sidebar menampilkan badge jumlah pending approval secara realtime untuk Admin dan Kasir.

### 📲 Template WhatsApp

#### Template 1 — Notifikasi Admin (saat teknisi submit)
```
🔔 *Pendaftaran Pelanggan Baru*

Teknisi *{technicianName}* mengajukan pendaftaran baru.

👤 Nama     : {nameKtp}
📞 No. HP   : {phone}
📦 Paket    : {packageName}
📍 Alamat   : {address}
🕐 Waktu    : {submittedAt}

🔐 Akun PPPoE yang disiapkan:
• Username: `{pppoeUser}`
• Password: `{pppoePass}`

Silakan review dan setujui di:
{approvalLink}
```

#### Template 2 — Notifikasi Pelanggan (WAJIB, setelah admin approve)
```
🎉 *Selamat! Layanan Internet Anda Aktif*

Halo *{customerName}*,

Akun internet Anda telah resmi diaktifkan.
Berikut informasi lengkap akun PPPoE Anda:

━━━━━━━━━━━━━━━━━━━━━━━
🔐 *Username* : {pppoeUser}
🔑 *Password* : {pppoePass}
📦 *Paket*    : {packageName} ({speed})
💰 *Tagihan*  : Rp {price}/bulan
📅 *Jatuh Tempo* : Tgl {dueDay} setiap bulan
━━━━━━━━━━━━━━━━━━━━━━━

🌐 *Portal Pelanggan Anda:*
Lihat tagihan, riwayat koneksi & bayar online:
👉 {portalUrl}

🔑 Password portal: {portalPassword}

Hubungi kami jika ada kendala:
📞 {tenantPhone}
💬 (balas pesan ini)

Terima kasih telah bergabung bersama *{tenantName}*! 🙏
```

#### Template 3 — Notifikasi Teknisi (jika admin menolak)
```
❌ *Pendaftaran Ditolak*

Pendaftaran an. *{customerName}* yang Anda ajukan
pada {submittedAt} telah ditolak admin.

📝 *Alasan:*
{rejectionReason}

Silakan perbaiki data dan ajukan ulang.
Hubungi admin jika ada pertanyaan.
```

---

## ✅ Fase Z — Ekspansi Payment Gateway Lokal (Tripay/Duitku) & Simulator (SELESAI)

### 1. Perubahan Skema Database (`prisma/schema.prisma`)
- **Model `Tenant`**:
  - `tripayApiKey`: String (Opsional)
  - `tripayPrivateKey`: String (Opsional)
  - `tripayMerchantCode`: String (Opsional)
  - `duitkuMerchantCode`: String (Opsional)
  - `duitkuApiKey`: String (Opsional)
  - `chargeFeeToCustomer`: Boolean (Default: false)
  - `paymentGateway` default value/string expanded to include `"tripay"`, `"duitku"`, and `"simulator"`.
- **Model `PaymentTransaction`**:
  - `id`: String (cuid, primary key)
  - `tenantId`: String
  - `invoiceId`: String
  - `gateway`: String (tripay | duitku | simulator)
  - `externalRef`: String (unique)
  - `paymentChannel`: String?
  - `vaNumber`: String?
  - `qrString`: String?
  - `amount`: Int
  - `fee`: Int (default: 0)
  - `totalPaid`: Int
  - `status`: String (pending | paid | expired | failed)
  - `expiredAt`: DateTime?
  - `paidAt`: DateTime?
  - `createdAt`: DateTime @default(now())
  - `updatedAt`: DateTime @updatedAt
  - Relasi ke `Tenant` dan `Invoice` (cascade delete).

### 2. Simulator Engine & Simulator Webhook Endpoint
- **Simulator Helper (`src/lib/payment/simulator-engine.ts`)**:
  - Fungsi untuk menghasilkan nomor Virtual Account tiruan (prefix `88888` + nomor HP pelanggan) dan QRIS fiktif.
  - Helper function untuk melakukan post HTTP request secara lokal ke webhook simulator internal `/api/payment/simulator/webhook` guna mensimulasikan status sukses pembayaran.
- **Simulator Actions (`src/app/api/payment/simulator/pay/route.ts`)**:
  - Menerima request trigger pembayaran manual dengan parameter `externalRef`.
  - Memicu HTTP POST callback ke webhook simulator.
- **Simulator Webhook (`src/app/api/payment/simulator/webhook/route.ts`)**:
  - Memproses webhook dari simulator, memvalidasi referensi transaksi, menandai invoice sebagai `Lunas` (paid), memperbaharui status transaksi menjadi `paid`, melepaskan isolir MikroTik melalui Router client, dan mengirim notifikasi WhatsApp kepada pelanggan.

### 3. Integrasi Gateway Asli (Tripay & Duitku)
- **Tripay Engine (`src/lib/payment/tripay-engine.ts`)**:
  - Wrapper API Tripay untuk inisiasi request closed payment.
  - Penghitungan penambahan biaya (fee sharing) jika opsi `chargeFeeToCustomer` diaktifkan.
  - Verifikasi HMAC-SHA256 signature pada API webhook.
- **Duitku Engine (`src/lib/payment/duitku-engine.ts`)**:
  - Wrapper API Duitku untuk inisiasi request VA/QRIS.
  - Verifikasi signature MD5 callback.
- **Webhook Web API Routes**:
  - `/api/payment/tripay/webhook/route.ts`: API route verifikasi callback Tripay.
  - `/api/payment/duitku/webhook/route.ts`: API route verifikasi callback Duitku.
  - Keduanya melakukan update invoice lunas, reaktivasi PPPoE MikroTik, dan notifikasi konfirmasi.

### 4. Widget Pemilihan Bank di Portal Klien
- **Portal Checkout UI (`src/app/invoice/[id]/page.tsx`)**:
  - Widget interaktif untuk memilih metode pembayaran (Virtual Account: BCA, Mandiri, BNI, BRI, Permata, atau QRIS).
  - Tampilan rincian biaya yang transparan (Tagihan Dasar + Biaya Layanan jika diaktifkan).
  - Tombol khusus "Bayar Instan (Simulasi)" untuk demo/uji coba.
  - Detektor polling status pembayaran real-time menggunakan endpoint `/api/payment/status?ref=...`.

### 5. Panel Pengaturan Gateway Admin
- **Admin Dashboard Settings (`src/app/dashboard/settings/payment/page.tsx`)**:
  - Tab pengaturan kredensial Tripay & Duitku.
  - Toggle switch "Bebankan Biaya Transaksi ke Pelanggan".
  - Dukungan opsi provider `"simulator"`.

---

## ✅ Fase AA — Sistem Manajemen Inventaris & Aset (Inventory Management) (SELESAI)

### 1. Keputusan Desain & Fitur (Berdasarkan Feedback User)

> [!NOTE]  
> **1. Struktur Aset (Rekomendasi Terbaik):**
> Pemisahan antara `DeviceAsset` (berbasis Serial Number) dan `ConsumableStock` (berbasis Kuantitas) **tetap dipertahankan dan direkomendasikan** karena ini adalah *best-practice* industri telekomunikasi. Perangkat mahal (ONT/Router) dilacak per-unit untuk klaim garansi, sementara kabel/splitter dilacak jumlahnya demi efisiensi input data.
>
> **2. Sistem Handover Teknisi:**
> Ditambahkan opsi "Wajib Konfirmasi Serah Terima" di panel Pengaturan Admin. Jika aktif, teknisi harus menekan tombol "Terima Alat" di aplikasi saat meminjam alat. Jika tidak aktif, admin gudang dapat langsung memotong stok atas nama teknisi tersebut.
>
> **3. Notifikasi Batas Minimum Stok (Low Stock Alert):**
> Akan diimplementasikan sistem *Low Stock Alert*. Setiap barang kuantitas akan memiliki kolom `minStockLevel`. Jika stok riil berada di bawah angka ini, akan muncul indikator merah di dashboard admin dan log peringatan.

### 3. Perubahan Skema Database (`prisma/schema.prisma`)
Akan ditambahkan beberapa model baru untuk mengakomodasi aset dan stok:

#### [NEW] Model `DeviceAsset` (Perangkat Aktif dengan SN)
- `id`: String (cuid)
- `tenantId`: String
- `category`: String (ONT, ROUTER, SWITCH, OTHER)
- `brand` & `model`: String
- `sn`: String (Serial Number - harus unik per tenant)
- `macAddress`: String? (Opsional)
- `status`: String (AVAILABLE, BORROWED, INSTALLED, DAMAGED, IN_REPAIR, RETIRED)
- `supplier`: String?
- `purchaseDate`: DateTime?
- `warrantyExpiry`: DateTime?
- `staffId`: String? (Relasi ke `Staff` jika sedang dipinjam teknisi)
- `customerId`: String? (Relasi ke `Customer` jika terpasang di rumah pelanggan)
- `notes`: String?

#### [NEW] Model `ConsumableStock` (Barang Habis Pakai)
- `id`: String (cuid)
- `tenantId`: String
- `category`: String (CABLE, SPLITTER, CONNECTOR, OTHER)
- `name`: String (Misal: "Kabel FO Dropcore 1 Core")
- `quantity`: Float (Jumlah stok saat ini)
- `unit`: String (METER, ROLL, PCS)
- `minStockLevel`: Float (Batas minimum untuk notifikasi)

#### [NEW] Model `InventoryLog` (Log Pergerakan/Pemakaian)
- `id`: String (cuid)
- `tenantId`: String
- `assetType`: String (DEVICE, CONSUMABLE)
- `deviceAssetId`: String? (Relasi ke `DeviceAsset`)
- `consumableId`: String? (Relasi ke `ConsumableStock`)
- `action`: String (ADDED, BORROWED, RETURNED, INSTALLED, DAMAGED, REPAIRED, CONSUMED)
- `quantityChange`: Float? (Untuk perubahan kuantitas consumable)
- `actorId`: String (Relasi ke `Staff` admin/teknisi yang melakukan aksi)
- `referenceId`: String? (ID referensi, misal ID Pekerjaan/Instalasi)
- `description`: String?

### 4. Modul API Backend (`src/app/api/inventory/*`)
#### [NEW] API Manajemen `DeviceAsset`
- `GET /api/inventory/devices`: Daftar aset dengan filter (SN, Status, Teknisi, Pelanggan).
- `POST /api/inventory/devices`: Registrasi perangkat baru (bisa bulk/banyak sekaligus).
- `PUT /api/inventory/devices/[id]`: Update status (misal klaim garansi, rusak).

#### [NEW] API Manajemen `ConsumableStock`
- `GET /api/inventory/consumables`: Lihat daftar stok barang kuantitas.
- `POST /api/inventory/consumables`: Tambah kategori barang baru.
- `POST /api/inventory/consumables/[id]/adjust`: Tambah/Kurangi stok (Stock Opname).

#### [NEW] API Pergerakan Aset (`Asset Movement`)
- `POST /api/inventory/movement/borrow`: Mencatat aset keluar gudang ke tangan Teknisi A.
- `POST /api/inventory/movement/install`: Mencatat aset (dan pemakaian kabel) terpasang ke Pelanggan B.
- `POST /api/inventory/movement/return`: Mencatat retur dari Teknisi ke Gudang (status dikembalikan/rusak).

### 5. Modul Antarmuka Pengguna (UI)

#### [NEW] `src/app/dashboard/inventory/page.tsx`
Halaman pusat manajemen gudang, dibagi menjadi beberapa tab:
- **Tab Aset Perangkat (Devices):** Tabel perangkat dengan Serial Number, menampilkan lokasi aset saat ini (Gudang / Teknisi X / Pelanggan Y). Ada aksi *Lacak Pergerakan*.
- **Tab Stok Barang (Consumables):** Tabel stok kabel/splitter dengan aksi In/Out stok.
- **Tab Aset Rusak/Garansi:** Daftar aset yang statusnya `DAMAGED` atau `IN_REPAIR` untuk diklaim ke vendor.

#### [NEW] `src/app/dashboard/inventory/logs/page.tsx`
Tabel log sejarah aset (InventoryLog). Admin bisa mencari Serial Number dan melihat *timeline* perjalanannya dari awal beli hingga terpasang.

#### [MODIFY] `src/app/dashboard/pelanggan/[id]/page.tsx`
- Tambahan tab/panel **Perangkat Terpasang**.
- Admin/Teknisi bisa melihat langsung ONT/Router SN apa yang dipinjamkan ke pelanggan ini, dan panjang kabel yang terpakai.

## Verification Plan

### Automated Tests
- Menjalankan build TypeScript `npx tsc --noEmit` untuk memastikan semua skema terikat dengan baik tanpa error.
- Validasi CRUD API via script internal.

### Manual Verification
- Melakukan simulasi input ONT dengan Serial Number tertentu.
- Melakukan "Pinjam" ke akun teknisi. Memverifikasi bahwa status aset berubah menjadi `BORROWED` dan teknisi yang meminjam tercatat.
- Melakukan "Install" ke pelanggan, memastikan aset berpindah status ke `INSTALLED` di profil pelanggan.
- Mengecek tab riwayat pergerakan log bahwa semua transaksi terekam secara urut.

---

## ✅ Fase AB — Sistem Ticketing & SLA Terstruktur (Helpdesk) (SELESAI)

### 1. Keputusan Desain & Fitur (Berdasarkan Feedback User)

> [!NOTE]
> **1. Alur Aksi (Claim, Assign, & Resolve):**
> *   **Klaim Mandiri (Self-Assignment):** Teknisi lapangan dapat langsung mengklaim/menyetujui tiket keluhan gangguan tanpa intervensi admin. Aksi ini mengubah status tiket menjadi `IN_PROGRESS` dan mengaitkan tiket ke `staffId` teknisi tersebut.
> *   **Pendelegasian Tugas:** Admin dapat menugaskan tiket kepada teknisi tertentu secara manual.
> *   **Penanganan Sendiri (Server/Pusat):** Jika gangguan terjadi secara terpusat (sisi server/NOC), admin dapat mengklaim tiket tersebut untuk diselesaikan secara mandiri.
> *   **Penyelesaian (Resolve):** Setelah perbaikan selesai, admin atau teknisi menandai tiket sebagai `RESOLVED` yang mencatat waktu `resolvedAt`.
>
> **2. Otomasi WhatsApp Gateway:**
> *   Saat tiket berubah status menjadi `IN_PROGRESS` (baik diklaim teknisi maupun ditugaskan admin), sistem otomatis mengirim notifikasi WhatsApp ke nomor pelanggan.
> *   Saat tiket diubah menjadi `RESOLVED`, pelanggan otomatis menerima notifikasi konfirmasi penyelesaian via WhatsApp dan di portal pelanggan.
> *   Peringatan darurat otomatis dikirim ke nomor WhatsApp Owner/Admin jika tiket dengan kategori `GANGGUAN` melewati batas 24 jam belum terselesaikan (SLA Breached).
>
> **3. Kategori Tiket yang Didukung:**
> *   `GANGGUAN` (Outage / Gangguan internet)
> *   `TAGIHAN` (Pembayaran / Tagihan)
> *   `MUTASI` (Pindah alamat / Lokasi pasang router)
> *   `GANTI_PASSWORD` (Ganti password / SSID Wi-Fi router)
> *   `LAINNYA` (Keluhan/informasi umum lainnya)

### 2. Perubahan Skema Database (`prisma/schema.prisma`)
Memperluas model `Ticket` yang sudah ada:
- `category`: String @default("LAINNYA") (GANGGUAN, TAGIHAN, MUTASI, GANTI_PASSWORD, LAINNYA)
- `resolvedAt`: DateTime? (Waktu penyelesaian keluhan)
- Standarisasi nilai `status` di kode program: `OPEN`, `IN_PROGRESS`, `PENDING`, `RESOLVED`, `CLOSED`.

### 3. Modul API Backend (`src/app/api/tickets/*`)
#### [NEW] API Ticketing Utama `/api/tickets`
- `GET /api/tickets`: Daftar tiket (admin melihat semua, teknisi melihat penugasan/keluhan terbuka, pelanggan melihat tiket mereka sendiri via portal client).
  - Menghitung flag `isSlaBreached` secara dinamis: `category === 'GANGGUAN' && status !== 'RESOLVED' && (Date.now() - createdAt > 24 jam)`.
- `POST /api/tickets`: Membuat tiket baru (didukung pemilihan kategori oleh pelanggan atau otomatis via WA bot).

#### [NEW] API Aksi Tiket `/api/tickets/[id]/action`
- `POST /api/tickets/[id]/action`: Menerima parameter `action` (`assign`, `claim`, `resolve`):
  - `assign`: Mengisi `staffId` ke teknisi yang ditunjuk. Mengirim WhatsApp ke pelanggan. Status menjadi `IN_PROGRESS`.
  - `claim`: Mengisi `staffId` ke pengguna aktif (admin/teknisi) yang mengklik tombol. Mengirim WhatsApp ke pelanggan. Status menjadi `IN_PROGRESS`.
  - `resolve`: Mengubah status menjadi `RESOLVED` dan mengisi `resolvedAt` = sekarang. Mengirim WhatsApp konfirmasi ke pelanggan.

### 4. Modul Antarmuka Pengguna (UI)

#### [MODIFY] `src/app/dashboard/page.tsx`
- Menambahkan banner peringatan merah mencolok di bagian atas halaman jika terdeteksi tiket kategori `GANGGUAN` dengan status `OPEN` atau `IN_PROGRESS` (outage active).

#### [NEW] `src/app/dashboard/tickets/page.tsx` (Ticketing & Helpdesk Center)
- Dashboard NOC dengan visualisasi tiket aktif.
- Menampilkan status tiket dengan indikator visual dinamis.
- Tiket yang melewati batas SLA menampilkan tag berkedip merah: **🔴 SLA Breached (>24 Jam)**.
- Modal Detail Tiket:
  - Antarmuka chat interaktif (`TicketMessage`).
  - Panel kontrol status: tombol "Klaim Gangguan" (untuk teknisi), "Tugaskan ke Teknisi" (dropdown pilihan staf untuk admin), dan "Tandai Selesai" (Resolve).

#### [MODIFY] `src/app/client/dashboard/page.tsx`
- Modifikasi form pelaporan masalah dengan dropdown kategori keluhan baru.
- Menampilkan pesan notifikasi live berwarna biru/hijau: *"Laporan gangguan Anda saat ini sedang ditangani oleh teknisi kami (Nama Teknisi)"* atau *"Laporan Anda telah diselesaikan"*.

## Verification Plan

### Automated Tests
- Menjalankan `npx tsc --noEmit` untuk memastikan tipe data Prisma dan relasi baru tidak merusak kompilasi.
- Menjalankan build `npm run build` untuk memverifikasi kesiapan halaman statis/dinamis.

### Manual Verification
- Buat tiket gangguan sebagai pelanggan. Pastikan notifikasi outage muncul di dasbor admin & teknisi.
- Uji tombol "Klaim" pada dashboard teknisi, verifikasi status berubah menjadi `IN_PROGRESS`, nama teknisi tersemat, dan WhatsApp notifikasi terkirim ke pelanggan.
- Uji pendelegasian admin ke teknisi.
- Ubah secara manual `createdAt` tiket gangguan di DB menjadi >24 jam yang lalu, verifikasi badge **SLA Breached** muncul dan WhatsApp alarm terkirim ke Admin.
- Selesaikan tiket, verifikasi perubahan di portal pelanggan dan pesan WhatsApp sukses terkirim.

---

## ✅ Fase AD — Penyempurnaan & Roadmap RADIUS Terpusat (SELESAI)

Fase ini bertujuan untuk mengoptimalkan modul RADIUS Terpusat di Light.Bill dengan fitur skala *Enterprise* menggunakan pendekatan **Hybrid Pseudo-CoA (RouterOS API)** demi kompatibilitas penuh dengan lingkungan cloud hosting (Vercel Serverless).

### Keputusan Arsitektur Disetujui
- **Metode CoA/PoD**: Menggunakan koneksi TCP RouterOS API untuk modifikasi profil Simple Queue & mematikan ppp/hotspot active connection secara langsung di MikroTik secara instan dan andal.

### Proposed Changes

#### [MODIFY] `lightbill-app/prisma/schema.prisma`
- Menambahkan field untuk limit FUP bulanan dan kecepatan FUP di model `Package`:
  - `fupLimitBytes`: `BigInt?` (Batas kuota FUP dalam Byte)
  - `fupRateLimit`: `String?` (Kecepatan setelah FUP terlampaui, misal: `"2M/2M"`)
- Menambahkan field status di model `RadiusSession`:
  - `isFupEnforced`: `Boolean @default(false)`

#### [NEW] `lightbill-app/src/app/dashboard/monitor/radius-sessions/page.tsx`
- Dashboard NOC live sessions untuk monitoring pelanggan online aktif.
- Menampilkan tabel interaktif yang membaca status `RadiusSession` (aktif).
- Tombol aksi **"Disconnect (Kick)"** untuk memutus koneksi secara paksa.

#### [NEW] `lightbill-app/src/app/api/radius/sessions/[id]/action/route.ts`
- API handler untuk eksekusi tombol "Disconnect" atau penurunan kecepatan otomatis.
- Memanggil library `/lib/mikrotik.ts` untuk mematikan sesi aktif pelanggan (`/ppp active remove` / `/ip hotspot active remove`) atau mengubah limit kecepatan (`/queue simple set`) secara real-time via API.

#### [MODIFY] `lightbill-app/src/app/api/radius/acct/route.ts`
- Integrasi logic FUP otomatis pada event `Interim-Update`:
  1. Catat delta volume transfer data.
  2. Bandingkan akumulasi pemakaian data bulanan pelanggan terhadap batas `fupLimitBytes`.
  3. Jika terlampaui dan belum di-enforce (`isFupEnforced === false`), panggil API `action/route.ts` untuk menurunkan profil kecepatan Simple Queue, lalu perbarui `isFupEnforced` menjadi `true`.

#### [MODIFY] `lightbill-app/src/app/api/radius/auth/route.ts`
- Penyesuaian otentikasi voucher prabayar Hotspot.
- Mengirimkan atribut RADIUS dinamis:
  - `Session-Timeout` (berisi sisa durasi aktif voucher dalam detik).
  - `Mikrotik-Total-Limit` (berisi sisa kuota data voucher).

---

## Verification Plan

### Automated Tests
1. **Type Checking**: Jalankan `npx tsc --noEmit` untuk memvalidasi skema database Prisma dan relasi baru.
2. **Build Test**: Jalankan `npm run build` untuk memverifikasi fungsionalitas compile backend Next.js.

### Manual Verification
1. **Live Session Test**: Jalankan router MikroTik, hubungkan klien, pastikan data live session ter-update di menu dasbor `/dashboard/monitor/radius-sessions`.
2. **Kick & FUP Test**:
   - Tekan tombol disconnect di dasbor dan verifikasi koneksi terputus seketika di sisi client.
   - Simulasikan pemakaian data melebihi kuota FUP, pastikan limit kecepatan di simple queue MikroTik turun otomatis tanpa memutus koneksi pelanggan.
3. **Hotspot Timeout**: Gunakan voucher hotspot prabayar, verifikasi atribut `Session-Timeout` terkirim dari RADIUS dan MikroTik memutus klien saat durasi berakhir.

---

## ✅ Fase AE — Advanced NOC Alerts, IPAM & Visualisasi Topologi Jaringan Dinamis (SELESAI)

Fase ini bertujuan untuk mengimplementasikan NOC Dashboard, IP Address Management (IPAM), visualisasi topologi grafis berbasis SVG, serta pemetaan spasial ODP dan pelanggan menggunakan Leaflet.js dengan overlay heatmap.

### 1. Database Schema Updates (`prisma/schema.prisma`)
Ditambahkan model `RouterPingLog` untuk merekam performa konektivitas router:
```prisma
model RouterPingLog {
  id           String   @id @default(cuid())
  routerId     String
  status       String   // ONLINE, OFFLINE, DEGRADED
  latencyMs    Float
  packetLoss   Float
  checkedAt    DateTime @default(now())
  router       Router   @relation(fields: [routerId], references: [id], onDelete: Cascade)

  @@index([routerId, checkedAt])
}
```

### 2. API Routes Baru
- `/api/cron/network-ping`: Checker otomatis (cron) yang melakukan ping ke semua router, mendeteksi degradasi performa, mencatat log ke DB, serta mengirim notifikasi (Telegram + WhatsApp) jika status offline/degraded.
- `/api/routers/[id]/ping-stats`: Mengembalikan metrics SLA 24h & 7d, rata-rata latency, packet loss, dan log time-series.
- `/api/routers/[id]/ip-pools`: Membaca leases & pools langsung dari MikroTik secara real-time.

### 3. Komponen Antarmuka (UI) Baru
- **NOC Monitoring Dashboard (`src/app/dashboard/network`)**:
  - **Tab NOC & SLA**: Visualisasi SLA harian/mingguan, RTT latency time-series chart (Recharts), dan log audit trail.
  - **Tab IPAM & DHCP Pool**: Circular gauge chart (SVG) dengan warning indicator (>75% warning, >90% critical).
  - **Tab Topologi Jaringan (SVG)**: Diagram pohon NOC -> OLT -> ODC -> ODP -> Pelanggan yang interaktif dengan navigasi zoom/pan.
  - **Tab Peta GIS & Heatmap**: Integrasi Leaflet.js yang memetakan ODC, ODP, dan pelanggan secara geografis, lengkap dengan heatmap circle (`L.circle`) di sekitar titik dengan redaman kritis ($\le -27$ dBm).

### 4. Rincian Fitur Peta ODP & Heatmap GIS
- **Kalkulasi Redaman Spasial**: Marker ODP dihitung statusnya berdasarkan ONU pelanggan terburuk (Critical $\le -27$ dBm, Warning $\le -22$ dBm).
- **Control Bar**: Dilengkapi filter dropdown redaman dan bar pencarian cepat.
- **Micro-Animations**: Pulse marker dan circle glow untuk visualisasi NOC yang modern.

### 5. Verification Plan Fase AE
- **Automated tsc check**: Jalankan `npx tsc --noEmit` untuk verifikasi TypeScript.
- **Manual GIS map check**: Buka dashboard `/dashboard/network` tab peta, lakukan pencarian ODP/Pelanggan, filter status, dan pastikan heatmap circle overlay dirender dengan benar di atas koordinat pelanggan.

---

## ✅ Fase AF — Advanced OLT GPON Automation (Zero-Touch Provisioning) (SELESAI)

Implementasi fitur Zero-Touch Provisioning (ZTP) untuk OLT GPON. Fitur ini mendeteksi ONU baru (uncfg), meregistrasinya otomatis, mengatur VLAN & mode WAN (Router/Bridge), memancarkan multi-SSID (WiFi Rumahan & Hotspot Publik), serta mem-provisioning PPPoE di MikroTik tanpa intervensi manual.

### Rekomendasi Skenario Terbaik

Sebagai platform multi-tenant, Light.Bill mengakomodasi fleksibilitas topologi dari berbagai ISP. Berikut adalah pendekatan terbaik yang akan diimplementasikan:

1. **Konfigurasi Berbasis Port (Per-PON Port Granularity)**
   Admin dapat membuat profil ZTP berdasarkan **PON Port**. (Contoh: PON 1/1/1 untuk VLAN 100, PON 1/1/2 untuk VLAN 200). Terdapat juga opsi "All Ports" sebagai fallback.

2. **Pilihan Mode OMCI WAN Dinamis (Router vs Bridge)**
   Admin dapat memilih *Provisioning Mode* pada masing-masing Profil ZTP:
   - **Router Mode (Default FTTH):** LNB akan menginjeksi PPPoE User & Pass langsung ke ONU. ONU memancarkan Wi-Fi siap pakai.
   - **Bridge Mode (Corporate):** LNB mengonfigurasi VLAN *passthrough* pada port ETH/LAN ONU. Dial PPPoE dilakukan oleh router pribadi milik pelanggan.

3. **Inovasi Multi-SSID (PPPoE + Hotspot Public)**
   Memanfaatkan kapabilitas ONU untuk memancarkan lebih dari satu sinyal Wi-Fi secara simultan dengan jalur VLAN yang berbeda (Dual-WAN Provisioning):
   - **SSID 1 (Home Wi-Fi):** Terikat pada WAN 1 (PPPoE, VLAN Utama). Memiliki *password* untuk penghuni rumah.
   - **SSID 2 (Hotspot Wi-Fi):** Terikat pada WAN 2 (Bridge, VLAN Hotspot). Tanpa password (*Open*), di-bridge langsung ke interface/VLAN Server Hotspot MikroTik. Tamu atau tetangga yang terkoneksi ke SSID ini akan langsung diarahkan ke *Captive Portal / Halaman Login Hotspot* untuk membeli voucher via integrasi Payment Gateway Light.Bill.

4. **Status "Pending ZTP" & Perlindungan Billing**
   Pelanggan otomatis yang terbuat masuk dengan nama `ZTP-<SN>` dan status `pending_ztp`. Siklus penagihan **belum aktif** sampai teknisi/admin menekan tombol **"Lengkapi Data & Aktivasi"** di dashboard.

---

### Proposed Changes

#### [NEW] `lightbill-app/prisma/schema.prisma` (Tambahan Relasi)
Membuat model `OltZtpProfile` yang mendukung multi-aturan per OLT:
```prisma
model OltZtpProfile {
  id            String    @id @default(cuid())
  oltId         String    
  ponPort       String    // e.g., "1/1/1", "1/2/1", atau "ALL"
  isEnabled     Boolean   @default(true)
  
  // Konfigurasi Kredensial & Jaringan PPPoE (SSID 1)
  routerId      String    // MikroTik tujuan untuk create PPPoE
  packageId     String    // Paket layanan default
  vlanId        Int       @default(100)
  lineProfile   String    @default("ZTP-LINE")
  srvProfile    String    @default("ZTP-SRV")
  omciMode      String    @default("router") // "router" | "bridge"
  
  // Konfigurasi Multi-SSID / Hotspot (SSID 2)
  enableHotspot Boolean   @default(false)
  hotspotVlanId Int?      // VLAN khusus server Hotspot (e.g., 200)
  hotspotSsid   String?   // Nama WiFi Hotspot (e.g., "Light.Bill Hotspot")

  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  olt     OltDevice @relation(fields: [oltId], references: [id], onDelete: Cascade)
  router  Router    @relation(fields: [routerId], references: [id])
  package Package   @relation(fields: [packageId], references: [id])

  @@unique([oltId, ponPort])
}
```

#### [NEW] API Cron ZTP `/api/cron/olt-ztp`
- `src/app/api/cron/olt-ztp/route.ts`:
  1. Ambil data ONU *unconfigured* via `show gpon onu uncfg`.
  2. Cocokkan PON Port dengan `OltZtpProfile`.
  3. Generate identitas: PPPoE User `ztp-{sn}`. Bikin *secret* PPPoE di MikroTik.
  4. Eksekusi registrasi & konfigurasi OMCI via `ZteOltClient`. Jika `enableHotspot = true`, engine akan memerintahkan injeksi script Dual-WAN.
  5. Simpan ke database: `Customer` -> `status: pending_ztp`.
  6. Kirim WhatsApp/Telegram alert via `NotificationService`.

#### [MODIFY] Driver OLT `src/lib/olt/ZteOltClient.ts`
- Modifikasi/tambah method `autoProvisionOnt(ponPort, sn, ztpProfile, pppoeUser, pppoePass)`:
  - **Langkah 1 (TCONT & GEMPORT):** Alokasikan 2 GEM Port terpisah (Gemport 1 untuk VLAN PPPoE, Gemport 2 untuk VLAN Hotspot).
  - **Langkah 2 (WAN 1 - PPPoE):** Konfigurasi interface `wan-ip 1` mode PPPoE. Hubungkan ke `wifi_0/1` (SSID 1) dan `eth_0/1-3`. Atur default SSID 1 menjadi identitas pelanggan/SN.
  - **Langkah 3 (WAN 2 - Hotspot Bridge):** Jika `enableHotspot` aktif, konfigurasi `wan-ip 2` mode bridge dengan `vlan-profile` milik hotspot. Hubungkan ke `wifi_0/2` (SSID 2) dan `eth_0/4`. Atur nama SSID 2 sesuai `hotspotSsid` tanpa password.

#### [NEW] UI Manajemen ZTP `/dashboard/network/olt/[id]/ztp`
- `src/app/dashboard/network/olt/[id]/ztp/page.tsx`:
  - Panel konfigurasi ZTP per OLT.
  - Form dialog "Tambah Aturan ZTP" dengan toggle **"Enable Hotspot SSID Broadcast"**.
  - Opsi *dropdown* untuk memilih PON Port (*All Ports* atau nomor port spesifik), *Mode OMCI WAN*, dan *VLAN Hotspot*.

#### [MODIFY] UI Manajemen Pelanggan `src/app/dashboard/pelanggan/page.tsx`
- Menampilkan status badge `pending_ztp`.
- Form modal "Lengkapi Data & Aktivasi" yang meminta nama pelanggan, KTP, dan mengubah nama SSID 1 beserta kata kuncinya (otomatis trigger OMCI sync).

---

### Verification Plan

#### Automated Tests
1. **Type Checking**: Validasi skema Prisma yang baru dengan `npx tsc --noEmit`.
2. **Build Check**: Pastikan perubahan rute `/api/cron/olt-ztp` dan komponen UI berhasil di-build (`npm run build`).

#### Manual Verification
1. **Validasi Skrip OMCI**: Saat cron ZTP berjalan, verifikasi command pembentukan `wan-ip 2 mode bridge` dengan pengikatan `wifi_0/2` tereksekusi dengan syntax yang benar untuk OLT ZTE.
2. **Uji Praktik Lapangan**:
   - Hubungkan ONU unconfigured ke PON Port yang terkonfigurasi Multi-SSID.
   - Sambungkan HP ke SSID 1 (PPPoE), pastikan mendapatkan akses internet langsung.
   - Sambungkan HP ke SSID 2 (Hotspot), pastikan tidak terproteksi sandi dan perangkat dialihkan otomatis ke Captive Portal MikroTik.

---

## ✅ Fase AG — Modul Penggajian & Insentif Teknisi (HR & Payroll) (SELESAI)

Fase ini berfokus pada pengembangan **Modul Penggajian & Insentif Teknisi (HR & Payroll)**. Modul ini memberikan otomasi penuh terhadap kalkulasi gaji teknisi dan staf berdasarkan data kehadiran GPS (absensi) serta memberikan komisi dinamis atas pencapaian SLA penyelesaian trouble ticket (gangguan) dan pemasangan pelanggan baru. 

Pembaruan ini memastikan transparansi finansial antara manajemen dan teknisi, serta memotivasi teknisi melalui sistem reward (insentif) yang otomatis dan akurat. Semua parameter insentif, SLA, mode absensi harian, dan potongan pajak/manual dikonfigurasi secara fleksibel dan dinamis per-ISP (Tenant).

---

### Proposed Changes

#### [MODIFY] `lightbill-app/prisma/schema.prisma`
- Tambahkan konfigurasi HR pada model `Tenant`:
  - `payrollTicketSlaHours` (Int @default(24)): Durasi SLA dalam jam untuk kelayakan insentif tiket.
  - `payrollAttendanceMode` (String @default("IN_ONLY")): Mode hitung kehadiran ("IN_ONLY" atau "IN_AND_OUT").
  - `payrollTaxDeduction` (String @default("MANUAL")): Opsi potongan pajak ("NONE", "MANUAL", "PERCENTAGE").
- Tambahkan model `PayrollProfile` (relasi 1-to-1 dengan `Staff`):
  - `id`, `staffId`, `baseSalary` (Float), `dailyAllowance` (Float), `ticketIncentive` (Float), `installIncentive` (Float), `createdAt`, `updatedAt`.
- Tambahkan model `Payroll` untuk slip gaji bulanan:
  - `id`, `staffId`, `period` (String, format YYYY-MM), `baseSalary` (Float), `totalAllowance` (Float), `totalIncentive` (Float), `totalDeduction` (Float), `netSalary` (Float), `status` (String, e.g., "DRAFT", "PAID"), `createdAt`, `updatedAt`.
- Tambahkan model `IncentiveLog` untuk mencatat detail komisi:
  - `id`, `staffId`, `type` (String, e.g., "TICKET_RESOLVED", "INSTALLATION_DONE"), `amount` (Float), `referenceId` (String), `createdAt`.

#### [NEW] API Pengaturan HR & Payroll Profiles
- `/api/hr/settings/route.ts`: CRUD pengaturan global HR level Tenant.
- `/api/hr/payroll-profiles/route.ts` & `[staffId]/route.ts`: CRUD konfigurasi rate gaji per staf/teknisi.
- `/api/hr/payrolls/generate/route.ts`: Engine kalkulasi penggajian bulanan:
  - Hitung total kehadiran berdasarkan filter `payrollAttendanceMode` (mengakomodasi absensi keluar jika diaktifkan).
  - Kumpulkan komisi terkumpul dari tabel `IncentiveLog` pada periode terpilih.
  - Terapkan kalkulasi potongan pajak berdasarkan `payrollTaxDeduction`.
  - Buat draft record `Payroll`.

#### [MODIFY] Logika Pemicu Insentif
- `/api/tickets/[id]/action`: Saat status diubah ke `RESOLVED`, hitung durasi penyelesaian (`resolvedAt` - `createdAt`). Jika kurang dari atau sama dengan `tenant.payrollTicketSlaHours`, catat entri ke `IncentiveLog`.
- `/api/inventory/movement/install` atau `/api/customers/register/[id]/approve`: Saat pemasangan selesai, otomatis catat insentif instalasi ke `IncentiveLog`.

#### [NEW] Antarmuka UI HR & Payroll
- `/dashboard/hr/payroll`: Rekapitulasi slip gaji bulanan dan generator payroll.
- `/dashboard/hr/payroll/[id]`: Detail Payslip interaktif yang siap cetak (print-friendly) menampilkan rincian kehadiran, rincian insentif per tiket, potongan, dan gaji bersih.
- `/dashboard/hr/settings`: Panel pengaturan konfigurasi HR global Tenant serta detail rate gaji individual staf.
- `/dashboard/staff/payroll` (Portal Mandiri): Riwayat slip gaji personal dan akumulasi insentif berjalan secara real-time untuk teknisi.

---

### Verification Plan

#### Automated Tests
1. **Schema Check**: Jalankan `npx prisma db push` + `npx prisma generate` untuk memverifikasi struktur relasi baru.
2. **TypeScript & Build Check**: Jalankan `npx tsc --noEmit` dan `npm run build` untuk memvalidasi tidak ada error kompilasi.

#### Manual Verification
1. **Skenario Insentif Tiket**: Selesaikan tiket sebelum dan sesudah batas SLA dinamis yang disetel di tenant settings, pastikan insentif hanya masuk pada kondisi durasi terpenuhi.
2. **Skenario Mode Absensi**: Ubah mode absensi menjadi "IN_AND_OUT", lakukan check-in saja, jalankan generator payroll, pastikan allowance hari tersebut tidak terhitung sebelum check-out dilakukan.
3. **Validasi Cetak Payslip**: Pastikan breakdown slip gaji memuat daftar detail log tiket yang berhasil diselesaikan sebagai sumber akumulasi insentif.

---

## ✅ Fase AH — AI-Driven Analytics & Churn Rate Prediction (SELESAI)

Fase ini berfokus pada pengembangan **AI-Driven Analytics & Churn Rate Prediction**. Modul ini memanfaatkan data historis yang sudah ada (status OLT/ONT, riwayat sesi koneksi, tagihan, dan tiket komplain) untuk menganalisis dan memprediksi pelanggan mana yang memiliki kemungkinan besar untuk berhenti berlangganan (*churn*). Selain itu, sistem menyediakan *forecasting* (proyeksi) keuangan dan pertumbuhan pelanggan untuk 6-12 bulan ke depan.

### Proposed Changes

#### [MODIFY] `lightbill-app/prisma/schema.prisma`
- Tambahkan bidang analytics di model `Tenant`:
  - `churnAlgorithmMode` (String @default("HEURISTIC"))
  - `churnAiApiKey` (String?)
- Buat model `CustomerAnalytics` (1-to-1 dengan `Customer`):
  - `id`, `customerId`, `churnRiskScore` (Float), `riskFactors` (String/JSON), `lastCalculatedAt`.
- Buat model `FinancialForecast`:
  - `id`, `tenantId`, `projectedMonth` (Int), `projectedYear` (Int), `estimatedRevenue` (Float), `estimatedCustomers` (Int), `aiNarrativeReport` (String?), `createdAt`.

#### [NEW] API Routes & Analytics Engine
- `/api/analytics/settings`: CRUD pengaturan analytics.
- `/api/analytics/churn`:
  - Polling data: redaman optik buruk (rxPower), frekuensi & lama disconnect, telat bayar invoice, riwayat komplain.
  - Mode HEURISTIC: Pembobotan skor heuristik (gratis & lokal).
  - Mode AI: Ringkasan JSON dikirim ke OpenAI/Gemini menggunakan API Key Tenant.
  - Simpan/upsert ke `CustomerAnalytics`.
- `/api/analytics/forecasting`:
  - Regresi linear berbasis data pertumbuhan pelanggan/revenue historis (12 bulan ke depan).
  - Generate narasi analitik pertumbuhan otomatis.

#### [NEW] Antarmuka UI Analytics & Forecast
- `/dashboard/analytics` — Dashboard analitik terpadu (Tabs: Churn, Forecast, Settings).
  - **Tab Prediksi Churn Risk**: Filter risiko (Kritis/Tinggi/Rendah), tombol Trigger Analisis, dan list tindakan WhatsApp proaktif.
  - **Tab Proyeksi Keuangan**: Line chart perbandingan riil vs proyeksi, tabel rincian angka bulanan, dan Executive Narrative Report.
  - **Tab Pengaturan AI**: Konfigurasi pilihan mode mesin dan field isian API Key.

---

### Verification Plan

#### Automated Tests
1. **TypeScript & Build Check**: Jalankan `npx tsc --noEmit` dan `npm run build` untuk memvalidasi tidak ada error kompilasi.

#### Manual Verification
1. **Skenario Risiko Churn**: Simulasikan data latensi optik buruk & disconnect tinggi, pastikan skor risiko churn naik dan daftar risk factors mencatat alasan dengan tepat.
2. **Skenario Mode AI**: Masukkan API Key, ganti mode ke AI, verifikasi hasil evaluasi naratif digenerate menggunakan kecerdasan LLM eksternal.

---

## ✅ Fase AI — Sistem Afiliasi / Referral Otomatis

Implementasi fitur referensi/afiliasi untuk Light.Bill, di mana pelanggan yang sudah ada dapat membagikan kode referral mereka. Jika ada pelanggan baru yang mendaftar menggunakan kode tersebut melalui pendaftaran publik atau diinputkan oleh teknisi, sistem akan mencatat rujukan tersebut.

Setelah pelanggan baru **telah melunasi tagihan pertamanya**, maka pelanggan yang mereferensikan akan mendapatkan diskon otomatis yang **diakumulasikan** pada tagihan bulan berikutnya. Sistem juga mendukung opsi agar pelanggan baru tersebut langsung mendapatkan diskon pada tagihan pertamanya.

### Proposed Changes

#### 1. Database Schema Updates (`prisma/schema.prisma`)

Penambahan field untuk konfigurasi Tenant yang lebih fleksibel, serta model `ReferralReward` untuk melacak penerima manfaat (*beneficiary*).

**[MODIFY] `prisma/schema.prisma`**
- **Model `Tenant`:**
  - Tambah pengaturan untuk Referrer (Pereferensi):
    - `referralEnabled Boolean @default(false)`
    - `referralRewardType String @default("flat")` // "flat" atau "percentage"
    - `referralRewardValue Float @default(0)` // Nominal atau persentase
  - Tambah pengaturan untuk Referee (Pendaftar Baru):
    - `referralRefereeRewardEnabled Boolean @default(false)`
    - `referralRefereeRewardType String @default("flat")` // "flat" atau "percentage"
    - `referralRefereeRewardValue Float @default(0)`

- **Model `Customer`:**
  - Tambah `referralCode String? @unique` (Digenerate otomatis, misal: `LNB-SITI982`)
  - Tambah `referredById String?` (Relasi ke `Customer.id` milik pemberi referensi)

- **Model `CustomerRegistration`:**
  - Tambah `referralCode String?` (Opsional untuk registrasi teknisi & registrasi publik)

- **Model `Invoice`:**
  - Tambah `discountAmount Int @default(0)`

- **Model Baru `ReferralReward`:**
  ```prisma
  model ReferralReward {
    id            String   @id @default(cuid())
    tenantId      String
    referrerId    String   // Pelanggan yang memberikan kode
    refereeId     String   // Pelanggan baru yang mendaftar
    beneficiaryId String   // Siapa yang menerima diskon ini (bisa referrer atau referee)
    invoiceId     String?  // Invoice di mana diskon ini ditebus (REDEEMED)
    
    status        String   @default("PENDING") // PENDING | REWARDED | REDEEMED
    amount        Int      // Nominal diskon yang dijanjikan (kalkulasi dari flat/persentase)
    createdAt     DateTime @default(now())
    updatedAt     DateTime @updatedAt
  
    tenant        Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
    referrer      Customer @relation("ReferrerLinks", fields: [referrerId], references: [id])
    referee       Customer @relation("RefereeLinks", fields: [refereeId], references: [id])
    beneficiary   Customer @relation("BeneficiaryRewards", fields: [beneficiaryId], references: [id])
    invoice       Invoice? @relation(fields: [invoiceId], references: [id])
  }
  ```

#### 2. Backend Logic & API

Penyesuaian logika inti registrasi dan pembayaran.

**[MODIFY] `src/app/api/customers/route.ts` & Registrasi**
- **Pendaftaran Baru (Publik & Field Registration):** 
  - Saat pelanggan baru disetujui, sistem membaca `referralCode`.
  - Jika valid, hubungkan `referredById`.
  - **Hitung Diskon:** Berdasarkan harga paket internet yang dipilih pelanggan baru.
    - Buat `ReferralReward` untuk **Referrer** (beneficiary = referrerId), status `PENDING`, `amount` = kalkulasi dari `referralRewardType` dan `Value`.
    - *Jika opsi diskon pendaftar baru aktif*, buat `ReferralReward` kedua untuk **Referee** (beneficiary = refereeId), status `REWARDED` (karena akan langsung dipakai pada tagihan perdana), `amount` = kalkulasi dari `referralRefereeRewardType` dan `Value`.

**[MODIFY] `src/app/api/payment/webhook/route.ts`**
- **Trigger Pencairan Reward:** Ketika invoice berstatus `lunas`:
  - Sistem mencari `ReferralReward` berstatus `PENDING` di mana pembayar adalah `refereeId`.
  - Ubah status menjadi `REWARDED`.
  - Trigger notifikasi WhatsApp ke `referrer` bahwa diskonnya sudah siap digunakan bulan depan karena temannya sudah membayar.

**[MODIFY] `src/app/api/cron/invoices/route.ts`**
- **Akumulasi Diskon Bulanan:** Saat men-generate invoice baru setiap bulan:
  - Cari semua `ReferralReward` milik pelanggan (sebagai `beneficiaryId`) yang berstatus `REWARDED`.
  - **Akumulasikan** (Jumlahkan) semua `amount` dari daftar reward tersebut (mendukung multi-rujukan).
  - Kurangi `totalAmount` invoice pelanggan dengan total diskon tersebut. Catat ke `discountAmount`. Jika diskon > tagihan, tagihan minimal bisa diset ke Rp 0.
  - Update semua reward yang terpakai menjadi `REDEEMED` dengan mencantumkan `invoiceId` yang baru.

#### 3. User Interface (UI) Updates

**[MODIFY] Halaman Pendaftaran Publik & Registrasi Teknisi**
- Penambahan input *text-field* "Kode Referral (Opsional)".

**[MODIFY] Admin Dashboard Settings (`src/app/dashboard/settings/page.tsx`)**
- Tab **Afiliasi / Referral** baru:
  - Toggle Aktifkan Sistem Referral.
  - Dropdown Jenis Reward Pereferensi: (Flat Rupiah / Persentase).
  - Input Nominal Pereferensi.
  - Toggle Aktifkan Reward Pendaftar Baru (Referee).
  - Dropdown Jenis Reward Pendaftar Baru: (Flat Rupiah / Persentase).
  - Input Nominal Pendaftar Baru.

**[MODIFY] Client Portal (`src/app/client/dashboard/page.tsx`)**
- Penambahan widget "Program Afiliasi / Ajak Teman".
  - Link otomatis: `https://lightbill.id/register?ref=KODE_REFERRAL_MEREKA`
  - Tombol **Share via WA**.
  - Tampilan Akumulasi Diskon Tertunda (Teman belum bayar) & Diskon Aktif (Akan dipotongkan bulan depan).

### Verification Plan

#### Automated Tests
- Eksekusi registrasi menggunakan tipe *percentage*, pastikan `amount` di dalam tabel terpotong sesuai persentase harga paket.
- Verifikasi akumulasi diskon berlipat jika pelanggan membawa >1 teman, dan memastikan tagihan minimum tidak menjadi negatif.

#### Manual Verification
- Melakukan perubahan pengaturan Tenant menjadi tipe Persentase.
- Melakukan pendaftaran via link publik dengan membawa parameter `?ref=...`.
- Melunasi tagihan teman tersebut, lalu melihat perubahan reward dari `PENDING` menjadi `REWARDED` pada portal klien si perujuk.
- Memicu cron job, memverifikasi `discountAmount` masuk ke dalam Invoice si perujuk.





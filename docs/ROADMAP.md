# 🗺️ Roadmap Pengembangan Light.Bill

> Platform Billing & Network Management ISP Single-Tenant Self-Hosted
> Terakhir diperbarui: **2026-07-11** | Basis: Revert ke Single-Tenant Self-Hosted

---

## 🏆 Keunggulan Kompetitif LNB vs RadBooX

Light.Bill telah **melampaui** RadBooX di sejumlah area penting. Keunggulan ini harus terus dijaga dan dioptimalkan:

| Aspek | RadBooX v3.3.6 | Light.Bill |
|---|---|---|
| Arsitektur | Cloud SaaS berbayar, legacy | Self-hosted, single-tenant, modern Next.js (SQLite / PostgreSQL) |
| Monitoring Bandwidth | ❌ Tidak ada | ✅ Real-time delta + histori 12 bulan (Recharts) |
| Verifikasi Bukti Bayar | ❌ Manual | ✅ OCR Space + WhatsApp auto-approve |
| Portal Pelanggan | ❌ Tidak ada | ✅ Client dashboard mandiri + top-up mandiri |
| Tiket Support | ❌ Tidak ada | ✅ Support ticket system |
| Absensi Staf | ❌ Tidak ada | ✅ GPS attendance tracking |
| Teknisi / Job Order | ❌ Tidak ada | ✅ TechnicianJob module + tracking |
| Hotspot Checkout Otomatis | ❌ Tidak ada | ✅ Midtrans/Xendit webhook + auto-provisioning |
| ODP/ODC Topology | ❌ Tidak ada | ✅ Network topology map interaktif |
| Pembukuan Kas | ❌ Tidak ada | ✅ Expense tracking + kas masuk/keluar |
| Keamanan Kredensial | ❌ Plaintext | ✅ AES-256-GCM enkripsi di database |

---

## ✅ Fase Selesai

### Fase A — Fondasi & Manajemen Pelanggan (SELESAI)
- PPPoE user management + sync MikroTik real-time
- Hotspot user + batch voucher generator
- Paket internet (PPPoE Profile) management
- Multi-router support (Router-A v7 + Router-B v6)

### Fase B — Billing & Pembayaran (SELESAI)
- Invoice auto-generate (cron bulanan)
- Prorata untuk pelanggan baru di tengah bulan
- PPN 11% inklusif/eksklusif (konfigurasi per-tenant)
- Admin fee flat/persentase per gateway
- Payment gateway: Xendit + Midtrans
- Verifikasi bukti bayar manual + OCR Space
- Kwitansi digital + cetak PDF

### Fase C — Keamanan & Infrastruktur (SELESAI)
- AES-256-GCM enkripsi kredensial MikroTik di DB SQLite
- Rate limiting pada endpoint pembayaran & webhook publik
- Multi-channel failover (Public IP / VPN / Cloudflare Tunnel)
- Koneksi real ke Router hardware via `node-routeros`

### Fase D — Komunikasi & Notifikasi (SELESAI)
- WhatsApp Gateway (Baileys) — send & receive
- Template pesan dinamis (Jatuh Tempo, Lunas, Suspend, dll.)
- Blast WhatsApp ke segmen pelanggan
- Notifikasi otomatis via cron (reminder H-3, H-1, H+1)

### Fase E — Monitoring & Network (SELESAI)
- PPPoE session monitor real-time (`/dashboard/monitor`)
- Bandwidth delta per sesi (Bps upload/download)
- Grafik WAN throughput interface (Recharts Area Chart)
- Cron 5 menit → akumulasi `MonthlyUsage` (GiB) per pelanggan
- FTTH management: ODP, ODC, topology map
- Vercel Cron Jobs konfigurasi lengkap (`vercel.json`)

### Fase F — Staf, Mitra & Portal Klien (SELESAI)
- Role management: Admin, Kasir, Teknisi
- Absensi GPS untuk staf lapangan
- Job order teknisi (TechnicianJob)
- Reseller/Mitra: deposit, komisi, laporan transaksi
- Portal pelanggan mandiri (`/client/dashboard`)
- Hotspot checkout otomatis via webhook payment
- Expense tracking & pembukuan kas
- Support ticket system

### Fase J — PPPoE Session History per Pelanggan (SELESAI)
- Integrasi CustomerSessionHistory dengan event on-up/on-down webhook
- Tab Riwayat Sesi per Pelanggan pada Dashboard Admin
- Panel FUP Limit progress & Riwayat Koneksi pada Portal Klien

### Fase L — Billing Cycle Fleksibel & Prabayar (SELESAI)
- Skema model `Customer` untuk `billingMode`, `billingDayFixed`, dan `activatedAt`
- Sistem Cron otomatis (`/api/cron/invoices`) harian pukul 00:00 WIB (17:00 UTC) untuk generate tagihan dan auto-isolir tertunggak
- Dukungan prabayar vs pascabayar dengan grace period / due date offset
- Integrasi UI form edit pelanggan, tab detail, dan auto-disconnect session saat isolir di MikroTik

---

## ✅ Fase G — Laporan Keuangan Lanjutan (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** RadBooX memiliki `billing/report_monthly` dan `billing/report_daily` yang tidak ada di LNB

### Target Deliverables:
- [x] **Monthly Financial Matrix** — Grid kalender 7 kolom, income/expense/net per hari
- [x] **Daily Report Summary** — Ringkasan otomatis harian: invoice terbayar, pelanggan baru, suspense
- [x] **Yearly Comparison Chart** — Bar chart 12 bulan Income vs Expense (Recharts)
- [x] **Export PDF** — Cetak laporan bulanan format A4 landscape
- [x] **Filter Cash vs Transfer** — Pisahkan metode bayar dalam laporan

### File Utama:
- `src/app/dashboard/finance/laporan/page.tsx` *[NEW]*
- `src/app/dashboard/finance/laporan/components/MonthlyMatrixReport.tsx` *[NEW]*
- `src/app/dashboard/finance/laporan/components/DailyReportSummary.tsx` *[NEW]*
- `src/app/dashboard/finance/laporan/components/YearlyReport.tsx` *[NEW]*
- `src/app/api/finance/report/monthly/route.ts` *[NEW]*
- `src/app/api/finance/report/daily/route.ts` *[NEW]*

---

## ✅ Fase H — Backup & Restore Data (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** LNB tidak memiliki mekanisme backup sama sekali — risiko kehilangan data kritis pelanggan

### Target Deliverables:
- [x] **Backup per Modul** — Export ZIP berisi CSV: Pelanggan, Invoice, Transaksi, Paket, Staf
- [x] **Restore dari CSV/ZIP** — Import balik dengan mode: tambah baru / timpa / reset
- [x] **Auto-generate Invoice saat Restore** — Opsional saat restore data pelanggan
- [x] **BackupLog** — Riwayat backup tersimpan di DB
- [x] **Scheduled Backup** — Konfigurasi ekspor terjadwal manual

### File Utama:
- `src/app/dashboard/settings/backup/page.tsx` *[NEW]*
- `src/app/dashboard/settings/backup/restore/page.tsx` *[NEW]*
- `src/app/api/backup/export/route.ts` *[NEW]*
- `src/app/api/backup/restore/route.ts` *[NEW]*
- `prisma/schema.prisma` *[MODIFY]* — tambah model `BackupLog`

### Dependensi Baru:
```bash
npm install csv-stringify archiver
```

---

## ✅ Fase I — Activity Log & Syslog Viewer (SELESAI)

**Estimasi:** 2 hari kerja (Diselesaikan)
**Dasar:** Schema `ActivityLog` sudah ada tapi tidak ada UI; RadBooX punya `utility/syslog` real-time

### Target Deliverables:
- [x] **Activity Log Table** — Filter jenis aksi, user, tanggal; search real-time; export CSV
- [x] **Router Syslog Live** — Terminal-style log dari MikroTik dengan polling 10 detik
- [x] **Severity Badge** — INFO / WARNING / ERROR / SUCCESS dengan warna berbeda
- [x] **Audit Trail Export** — Download log sebagai teks/CSV untuk keperluan audit

### File Utama:
- `src/app/dashboard/logs/page.tsx` *[NEW]*
- `src/app/dashboard/logs/router/page.tsx` *[NEW]*
- `src/app/api/logs/route.ts` *[NEW]*
- `src/app/api/routers/[id]/syslog/route.ts` *[NEW]*

---

## ✅ Fase J — PPPoE Session History per Pelanggan (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Membutuhkan penambahan skema database `CustomerSessionHistory` dan webhook dari router; RadBooX punya `ppp-dhcp/session`

### Target Deliverables:
- [x] **Skema Database & Webhook** — Migrasi `CustomerSessionHistory` dan API endpoint webhook `on-up` / `on-down`.
- [x] **Tab Riwayat Sesi** di modal/halaman detail pelanggan (Admin)
- [x] **Tabel sesi**: waktu connect, waktu disconnect, durasi, upload, download, IP, MAC
- [x] **Badge ONLINE** untuk sesi yang masih aktif (berkedip)
- [x] **Session di Portal Klien** — 10 sesi terakhir + progress bar FUP

### File Utama:
- `prisma/schema.prisma` *[MODIFY]*
- `src/app/api/routers/[id]/webhook/session/route.ts` *[NEW]*
- `src/app/dashboard/pelanggan/[id]/page.tsx` *[MODIFY]*
- `src/app/api/customers/[id]/sessions/route.ts` *[NEW]*
- `src/app/client/dashboard/page.tsx` *[MODIFY]*

---

## ✅ Fase K — Setup Guide & MikroTik Script Generator (SELESAI)

**Estimasi:** 2 hari kerja  
**Dasar:** Admin ISP perlu panduan konfigurasi MikroTik; RadBooX punya script siap-pakai di `ppp-dhcp/setting`. Termasuk endpoint sinkronisasi DHCP isolir yang di-poll MikroTik setiap 5 menit.

### Target Deliverables:
- [x] **Smart URL Detection** — Utilitas `getServerBaseUrl()` dengan 4-layer priority chain: DB Config → `NEXTAUTH_URL` → `NEXT_PUBLIC_APP_URL` → HTTP Host Header
- [x] **Schema Update** — Field `lnbServerUrl String?` di model `Tenant`
- [x] **Setup Guide UI** — Halaman `/dashboard/settings/setup-guide` dengan tab per router dan form parameter kustomisasi (URL LNB, nama address-list, port proxy)
- [x] **Script Generator API** — `GET /api/settings/setup-guide/[routerId]` — generate 4 blok script RouterOS dinamis (syntax-aware v6/v7)
- [x] **DHCP Sync Endpoint** — `GET /api/routers/[id]/sync-isolir` — return file `.rsc` berisi daftar IP isolir, dipanggil MikroTik Scheduler setiap 5 menit
- [x] **Support RouterOS v6 & v7** — Syntax firewall berbeda dideteksi otomatis dari versi router
- [x] **Copy & Download** — Tombol copy clipboard (konfirmasi centang hijau) + download `.rsc`

### File Utama:
- `src/lib/server-url.ts` *[NEW]*
- `prisma/schema.prisma` *[MODIFY]*
- `src/app/dashboard/settings/setup-guide/page.tsx` *[NEW]*
- `src/app/api/settings/setup-guide/[routerId]/route.ts` *[NEW]*
- `src/app/api/routers/[id]/sync-isolir/route.ts` *[NEW]*

---

## ✅ Fase L — Billing Cycle Fleksibel & Prabayar (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** LNB hanya support tgl-1; RadBooX support Fixed Date & Cycle berbasis tanggal aktivasi, serta pembayaran prabayar.

### Target Deliverables:
- [x] **Schema Update** — field `billingMode`, `billingDayFixed`, `activatedAt` di model `Customer`
- [x] **Cron Update** — logic generate invoice berdasarkan mode billing per pelanggan (`src/app/api/cron/invoices/route.ts`)
- [x] **UI Form & Detail** — pilihan Fixed Date / Billing Cycle di halaman pelanggan

---

## ✅ Fase M — Field Identitas Pelanggan (KTP/SIM) (SELESAI)

**Estimasi:** 1 hari kerja
**Dasar:** Kepatuhan KOMINFO & audit; RadBooX memiliki ID Number di profil pelanggan

### Target Deliverables:
- [x] **Schema**: field `idNumber` (NIK) dan `idType` (KTP/SIM/Passport) (opsional) di model `Customer`
- [x] **UI**: field di form tambah/edit + tampilan di panel info profil + perlindungan bulk update
- [x] **API Update**: validasi & simpan field baru di POST dan PUT handler

---

## ✅ Fase N — Hotspot MAC Lock (SELESAI)

**Estimasi:** 1 hari kerja
**Dasar:** Keamanan akun hotspot; mencegah account sharing voucher

### Target Deliverables:
- [x] **Schema**: Tambah `macLock: Boolean` di model `Package`
- [x] **Provisioning**: Cek paket, suntikkan komentar `macLock: true` di user hotspot MikroTik saat digenerate
- [x] **Webhook Payment**: Auto-provisioning voucher hotspot dengan `macLock` saat transaksi sukses
- [x] **Setup Guide Script**: Script `on-login` RouterOS untuk mengunci MAC address perangkat pertama yang login
- [x] **UI Toggle**: checkbox "Wajibkan MAC Lock" di form tambah/edit Paket

---

## ✅ Fase O — Changelog & Version History (DIGANTIKAN FASE S)

**Estimasi:** 1 hari kerja
**Dasar:** Transparansi update ke tenant; RadBooX punya `utility/changelog`

### Target Deliverables:
- [x] Dikerjakan di Fase S: `lightbill-app/CHANGELOG.md` (Keep a Changelog) dan halaman changelog di dashboard.

---

## ✅ Fase P — Integrasi OLT GPON Multi-Vendor (SELESAI - SPRINT 1)

**Estimasi:** ~12 hari kerja (Sprint 1 Selesai)  
**Dasar:** Zero-touch provisioning FTTH end-to-end — fitur enterprise yang melampaui RadBooX

> **Fokus:** OLT GPON saja (EPON ditunda, plug-and-play). Akses server LNB ke IP Management OLT via L2/L3 lokal/VPN.

### Target Deliverables Sprint 1 (ZTE + UI + API) - SELESAI:
- [x] **Schema DB**: Model `OltDevice` (kredensial OLT, terenkripsi) + `OntDevice` (ONT↔Pelanggan)
- [x] **Interface `OltClient`**: Polymorphic adapter
- [x] **`ZteOltClient.ts`**: Driver ZTE C300/C320 — `show gpon onu uncfg`, `conf t → onu register → wr`
- [x] **API Routes**: `/api/olt` CRUD, `/api/olt/[id]/discovery`, `/api/olt/[id]/ont` CRUD+status
- [x] **Dashboard OLT Manager**: Tabel OLT, modal tambah, scan ONT baru, refresh status, optical power monitoring
- [x] **Auto-Provisioning**: Form tambah pelanggan + scan & bind ONT satu alur
- [x] **Card ONT di Profil Pelanggan**: Status live (Online/Offline/LOS), RX Power, tombol Reboot/Unbind

### Target Deliverables Sprint 2 (Huawei + VSOL):
- [x] **`HuaweiOltClient.ts`** (Prioritas 2): Driver Huawei MA5608T/MA5683T
- [x] **`VsolOltClient.ts`** (Prioritas 3): Driver VSOL V1600G/V2802
- [x] Tes driver ZTE/Huawei/VSOL terhadap CLI simulasi (`test/olt-drivers.test.ts`); contoh keluaran perlu dicocokkan dengan tangkapan dari perangkat nyata.

---

## ✅ Fase Q — Konektivitas OLT Multi-Mode (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** OLT di berbagai lokasi ISP harus bisa diakses dari LNB dalam semua skenario jaringan.

### Tiga Mode yang Didukung:
- **Mode 1 — Local Direct**: Koneksi TCP/SSH/Telnet langsung dari server LNB ke IP Management OLT
- **Mode 2 — VPN Tunnel**: OLT di cabang remote diakses via VPN
- **Mode 3 — OLT Bridge Agent**: Agen Node.js ringan dipasang lokal dekat OLT, LNB berkomunikasi via HTTPS/REST

### Target Deliverables Fase Q:
- [x] **Schema DB**: Tambah `connectMode`, `vpnType`, `vpnNotes`, `agentUrl`, `agentToken` ke model `OltDevice`
- [x] **`BridgeSession.ts`**: HTTP proxy session ke Bridge Agent — kompatibel penuh dengan semua driver
- [x] **`OltClientFactory.ts`** update: routing otomatis ke session yang tepat berdasarkan `connectMode`
- [x] **API `/api/olt`** POST+PUT: terima & enkripsi AES-256-GCM field mode baru
- [x] **UI Modal OLT**: Form kondisional — tab `Direct | VPN | Bridge` dengan field per mode
- [x] **Badge Mode**: Tabel OLT tampilkan 🟢 Direct / 🔵 VPN / 🟠 Bridge
- [x] **Panduan Instalasi Bridge Agent**: Wizard inline — npm, Docker, Cloudflare Tunnel
- [x] **Package `light.bill-olt-bridge`**: App Node.js terpisah — REST proxy ke OLT, Bearer auth, rate limiting

---

## ✅ Fase R — OLT Health Monitoring & Auto-Alert (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Proaktif deteksi ONT down/LOS untuk menjaga kualitas jaringan.

### Target Deliverables:
- [x] **Auto-Polling**: Cron job interval 10 menit untuk status optical power & sinkronisasi database
- [x] **Logika Alert**: WhatsApp alert otomatis saat ONT mengalami status Warning/Critical/LOS
- [x] **Visualisasi**: Grafik histori optik (RX Power) menggunakan Recharts di detail pelanggan

---

## ✅ Fase S — Changelog & Version History (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Transparansi pembaruan sistem bagi tenant ISP.

### Target Deliverables:
- [x] **CHANGELOG.md**: Berkas perubahan format Keep a Changelog di root
- [x] **API Endpoint**: Parser dinamis `/api/changelog`
- [x] **UI Dashboard**: Halaman visualisasi changelog NOC-style di dashboard admin

---

## ✅ Fase T — Registrasi Pelanggan oleh Teknisi (Field Registration) (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Teknisi lapangan mendaftarkan pelanggan secara instan; admin menyetujui secara terpusat untuk aktivasi otomatis.

### Target Deliverables:
- [x] **DB Schema**: Model `CustomerRegistration` + status persetujuan
- [x] **Kredensial Otomatis**: Generator PPPoE user/password deterministik (`nama_panggilan` + `digit 5-12 NIK`)
- [x] **API Approval**: Pemasangan otomatis ke MikroTik + auto-generate invoice pertama + notifikasi WA dengan tautan portal
- [x] **UI Form**: Formulir pendaftaran mobile-friendly (GPS capture) & antrean persetujuan admin/kasir

---

## ✅ Fase X — Live Chat Portal Pelanggan & WhatsApp Bot Interaktif (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Meningkatkan responsivitas dukungan dengan menyatukan Live Chat web portal dan WhatsApp ke dalam satu panel admin terpadu, serta memperluas fitur self-service bot pelanggan.

### Target Deliverables:
- [x] **DB Schema**: Model `ChatConversation` & `ChatMessage` untuk percakapan terpadu
- [x] **WhatsApp Bot Upgrade**: Menu interaktif `[1]`-`[7]`, perintah `!restart` PPPoE, `!bayar` (QRIS/VA link + panduan), dan `!chat` (eskalasi langsung)
- [x] **Anti-Spam & Anti-Ban**: Delay acak, simulasi mengetik (*presence composing*), dan pembatasan frekuensi pesan
- [x] **Live Chat Center**: Antarmuka 2-panel/tab di dashboard staf dengan **notifikasi suara** ("ding")
- [x] **Client Widget**: Floating chat messenger di Client Portal + Quick Action buttons

---

## ✅ Fase Y — Notifikasi Multi-Channel (Telegram & Email Fallback) (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Mengurangi titik kegagalan tunggal (Single Point of Failure) pada sistem notifikasi WhatsApp Gateway dengan menyediakan failover gratis, instan, dan stabil ke Telegram Bot dan Email.

### Target Deliverables:
- [x] **DB Schema**: Penambahan field `email` dan `telegramChatId` pada model `Customer`, field integrasi pada `Tenant`, serta model `TelegramLinkToken` untuk pairing aman.
- [x] **Telegram Pairing Workflow**: Telegram webhook dan API untuk token-based pairing aman antara Portal Klien dan akun Telegram.
- [x] **Centralized Notification Engine**: Kelas `NotificationService` terpusat untuk routing dinamis dengan prioritas WhatsApp -> Telegram -> Email.
- [x] **Email Fallback Engine**: Pengiriman email transaksional stabil melalui SMTP atau Resend API.
- [x] **Integrasi Sistem End-to-End**: Migrasi semua fitur pengirim notifikasi (payment webhooks, customer creation, field technician registration, manual payment approvals, client upload notifications, OLT alerts) ke sistem terpadu.

---

## ✅ Fase Z — Ekspansi Payment Gateway Lokal (Tripay/Duitku) & Simulator (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Memberikan kemudahan bagi tenant ISP daerah untuk menggunakan Payment Gateway alternatif berbiaya rendah (Tripay / Duitku) guna memproses pembayaran Virtual Account (BCA, Mandiri, BRI, BNI) dan QRIS secara otomatis, serta menyediakan simulator testing internal.

### Target Deliverables:
- [x] **DB Schema**: Field kredensial Tripay & Duitku pada model `Tenant`, opsi flag `chargeFeeToCustomer`, serta model `PaymentTransaction` untuk log detail VA & status bayar.
- [x] **Internal Simulator Engine**: Engine `simulator-engine.ts` dan API `/api/payment/simulator/pay` untuk mock transaksi & callback lokal.
- [x] **Tripay & Duitku API Clients**: Integrasi ke endpoint inquiry, closed payment VA, dan verifikasi signature callback (HMAC & MD5).
- [x] **Client Portal Checkout Widget**: UI pemilihan bank nasional & QRIS yang interaktif dengan penanganan kalkulasi biaya admin dinamis serta auto-polling status bayar.
- [x] **Webhooks & Provisioning**: API webhook handler Tripay & Duitku untuk trigger otomatisasi pelunasan invoice dan reaktivasi MikroTik.

---

## ✅ Fase AA — Sistem Manajemen Inventaris & Aset (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Mengelola perangkat fisik secara terpusat untuk melacak stok, pergerakan, dan penarikan aset dari gudang, teknisi, hingga pelanggan.

### Target Deliverables:
- [x] **DB Schema**: Model `DeviceAsset`, `ConsumableStock`, dan `InventoryLog` untuk melacak aset SN dan barang kuantitas.
- [x] **API Endpoints**: API CRUD untuk perangkat, barang kuantitas, mutasi stok, serta rute pergerakan (`borrow`, `install`, `return`).
- [x] **UI Dashboard**: `/dashboard/inventory` NOC-style dengan tab Perangkat, Stok Kuantitas, dan Log Histori Pergerakan.
- [x] **Integrasi Profil**: Tab "🔌 Aset & Perangkat" di detail pelanggan untuk menampilkan alat terpasang serta kemudahan retur/tarik perangkat.

---

## ✅ Fase AB — Sistem Ticketing & SLA Terstruktur (Helpdesk) (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Melacak penyelesaian masalah teknis jangka panjang melalui Trouble Ticket, mengukur SLA, pendelegasian ke teknisi, claim mandiri, dan notifikasi WhatsApp otomatis.

### Target Deliverables:
- [x] **DB Schema**: Field `category` (opsi: `GANGGUAN`, `TAGIHAN`, `MUTASI`, `GANTI_PASSWORD`, `LAINNYA`) and `resolvedAt` pada model `Ticket`, standarisasi enum status (`OPEN`, `IN_PROGRESS`, `PENDING`, `RESOLVED`, `CLOSED`).
- [x] **API Endpoints & WA Integration**: Rute API penugasan/klaim tiket dengan blast WA otomatis ke pelanggan dan notifikasi darurat SLA Breached (>24 jam) ke WA Admin.
- [x] **UI Helpdesk Center**: `/dashboard/tickets` NOC-style dengan filter, visualisasi status, indikator merah berkedip untuk SLA Breached, dan aksi claim/assign.
- [x] **Portal Client & WA Bot**: Form ber-kategori di portal pelanggan, banner live penanganan gangguan oleh teknisi, serta sinkronisasi bot WA keluhan.


---

## ✅ Fase AC — Integrasi Radius Server Terpusat (Centralized RADIUS) (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Memindahkan autentikasi pelanggan PPPoE dan Hotspot ke server RADIUS eksternal terpusat untuk efisiensi CPU/RAM MikroTik dan sinkronisasi status keuangan real-time.

### Target Deliverables:
- [x] **Schema DB**: Penambahan atribut RADIUS (`authMode`, `radiusSecret`, `nasIpAddress`, `coaPort`) ke model `Router` dan model baru `RadiusSession`.
- [x] **API Auth & Acct**: Endpoint REST `/api/radius/auth` & `/api/radius/acct` dengan dukungan **Soft-Isolir** (injeksi `Mikrotik-Address-List = ISOLIR_POOL` untuk pelanggan terisolir).
- [x] **Setup Auto-Script**: Skrip setup otomatis `radius-setup.sh` di VPS Linux untuk instalasi FreeRADIUS dan forwarding REST JSON via `rlm_rest`.
- [x] **UI Dashboard**: Toggle pilihan `authMode` ("local" vs "radius") dan konfigurasi parameter RADIUS per-router.

---

## ✅ Fase AD — Penyempurnaan & Roadmap RADIUS Terpusat (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Mengoptimalkan modul RADIUS agar setara dengan standar ISP Enterprise dengan efisiensi cloud menggunakan RouterOS API (Pseudo-CoA).

### Target Deliverables:
- [x] **Pseudo-CoA & Kick Instan**: Pemutusan sesi otomatis di MikroTik secara real-time menggunakan RouterOS API TCP saat tagihan di-approve/isolir dilepas.
- [x] **Live Sessions Dashboard**: UI pemantauan pengguna online aktif dari tabel `RadiusSession` lengkap dengan tombol aksi "Kick/Disconnect" di `/dashboard/monitor/radius-sessions`.
- [x] **Fair Usage Policy (FUP) / Kuota**: Otomatisasi downgrade kecepatan Simple Queue via RouterOS API saat total volume bulanan melewati FUP.
- [x] **Hotspot Voucher Attributes**: Dukungan parameter `Session-Timeout` dan `Mikrotik-Total-Limit` pada `Access-Accept` untuk kontrol voucher otomatis.

---

## ✅ Fase AE — Advanced NOC Alerts, IPAM & Visualisasi Topologi Jaringan Dinamis (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Membangun visibilitas monitoring infrastruktur jaringan tingkat lanjut untuk NOC (Network Operations Center).

### Target Deliverables:
- [x] **Network Alerting Engine**: Ping checker otomatis via Vercel Cron yang mengirim alarm gangguan instan ke Telegram/WhatsApp saat router/OLT offline, lengkap dengan dashboard grafik latensi SLA.
- [x] **IPAM (IP Address Management)**: Manajemen alokasi IP DHCP/PPPoE Pool MikroTik dengan visualisasi gauge kapasitas.
- [x] **Dynamic SVG Network Topology**: Grafik diagram pohon jaringan dinamis berbasis SVG/D3 yang merelasikan ODC, ODP, Router, dan status live pelanggan.
- [x] **ODP Sinyal Heatmap**: Visualisasi peta Leaflet.js dengan heatmap redaman optik dBm ONU pelanggan untuk deteksi dini kabel FO bermasalah.

---

## ✅ Fase AF — Advanced OLT GPON Automation (Zero-Touch Provisioning) (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Mengotomatiskan alur penyediaan layanan FTTH agar teknisi tidak perlu registrasi manual per ONU; RadBooX tidak memiliki modul ZTP.

### Target Deliverables:
- [x] **OltZtpProfile DB Schema** — Relasi data ZTP per PON Port dengan konfigurasi PPPoE, Paket Default, VLAN, dan pilihan Multi-SSID.
- [x] **ZTP Cron Engine** — Polling berkala mencari ONU unconfigured, mem-provisioning PPPoE di MikroTik, registrasi OLT, dan notifikasi WA.
- [x] **Dual-WAN OMCI Script** — Konfigurasi ONU memancarkan SSID 1 (PPPoE, internet rumah) dan SSID 2 (Hotspot Bridge, voucher publik) sekaligus.
- [x] **UI ZTP Manager & Client Activation** — Tab manajemen profil ZTP per-OLT dan fitur "Lengkapi Data & Aktivasi" pada pelanggan baru status `pending_ztp`.

---

## ✅ Fase AG — Modul Penggajian & Insentif Teknisi (HR & Payroll) (SELESAI)

**Estimasi:** —  
**Dasar:** Memberikan transparansi finansial, otomasi kalkulasi gaji teknisi berdasarkan absensi GPS verifikasi, dan sistem komisi dinamis berbasis penyelesaian trouble ticket (SLA tercapai) serta registrasi baru di lapangan.

### Target Deliverables:
- [x] **Opsi Pengaturan HR Global Tenant** — Pengaturan level Tenant untuk target jam SLA insentif tiket, mode absensi harian (IN_ONLY/IN_AND_OUT), dan jenis potongan pajak (NONE/MANUAL/PERCENTAGE).
- [x] **Prisma Schema Gaji & Insentif** — Model `PayrollProfile` (gaji pokok, uang harian, insentif), `Payroll` (rekap bulanan), dan `IncentiveLog` (komisi/bonus per tugas).
- [x] **Kalkulasi Payroll & Logic Absensi** — Endpoint API `/api/hr/payrolls/generate` yang otomatis mengalkulasi total hari kerja valid dan mengumpulkan insentif.
- [x] **Pemicu Insentif Otomatis** — Hook pemicuan pada penyelesaian trouble ticket (jika durasi <= SLA hours) dan pemasangan baru untuk mencatat insentif secara real-time.
- [x] **HR & Payroll Dashboard** — Antarmuka manajemen gaji, cetak slip gaji (Payslip PDF/Print), konfigurasi gaji staf, dan portal slip gaji mandiri untuk teknisi.

---

## ✅ Fase AH — AI-Driven Analytics & Churn Rate Prediction (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Menggunakan visualisasi analitik lanjutan untuk memprediksi pelanggan yang berpotensi churn berdasarkan histori degradasi latency ONU, keterlambatan bayar, komplain, serta frekuensi/durasi diskonek (khusus HTB converter). Menyediakan forecasting keuangan dan pertumbuhan pelanggan untuk 6-12 bulan ke depan.

### Target Deliverables:
- [x] **Skema DB Analytics & Forecast** — Model `CustomerAnalytics` (skor risiko churn, risk factors JSON, lastCalculatedAt) dan model `FinancialForecast` (estimatedRevenue, estimatedCustomers, aiNarrativeReport per periode).
- [x] **Algoritma Churn Heuristic & AI** — API `/api/analytics/churn` yang mengevaluasi parameter latency optik, log disconnect (HTB/PPPoE), tagihan telat, serta komplain tiket. Mendukung mode Heuristic gratis & AI OpenAI/Gemini menggunakan API Key per-Tenant.
- [x] **Forecasting Keuangan & Laporan Naratif** — API `/api/analytics/forecasting` yang melakukan regresi pertumbuhan pelanggan/revenue historis ke 12 bulan depan, serta generate narasi performa.
- [x] **Dashboard UI Analytics & Proyeksi** — Antarmuka `/dashboard/analytics` yang menyajikan grafik proyeksi Recharts (Riil vs Proyeksi), tabel risiko churn (Kritis/Tinggi/Rendah), tombol re-analisis instan, link kontak WhatsApp proaktif, serta tab pengaturan API Key.

---

## ✅ Fase AK — Production Hardening & Open-Source Readiness (SELESAI)

**Estimasi:** — (Selesai)  
**Dasar:** Mengamankan platform untuk deployment produksi publik, membatasi visual demo, dan menyiapkan repositori open-source dengan lisensi & dokumentasi standar.

### Target Deliverables:
- [x] **Session Hardening** — Cookie `lnb_token` dikonfigurasi `httpOnly: true`.
- [x] **Demo Mode Isolation** — Menyembunyikan kredensial login & tombol demo berdasarkan `NEXT_PUBLIC_DEMO_MODE`.
- [x] **Fail-Fast Startup Check** — Memastikan system secrets (`NEXTAUTH_SECRET`, `JWT_SECRET`, `ENCRYPTION_KEY`) terdefinisi di environment produksi.
- [x] **Cron Authorization** — Mengamankan rute API otomatis cron menggunakan library tersentralisasi `verifyCronRequest` berbasis `CRON_SECRET`.
- [x] **Logging Sanitization** — Membatasi output detail transaksi/pesan di webhook Telegram & Pembayaran pada `NODE_ENV === 'production'`.
- [x] **Open-Source Prep** — Lisensi MIT, `.env.example`, panduan kontribusi (`CONTRIBUTING.md`), dan perombakan panduan deploy (`README.md`).

---

## ✅ Fase AL — Audit Keamanan & Rilis 5.0 (SELESAI)

**Dasar:** Audit menyeluruh kode menemukan celah otorisasi, verifikasi pembayaran, integrasi jaringan, dan integritas data. Perbaikan dikerjakan dalam enam tahap dan dirilis sebagai versi 5.0.0. Rincian ada di `lightbill-app/CHANGELOG.md`.

### Target Deliverables:
- [x] **Perbaikan darurat (4.0.1)** — endpoint terbuka ditutup, sesi portal pelanggan ditandatangani, simulator pembayaran nonaktif di produksi.
- [x] **Fondasi otorisasi** — izin per peran untuk 125 route API (`route-policy.ts`), sesi yang dapat dicabut, rate limit berbasis IP tepercaya, restore backup yang aman, test otomatis + CI.
- [x] **Integritas pembayaran** — satu layanan pelunasan idempoten, webhook terverifikasi untuk Midtrans/Xendit/Tripay/Duitku, saldo reseller atomik, penyimpanan bukti transfer yang aman.
- [x] **Tepi jaringan** — skrip RouterOS anti-injeksi, autentikasi RADIUS & webhook router/Telegram, validasi perintah OLT, agen bridge diperketat.
- [x] **Integritas data** — zona waktu billing, satu tagihan per periode, lock cron, migrasi Prisma, backup bermanifest.
- [x] **Pengerasan** — validasi env saat start, enkripsi kredensial & password PPPoE di database, sesi staf hanya di cookie HttpOnly + CSRF, header keamanan, dependensi diperbarui, audit trail.
- [x] **Audit UI** — 46 halaman diuji di desktop & HP untuk setiap peran; perbaikan tata letak mobile, halaman voucher hotspot, dan alur pembayaran.
- [x] **Dokumentasi** — `DEPLOYMENT.md`, `ARCHITECTURE.md`, `THREAT_MODEL.md`, `.env.example` (sebelumnya tercantum di Fase AK tetapi tidak pernah ter-commit), `scripts/create-tenant.ts`.

### Rencana berikutnya
- [x] CSP dengan nonce per request, ditegakkan untuk semua halaman.
- [x] Leaflet dibundel lokal (tanpa unpkg.com).
- [x] OTP WhatsApp untuk login portal pelanggan (opsional per ISP).
- [x] Migrasi Prisma untuk PostgreSQL, diuji CI pada PostgreSQL 16.
- [x] TOTP (aplikasi authenticator) untuk staf, dapat diwajibkan untuk owner/admin.
- [x] Uji end-to-end (Playwright) di CI untuk semua halaman, peran, dan lebar layar.
- [ ] Gaya inline dipindah ke kelas CSS agar `style-src` tanpa `'unsafe-inline'` (kini aman dicicil karena regresi tampilan tertangkap uji E2E).
- [x] Lint wajib di CI untuk kode server (`src/lib`, `src/app/api`), test, dan E2E.
- [x] Utang lint di halaman UI (436 temuan) lunas; lint seluruh proyek diwajibkan di CI.
- [x] Alat migrasi data SQLite → PostgreSQL (`scripts/migrate-sqlite-to-postgres.ts`), diuji CI pada PostgreSQL 16.

---


## ✅ Fase AM — Agen AI WhatsApp, Gangguan Jaringan & Pesan Proaktif (SELESAI)

**Dasar:** pelanggan enggan memasang aplikasi, tetapi hampir semuanya memakai WhatsApp. Fitur ini membuat pelanggan merasa berbicara dengan admin atau teknisi: menanyakan tagihan, modem, tiket, dan gangguan di areanya, lalu membayar lewat tautan.

### Target Deliverables:
- [x] **Tahap 1 — tagihan dan bayar:** asisten dengan OpenAI atau Gemini (API key milik ISP), identitas dari nomor pengirim, nominal dari kode checkout, batas pesan per jam dan per hari, serah ke live chat, mati secara bawaan.
- [x] **Tahap 2 — modem dan tiket:** `cek_modem` (klasifikasi ONT yang sama dengan dasbor OLT, sesi PPPoE, dibatasi 3 kali per 10 menit), `buat_tiket` tanpa duplikat, `status_tiket`.
- [x] **Tahap 3 — gangguan area:** halaman Gangguan Jaringan, usulan dari pemantauan (staf yang memutuskan), alat `cek_gangguan_area`.
- [x] **Pesan proaktif gangguan:** pratinjau dan konfirmasi, templat tetap, sekali per jenis, hanya pelanggan aktif di area terdampak, lewat antrean anti-banned.
- [ ] **Tahap 4 — uji coba lapangan di satu ISP:** dijalankan oleh pengguna dan dilaporkan kembali memakai format di daftar periksa uji coba. Hasilnya menentukan perubahan berikutnya.

### Belum dikerjakan (menunggu temuan uji coba)
- [ ] Mekanisme berhenti menerima pesan gangguan.
- [ ] Mutu jawaban dengan model sungguhan: penilaian dari percakapan nyata, bukan tes skrip.
- [ ] Restart sesi PPPoE oleh agen (ditunda dengan sengaja; tindakan yang mengubah router belum diberikan kepada model).

---

## 📊 Status Infrastruktur Hardware

| Komponen | Detail | Status |
|---|---|---|
| **Router-A** | RB4011iGS+ • RouterOS 7.20.8 • Port 12061 | ✅ Online |
| **Router-B** | RouterOS 6.48.6 • Port 11242 | ✅ Online |
| **Database** | SQLite (better-sqlite3) • Prisma 7 | ✅ Aktif |
| **WhatsApp** | Baileys (multi-session) | ✅ Terkonfigurasi |
| **Bandwidth Cron** | Vercel Cron • setiap 5 menit | ✅ Aktif |
| **Payment Gateway** | Xendit + Midtrans | ✅ Aktif |
| **OCR** | OCR.Space API | ✅ Aktif |
| **OLT GPON** | ZTE C300/C320 • Huawei MA5608T • VSOL | ✅ Terintegrasi (ZTE/Simulation — Mode 1) |
| **OLT Bridge Agent** | Mode 2 (VPN) & Mode 3 (Bridge Agent) | ✅ Terintegrasi (Fase Q) |

---

## 🚀 Urutan Eksekusi Rekomendasi

```mermaid
graph TD
    G["✅ Fase G: Laporan Matrix & Harian"]
    H["✅ Fase H: Backup & Restore Data"]
    I["✅ Fase I: Activity Log & Syslog Viewer"]
    J["✅ Fase J: Session History per Pelanggan"]
    K["✅ Fase K: Setup Guide & Script Generator"]
    L["✅ Fase L: Billing Cycle Fleksibel"]
    M["✅ Fase M: Field KTP/SIM Pelanggan"]
    N["✅ Fase N: Hotspot MAC Lock"]
    O["🟢 Fase O: Changelog Page (Pindah ke S)"]
    P1["✅ Fase P Sprint 1: ZTE Driver + UI + API"]
    P2["✅ Fase P Sprint 2: Huawei + VSOL Driver"]
    Q["✅ Fase Q: Konektivitas Multi-Mode"]
    R["✅ Fase R: OLT Health Monitoring & Alert"]
    S["✅ Fase S: Changelog & Version History"]
    T["✅ Fase T: Field Registration"]
    X["✅ Fase X: Live Chat & Bot Interaktif"]
    Y["✅ Fase Y: Notifikasi Multi-Channel"]
    Z["✅ Fase Z: Payment Gateway Lokal & Simulator"]
    AA["✅ Fase AA: Sistem Manajemen Inventaris & Aset"]
    AB["✅ Fase AB: Sistem Ticketing & SLA Terstruktur"]
    AC["✅ Fase AC: Integrasi Radius Server Terpusat"]
    AD["✅ Fase AD: Penyempurnaan & Roadmap RADIUS Terpusat"]
    AE["✅ Fase AE: Advanced NOC Alerts, IPAM & Topologi Dinamis"]
    AF["✅ Fase AF: Advanced OLT GPON Automation (ZTP)"]
    AG["✅ Fase AG: Modul Penggajian & Insentif Teknisi (HR & Payroll)"]
    AH["✅ Fase AH: AI-Driven Analytics & Churn Rate Prediction"]
    AI["✅ Fase AI: Sistem Afiliasi / Referral Otomatis"]
    AJ["✅ Fase AJ: Revert to Single-Tenant Self-Hosted Setup"]
    AK["✅ Fase AK: Production Hardening & Open-Source Readiness"]

    G --> J
    H --> J
    I --> J
    J --> K
    J --> L
    J --> M
    K --> N
    L --> N
    M --> O
    N --> O
    O --> P1
    P1 --> P2
    P2 --> Q
    Q --> R
    R --> S
    S --> T
    T --> X
    X --> Y
    Y --> Z
    Z --> AA
    AA --> AB
    AB --> AC
    AC --> AD
    AD --> AE
    AE --> AF
    AF --> AG
    AG --> AH
    AH --> AI
    AI --> AJ
    AJ --> AK
```

## 📋 Tracker Progress Fase Aktif

| Fase | Fitur | Est. | Status |
|---|---|---|---|
| G | Laporan Keuangan Matrix & Harian | — | ✅ Selesai |
| H | Backup & Restore Data | — | ✅ Selesai |
| I | Activity Log & Syslog Viewer | — | ✅ Selesai |
| J | Session History per Pelanggan | — | ✅ Selesai |
| K | Setup Guide & Script Generator | — | ✅ Selesai |
| L | Billing Cycle Fleksibel | — | ✅ Selesai |
| M | Field KTP/SIM Pelanggan | — | ✅ Selesai |
| N | Hotspot MAC Lock | — | ✅ Selesai |
| O | Changelog Page | 1 hr | 🟢 Pindah ke S |
| P | Integrasi OLT GPON (Sprint 1: ZTE & Pelanggan) | — | ✅ Selesai |
| P | Integrasi OLT GPON (Sprint 2: Huawei+VSOL) | — | ✅ Selesai |
| Q | Konektivitas OLT Multi-Mode (Direct/VPN/Bridge) | — | ✅ Selesai |
| R | OLT Health Monitoring & Auto-Alert | — | ✅ Selesai |
| T | Registrasi Pelanggan oleh Teknisi (Field Registration) | — | ✅ Selesai |
| X | Live Chat & WhatsApp Bot Interaktif | — | ✅ Selesai |
| Y | Notifikasi Multi-Channel (Telegram & Email Fallback) | — | ✅ Selesai |
| Z | Ekspansi Payment Gateway Lokal & Simulator | — | ✅ Selesai |
| AA | Sistem Manajemen Inventaris & Aset | — | ✅ Selesai |
| AB | Sistem Ticketing & SLA Terstruktur (Helpdesk) | — | ✅ Selesai |
| AC | Integrasi Radius Server Terpusat (Centralized RADIUS) | — | ✅ Selesai |
| AD | Penyempurnaan & Roadmap RADIUS Terpusat | — | ✅ Selesai |
| AE | Advanced NOC Alerts, IPAM & Visualisasi Topologi | — | ✅ Selesai |
| AF | Advanced OLT GPON Automation (Zero-Touch Provisioning) | — | ✅ Selesai |
| AG | Modul Penggajian & Insentif Teknisi (HR & Payroll) | — | ✅ Selesai |
| AH | AI-Driven Analytics & Churn Rate Prediction | — | ✅ Selesai |
| AI | Sistem Afiliasi / Referral Otomatis | — | ✅ Selesai |
| AJ | Revert to Single-Tenant Self-Hosted Setup | — | ✅ Selesai |
| AK | Production Hardening & Open-Source Readiness | — | ✅ Selesai |
| AL | Audit Keamanan & Rilis 5.0 | — | ✅ Selesai |
| AM | Agen AI WhatsApp, Gangguan Jaringan & Pesan Proaktif | — | ✅ Selesai (uji coba lapangan oleh pengguna berjalan) |
| **Total** | | — | |

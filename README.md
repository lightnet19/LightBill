<div align="center">

# 🌐 Light.Bill

**Bahasa Indonesia** · [English](README.en.md)

### Platform Billing, CRM & Network Automation ISP

*Gratis. Open-source. Self-hosted. Siap produksi.*

<br/>

[![Next.js](https://img.shields.io/badge/Next.js-16.x-black?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-7.x-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Versi](https://img.shields.io/badge/versi-5.27.0-22C55E?style=for-the-badge)](lightbill-app/CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge)](LICENSE)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/lightnet19/LightBill&root-directory=lightbill-app)

</div>

---

## 📖 Tentang Light.Bill

**Light.Bill** adalah platform manajemen ISP *all-in-one* yang dirancang untuk kebutuhan nyata operator jaringan internet di Indonesia — mulai dari RT/RW Net dan komunitas, hingga ISP komersial skala menengah.

Dibangun di atas **Next.js App Router**, **Prisma ORM**, dan **TypeScript**, Light.Bill menggabungkan billing, manajemen jaringan MikroTik/OLT GPON, notifikasi pelanggan, dan laporan keuangan dalam satu platform terpadu yang cepat, aman, dan mudah dioperasikan.

> **Gratis selamanya.** Tidak ada biaya berlangganan. Tidak ada vendor lock-in. Kode sumber terbuka sepenuhnya.

---

## ✨ Fitur Unggulan

<table>
<tr>
<td width="50%" valign="top">

### 💳 Billing & Invoice Engine
- Invoice **auto-generate** tiap bulan via cron job
- Kalkulasi **Prorata** otomatis untuk pelanggan baru di tengah bulan
- **PPN** inklusif/eksklusif & **Admin Fee** flat/persentase per-gateway
- Portal bayar mandiri pelanggan (`/bayar/[slug]`)
- **Kwitansi digital** & cetak PDF
- **Referral/Afiliasi** dengan state machine `PENDING → REWARDED → REDEEMED`

### ⚡ Integrasi MikroTik & RADIUS
- Sync otomatis **PPPoE Secret & Hotspot User** ke MikroTik
- **Isolir otomatis** pelanggan tertunggak (pindah profil + putus sesi)
- **Real-time Traffic Graph** (upload/download Bps, Area Chart 12 jam)
- Dukungan multi-router (RouterOS v6 & v7)
- **RADIUS Server terpusat** untuk autentikasi PPPoE/Hotspot
- Remote syslog viewer langsung dari dashboard

### 🔌 OLT GPON Management
- **Zero Touch Provisioning (ZTP)**: deteksi ONU unconfigured & auto-provision
- Support **ZTE C320/C300, Huawei MA5608, VSOL**
- **Health Polling**: cek Tx/Rx, voltage, temperature, LOS alert
- ONT Status History & analitik sinyal per pelanggan
- **Gangguan Jaringan**: catat gangguan pada router, ODC, atau ODP; pemantauan hanya mengusulkan, staf yang memutuskan

</td>
<td width="50%" valign="top">

### 📲 Notifikasi Multi-Channel
- **WhatsApp Gateway** (Baileys Engine) — kirim & terima pesan
- **Telegram Bot** — notifikasi gratis, tautan akun mandiri
- Reminder otomatis H-3, H-1 jatuh tempo, notif isolir & lunas
- Blast pesan ke segmen pelanggan tertentu
- **Agen AI WhatsApp** (opsional, mati secara bawaan): pelanggan bertanya tagihan, modem, tiket, dan gangguan area dengan bahasa sehari-hari; penyedia OpenAI atau Gemini dengan API key milik ISP
- **Pesan proaktif gangguan**: staf mengabari pelanggan di area terdampak setelah memeriksa pratinjau, sekali per jenis dan lewat antrean anti-banned
- Template pesan dinamis yang dapat dikustomisasi

### 🤖 Pembayaran & OCR Otomatis
- Integrasi **Midtrans**, **Xendit**, **Tripay**, **Duitku**, **SumoPod** (QRIS)
- Webhook terverifikasi (signature + konfirmasi ke gateway) dan pelunasan idempoten
- **Portal voucher hotspot** publik: bayar online, voucher langsung terbit
- **OCR bukti transfer**: lokal (Tesseract.js, data bahasa Indonesia disertakan sehingga tanpa akses internet) secara default, atau OCR.space bila ISP mengisi API key
- Konfirmasi pembayaran instan via WhatsApp

### 📊 Laporan & Monitoring
- **Dashboard Keuangan**: income vs expense, grafik tahunan
- **Monthly Financial Matrix** dengan kalender 7 kolom
- Export PDF & CSV untuk keperluan audit
- **Sistem Ticketing & Helpdesk** (SLA, prioritas, riwayat)
- **Activity Log & Audit Trail** dengan filter & export

### 👥 Manajemen Tim & Operasional
- **Hak akses berbasis izin** untuk 6 peran: Owner, Admin, NOC, Kasir, Teknisi, Reseller
- Sistem **Penggajian & Insentif Teknisi** (HR & Payroll)
- **Absensi GPS** untuk staf lapangan
- **Job Order** & tracking tugas teknisi
- **Inventory & Aset Jaringan** (ODC, ODP, kabel, perangkat)

</td>
</tr>
</table>

---

## 🛠️ Tech Stack

| Lapisan | Teknologi | Keterangan |
| :--- | :--- | :--- |
| **Framework** | Next.js 16 (App Router) | Full-stack React, SSR, API Routes |
| **Bahasa** | TypeScript 5 | Type-safe end-to-end |
| **Database ORM** | Prisma 7 | Schema migration, query builder |
| **Database Engine** | SQLite / PostgreSQL | Masing-masing dengan migrasi Prisma; dipilih otomatis dari `DATABASE_URL` |
| **Autentikasi** | JWT (jose) + bcrypt | Role-based session, HttpOnly Cookie |
| **Enkripsi** | AES-256-GCM | Kredensial gateway, bot, router, OLT, dan password PPPoE |
| **WhatsApp** | Baileys (Multi-Device) | Gateway resmi tanpa API berbayar |
| **Telegram** | Telegram Bot API | Notifikasi real-time gratis |
| **Payment** | Midtrans / Xendit / Tripay / Duitku / SumoPod | Multi-gateway dengan webhook |
| **Grafik** | Recharts | Monitoring bandwidth & keuangan |
| **Styling** | Tailwind CSS v4 (utility) + `globals.css` (token HSL & komponen) + CSS Modules (halaman beli voucher) | Tema gelap/terang, responsif hingga 390px |
| **Testing** | Vitest + GitHub Actions | 2.300+ test: otorisasi, pembayaran, keamanan |
| **Deployment** | Vercel / VPS + PM2 | Fleksibel sesuai infrastruktur |

---

## 🚀 Cara Mulai (Quick Start)

### Prasyarat
- **Node.js 22 LTS** (minimal 20.19; Prisma 7 menolak versi lebih lama)
- **npm**
- Untuk produksi: VPS/mini-PC dengan domain dan HTTPS (lihat [Panduan Deploy](docs/DEPLOYMENT.md))

### Instalasi Lokal

```bash
# 1. Kloning repositori
git clone https://github.com/lightnet19/LightBill.git
cd LightBill/lightbill-app

# 2. Instal dependensi
npm install

# 3. Salin template konfigurasi
cp .env.example .env
# Edit .env sesuai kebutuhan Anda (lihat Konfigurasi di bawah)

# 4. Inisialisasi database & isi data seed
npx prisma migrate deploy
npx prisma db seed   # data demo; di NODE_ENV=production password akun dibuat acak

# 5. Jalankan server pengembangan
npm run dev
```

Buka **[http://localhost:3000](http://localhost:3000)** di browser Anda.

> **💡 Tip:** Secara default, `.env.example` menggunakan **SQLite lokal** dan **mode simulasi MikroTik** (`MIKROTIK_SIMULATION="true"`). Anda dapat langsung login dan mengeksplorasi semua fitur **tanpa memerlukan hardware router atau database eksternal**.

### Akun Demo Bawaan (Seed Data)

| Role | Username | Password |
| :--- | :--- | :--- |
| Admin | `admin` | `admin123` |
| Kasir | `kasir` | `kasir123` |
| Teknisi | `teknisi` | `teknisi123` |

> ⚠️ Akun dan data seed hanya untuk mencoba di lokal. Untuk produksi, buat ISP dan akun owner dengan `scripts/create-tenant.ts` (lihat [DEPLOYMENT.md](docs/DEPLOYMENT.md)). Bila `NODE_ENV=production`, seed membuat password acak.

---

## ⚙️ Konfigurasi Environment Variables

Salin `lightbill-app/.env.example` ke `.env`. Berkas itu memuat **semua** variabel yang dibaca aplikasi beserta penjelasannya. Yang wajib di produksi:

| Variabel | Keterangan |
| :--- | :--- |
| `DATABASE_URL` | `file:/path/ke/db.sqlite` (SQLite) atau URL PostgreSQL |
| `NEXTAUTH_SECRET` | ≥ 32 karakter acak; menandatangani sesi |
| `ENCRYPTION_KEY` | ≥ 32 karakter acak; mengenkripsi kredensial. **Simpan baik-baik**, ganti hanya lewat prosedur rotasi |
| `CRON_SECRET` | ≥ 24 karakter acak; dikirim sebagai `Authorization: Bearer` |
| `NEXTAUTH_URL`, `NEXT_PUBLIC_APP_URL` | URL publik aplikasi |
| `TRUSTED_PROXY_HOPS` / `TRUSTED_IP_HEADER` | Agar IP klien terbaca benar di belakang Nginx/Cloudflare |

Buat nilai acak dengan:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Di produksi server **berhenti saat start** bila salah satu secret wajib kosong, terlalu pendek, atau masih nilai contoh. Variabel opsional (RADIUS, OCR, AI agent, CSP, simulator pembayaran) dijelaskan di `.env.example` dan [DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 🌩️ Deployment Produksi

📘 **Panduan langkah demi langkah: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** — instalasi VPS (Node 22, PM2, Nginx, HTTPS, cron), konfigurasi awal di dashboard, upgrade dari 4.x ke 5.0, Vercel, backup, rotasi kunci, dan pemecahan masalah.

### Pilih target deployment

| Fitur | VPS / mini-PC (disarankan) | Vercel (serverless) |
| :--- | :---: | :---: |
| Database | SQLite (bawaan, dengan migrasi) atau PostgreSQL | PostgreSQL |
| Akses langsung ke MikroTik/OLT di jaringan lokal | ✅ | ❌ (perlu IP publik/VPN/agen bridge) |
| WhatsApp Baileys (mode lokal) | ✅ | ❌ (pakai mode cloud) |
| Unggah bukti transfer | ✅ disk lokal | ❌ filesystem tidak persisten |
| Rate limit | `RATE_LIMIT_STORE=memory` | `RATE_LIMIT_STORE=db` |
| Cron | crontab (5 job) | Vercel Cron (paket gratis: hanya jadwal harian) |

### Ringkasan instalasi produksi

```bash
cd lightbill-app && npm ci
cp .env.example .env            # isi secret, DATABASE_URL, URL publik; lihat DEPLOYMENT.md 3.3
npx prisma migrate deploy
npx tsx --env-file=.env scripts/create-tenant.ts --name "Nama ISP" --slug nama-isp --owner-username owner
npm run build && npm start      # di produksi: jalankan lewat PM2 di belakang Nginx + HTTPS
```

> ⚠️ Jangan menjalankan `prisma db seed` di produksi — seed mengisi data demo. Server menolak start bila secret wajib kosong, terlalu pendek, atau masih nilai contoh.

### Upgrade dari 4.x

Versi 5.0 mengubah skema database, penyimpanan kredensial, dan beberapa integrasi (cron, RADIUS, Xendit, Telegram, router). Ikuti **[DEPLOYMENT.md bagian 6](docs/DEPLOYMENT.md#6-upgrade-dari-lightbill-4x-ke-50)** dan baca bagian *Breaking Changes* di [CHANGELOG](lightbill-app/CHANGELOG.md).

---

## 💬 Agen AI WhatsApp untuk Pelanggan

Pelanggan cukup menulis ke nomor WhatsApp ISP dan dijawab seperti oleh admin atau teknisi, tanpa memasang aplikasi. Fitur ini **mati secara bawaan**; selama belum diaktifkan, bot menu angka yang lama tetap menjawab.

- **Yang bisa dilakukan pelanggan:** cek tagihan dan tautan bayar, cek kondisi modem, membuat dan memantau tiket, dan menanyakan gangguan di areanya.
- **Aman secara rancangan:** server menentukan identitas pelanggan dari nomor pengirim; tidak ada alat yang menerima ID dari model; nominal tagihan dihitung kode yang sama dengan checkout, bukan model; password PPPoE dan rahasia tidak dikirim ke model. Agen mengaku sebagai asisten otomatis bila ditanya dan menyerahkan percakapan ke live chat staf bila diminta, pelanggan marah, atau agen tidak yakin.
- **Biaya terkendali:** batas 20 pesan AI per pelanggan per jam dan 1.000 per ISP per hari (dapat diubah), serta API key milik ISP sendiri.
- **Mengaktifkan:** menu WhatsApp, kartu "Agen AI WhatsApp"; langkahnya di [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) bagian 5.5. Isi percakapan dikirim ke penyedia AI yang dipilih, jadi sebutkan itu di kebijakan privasi ISP.
- **Bukan** fitur `X-AI-Key` di bawah ini: itu API untuk agen AI yang mengelola platform, sedangkan ini asisten untuk pelanggan.

---

## 🤖 AI Agent API & MCP Integration

Light.Bill punya API lengkap (131 route) dan **MCP Server resmi** — sehingga AI agents (Hermes/ARKA, Claude, n8n, custom script) bisa mengelola seluruh platform: pelanggan, karyawan, router MikroTik, OLT, tagihan, payment gateway, inventaris, dan lainnya.

### AI Agent API Key (`X-AI-Key`)

Set `AI_API_KEY` di `.env`, lalu panggil endpoint dengan header `X-AI-Key` — tanpa flow login JWT. Secara default kunci ini **read-only**; berikan izin tambahan lewat `AI_API_PERMISSIONS` (lihat dokumentasi di bawah):

```bash
curl -H "X-AI-Key: your-ai-api-key" https://your-lightbill-domain.com/api/customers
curl -H "X-AI-Key: your-ai-api-key" https://your-lightbill-domain.com/api/dashboard
curl -H "X-AI-Key: your-ai-api-key" https://your-lightbill-domain.com/api/whatsapp
```

📄 Dokumentasi lengkap: **[API-AI-AGENT.md](lightbill-app/API-AI-AGENT.md)**

### MCP Server (134 tools)

| Sumber | Link |
|---|---|
| **PyPI** | [lightbill-mcp-server](https://pypi.org/project/lightbill-mcp-server/) |
| **GitHub** | [lightnet19/lightbill-mcp-server](https://github.com/lightnet19/lightbill-mcp-server) |
| **MCP Registry** | `io.github.lightnet19/lightbill-mcp-server` |

```bash
pip install lightbill-mcp-server
```

Contoh kemampuan via MCP:

| Task | Tool |
|---|---|
| List / add / edit / delete customers | `lb_list_customers`, `lb_customer_create`, `lb_customer_update`, `lb_customer_delete` |
| Manage staff | `lb_staff_create`, `lb_staff_update`, `lb_staff_delete` |
| MikroTik router CRUD + monitor | `lb_router_create`, `lb_router_traffic`, `lb_router_resource` |
| OLT / ONT management | `lb_olt_create`, `lb_olt_ont_reboot`, `lb_olt_ztp_create` |
| Confirm cash payment (auto-reactivate) | `lb_invoice_mark_paid` |
| Approve / reject transfer proof | `lb_payment_verification_approve`, `lb_payment_verification_reject` |
| Set payment gateway (Tripay/Duitku/Midtrans) | `lb_payment_gateway_set` |
| WhatsApp status / send | `lb_whatsapp_status`, `lb_whatsapp_send` |
| Inventory borrow / install | `lb_inventory_borrow`, `lb_inventory_install` |

> ⚠️ Aksi destruktif (delete) & berdampak layanan (reboot ONT, kick radius) sebaiknya dikonfirmasi manusia.

---

## 🔒 Keamanan

Light.Bill dirancang dengan prinsip **Security by Default**:

| Mekanisme | Implementasi |
| :--- | :--- |
| **Session Cookie** | Token staf hanya di cookie `HttpOnly`, tidak pernah di localStorage; POST/PUT/DELETE berbasis cookie wajib lolos cek CSRF (Fetch Metadata/Origin) |
| **JWT** | HS256 via `jose`, expiry 12 jam, diperpanjang maksimal 7 hari sejak login; dapat dicabut (`tokenVersion`) |
| **Enkripsi Data** | Kredensial gateway, bot, SMTP, router, OLT, dan password PPPoE dienkripsi AES-256-GCM. Rotasi kunci: `ENCRYPTION_KEY_PREVIOUS` + `scripts/reencrypt.ts --apply` |
| **Header Keamanan** | CSP ber-nonce per request ditegakkan (tanpa `'unsafe-inline'` untuk skrip), HSTS, nosniff |
| **2FA Staf** | TOTP (Google/Microsoft Authenticator, Authy) dengan kode cadangan; dapat diwajibkan untuk owner & admin |
| **Portal Pelanggan** | OTP 6 digit lewat WhatsApp/Telegram/email (opsional per ISP) |
| **Audit Trail** | Login, perubahan staf/pengaturan, backup, verifikasi pembayaran tercatat sebagai `security.*` |
| **Password** | Di-hash dengan `bcrypt` (cost factor 10) |
| **Otorisasi** | Izin per peran untuk setiap route API (`src/lib/route-policy.ts`), dicek otomatis oleh test |
| **Pembayaran** | Webhook diverifikasi signature + konfirmasi ke gateway; nominal dicek; pelunasan idempoten |
| **Cron Endpoints** | `Authorization: Bearer <CRON_SECRET>` (constant-time), dengan lock agar tidak berjalan ganda |
| **Rate Limiting** | Login (per IP tepercaya dan per akun), checkout, lookup publik, & webhook |
| **Log Sanitization** | Error internal tidak dikirim ke klien; dicatat dengan kode referensi |
| **Startup Validation** | Di produksi app berhenti (exit 1) bila `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, atau `DATABASE_URL` kosong/lemah |

Arsitektur dan matriks hak akses: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Model ancaman: [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md). Laporkan celah keamanan secara privat ke pemelihara, bukan lewat Issues publik.

---

## 📁 Struktur Direktori

```
LightBill/
├── lightbill-app/              # Aplikasi Next.js utama
│   ├── prisma/                 # Schema, migrasi, seed data demo
│   ├── scripts/                # create-tenant, reencrypt, migrasi data upgrade
│   ├── src/
│   │   ├── app/                # App Router: halaman & API routes
│   │   │   ├── api/            # 131 endpoint API
│   │   │   ├── dashboard/      # Dashboard staf
│   │   │   ├── reseller/       # Portal reseller
│   │   │   ├── client/         # Portal mandiri pelanggan
│   │   │   ├── bayar/ invoice/ # Pembayaran publik
│   │   │   └── hotspot/        # Beli voucher hotspot
│   │   ├── lib/                # auth, permissions, route-policy, crypto, billing, payment, mikrotik, olt
│   │   └── proxy.ts            # Penjaga halaman dashboard/reseller
│   ├── test/                   # Vitest: otorisasi, keamanan, billing
│   ├── .env.example            # Template konfigurasi
│   ├── CHANGELOG.md            # Riwayat perubahan
│   └── vercel.json             # Konfigurasi cron Vercel
├── docs/
│   ├── DEPLOYMENT.md           # Panduan deploy & upgrade
│   ├── ARCHITECTURE.md         # Arsitektur & matriks hak akses
│   ├── THREAT_MODEL.md         # Model ancaman
│   └── ROADMAP.md              # Roadmap fitur & status
├── scripts/radius-setup.sh     # Instalasi FreeRADIUS
├── CONTRIBUTING.md             # Panduan berkontribusi
├── LICENSE                     # MIT License
└── README.md
```

---

## 🗺️ Roadmap

Semua fase pengembangan utama telah **selesai**. Berikut status modul yang sudah tersedia:

| Modul | Status |
| :--- | :---: |
| Billing & Invoice Engine (Prorata, PPN, Referral) | ✅ |
| MikroTik Integration (PPPoE, Hotspot, Isolir Otomatis) | ✅ |
| OLT GPON (ZTE, Huawei, VSOL) + ZTP + Health Monitor | ✅ |
| RADIUS Server Terpusat | ✅ |
| WhatsApp & Telegram Notification Gateway | ✅ |
| Agen AI WhatsApp untuk pelanggan, Gangguan Jaringan, Pesan Proaktif | ✅ (uji coba lapangan berjalan) |
| Multi-Payment Gateway (Midtrans, Xendit, Tripay, Duitku, SumoPod) | ✅ |
| OCR Auto-Confirmation Bukti Transfer | ✅ |
| Portal Mandiri Pelanggan | ✅ |
| Laporan Keuangan & Ekspor PDF | ✅ |
| Sistem Ticketing & Helpdesk | ✅ |
| Inventory & Aset Jaringan | ✅ |
| HR & Payroll Teknisi | ✅ |
| Backup & Restore Data | ✅ |
| Activity Log & Audit Trail | ✅ |
| Network Topology Map | ✅ |
| Production Hardening & Open-Source Ready | ✅ |
| Audit & Pengerasan Keamanan (rilis 5.0) | ✅ |

Lihat **[ROADMAP.md](docs/ROADMAP.md)** untuk detail lengkap dan rencana pengembangan berikutnya.

---

## 🤝 Kontribusi

Kami sangat menyambut kontribusi dari siapapun! Untuk memulai:

1. **Fork** repositori ini.
2. Buat branch baru: `git checkout -b feat/fitur-baru`
3. Lakukan perubahan, pastikan test dan build lulus: `npm test` dan `npm run build`.
   Setiap route API baru wajib memakai guard (`requireStaff`, dll.) dan didaftarkan di `src/lib/route-policy.ts` — test otomatis akan gagal bila tidak.
4. **Pull Request** ke branch `main`

Baca panduan lengkap di **[CONTRIBUTING.md](CONTRIBUTING.md)**.

---

## 📄 Lisensi

Light.Bill dilisensikan di bawah **[MIT License](LICENSE)**.

Bebas digunakan, dimodifikasi, dan didistribusikan — termasuk untuk keperluan komersial — selama menyertakan atribusi lisensi asli.

---

<div align="center">

Dibuat dengan ❤️ untuk komunitas ISP Indonesia

**[⬆ Kembali ke Atas](#-lightbill)**

</div>

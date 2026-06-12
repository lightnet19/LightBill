# 🌐 Light.Bill

**Light.Bill** adalah platform Billing & Network Management ISP multi-tenant modern yang dirancang untuk penyedia layanan internet mandiri (RT/RW Net) maupun ISP komersil skala menengah. Dibangun menggunakan Next.js App Router, Prisma, SQLite, Tailwind CSS, dan Vanilla CSS custom yang disesuaikan secara visual dan responsif.

---

## ⚡ Fitur Utama

- **Billing & Invoice Engine**:
  - Penghitungan otomatis tagihan bulanan pelanggan dengan skema **Prorata** untuk pendaftaran baru di tengah bulan.
  - Perhitungan pajak **PPN** (Inklusif & Eksklusif) yang dapat dikonfigurasi per-tenant.
  - Dukungan gateway **Admin Fees** (Flat & Persentase).
- **Integrasi Payment Gateway**: Mendukung otomasi konfirmasi pembayaran menggunakan **Midtrans** dan **Xendit**.
- **Otomasi Pembayaran Manual & OCR**: Ekstraksi nominal, tanggal, dan pengirim dari bukti transfer menggunakan API OCR Space secara terintegrasi.
- **Client & Customer Portal**: Area mandiri pelanggan untuk memantau status bandwidth, detail tagihan, sinyal redaman (attenuation meter), serta melakukan checkout pembayaran digital.
- **WhatsApp Gateway Integrations**: Sistem notifikasi blast WhatsApp interaktif untuk pengingat tagihan, informasi isolir, dan notifikasi lunas.
- **Manajemen Router MikroTik**: Sinkronisasi dinamis database dengan status aktif router (klien PPPoE & Hotspot Voucher).

---

## 📂 Struktur Repositori

```
├── docs/                      # Dokumentasi teknis & perencanaan fitur
│   ├── ROADMAP.md             # Peta jalan pengembangan jangka panjang (Selesai & Mendatang)
│   ├── implementation_plan.md # Perencanaan implementasi teknis
│   ├── devplan.md             # Dokumen rencana arsitektur sistem
│   └── prd.md                 # Product Requirement Document (PRD)
├── lightbill-app/          # Kode sumber aplikasi utama (Next.js)
│   ├── src/
│   │   ├── app/               # Next.js App Router (Dashboard, Client Portal, APIs)
│   │   ├── lib/               # Utility functions (billing engine, database client, dll)
│   │   └── components/        # Komponen UI modular
│   ├── prisma/                # Skema basis data Prisma & Seeding data
│   └── package.json
└── README.md                  # Halaman petunjuk ini
```

---

## ⚙️ Petunjuk Memulai (Local Setup)

### Prasyarat
- Node.js versi 18 ke atas
- NPM atau PNPM

### Langkah Instalasi
1. Kloning repositori ini dan masuk ke direktori aplikasi:
   ```bash
   cd lightbill-app
   ```

2. Instal dependensi:
   ```bash
   npm install
   ```

3. Konfigurasi Environment Variables:
   Buat file `.env` di dalam folder `lightbill-app` dan sesuaikan nilainya:
   ```env
   DATABASE_URL="file:./dev.db"
   JWT_SECRET="rahasia-super-aman"
   OCR_SPACE_API_KEY="your-ocr-api-key"
   ```

4. Sinkronisasi Database (Prisma):
   ```bash
   npx prisma db push
   npx prisma db seed
   ```

5. Jalankan server pengembangan lokal:
   ```bash
   npm run dev
   ```
   Aplikasi akan berjalan di `http://localhost:3000`.

---

## 🏗️ Verifikasi Produksi (Build)
Untuk memvalidasi kesiapan deployment produksi, jalankan perintah build berikut:
```bash
npm run build
```
Pastikan seluruh file terkompilasi dengan sukses (`Exit code: 0`).

---

## 🗺️ Roadmap & Pengembangan Lanjutan
Detail tentang progres fitur dan peta jalan pengembangan (termasuk fitur *Real-time Traffic Graphs* dan *Cloud VPN Tunneling*) dapat dilihat di dokumen **[ROADMAP.md](docs/ROADMAP.md)**.

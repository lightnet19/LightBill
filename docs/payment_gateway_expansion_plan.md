# Rencana Implementasi: Ekspansi Payment Gateway VA — Tripay & Duitku

> **Terakhir diperbarui:** 2026-06-06  
> **Status:** ✅ Selesai (Completed)

---

## 🎯 Tujuan

Mengintegrasikan **Tripay** dan **Duitku** sebagai Payment Aggregator sehingga pelanggan ISP dapat membayar tagihan via **Virtual Account (VA) bank nasional** dan **QRIS** secara otomatis — tanpa sentuhan admin.

---

## 💡 Arsitektur & Kebutuhan Khusus (Berdasarkan Feedback User)

1. **Biaya Layanan (Fee Sharing):** 
   - Ditambahkan opsi konfigurasi di level Tenant: `chargeFeeToCustomer` (Boolean).
   - Jika `false` (default): Biaya admin dipotong dari nominal bersih yang diterima ISP.
   - Jika `true`: Biaya admin ditambahkan di atas nilai tagihan dasar pelanggan saat proses checkout.
2. **Kebebasan Memilih Bank:**
   - Pelanggan diberikan halaman/widget interaktif untuk memilih metode pembayaran VA (BCA, Mandiri, BNI, BRI, Permata) atau QRIS saat melihat invoice.
3. **Strategi Tanpa Akun Sandbox Pihak Ketiga (Development Simulator):**
   - Karena akun sandbox belum tersedia, kita akan mengimplementasikan **Gateway Simulator Internal** (`simulator-engine.ts`). 
   - Simulator ini memungkinkan developer menguji proses checkout, pembuatan nomor VA tiruan, simulasi callback/webhook sukses, dan trigger otomatis reaktivasi MikroTik di lingkungan lokal secara instan tanpa ketergantungan API eksternal.

---

## 🔄 Alur Kerja End-to-End dengan Pilihan Bank

```
[Pelanggan buka tagihan di Portal]
        │
        ▼
[Pelanggan memilih bank VA (misal: BCA, Mandiri, BRI) atau QRIS]
        │
        ▼
[Klik "Bayar Sekarang"]
        │
        ▼
[Backend: checkout API]
        ├── Baca gateway aktif tenant (tripay / duitku)
        ├── Hitung nominal total (tambahkan fee gateway jika tenant mengaktifkan chargeFeeToCustomer)
        ├── Kirim request ke API aggregator / Simulator untuk membuat VA/QRIS
        └── Simpan: VA Number/QR String, expired_at, payment_url → Invoice DB
        │
        ▼
[Portal: tampilkan nomor VA bank terpilih atau QR Code QRIS]
[Simulator / Pelanggan melakukan pembayaran]
        │
        ▼
[Webhook Callback diterima oleh Light.Bill]
        ├── Verifikasi signature keamanan
        ├── Update Invoice → status: "lunas"
        ├── Update Customer → status: "active"
        └── MikroTik API: Ubah status PPPoE kembali aktif (isolir dilepas)
```

---

## 📦 Perubahan Teknis

### 1. Schema Database (`prisma/schema.prisma`)

#### [MODIFY] Model `Tenant` — Tambah kredensial gateway & setting biaya

```prisma
// === TRIPAY ===
tripayApiKey     String?  // API Key
tripayPrivateKey String?  // Private Key untuk HMAC signature
tripayMerchantCode String? // Merchant Code

// === DUITKU ===
duitkuMerchantCode String?  // Merchant Code
duitkuApiKey       String?  // API Key

// === SETTING BIAYA GATEWAY ===
chargeFeeToCustomer Boolean @default(false) // Mengisi Opsi A / Opsi B dari pengguna

// Field existing diubah dari:
// paymentGateway String @default("none") // none, midtrans, xendit
// Menjadi:
paymentGateway String @default("none") // none, midtrans, xendit, tripay, duitku, simulator
```

#### [NEW] Model `PaymentTransaction` — Menyimpan detail transaksi VA

```prisma
model PaymentTransaction {
  id             String    @id @default(cuid())
  tenantId       String
  invoiceId      String
  gateway        String    // tripay | duitku | simulator
  externalRef    String    @unique // Reference ID
  paymentChannel String?   // BRIVA | BNI_VA | BCA_VA | MANDIRI_VA | QRIS
  vaNumber       String?   // Nomor Virtual Account
  qrString       String?   // QR Code string untuk QRIS
  amount         Int       // Nominal tagihan (nominal dasar)
  fee            Int       @default(0) // Biaya gateway
  totalPaid      Int       // Total yang dibayar (amount + fee jika chargeFeeToCustomer = true)
  status         String    @default("pending") // pending | paid | expired | failed
  expiredAt      DateTime? 
  paidAt         DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  tenant  Tenant  @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  invoice Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)

  @@index([externalRef])
  @@index([invoiceId])
}
```

---

### 2. Engine Gateway & Simulator

#### [NEW] `src/lib/payment/simulator-engine.ts`
Simulator lokal untuk melakukan mock transaksi pembayaran. Menghasilkan VA fiktif (misal: `88888` + nomor HP pelanggan) dan menyediakan helper untuk mengirim HTTP webhook POST callback secara lokal guna menstimulasi pembayaran sukses.

#### [NEW] `src/lib/payment/tripay-engine.ts`
Implementasi Tripay API:
- Membuat transaksi VA sesuai dengan pilihan bank yang dikirim dari UI Client.
- Menghitung penambahan biaya (fee) jika `tenant.chargeFeeToCustomer` bernilai `true`.
- Verifikasi signature callback HMAC SHA256.

#### [NEW] `src/lib/payment/duitku-engine.ts`
Implementasi Duitku API:
- Transaksi VA dinamis dan verifikasi MD5 Callback Signature.

---

### 3. API & Webhook Routes

#### [MODIFY] `src/app/api/payment/checkout/route.ts`
- Menerima `invoiceId` dan `paymentChannel` (misal: `BCA_VA`, `QRIS`) dari body request.
- Membaca konfigurasi tenant: jika `chargeFeeToCustomer` aktif, tambahkan estimasi fee gateway ke dalam parameter transaksi sebelum mengirimkannya ke API Tripay/Duitku/Simulator.

#### [NEW] `/api/payment/simulator/pay`
Endpoint khusus untuk memudahkan pengujian manual:
- Menerima `externalRef` transaksi pending.
- Mengirimkan request callback webhook ke `/api/payment/simulator/webhook` seolah-olah pelanggan sudah melakukan pembayaran di ATM/M-Banking.

---

### 4. Antarmuka Pengguna (UI)

#### [MODIFY] `src/app/dashboard/settings/payment/page.tsx`
- Tambahkan switch toggle: **"Bebankan Biaya Transaksi ke Pelanggan"**.
- Form isian data Tripay & Duitku.
- Pilihan gateway "Simulator (Mode Uji Coba)" untuk tahap pengembangan awal.

#### [MODIFY] `src/app/invoice/[id]/page.tsx` (Portal Client)
- Widget pemilihan bank yang interaktif dengan logo bank lokal (BCA, Mandiri, BNI, BRI) dan opsi QRIS.
- Menampilkan rincian nominal (Tagihan Pokok + Biaya Layanan jika diaktifkan).
- QRIS otomatis dirender menjadi QR Code dinamis.
- Tombol dummy simulator "Bayar Instan (Simulasi)" yang hanya muncul jika tenant menggunakan gateway simulator, memudahkan proses demo / testing Anda.

---

## 📋 Rencana Aksi Eksekusi

1. **Fase 1: Database & Model (AC-1):** Migrasi schema Prisma untuk mendukung Tripay, Duitku, simulator, dan flag setelan fee. (SELESAI)
2. **Fase 2: Engine Simulator & API Checkout (AC-2):** Membuat Simulator Engine agar alur checkout dengan pemilihan bank sudah bisa berjalan 100% secara lokal. (SELESAI)
3. **Fase 3: Integrasi Produsen Tripay & Duitku (AC-3):** Menulis kode integrasi API asli untuk Tripay dan Duitku. (SELESAI)
4. **Fase 4: Portal Client UI & Auto-Reaktivasi (AC-4):** Integrasi widget UI pemilihan bank, auto-polling pembayaran, serta penanganan pelepasan isolir MikroTik. (SELESAI)
5. **Fase 5: Panel Settings Tenant (AC-5):** Membuat halaman manajemen kredensial dan opsi biaya pembayaran. (SELESAI)

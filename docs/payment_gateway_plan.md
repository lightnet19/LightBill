# Rencana Integrasi Gerbang Pembayaran (Payment Gateway) — Light.Bill

Dokumen ini memetakan langkah-langkah implementasi untuk **Fase 6: Gerbang Pembayaran Otomatis (Payment Gateway)**. Fokus fase ini adalah integrasi multi-tenant dengan **Midtrans** dan **Xendit**, memungkinkan reaktivasi internet instan dan otomatis bagi pelanggan terisolir tanpa campur tangan admin kasir.

---

## 🏗️ 1. Peningkatan Skema Database (schema.prisma)

Untuk mendukung multi-tenant SaaS di mana setiap ISP memiliki akun gerbang pembayaran mereka sendiri, kita akan menambahkan field berikut:

### Model `Tenant`
Menyimpan konfigurasi credentials payment gateway per ISP tenant.
```prisma
model Tenant {
  // ... field yang sudah ada
  paymentGateway      String   @default("none") // "none", "midtrans", "xendit"
  midtransClientKey   String?
  midtransServerKey   String?
  midtransIsProduction Boolean  @default(false)
  xenditApiKey        String?
  // ... relasi yang sudah ada
}
```

### Model `Invoice`
Menyimpan token transaksi unik dari gerbang pembayaran.
```prisma
model Invoice {
  // ... field yang sudah ada
  paymentUrl          String?  // URL pembayaran eksternal (redirect Xendit / Midtrans)
  paymentToken        String?  // Snap Token (Midtrans) atau ID Invoice (Xendit)
  externalId          String?  // ID Transaksi unik eksternal untuk verifikasi webhook
  // ... relasi yang sudah ada
}
```

---

## 🔌 2. Pembuatan API Routes

Kita akan membuat folder API baru `/api/payment` dengan 2 route utama:

### A. `/api/payment/checkout` (POST)
Endpoint untuk membuat sesi pembayaran unik bagi tagihan tertentu.
1. Menerima payload `{ invoiceId }` dari frontend.
2. Membaca data `Invoice` dan paket terkait, serta profil `Tenant` beserta server key/API key gateway pilihan mereka.
3. Mengirimkan request pembuatan invoice/transaksi ke Midtrans Snap API atau Xendit Invoice API.
4. Menyimpan `paymentUrl`, `paymentToken` (snap token), dan `externalId` ke database `Invoice`.
5. Mengembalikan token/URL tersebut ke frontend.

### B. `/api/payment/webhook` (POST)
Endpoint endpoint publik untuk menangkap callback notifikasi real-time dari Midtrans/Xendit.
1. Menerima notifikasi status pembayaran (`settlement`, `capture`, atau `paid`).
2. Melakukan validasi signature key (Midtrans) atau token keamanan (Xendit) untuk mencegah fraud spoofing.
3. Mencocokkan `externalId` dengan record `Invoice` di database.
4. **Alur Otomatisasi Sirkular**:
   * Mengubah status `Invoice` di database menjadi `lunas`.
   * Menarik profil pelanggan dan router MikroTik terkait.
   * **Reaktivasi MikroTik**: Mengirim perintah API MikroTik untuk mengembalikan profil PPPoE pelanggan dari profile `isolir` kembali ke profil paket kecepatan aktifnya.
   * **WhatsApp Receipt**: Secara otomatis merangkai dan mengirim pesan tanda terima pembayaran / kwitansi resmi ke nomor WhatsApp pelanggan melalui `waEngine` lokal!

---

## 🎨 3. Antarmuka Pengguna (UI/UX)

Kita akan mengintegrasikan payment gateway di dua lokasi strategis:

### A. Pengaturan Tenant `/dashboard/settings`
Panel konfigurasi di mana pemilik ISP dapat memilih gateway mereka ("None", "Midtrans", atau "Xendit"), mengaktifkan mode sandbox/production, dan menginput credentials API Key secara aman.

### B. Modal Tagihan & Pembayaran Pelanggan
* Tombol **"Bayar Online via VA / QRIS"** yang dinamis pada modal invoice pelanggan.
* Ketika diklik, sistem memicu Snap Popup (Midtrans) atau membuka Xendit Checkout portal secara elegan dalam iframe/new window.

---

## 📅 4. Rencana Kerja & Prioritas Eksekusi

```mermaid
graph TD
    A[Modifikasi schema.prisma & Run Migration] --> B[Pembuat API /api/payment/checkout]
    B --> C[Pembuat Webhook /api/payment/webhook]
    C --> D[Logika Auto-Reactivation MikroTik & WA Receipt]
    D --> E[Integrasi UI Settings & Pembayaran Invoice]
    E --> F[Stress-Test Simulator Webhook]
```

1. **Sprint 6.1 (Database & API Core):** Migrasi schema baru, setup SDK/HTTP client Midtrans/Xendit di `lib/payment.ts`.
2. **Sprint 6.2 (Automated Provisioning Webhook):** Logika aman di `/api/payment/webhook` untuk memicu sinkronisasi MikroTik dan log WhatsApp.
3. **Sprint 6.3 (Premium UI & Checkout Integration):** Integrasi modal checkout Snap Midtrans dan portal pembayaran Xendit.

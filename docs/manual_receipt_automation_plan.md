# Rencana Implementasi: Otomatisasi Bukti Transfer Manual via WhatsApp Bot dengan Verifikasi Multi-Dashboard

Rencana ini merinci penambahan sistem pemindai bukti bayar otomatis (OCR) pada WhatsApp Gateway Light.Bill untuk membantu pelanggan "gaptek" yang melakukan transfer manual langsung ke rekening bank pemilik ISP, kemudian mengirimkan foto/screenshot bukti transfernya ke WhatsApp Bot. 

Untuk memastikan keamanan 100% dari bukti transfer palsu atau manipulasi gambar, **seluruh pembayaran manual via transfer akan selalu masuk ke antrean dengan status `pending` terlebih dahulu**. Sistem kemudian akan memicu notifikasi waktu-nyata (real-time notification) ke dashboard **Admin**, **Kasir**, dan **Teknisi**, namun hak akses untuk mengonfirmasi (menyetujui/menolak) pembayaran dibatasi khusus untuk **Admin** dan **Kasir** saja.

---

## 🎨 Alur Kerja Sistem (Workflow)

```mermaid
flowchart TD
    A[Pelanggan Kirim Gambar Bukti Transfer ke WA Bot] --> B[Baileys Engine Mendeteksi Lampiran Gambar]
    B --> C[Download Media Gambar & Simpan di /public/uploads/receipts/]
    C --> D[Kirim Gambar ke OCR Engine OCR.space API / Tesseract]
    D --> E[Ekstraksi Teks: Nominal Transfer, Tanggal, & Nomor Rekening]
    E --> F{Cari Pelanggan berdasarkan No WhatsApp WA}
    
    F -- Terdaftar --> G{Ada Invoice Belum Bayar?}
    F -- Tidak Terdaftar --> Z[Beri Balasan WA: Silakan Hubungi Admin Secara Manual]
    
    G -- Ada / Tidak Ada --> H[Buat Entri Baru ManualPaymentVerification di DB dengan Status PENDING]
    H --> I[Kirim Balasan WA ke Pelanggan: Bukti Diterima & Sedang Ditinjau Admin/Kasir]
    
    H --> J[Kirim Notifikasi Real-time via SSE / Polling SWR]
    J --> K[Notifikasi Muncul di Dashboard Admin]
    J --> L[Notifikasi Muncul di Dashboard Kasir]
    J --> M[Notifikasi Muncul di Dashboard Teknisi]
    
    K & L --> N{Tinjau Bukti: Sahkan / Tolak}
    M --> O[Dapat Melihat Notifikasi Saja - Tanpa Tombol Aksi]
    
    N -- Disetujui Admin/Kasir --> P[Ubah Status Ke APPROVED & Invoice -> LUNAS]
    P --> Q[Kirim Perintah Reaktivasi PPPoE/Hotspot ke MikroTik Router]
    Q --> R[Kirim Struk Digital Lunas & Notifikasi WA Sukses Aktif]
    
    N -- Ditolak Admin/Kasir --> S[Ubah Status Ke REJECTED]
    S --> T[Kirim Notifikasi WA ke Pelanggan: Bukti Ditolak/Tidak Valid]
```

---

## 🔒 Keputusan & Rekomendasi Terpilih (Sesuai Persetujuan)

Sesuai instruksi Anda untuk menerapkan rekomendasi terbaik untuk hal-hal yang membutuhkan konfirmasi, berikut adalah keputusan arsitektur yang kami tetapkan:

1. **Engine OCR Utama (OCR.space API Cloud dengan Fallback Tesseract.js)**:
   - **OCR.space Free API** dipilih sebagai engine utama karena kecepatannya yang luar biasa (<1 detik per gambar) dan tingkat akurasi tinggi dalam mendeteksi tangkapan layar m-banking Indonesia (BCA, Mandiri, BRI, BNI, dll.).
   - **Tesseract.js** dikonfigurasi sebagai mesin pemroses cadangan (fallback) di tingkat server jika koneksi API OCR.space mengalami hambatan, memastikan bot tetap responsif.
2. **Penyimpanan Berkas Bukti Transfer**:
   - Gambar yang dikirimkan disimpan secara lokal di `/public/uploads/receipts/[tahun]/[bulan]/[nama_pengirim]_[uuid].jpg`. Ini memastikan berkas bukti bayar tersimpan rapi untuk kebutuhan pembukuan digital.
3. **Logika Keamanan 100% Pending**:
   - Hasil OCR hanya digunakan sebagai **"Asisten Peninjauan"** untuk memprediksi nominal transfer dan mencari tagihan yang cocok. Data hasil ekstraksi akan langsung diisi di kolom form tinjauan dashboard agar Admin/Kasir tidak perlu mengetik ulang.
   - Sistem **tidak akan pernah otomatis mengubah status tagihan menjadi lunas**. Segala bentuk transfer manual wajib melalui tahap persetujuan manual (human-in-the-loop) demi menghindari eksploitasi bukti bayar manipulatif.

---

## Proposed Changes

### [1] Skema Basis Data (Database & Schema Expansion)

#### [MODIFY] [schema.prisma](file:///c:/Projects/Light.Bill/lightbill-app/prisma/schema.prisma)
Tambahkan model `ManualPaymentVerification` dengan relasi pencatat staf yang melakukan verifikasi (Admin/Kasir), serta sesuaikan tipe data agar optimal di SQLite.

```prisma
model ManualPaymentVerification {
  id            String    @id @default(cuid())
  tenantId      String
  customerId    String
  customer      Customer  @relation(fields: [customerId], references: [id], onDelete: Cascade)
  invoiceId     String?
  invoice       Invoice?  @relation(fields: [invoiceId], references: [id], onDelete: SetNull)
  imageUrl      String    // Path file lokal /uploads/receipts/xxx.jpg
  senderPhone   String
  extractedText String?   // Teks mentah hasil OCR untuk kebutuhan audit/pencarian
  amount        Float?    // Estimasi nominal hasil OCR
  status        String    @default("pending") // 'pending', 'approved', 'rejected'
  notes         String?   // Catatan jika ditolak atau ada catatan khusus
  
  // Pelacakan Siapa yang Menyetujui (Hanya Staff dengan Role Admin/Kasir)
  verifiedById  String?
  verifiedBy    Staff?    @relation(fields: [verifiedById], references: [id], onDelete: SetNull)
  
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
}
```

*Catatan: Model `Staff` juga akan diperluas secara otomatis di sisi relasi Prisma untuk menyertakan `ManualPaymentVerifications ManualPaymentVerification[]`.*

---

### [2] WhatsApp Bot Media Handler Integration

#### [MODIFY] [whatsapp-engine.ts](file:///c:/Projects/Light.Bill/lightbill-app/src/lib/whatsapp-engine.ts)
- Tambahkan pendeteksian `msg.message.imageMessage` pada event handler pesan masuk.
- Panggil fungsi utilitas untuk mengunduh buffer media gambar dari Baileys API.
- Simpan buffer ke folder `/public/uploads/receipts/`.
- Panggil modul OCR untuk menganalisis teks dalam gambar.
- Ekstrak perkiraan nominal dan hubungkan dengan pelanggan berdasarkan nomor WhatsApp pengirim.
- Buat entri baru di tabel `ManualPaymentVerification` dengan status `"pending"`.
- Kirim pesan balasan instan WhatsApp kepada pelanggan:
  > *"Terima kasih! Bukti transfer Anda sebesar Rp [Nominal_Ekstraksi] telah kami terima dan saat ini sedang ditinjau oleh tim Admin & Kasir kami. Layanan Anda akan otomatis aktif setelah pembayaran disahkan. Mohon ditunggu."*

---

### [3] Real-Time Notification & Dashboard Integration

#### [NEW] Event Dispatcher & SSE Endpoint (`/src/app/api/finance/verifikasi/events/route.ts`)
- Implementasikan mekanisme Server-Sent Events (SSE) atau real-time event hub berbasis server sederhana.
- Ketika bot WhatsApp memasukkan transaksi pending baru, sistem akan menembakkan event baru.
- Seluruh dashboard aktif (Admin, Kasir, Teknisi) yang sedang membuka aplikasi akan mendengarkan SSE ini dan langsung memunculkan **Toast Alert** berbunyi: *"Bukti transfer baru diterima dari pelanggan [Nama_Pelanggan]! Mohon segera ditinjau."* serta menambah badge angka pending di sidebar navigasi.
- *Alternatif Fleksibel*: Gunakan pustaka **SWR** dengan interval polling cepat (misal tiap 15 detik) untuk memperbarui status antrean dan badge notifikasi pada UI dashboard secara senyap dan andal tanpa membebani memori server.

#### [NEW] Halaman Antrean Verifikasi Bukti Bayar (`/src/app/dashboard/finance/verifikasi/page.tsx`)
- Sediakan antrean visual yang dinamis.
- **Batasan Akses Berdasarkan Role**:
  - **Admin & Kasir**: Dapat melihat daftar antrean, melihat gambar bukti bayar asli di sebelah kiri, melihat formulir pencocokan di sebelah kanan, serta menekan tombol **"Sahkan Pembayaran"** (approve) atau **"Tolak Bukti"** (reject).
  - **Teknisi**: Halaman ini akan bersifat **Read-Only** (hanya baca). Tombol aksi "Sahkan" dan "Tolak" akan disembunyikan secara visual dan dinonaktifkan di tingkat sistem. UI akan memunculkan lencana informatif: *"Menunggu Verifikasi Admin / Kasir"*. Hal ini sangat bermanfaat agar Teknisi tahu jika isolir pelanggan yang sedang mereka datangi sebenarnya sudah mengirimkan bukti bayar dan sedang menunggu konfirmasi.

#### [NEW] Endpoint API Kontrol (`/src/app/api/finance/verifikasi/route.ts`)
- `GET`: Mengambil daftar antrean bukti transfer pending (Semua role dapat memanggil).
- `POST`: Aksi verifikasi.
  - Memverifikasi apakah staf yang memicu request memiliki role `admin` atau `kasir`.
  - Jika yang memicu adalah `teknisi`, request ditolak dengan respon `403 Forbidden`.
  - Jika disetujui (`approved`): Ubah status invoice terkait menjadi `lunas`, ubah status manual verification menjadi `approved`, catat `verifiedById` dengan ID staf yang mengeksekusi, lalu pemicu reaktivasi MikroTik, dan kirim struk lunas otomatis ke WA pelanggan.
  - Jika ditolak (`rejected`): Ubah status manual verification menjadi `rejected`, kirim notifikasi penolakan ke WA pelanggan beserta alasannya.

---

## 🧪 Rencana Pengujian (Verification Plan)

### Skenario Pengujian Alur & Hak Akses
1. **Pengiriman Bukti Transfer via WhatsApp:**
   - Kirim gambar screenshot m-banking senilai Rp 50.000 ke WhatsApp Bot.
   - Verifikasi bahwa Bot membalas bahwa bukti telah diterima dan sedang ditinjau.
   - Verifikasi di database bahwa status transaksi tersebut adalah `pending`.
2. **Uji Notifikasi Dashboard Multi-User:**
   - Pastikan notifikasi/badge antrean bertambah di dashboard **Admin**, **Kasir**, dan **Teknisi** secara real-time atau dalam beberapa detik setelah gambar dikirim.
3. **Uji Pembatasan Hak Akses (Role-Based Testing):**
   - **Login sebagai Teknisi**: Buka halaman verifikasi. Pastikan seluruh tombol tindakan "Sahkan" dan "Tolak" **tidak muncul/dinonaktifkan**. Coba tembak API POST `/api/finance/verifikasi` menggunakan akun Teknisi, pastikan server membalas dengan status **403 Forbidden**.
   - **Login sebagai Kasir**: Buka halaman verifikasi. Tombol tindakan harus aktif. Klik **"Sahkan Pembayaran"**. Pastikan tagihan lunas, status menjadi `approved`, reaktivasi MikroTik berjalan, dan WA Bot mengirim struk lunas.
   - **Login sebagai Admin**: Buka halaman verifikasi. Lakukan pengujian yang sama seperti Kasir, pastikan berjalan lancar.

# Rencana Implementasi: Fase Y — Integrasi Notifikasi Multi-Channel (Telegram & Email Fallback)

> **Tujuan Utama:** Mengurangi titik kegagalan tunggal (Single Point of Failure) pada sistem notifikasi WhatsApp Gateway yang rentan terhadap pemblokiran (banned) atau diskoneksi sesi. Mengimplementasikan jalur komunikasi alternatif (fallback) gratis, instan, dan stabil melalui **Telegram Bot** dan **Email** (SMTP/Resend) untuk pengiriman tagihan, peringatan isolir, dan aktivasi.

---

## 1. Perubahan Skema Database (`prisma/schema.prisma`)

Untuk mendukung konfigurasi multi-channel per-tenant dan penyimpanan ID fallback pelanggan, skema database perlu diperbarui:

### A. Model `Tenant`
Menambahkan konfigurasi token bot Telegram, kredensial Email (SMTP & API), serta aturan routing fallback.
```prisma
model Tenant {
  // ... existing fields ...
  
  // Konfigurasi Notifikasi Multi-Channel
  notificationRouting String  @default("wa_primary_telegram_fallback") // Aturan prioritas
  
  // Telegram Config
  telegramBotToken    String? // Token dari @BotFather
  telegramBotName     String? // Nama bot untuk link t.me
  
  // Email Config
  emailProvider       String  @default("none") // "none", "smtp", "resend"
  emailFromAddress    String? // "billing@ispkita.com"
  emailSmtpHost       String?
  emailSmtpPort       Int?
  emailSmtpUser       String?
  emailSmtpPass       String?
  resendApiKey        String?
}
```

### B. Model `Customer`
Menyimpan alamat email dan Telegram Chat ID pelanggan.
```prisma
model Customer {
  // ... existing fields ...
  email            String?
  telegramChatId   String? // ID unik dari Telegram
}
```

### C. Model Baru `TelegramLinkToken`
Digunakan untuk proses penautan akun (pairing) secara aman antara Portal Klien dan aplikasi Telegram.
```prisma
model TelegramLinkToken {
  id         String   @id @default(cuid())
  customerId String
  token      String   @unique // Token acak pendek, misal: LNB-8X9A2
  expiresAt  DateTime // Kedaluwarsa dalam 15 menit
  createdAt  DateTime @default(now())

  customer   Customer @relation(fields: [customerId], references: [id], onDelete: Cascade)
}
```

---

## 2. Pembangunan Core Notification Engine (`src/lib/notification-service.ts`)

Sistem notifikasi eksisting yang langsung memanggil WhatsApp Engine akan di-_refactor_ menjadi sebuah layanan routing terpusat (`NotificationService`).

### Alur Logika Routing (Fallback Strategy):
1. **Trigger Event**: Sistem memicu pengiriman notifikasi (mis. `sendInvoiceNotification(invoiceId)`).
2. **Cek Koneksi Primary**: Memeriksa status sesi WhatsApp (`isWhatsAppConnected(tenantId)`).
3. **Primary Delivery**: Jika WA terhubung, kirim pesan WA.
4. **Fallback Delivery**: 
   - Jika WA terputus/gagal terkirim:
     - Cari `telegramChatId` milik pelanggan. Jika ada -> Kirim via **Telegram**.
     - Jika Telegram tidak ada, cari `email` milik pelanggan. Jika ada -> Kirim via **Email**.
5. **Multi-Cast (Opsional)**: Konfigurasi tenant dapat memungkinkan pengiriman tagihan ke *semua* saluran (WA + Telegram + Email) sekaligus untuk kepastian maksimum.

---

## 3. Integrasi Telegram Bot (Gratis & Stabil)

Telegram merupakan pilihan fallback terbaik karena gratis 100%, sangat stabil, dan tidak memiliki risiko pemblokiran seperti WhatsApp.

### A. Endpoint Webhook (`src/app/api/telegram/webhook/route.ts`)
- Menerima update pesan masuk dari Telegram (Long polling atau Webhook).
- **Logika Pairing**: 
  - Jika pelanggan mengirim pesan: `/start LNB-8X9A2`
  - Bot membaca token `LNB-8X9A2`, mencocokkannya di tabel `TelegramLinkToken`.
  - Jika valid, bot menyimpan `chat.id` pengirim ke `telegramChatId` milik `Customer`.
  - Bot membalas: *"✅ Akun Anda (Budi) berhasil ditautkan. Anda akan menerima notifikasi tagihan di sini."*

### B. Telegram Sender Engine (`src/lib/telegram-engine.ts`)
- Fungsi sederhana untuk mengirim pesan menggunakan REST API standar:
  `POST https://api.telegram.org/bot<token>/sendMessage`
- Keuntungan: Sangat ringan, tidak butuh memory besar seperti browser automation (WA Baileys).

---

## 4. Integrasi Layanan Email (Resend / Nodemailer)

Email digunakan sebagai lapis ketiga (Tertiary Fallback) atau untuk pengiriman dokumen resmi (PDF Invoice).

### A. Email Sender Engine (`src/lib/email-engine.ts`)
- Pustaka `nodemailer` untuk pengiriman SMTP konvensional (CPanel / Gmail App Passwords).
- Pustaka `resend` SDK untuk integrasi API pengiriman email transaksional super cepat (Vercel-native).
- **Templating**: Memanfaatkan fungsi utilitas template eksisting untuk menghasilkan string HTML sederhana, atau menggunakan `React Email` untuk template struk pembayaran yang estetis.

---

## 5. Pengembangan Antarmuka Pengguna (UI)

### A. Dashboard Admin (`src/app/dashboard/settings/notifications/page.tsx`)
Tab baru di menu pengaturan yang berisi:
1. **Telegram Configuration**: Form input `Telegram Bot Token`. Menampilkan indikator koneksi "Webhook Terpasang ✅".
2. **Email Configuration**: Dropdown pemilih metode (SMTP / Resend) dengan form input kredensial (Host, Port, User, Password/API Key).
3. **Notification Routing Strategy**: Dropdown prioritas (misalnya: "WhatsApp Primary, Telegram Fallback", "Send to All Configured Channels").

### B. Portal Klien (`src/app/client/dashboard/profile/page.tsx`)
Halaman profil tempat pelanggan mengatur metode notifikasi mereka:
1. **Input Email**: Form sederhana penyuntingan alamat surel.
2. **Koneksi Telegram**: 
   - Tombol modern **"Hubungkan Telegram"**.
   - Saat diklik, sistem men-generate `TelegramLinkToken` dan memunculkan pop-up / membuka tautan langsung ke Telegram app: `https://t.me/BotName_bot?start=LNB-8X9A2`.
   - Polling realtime di UI untuk memberikan animasi "Berhasil Terhubung" ketika webhook Telegram menangkap token tersebut.

---

## 6. Estimasi Pengerjaan & Alokasi Sprint

**Total Estimasi: ~12 Jam Kerja**

| Tahap | Sprint Task | Waktu |
|---|---|---|
| **Sprint Y.1** | Pembaruan Prisma Schema & API Setup (Webhook Telegram) | 2 Jam |
| **Sprint Y.2** | Modul `telegram-engine.ts` & Logika Pairing Token Portal Klien | 4 Jam |
| **Sprint Y.3** | Modul `email-engine.ts` (SMTP & Resend SDK) + Template Email HTML | 3 Jam |
| **Sprint Y.4** | Pembangunan `notification-service.ts` (Sistem Fallback & Routing) | 1.5 Jam |
| **Sprint Y.5** | UI Pengaturan Tenant & Verifikasi Build `npx tsc` | 1.5 Jam |

---
*Rencana ini disusun untuk menjamin Light.Bill tetap dapat mengirim tagihan pelanggan (high-availability delivery) meskipun server sesi WhatsApp sedang bermasalah atau nomor pengirim diblokir.*

# 🏗️ Light.Bill Single-Tenant Self-Hosted Architecture

Dokumen ini menjelaskan arsitektur sistem, strategi database, model keamanan, pembatasan rate limiting, dan hierarki peran (role) pada platform ISP Billing & Network Management **Light.Bill** dalam model single-tenant self-hosted.

---

## 1. Arsitektur Single-Tenant & Database

Platform Light.Bill mengadopsi model **Single-Tenant Self-Hosted**. Sistem ini didesain untuk di-deploy secara mandiri oleh satu penyedia layanan internet (ISP), mengontrol penuh atas infrastruktur, database, dan koneksi ke MikroTik secara eksklusif.

### A. Dual Database Support
Sistem mendukung dua mode database demi fleksibilitas deployment:
1. **Local Development / Low-Cost Hosting**: SQLite (`dev.db`). Sangat ringan, tidak membutuhkan setup server database eksternal. Cocok untuk dijalankan pada mini PC lokal (misal: Raspberry Pi) di NOC kantor ISP.
2. **Production Deployment (Cloud)**: Neon PostgreSQL. Dirancang untuk deploy di Vercel Serverless dengan performa tinggi dan skalabilitas otomatis.

### B. Kompatibilitas Skema (Tenant Compatibility)
Untuk mencegah perubahan skema database yang destruktif (karena migrasi dari versi SaaS multi-tenant sebelumnya), bidang `tenantId` pada tabel-tabel data tetap dipertahankan. 
- Di tingkat kode/aplikasi, semua data dikaitkan ke satu default tenant dengan ID `'default'`.
- Query database disederhanakan tetapi tetap kompatibel dengan struktur relasional yang sudah ada.

---

## 2. Autentikasi & Hierarki Hak Akses (6 Peran)

Sistem menggunakan **NextAuth.js (Credentials Provider)** dengan token JWT. Otorisasi didasarkan pada per-route guard dan middleware berbasis peran staf.

```
┌────────────────────────────────────────────────────────┐
│  OWNER (Pemilik ISP / Pemilik Sistem)                  │
│  - Hak akses penuh atas konfigurasi sistem             │
│  - Kelola staf admin/kasir/teknisi/NOC                 │
│  - Akses laporan keuangan & hapus data                 │
├────────────────────────────────────────────────────────┤
│  ADMIN                                                 │
│  - Manajemen harian operasional                        │
│  - Kelola pelanggan, billing, dan router               │
├────────────────────────────────────────────────────────┤
│  NOC (Network Operations Center)                       │
│  - Kelola Router, OLT, IPAM, Monitoring, Syslog        │
│  - Dilarang mengakses modul keuangan & billing          │
├────────────────────────────────────────────────────────┤
│  KASIR                                                 │
│  - Manajemen Invoice, Pembayaran, Pembukuan Kas        │
│  - Dilarang mengakses konfigurasi router / OLT         │
├────────────────────────────────────────────────────────┤
│  TEKNISI                                               │
│  - Akses Job Order (TechnicianJob) & field registration │
│  - Melakukan instalasi dan aktivasi perangkat di lapangan│
├────────────────────────────────────────────────────────┤
│  RESELLER (Mitra Keagenan)                             │
│  - Portal mandiri untuk jual voucher hotspot           │
│  - Memantau saldo deposit, komisi, & referral reward   │
└────────────────────────────────────────────────────────┘
```

### Matriks Akses Peran

| Modul | OWNER | ADMIN | NOC | KASIR | TEKNISI | RESELLER |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Pengaturan Sistem** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Staf / Karyawan** | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Pelanggan PPPoE & Hotspot** | ✅ | ✅ | 👁️ | 👁️ | 👁️ | ❌ |
| **Billing & Invoice** | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| **Konfigurasi Router & OLT** | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ |
| **Laporan Keuangan** | ✅ | ✅ | ❌ | 👁️ | ❌ | ❌ |
| **Portal Reseller** | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |

---

## 3. Keamanan & Rate Limiting

Untuk mencegah serangan brute-force pada formulir login admin/staf serta endpoint publik, sistem menerapkan pembatasan rate limiting berbasis memori:

### A. Strategi Kunci Rate Limiting
- **Login (`/api/auth/login`)**: Dibatasi maksimal **10 percobaan per menit** per IP address untuk mencegah brute-force kata sandi.
- **Client Checkout (`/api/public/checkout`)**: Dibatasi maksimal **10 checkout per menit** per IP pelanggan untuk menghindari duplikasi transaksi atau spam gateway pembayaran (Xendit/Midtrans).
- **Referral Registration**: Dibatasi maksimal **5 registrasi per menit** per IP.

### B. Enkripsi Kredensial MikroTik
Kredensial login router MikroTik (IP/Domain, Port, Username, Password) disimpan di database dengan enkripsi **AES-256-GCM** menggunakan kunci enkripsi server (`ENCRYPTION_KEY`). Ini memastikan password router aman dari kebocoran meskipun file database SQLite terunduh.

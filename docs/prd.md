# Product Requirements Document (PRD) — Light.Bill

## 1. Ringkasan Eksekutif & Tujuan
**Light.Bill** adalah sistem tagihan ISP (Internet Service Provider) single-tenant self-hosted dan manajemen jaringan berbasis web yang terintegrasi langsung dengan MikroTik API. Sistem ini dirancang untuk dapat dijalankan secara lokal (menggunakan SQLite) layaknya aplikasi mandiri (seperti Mikhmon), maupun dideploy ke infrastruktur cloud (seperti Vercel dengan database PostgreSQL serverless via Neon) untuk kemudahan akses remote dan skalabilitas yang andal.

Tujuan utama sistem ini adalah mengotomatisasi siklus hidup pelanggan (khususnya PPPoE dan Hotspot), mempermudah manajemen voucher, mengelola operasional teknisi lapangan, mempermudah pelaporan keuangan (pembukuan), melakukan monitoring OLT GPON, serta melakukan isolir pelanggan secara otomatis jika terjadi keterlambatan pembayaran.

---

## 2. Pengguna Target & Persona (User Personas)
Aplikasi ini bertipe single-tenant self-hosted, di mana satu instalasi sistem didedikasikan untuk satu entitas ISP. Aplikasi ini mendukung beberapa peran pengguna:

1. **Pemilik ISP (Owner):** Memantau rangkuman keuangan total, performa router, laporan pertumbuhan pelanggan, serta status kemitraan.
2. **Admin Billing & Keuangan (Cashier/Admin):** Mengelola pendaftaran pelanggan, penagihan, validasi pembayaran, pencatatan kas/pemasukan, dan pembuatan voucher.
3. **Staf Jaringan (NOC - Network Operations Center):** Fokus pada pemantauan dan pengelolaan jaringan, performa router, status OLT, IPAM, dan visualisasi topologi tanpa memiliki akses ke data keuangan atau billing.
4. **Teknisi Lapangan (Technician):** Menerima tugas pemasangan baru, perbaikan gangguan, verifikasi jaringan (ODP), absensi harian, serta melakukan pengecekan kabel/sinyal.
5. **Mitra / Reseller (Partner):** Entitas eksternal yang menjual voucher hotspot atau paket PPPoE, memiliki saldo (deposit) mandiri, dan dapat melakukan login mandiri serta generate voucher sendiri di bawah pengawasan ISP.
6. **Pelanggan Akhir (Customer - Client Portal):** Melakukan pengecekan tagihan secara mandiri, melihat sisa masa aktif voucher, mengajukan tiket pengaduan/support, melihat petunjuk pembayaran, dan mempromosikan layanan internet melalui link referral customer-to-customer.

---

## 3. Fitur Utama & Kebutuhan Fungsional (Core Modules)

### 3.1. Hak Akses & Keamanan
- **Manajemen Staff/Role:** Akses dibatasi berdasarkan peran (Owner, Admin, Kasir, NOC, Teknisi, Reseller) dengan izin khusus.
- **Log Aktivitas:** Semua aksi administratif (tambah/edit/hapus, sinkronisasi, pembayaran) tercatat detail bersama IP address pelaku untuk kebutuhan audit dan penelusuran masalah.
- **Isolasi Peran NOC:** Hak akses terpisah untuk staf NOC yang hanya menampilkan modul pemantauan jaringan, status OLT, IPAM, dan logs tanpa memaparkan modul billing/keuangan.

### 3.2. Router & MikroTik API Integration
- **Dukungan Multi-Router:** Sistem dapat mengelola beberapa router MikroTik sekaligus dalam satu panel kontrol.
- **MikroTik ROS v7 & v6:** Integrasi langsung menggunakan REST API (untuk ROS v7+), PHP Bridge Pattern (untuk ROS v6/cPanel proxy), dan Native API (port 8728) agar admin dapat memilih skenario terbaik sesuai akses jaringan.
- **Sinkronisasi Otomatis:** Deteksi ketidakcocokan antara database lokal dan MikroTik Secret. Fitur untuk import secret yang sudah ada ke sistem.
- **Real-time Monitoring:** Cek status online/offline router, beban CPU, memori, disk, uptime, dan traffic interface.

### 3.3. Manajemen Pelanggan (PPPoE, Static, Hotspot)
- **PPPoE prioritasi utama:** Pendaftaran pelanggan PPPoE lengkap dengan username, password, IP static/dynamic, profile kecepatan, koordinat lokasi, dan tanggal instalasi.
- **PPPoE Active Connection Monitor:** Melihat daftar pelanggan yang saat ini sedang terkoneksi (active session) langsung dari router dengan informasi uptime dan trafik.
- **Manajemen Status:** Pengalihan status pelanggan secara dinamis:
  - *Active:* Pelanggan memiliki akses internet penuh.
  - *Isolir:* Internet diblokir (diarahkan ke halaman isolir lokal) karena belum bayar.
  - *Nonaktif:* Akun dinonaktifkan sepenuhnya.

### 3.4. Otomatisasi Billing & Isolir
- **Auto-Generate Tagihan:** Pembuatan invoice bulanan secara otomatis pada tanggal tertentu (misalnya setiap tanggal 1) atau berdasarkan siklus aktivasi pelanggan (Billing Cycle).
- **Auto-Reminder:** Mengirim pesan tagihan otomatis ke WhatsApp pelanggan H-3 sebelum jatuh tempo.
- **Auto-Isolir:** Sistem mendeteksi pelanggan PPPoE yang menunggak melewati tanggal jatuh tempo, kemudian memindahkan profil PPPoE-nya di MikroTik ke profil *Isolir* secara otomatis.
- **Auto-Reaktivasi:** Setelah pembayaran disetujui (oleh kasir atau payment gateway otomatis), status pelanggan kembali ke *Active* dan profil di MikroTik dikembalikan ke semula secara real-time.

### 3.5. Hotspot, Voucher & Manajemen Mitra
- **Voucher Generator:** Membuat voucher hotspot massal (batch generator) dengan durasi/tarif tertentu. Template voucher yang siap cetak (print-ready PDF/HTML) dengan QR code.
- **Daftar Tarif Voucher:** Pengaturan harga beli, harga jual, dan masa aktif voucher.
- **Manajemen Mitra (Reseller):**
  - Akun khusus untuk Mitra dengan sistem deposit saldo.
  - Mitra dapat membeli voucher dengan harga grosir menggunakan saldo mereka.
  - Dashboard Mitra untuk login mandiri dan mencetak voucher mandiri.
  - Riwayat transaksi deposit dan penjualan voucher oleh mitra.

### 3.6. Manajemen Karyawan, Teknisi, Absensi & Penggajian
- **Daftar Karyawan:** Data teknisi, staf administrasi, dan hak akses mereka.
- **Absensi Kehadiran:** Teknisi dapat melakukan absensi masuk/pulang dilengkapi dengan koordinat GPS (lokasi presisi) dan timestamp.
- **Tugas Teknisi (Work Order):** 
  - Penugasan pemasangan baru atau perbaikan gangguan oleh Admin kepada teknisi.
  - Teknisi dapat melihat daftar tugas di dashboard mobile mereka, mengunggah foto bukti penyelesaian, mengisi catatan teknis, dan memperbarui status tugas menjadi *Selesai*.
- **Penggajian & Insentif (Payroll):** Perhitungan otomatis gaji harian/bulanan teknisi, insentif komisi instalasi baru dan bonus trouble ticket berbasis SLA target durasi penyelesaian, serta penerbitan slip gaji digital interaktif yang transparan.

### 3.7. Jaringan Fisik & OLT Management
- **ODC & ODP Management:** Manajemen pemetaan infrastruktur optik (ODC/ODP). Mencatat port yang tersedia, port terpakai, redaman (dBm), dan pelanggan yang terhubung pada port tersebut.
- **Network Chart Pelanggan:** Diagram pohon interaktif (organational network tree) yang menggambarkan jalur koneksi dari Server -> ODC -> ODP -> Pelanggan. Membantu troubleshooting jika terjadi putus massal.
- **Map Pelanggan:** Peta interaktif (OpenStreetMap / Leaflet) untuk melihat distribusi lokasi fisik rumah pelanggan, ODP, dan rute kabel optik.

### 3.8. Pembukuan & Keuangan (Financial Records)
- **Pencatatan Kas Masuk:** Pembayaran invoice pelanggan PPPoE, penjualan voucher hotspot, deposit saldo mitra, dan pemasukan lainnya.
- **Pencatatan Kas Keluar:** Operasional kantor, pembelian alat (kabel, ONU, ODP), gaji teknisi, dll.
- **Rangkuman Keuangan:** Laporan laba rugi, kas harian/bulanan, grafik pertumbuhan pendapatan, dan ekspor laporan keuangan ke format Excel/PDF.

### 3.9. Sistem Bot WhatsApp & Integrasi Multi-Channel
- **WhatsApp Gateway:** Menggunakan integrasi Baileys secara mandiri untuk mengirimkan:
  - Pemberitahuan tagihan bulanan (Invoice).
  - Peringatan isolir (H-1 / saat isolir aktif).
  - Tanda terima pembayaran (Kwitansi digital).
  - Tiket support baru atau tugas teknisi.
- **Auto-Reply Bot:** Pelanggan dapat mengirim perintah WA tertentu (seperti `!tagihan`, `!status`, `!bantuan`) untuk mendapatkan respons otomatis mengenai tagihan atau status jaringan mereka.
- **Telegram & Email Fallback:** Notifikasi fallback otomatis ke Telegram Bot dan Email (SMTP/Resend) apabila WhatsApp gateway sedang offline.

### 3.10. AI-Driven Analytics & Churn Prediction
- **Churn Risk Prediction:** Mesin analitik proaktif (mendukung mode Heuristic internal & mode AI via API Key) untuk mendeteksi pelanggan yang berpotensi putus langganan (churn) berdasarkan degradasi redaman optik (rxPower), frekuensi putus koneksi, keterlambatan pembayaran tagihan historis, dan riwayat komplain tiket.
- **Financial Forecasting:** Proyeksi pertumbuhan pendapatan dan akuisisi pelanggan aktif hingga 12 bulan ke depan menggunakan metode regresi data historis (Mathematical Forecasting).
- **AI Narrative Report:** Ekstraksi data angka menjadi kesimpulan Eksekutif Naratif otomatis menggunakan bantuan Large Language Model.

---

## 4. Kebutuhan Non-Fungsional (Non-Functional Requirements)

### 4.1. Performa & Skalabilitas
- **Responsivitas UI:** Semua halaman dashboard dan administrasi harus memuat data kurang dari 1.5 detik.
- **MikroTik Connection:** Proses query ke router MikroTik tidak boleh memblokir (blocking) main thread aplikasi web. Menggunakan caching data router dengan masa kedaluwarsa singkat (misalnya 15-30 detik) untuk menghindari overload pada CPU router.
- **Deployment Flexibility:** Aplikasi harus dapat dideploy di Vercel dengan database serverless PostgreSQL (Neon) untuk kemudahan cloud hosting, maupun dijalankan secara lokal menggunakan SQLite (`dev.db`) untuk kemudahan setup offline.

### 4.2. Kompatibilitas & Portabilitas
- **Dukungan Perangkat:** Seluruh antarmuka bersifat responsive, dioptimalkan untuk Desktop (Admin/Owner) dan Mobile Smartphone (Teknisi/Mitra/Pelanggan).
- **Cross-Platform Local Run:** Dapat dijalankan dengan mudah secara offline di mini PC lokal (seperti Raspberry Pi / PC Windows) menggunakan SQLite.

### 4.3. Antarmuka Pengguna & Estetika (UI/UX)
- **Premium Dark Mode:** Tema utama menggunakan nuansa gelap premium dengan aksen warna harmonis (misal: Indigo/Cyan/Teal), efek Glassmorphism halus, sudut membulat elegan, dan transisi micro-animation pada tombol.
- **Zero browser defaults:** Tipografi modern Google Fonts (Inter/Outfit), tata letak bersih, visualisasi chart interaktif (Recharts).

---

## 5. Milestone & Rencana Rilis (Roadmap)
- **Fase 1 (Fondasi):** Project setup, Single-tenant DB schema (SQLite & PostgreSQL support), Auth JWT, Dashboard KPI, Router Manager, Paket Manager, PPPoE Customer CRUD & Sync.
- **Fase 2 (Automasi Tagihan & Isolir):** Invoice engine, scheduler penagihan otomatis, eksekusi isolir di MikroTik, halaman pemblokiran.
- **Fase 3 (Hotspot, Voucher & Mitra):** Integrasi fitur Hotspot, Batch Generator Voucher, Halaman cetak voucher, Portal Mitra & Saldo Deposit.
- **Fase 4 (Karyawan & Keuangan):** Modul Staf & Teknisi, Absensi GPS, Modul penugasan tugas teknisi, pembukuan kas pemasukan & pengeluaran, rangkuman laba rugi.
- **Fase 5 (Infrastruktur, Peta & WhatsApp Bot):** Diagram pohon Jaringan (Network Chart), Manajemen ODC/ODP, Leaflet Map, WhatsApp Bot Gateway untuk reminder & auto-reply.
- **Fase 6 (Sistem Pembayaran Elektronik):** Integrasi Midtrans/Xendit untuk pembayaran VA/QRIS otomatis, reaktivasi instan via webhook.
- **Fase 7 (Pengerasan Keamanan & Live Monitoring):** Enkripsi AES-256-GCM pada router credentials, API rate limiting, live bandwidth traffic chart dari MikroTik.
- **Fase 8 (Skema Billing Lanjutan):** Perhitungan tagihan prorata untuk pendaftaran pertengahan bulan, dukungan PPN 11%, dan pembebanan otomatis biaya gateway ke pelanggan.
- **Fase 9 (Inventaris & Multi-Channel):** Modul manajemen aset gudang (consumable & device tracking), integrasi bot Telegram, notifikasi email fallback, dan ZTP (Zero-Touch Provisioning) untuk aktivasi OLT otomatis.
- **Fase 10 (Helpdesk SLA & Server RADIUS):** Sistem ticketing (GANGGUAN) berbatas waktu SLA, Centralized RADIUS Server interaktif, Pseudo-CoA MikroTik API, dan Map Visual Topology GIS.
- **Fase 11 (HR & Analitik AI):** Otomatisasi slip gaji bulanan staf (Payroll), Insentif Teknisi berdasarkan tugas, penyediaan AI-Driven Analytics (Churn Prediction & Financial Forecasting), dan optimalisasi program Referral pelanggan.).


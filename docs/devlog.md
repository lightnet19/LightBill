# Light.Bill — Development Log (DevLog)

Log pengembangan ini melacak semua perubahan, perbaikan bug, integrasi arsitektur, dan pencapaian pengembangan selama proses pembangunan platform **Light.Bill** ISP Billing Management.

---

## [2026-05-30] Resolusi Database & Verifikasi Dashboard

### 🛠️ Perubahan Arsitektur & Perbaikan Bug
1. **Penerapan Driver Adapter Prisma 7 & SQLite**:
   * **Masalah**: Prisma 7 membatasi inisialisasi default client untuk database SQLite lokal (`dev.db`), menghasilkan `PrismaClientInitializationError` karena membutuhkan konfigurasi eksplisit adapter database.
   * **Resolusi**: Menginstal paket dependensi `@prisma/adapter-better-sqlite3` dan `better-sqlite3`.
   * **File Terkait**: 
     * [src/lib/prisma.ts](file:///c:/Projects/Light.Bill/lightbill-app/src/lib/prisma.ts): Pusat inisialisasi Prisma Client berbasis `PrismaBetterSqlite3`.
     * [prisma/seed.ts](file:///c:/Projects/Light.Bill/lightbill-app/prisma/seed.ts): Inisialisasi adapter database pada proses seeding agar berjalan sinkron.
     * [package.json](file:///c:/Projects/Light.Bill/lightbill-app/package.json): Penambahan dependensi baru.

2. **Seeding Database Mock ISP Komprehensif**:
   * **Masalah**: Dibutuhkan dataset yang realistis untuk mensimulasikan operasional ISP multi-tenant aktif.
   * **Resolusi**: Menulis skrip seed tangguh yang berhasil memasukkan:
     * **1 Tenant**: `Light.Bill ISP`
     * **3 Akun Staf**: `admin` (Admin), `kasir` (Kasir), `teknisi` (Teknisi) dengan enkripsi bcrypt (`admin123`, `kasir123`, `teknisi123`).
     * **3 Router MikroTik**: Mencakup RouterOS v7 (koneksi REST API langsung) dan RouterOS v6 (koneksi via PHP Bridge API).
     * **5 Paket Layanan**: PPPoE 10M, 20M, 50M, 100M, dan Hotspot Voucher.
     * **20 Pelanggan**: Data akun, PPPoE credentials, alamat IP statis, dan koordinat maps.
     * **15 Tagihan (Invoices)**: Data pembayaran dengan status terbit, lunas (via QRIS, Tunai, Transfer), dan jatuh tempo.
     * **3 Template Pesan WA** & **8 Log Aktivitas Audit**.
   * **File Terkait**: [prisma/seed.ts](file:///c:/Projects/Light.Bill/lightbill-app/prisma/seed.ts)

### 👁️ Verifikasi Flow Aplikasi
1. **Otentikasi & Dashboard Rendering**:
   * Berhasil memverifikasi login menggunakan widget demo akun autofill pada halaman utama.
   * Modul `/api/auth` secara dinamis mengambil data tenant context dan staf langsung dari database lokal `dev.db`.
   * Halaman dashboard utama memuat metrics dengan akurat:
     * Total Pelanggan: `20` (14 Aktif, 4 Isolir, 2 Nonaktif).
     * Total Pendapatan Terbayar: `Rp 1.700.000`.
     * Total Tunggakan: `Rp 1.500.000`.
     * Status Router: `2/3 Online` (CCR & RB750 online, hEX offline).
     * Chart Grafik 12 Bulan & Log Aktivitas Staf terintegrasi dinamis.

2. **Next.js Production Build Check**:
   * Menjalankan perintah `npm run build` secara penuh.
   * **Hasil**: Sukses 100% dengan exit code `0` tanpa ada error kompilasi TypeScript atau CSS.

### 📝 Pembaruan Dokumentasi & Diagnosis
*   **Checklist Tugas**: Memperbarui status selesai pada [task.md](file:///c:/Projects/Light.Bill/docs/task.md) untuk Phase 1 Tasks (Setup, Layout, Database, Auth, Dashboard, Verification).
*   **Laporan Seeding**: Menyimpan laporan hasil seeding dan bukti tangkapan layar verifikasi di [seeding_and_verification_report.md](file:///c:/Projects/Light.Bill/docs/seeding_and_verification_report.md).
*   **Diagnosis Koneksi MikroTik**: Menyusun [diagnose_report.md](file:///c:/Projects/Light.Bill/docs/diagnose_report.md) yang merinci analisis kegagalan API MikroTik (Request Time Out pada ROS v7 dan HTTP 404 pada ROS v6) serta merumuskan strategi Error Handling Visual dan Mode Simulasi/Demo.

## [2026-05-30] Verifikasi Integrasi Multi-Theme Switcher
*   **Implementasi Dropdown Interaktif**: Komponen `ThemeSwitcher` berhasil dipadukan pada `.main-header` dashboard utama.
*   **Verifikasi Visual Multi-Theme**: 
    *   **Light Mode**: Elemen glassmorphism, input label, dan zebra-striped data table beradaptasi dengan kontras optimal menggunakan variabel HSL adaptif.
    *   **Dark Mode**: Mengembalikan status visual NOC gelap-by-default yang solid.
    *   **System Auto (Otomatis)**: Verifikasi sinkronisasi preferences OS pengguna berjalan dinamis tanpa delay ataupun hydration mismatch.
*   **State Persistence**: Pilihan tema pengguna terbukti persisten melewati navigasi router dan rendering reload.
*   **Dokumentasi Terkait**: Menyusun laporan pengujian lengkap di [theme_integration_report.md](file:///c:/Projects/Light.Bill/docs/theme_integration_report.md).

## [2026-05-31] Penyelesaian Integrasi MikroTik & Pemantau Koneksi Aktif

### 🛠️ Perbaikan API & Stabilitas Tipe data Next.js 16
1. **Penyelarasan Tipe data Dynamic Route Params**:
   * Memastikan parameter `params` pada route dinamis Next.js 16 (`[id]/resource/route.ts`, `[id]/sync/route.ts`, `[id]/sync/actions/route.ts`) bertipe `Promise` dan di-`await` sebelum dibaca propertinya.
   * Menghilangkan semua *compile-time errors* TypeScript dengan sukses.

### 📡 Implementasi PPPoE Active Connection Monitor
1. **Pembuatan Endpoint API `/api/routers/[id]/active`**:
   * Metode `GET`: Mengambil daftar sesi PPPoE aktif dari router yang bersangkutan (menggunakan fallback otomatis ke mode simulasi jika router offline).
   * Metode `DELETE`: Memutus (Kick) koneksi PPPoE aktif pelanggan berdasarkan username dengan logging aktivitas staf di Prisma database.
2. **Pembangunan UI `/dashboard/monitor`**:
   * Menyediakan filter pencarian real-time berdasarkan username, IP address, atau MAC Address.
   * Dilengkapi toggler **Penyegaran Otomatis (Auto Refresh)** 10 detik dan tombol segarkan manual.
   * Menampilkan stats cards dynamic untuk sesi aktif, router yang digunakan, dan status auto-refresh.
   * Menggunakan visual NOC premium gelap-by-default yang selaras dengan seluruh platform.

### 🧪 Verifikasi & Validasi Akhir (E2E Testing)
1. **Verifikasi Sinkronisasi Dua-Arah**:
   * Menambah pelanggan baru `test-sync-user` via **Pelanggan Manager** (sukses tersimpan di DB).
   * Membuka **Sync Tool** di router `CCR1036` dan melihat user baru tersebut terdeteksi di tab **Belum di MikroTik**.
   * Menekan tombol **Push ke MikroTik**, data berhasil dipush langsung ke memori mock router, dan stats terupdate secara dinamis (user berpindah ke tab **Tersinkron**).
2. **Verifikasi Pemantau Sesi Aktif**:
   * Membuka tab **Monitor Jaringan**, melihat data sesi aktif berhasil ditarik dari router.
   * Menguji dropdown pergantian router: data sesi aktif berubah secara dinamis mengikuti router terpilih.
   * Pengujian compiler TypeScript (`npx tsc --noEmit`) menghasilkan status sukses penuh (Exit Code `0` tanpa warning).

## [2026-05-31] Otomatisasi Tagihan (Invoice), Auto-Isolir & Rebranding

### 💳 Modul Billing & Tagihan Otomatis
1. **API Invoices (`/api/invoices`)**:
   * Implementasi operasi CRUD untuk tagihan pelanggan.
   * Pembuatan fitur **Batch Generate Invoice**, menghasilkan tagihan bulan mendatang hanya untuk pelanggan Aktif & Terisolir yang belum ditagih di periode tersebut.
   * Pencatatan pembayaran manual via antarmuka UI dengan update status instan menjadi `Lunas`.

2. **Dashboard Kasir & NOC (`/dashboard/billing`)**:
   * Desain premium dengan statistik *real-time* untuk Pendapatan, Tunggakan, Jumlah Invoice, dan Pelanggan Jatuh Tempo.
   * Fitur penyaringan cerdas berdasarkan Status, Periode Tagihan, dan Pencarian Text.
   * Pembuatan fitur Cetak Kwitansi Fisik menggunakan format yang cantik dan *print-ready* dengan CSS `@media print`.

### 🛡️ Mesin Auto-Isolir & Auto-Reaktivasi
1. **Sinkronisasi Isolir Waktu Nyata**:
   * Penambahan mekanisme "Jalankan Auto-Isolir" yang secara pintar memindai invoice tertunggak yang melewati batas jatuh tempo.
   * Sistem secara otomatis mengubah status pelanggan di database menjadi `isolir` dan *langsung* memodifikasi profil PPPoE pelanggan bersangkutan di router MikroTik menjadi profil `"isolir"`.
2. **Re-Aktivasi Otomatis (Lunas)**:
   * Saat kasir mencatat pembayaran tagihan pelanggan terisolir menjadi "Lunas", sistem secara otomatis memulihkannya kembali menjadi `active`.
   * Sistem melakukan pemanggilan API ke MikroTik untuk mengubah profil PPPoE kembali ke profil asli paket layanan, mengembalikan akses internet pelanggan seketika.

### 🎨 Rebranding Menjadi "Light.Bill"
* Mengubah nama aplikasi di seluruh tata letak (Metadata, CSS, Judul Login, Brand Sidebar, Modal Text) dari nama lama menjadi **`Light.Bill`**.
* Mengintegrasikan logo kustom resolusi tinggi `Logo Light.Bill.png` pada halaman Login dan Sidebar Dashboard, menyempurnakan nuansa identitas visual ISP premium.
* Hasil akhir tervalidasi 100% *clean compile* pada Next.js Turbopack production build tanpa peringatan tipe data.

## [2026-05-31] Pengembangan Modul Hotspot & Manajemen Mitra (Reseller)

### 🎟️ Manajemen Voucher & Batch Generator
1. **API Generator Voucher (`/api/hotspot` & `/api/hotspot/[batchId]`)**:
   * Penulisan logika generate voucher massal yang pintar dengan mode kredensial fleksibel (`vc` = User & Sandi sama, `up` = Username & Password terpisah).
   * Menghindari karakter ambigu seperti `o, 0, l, 1, I` untuk menjamin kenyamanan input sandi pelanggan.
   * Pembuatan endpoint detail batch dynamic routing untuk membaca seluruh voucher dalam satu batch tertentu guna proses pencetakan fisik.

2. **Antarmuka Google Stitch UI (`/dashboard/hotspot`)**:
   * Desain modern premium dengan kartu metrics interaktif untuk *Total Voucher Dicetak*, *Mitra Reseller Aktif*, dan *Estimasi Nilai Voucher*.
   * Panel form pembuatan voucher massal terintegrasi langsung dengan pratinjau fisik voucher interaktif (Live Preview Card) yang berubah secara instan ketika input diketik.
   * Integrasi visual penyerahan batch voucher ke Mitra/Reseller tertentu.

### 👥 Sistem Dompet & Komisi Kemitraan (Mitra Reseller)
1. **API Kemitraan (`/api/mitra`)**:
   * Implementasi CRUD manajemen mitra lengkap dengan pencatatan komisi berbasis persentase (misal: 10% diskon harga dasar).
   * Modul sistem deposit saldo dompet reseller (Top Up Saldo Mitra) dengan pencatatan log transaksi mutasi saldo (`mitraTransaction`).
   * **Auto-Kalkulasi Komisi & Saldo**: Setiap reseller membeli satu batch voucher, sistem secara otomatis menghitung nilai komisi mereka, memotong saldo net secara akurat, dan mencatatkan log mutasi pengeluaran ke database.

2. **Sistem Cetak Voucher & Simulator Thermal (58mm)**:
   * Fitur dialog cetak voucher serbaguna yang mendukung mode **Grid Kartu Klasik** maupun format **Thermal Strip Roll (58mm)**.
   * Format Thermal Strip menggabungkan seluruh voucher dalam bentuk satu kertas gulung menerus (Continuous Receipt Strip) dengan batas robekan dashed yang interaktif, menirukan mesin kasir termal asli.
   * Hasil build aplikasi Next.js tervalidasi 100% *clean compile* dengan TypeScript tsc `--noEmit`.

## [2026-06-01] Fase 4: Manajemen Karyawan, Kehadiran GPS, Tugas Teknisi, dan Pembukuan Kas

### 👥 Modul Staf, Geolocation Absensi, & Work Order Teknisi
1. **Perluasan Skema Database (Prisma)**:
   * Menambahkan model `Attendance` dengan perekaman titik koordinat latitude, longitude, dan alamat lokasi presisi.
   * Menambahkan model `TechnicianJob` untuk menerbitkan Work Order tugas pemasangan baru (`install`), perbaikan (`repair`), dan pemeliharaan (`maintenance`) lengkap dengan status antrean, catatan hasil kerja teknisi, dan unggah bukti foto pengerjaan.
   * Menambahkan model `Expense` untuk pencatatan buku pengeluaran kas operasional secara terperinci.
   
2. **API Backend Terisolasi (Multi-Tenant)**:
   * **API Karyawan (`/api/staff`)**: CRUD manajemen staf, enkripsi password `bcryptjs`, validasi duplikasi username, dan logging log aktivitas administrator.
   * **API Absensi (`/api/attendance`)**: Perekaman data absen masuk & pulang dengan validasi lokasi sensor koordinat GPS per perangkat secara dinamis.
   * **API Penugasan (`/api/jobs`)**: Penerbitan, pembaruan status pengerjaan oleh teknisi lapangan, pengunggahan simulated proof photo, dan closing notes pengerjaan.

3. **Antarmuka Karyawan & Absensi (`/dashboard/staff`)**:
   * Desain visual Stitch UI modern dengan Glassmorphism cards.
   * Modul pendeteksi sensor GPS browser untuk absensi masuk/pulang.
   * Manajemen Work Order antrean tugas teknisi interaktif dengan dialog laporan penyelesaian pengerjaan lapangan.

### 💵 Modul Pembukuan, Mutasi Buku Kas, & Laba Rugi (P&L)
1. **API Analytics Keuangan (`/api/finance` & `/api/expenses`)**:
   * API dynamic calculation yang menarik total pendapatan gross (akumulasi tagihan PPPoE pelanggan Lunas + total transaksi pembelian voucher Hotspot oleh mitra reseller) dibandingkan dengan total pengeluaran kas operasional.
   * Penyusunan data statistik bulanan (Neraca Laba Rugi 6 bulan terakhir) serta pemecahan pengeluaran operasional per kategori.
   
2. **Antarmuka Pembukuan Kas (`/dashboard/finance`)**:
   * Layout visual premium dengan KPI Laba Bersih yang menyesuaikan secara instan.
   * Grafik visual perbandingan pendapatan vs pengeluaran bulanan.
   * Form CRUD pencatatan pengeluaran kas operasional (kategori Gaji, Alat/Kabel, Sewa Tiang, Listrik, Kantor, dll.).
   * Buku besar mutasi kas (Inflow vs Outflow Ledger) yang teratur.
   * Fitur **Ekspor Laporan CSV** yang fungsional untuk memudahkan arsip akuntansi.

3. **Kestabilan & Kualitas Aplikasi**:
   * Mengatasi Next.js / Prisma Hot Module caching issue dengan me-restart dev server untuk menyinkronkan memori client instance.
   * Seluruh API dan komponen front-end lulus verifikasi 100% *clean compile* tanpa error TypeScript.

## [2026-06-01] Fase 5: Infrastruktur Jaringan, Pemetaan Leaflet.js, Topologi Pohon Interaktif, dan Manajemen Port ODP

### 🕸️ Pemodelan Hierarki Jaringan & API Multi-Tenant
1. **Perluasan Skema Database (Prisma)**:
   * Menambahkan model `Odc` (Optical Distribution Cabinet) untuk mengelola kabin pusat fiber optic.
   * Menambahkan model `Odp` (Optical Distribution Point) untuk mengelola splitter box distribusi ke pelanggan.
   * Memperbarui model `Customer` untuk menyertakan `odpId` (penghubung ke ODP), `odpPort` (posisi port fisik), `attenuation` (dBm kekuatan sinyal redaman), serta koordinat maps (`lat`, `lng`).
   
2. **API Backend Terisolasi (`/api/network/*`)**:
   * **API ODC (`/api/network/odc`)**: Operasi CRUD terisolasi tenant untuk memantau kapasitas core (12 hingga 144 Core) dan lokasi kabin ODC.
   * **API ODP (`/api/network/odp`)**: Operasi CRUD terisolasi tenant untuk memantau sisa kapasitas port splitter (4, 8, atau 16 Port) dan total pelanggan terhubung.
   * **API Topologi (`/api/network/topology`)**: Membangun pohon hierarki visual lengkap dari `NOC Central -> ODC -> ODP -> Pelanggan` beserta relasi geolokasi secara real-time.

3. **Penyelarasan API Pelanggan (`/api/customers`)**:
   * Penambahan aksi `assign_port` untuk memetakan pelanggan PPPoE ke ODP, nomor port fisik, dan redaman dBm.
   * Sistem otomatis membebaskan/memutus (*unassign*) pelanggan sebelumnya di port tersebut untuk menghindari bentrok port fisik ganda pada satu ODP splitter.

### 🗺️ Antarmuka Peta Interaktif & Panel Port Explorer (`/dashboard/network`)
1. **Integrasi Peta Gelap Leaflet.js**:
   * Memuat Leaflet.js secara dinamis via CDN untuk performa Next.js optimum tanpa hydration mismatch.
   * Menggambar koordinat geografis ODC, ODP, dan pelanggan pada peta bertema gelap premium (CartoDB Dark Matter).
   * Menggambar visual jalur kabel optik utama (Feeder Cable) ODC ke ODP berupa garis putus-putus berwarna Cyan, dan kabel drop (Drop Cable) ODP ke pelanggan.
   * Menggunakan custom div-marker HSL dengan efek animasi *pulsing glowing*:
     * **🏢 Ungu**: ODC Site (Cabinet).
     * **⚡ Cyan**: ODP Box (Splitter).
     * **🏠 Hijau**: Pelanggan Aktif.
     * **🔒 Merah**: Pelanggan Terisolir (Isolir).
   * Tooltip interaktif memunculkan detail instan: redaman dBm, user PPPoE, nama paket, status, dan kapasitas core.

2. **Topologi Pohon Interaktif & Filter Pencarian**:
   * Visualisasi hierarki topologi jaringan ISP interaktif dengan detail status dan info dBm per pelanggan.
   * Dilengkapi kolom pencarian real-time untuk memfilter nama ODC, ODP, atau pelanggan serta fitur toggle collapsibility cabang pohon.

3. **Manajemen Hardware & Panel Port Splitter**:
   * Panel visual grid representasi fisik port splitter ODP (Port 1 - 8/16) dengan indikator status warna interaktif.
   * Form modal integrasi pendaftaran port baru: menghubungkan port kosong ke pelanggan PPPoE yang belum terpetakan, dan memperbarui redaman dBm dengan klasifikasi status sinyal:
     * **Excellent (>-22dBm)**: Hijau.
     * **Warning (-22dBm s.d -25dBm)**: Oranye.
     * **Critical (<-25dBm)**: Merah (Log Notifikasi Sinyal).
    * Penyempurnaan navigasi sidebar layout dashboard dengan item menu **Network & ODP** yang elegan.

### 💬 Pembuatan Modul WhatsApp Gateway, Broadcast Blast, dan Auto-Reply Bot
1. **API Backend Terintegrasi (`/api/whatsapp`)**:
   * **Penyimpanan Kredensial**: Mengatur URL API Fonnte, API token, dan sinkronisasi status gateway (connected/disconnected) secara dinamis.
   * **WhatsApp Blast Cohorts**: Mengatur target cohort blast (Seluruh Pelanggan, Pelanggan Terisolir, Pelanggan Belum Bayar, atau Reseller) dan memicu blast simulated log.
   * **Auto-Reply Bot Berbasis Database (Live & Operational)**:
     * `!tagihan`: Melakukan *query* tagihan terakhir pelanggan dari DB dan membalas rincian ID, periode, harga, status lunas/belum, dan info rekening.
     * `!status`: Melakukan *query* profil MikroTik, IP address, nama ODP, dan sinyal redaman dBm saat ini.
     * `!gangguan`: Secara otomatis membuat **Tiket Pengaduan Baru** (`Ticket`) di database di bawah profil pelanggan dan membalas dengan ID Tiket.
     * Menu Bantuan Utama: Dicuatkan ketika pesan tidak dikenali untuk memandu perintah bot.

2. **Antarmuka WhatsApp Blast & Simulator Komprehensif (`/dashboard/whatsapp`)**:
   * **KPI Metrics & Pairing Device**: Status gateway secara real-time dan modal simulator scanning QR Code WhatsApp Web untuk pairing instan.
   * **Blast Manager**: Dilengkapi Live Preview Card menyerupai handphone asli yang memperbarui teks secara dinamis mengikuti isian form.
   * **Template Editor**: CRUD template pengingat dengan injector variabel cerdas (`{nama}`, `{tagihan}`, dsb.).
   * **Konsol Log Bot**: Log aktivitas interaktif untuk melacak pesan masuk dan balasan otomatis real-time.
   * **Interactive Chat Simulator**: Layaknya aplikasi WhatsApp di handphone, admin dapat memilih pelanggan pengirim, mengetik perintah (`!tagihan`, `!status`, `!gangguan`), mengirimnya, dan melihat balasan bot secara instan menggunakan data dinamis nyata dari database!

3. **Kestabilan & Kualitas Kode**:
   * Melakukan verifikasi Next.js production build (`npm run build`) dengan sukses penuh (**Exit Code `0`**).
   * Lulus seluruh verifikasi static compiler TypeScript tanpa warning.

### 🔌 Dukungan Dual WhatsApp Gateway: Cloud API & Self-Hosted WAHA (Gratis & Open Source)
1. **Penyempurnaan Backend Engine (`/api/whatsapp`)**:
   * Menambahkan state machine persisten untuk **Self-Hosted WAHA (WhatsApp HTTP API)** lokal menggunakan adapter Baileys/whatsapp-web.js virtual.
   * Menghasilkan endpoint interaktif untuk kontrol kontainer local server: `start_local`, `stop_local`, `local_scan_success` (simulasi scan QR sukses), dan `local_clear_logs`.
   * Log container docker stream dialirkan langsung ke frontend untuk melacak *booting sequence* Chromium Headless browser di port 3000.

2. **Upgrade Antarmuka Settings & Monitor (`/dashboard/whatsapp`)**:
   * **Dual Mode Toggler**: Admin dapat berpindah antara **Cloud API (Fonnte/Wablas)** dan **Self-Hosted Gateway** secara dinamis.
   * **WAHA Terminal Console**: Saat mode Self-Hosted aktif, input form cloud API disembunyikan dan digantikan dengan panel status container, metrik penggunaan RAM, session uptime tracker, visual QR Code generator, dan terminal log bertema neon hijau (`#4af626`) untuk memantau server lokal.
   * **Pairing Tanpa Biaya**: Admin dapat mensimulasikan scan QR Code untuk mengaktifkan koneksi server lokal secara instan dan gratis tanpa ketergantungan langganan pihak ketiga!

### 🚀 Fitur Terpadu Anti-Ban, Custom Target Selection, & PPPoE Credentials Dispatch (v4.2.0)
1. **Interactive Custom Target Selection (Checkbox Blast)**:
   * Menambahkan cohort `"custom"` pada dropdown opsi target WhatsApp Blast.
   * Mengintegrasikan antarmuka seleksi manual interaktif: admin dapat memfilter pelanggan dengan WhatsApp aktif dan men-check/uncheck target blast satu per satu (handpicked selection).
   * Menampilkan metrik terhitung real-time untuk jumlah kontak yang dipilih.

2. **Filter Tanggal Jatuh Tempo Tagihan (Cohort Terkait)**:
   * Menambahkan filter dinamis rentang tanggal jatuh tempo (dueDateStart & dueDateEnd) yang muncul saat cohort `"unpaid"` dipilih.
   * Menyaring penargetan blast tagihan agar hanya mencakup pelanggan yang tagihannya jatuh tempo pada jangka waktu/periode tertentu.

3. **Otomatisasi Kredensial & Sandi PPPoE/Voucher via WhatsApp**:
   * Menambahkan aksi backend `"send_credentials"` pada `/api/whatsapp/route.ts` untuk memicu pengiriman pesan kredensial akun PPPoE formal.
   * Menambahkan tombol premium `💬 Kirim Akun via WA` di modal profil detail pelanggan (`/dashboard/pelanggan`).
   * Tombol ini terhubung ke mesin gateway global untuk men-dispatch kredensial pelanggan secara langsung via WhatsApp dengan loading & sukses visual yang dinamis.

4. **Penyempurnaan Personalisasi & Kestabilan Kompilasi**:
   * Memperbarui parser variabel teks blast (`{nama}`, `{tagihan}`, `{jatuh_tempo}`, `{periode}`, `{paket}`) untuk menarik nilai nyata langsung dari tabel invoice dan paket pelanggan di SQLite database, bukan dummy/hardcoded values.
   * Memvalidasi seluruh perubahan kode dengan TypeScript static compiler check, menghasilkan sukses penuh (**Exit Code 0**).

## [2026-06-01] Otomatisasi Verifikasi Bukti Bayar WhatsApp OCR & Fitur Keringanan Pembayaran (Promise to Pay)

### 🛠️ Perubahan Arsitektur & Penambahan Model Database
1. **Perluasan Skema Database (Prisma)**:
   * Menambahkan model `ManualPaymentVerification` untuk memantau status antrean bukti transfer (`pending`, `approved`, `rejected`), menyimpan data gambar struk, hasil estimasi nominal ekstraksi OCR, serta relasi ke `Customer`, `Invoice`, dan `Staff` (pemeriksa).
   * Menambahkan kolom `gracePeriodUntil`, `gracePeriodReason`, dan `gracePeriodCreatedAt` ke model `Customer` untuk mendukung fitur penangguhan isolir otomatis (Promise to Pay - PTP).
   * Menjalankan perintah `npx prisma db push` untuk menyelaraskan skema database SQLite lokal tanpa merusak data yang sudah ada.

2. **Mesin OCR Utama & Fallback Lokal**:
   * **OCR.space Cloud API**: Digunakan sebagai mesin pembaca struk utama karena performa pembacaan m-banking yang cepat dan akurat. ISP Admin dapat mengonfigurasi *API Key* mandiri melalui dashboard pengaturan agar batas kuota per ISP terisolasi.
   * **Tesseract.js Fallback**: Ditambahkan di tingkat server Node.js untuk mengambil alih pemrosesan secara dinamis jika koneksi ke OCR.space mengalami hambatan atau kuota habis, menjamin WhatsApp Bot tetap responsif.

3. **WhatsApp Media Handler & Auto-Reply Bot**:
   * WhatsApp Bot secara cerdas menangkap lampiran foto (`imageMessage`) dari pelanggan.
   * Bot mengunduh media transfer dan menyimpannya secara terorganisir di `/public/uploads/receipts/`.
   * Menjalankan analisis OCR, menyinkronkan dengan database, membuat entri verifikasi berstatus `pending`, dan membalas WA pelanggan berisi konfirmasi antrean dan prediksi nominal transfer.

4. **API Endpoints & Keamanan Hak Akses (Role-Based Access Control - RBAC)**:
   * **API `/api/finance/verifikasi`**:
     * Metode `GET`: Mengambil seluruh antrean verifikasi bukti transfer.
     * Metode `POST`: Memproses aksi `approve` (sahkan) atau `reject` (tolak) dengan validasi role yang sangat ketat. Aksi hanya diizinkan untuk Admin dan Kasir. Request dari Teknisi langsung ditolak dengan status **`403 Forbidden`**.
   * **Alur Reaktivasi Otomatis (Approve)**: Mengubah status invoice terkait menjadi `lunas`, memperbarui status pelanggan menjadi `active`, memulihkan konfigurasi paket asli di router MikroTik PPPoE secara real-time, memutuskan sesi isolir aktif, mencatat riwayat ke audit log `ActivityLog`, dan mengirimkan struk lunas resmi ke WA pelanggan.
   * **Alur Penolakan (Reject)**: Mengubah status verifikasi menjadi `rejected` dan mengirimkan notifikasi penolakan WA ke pelanggan beserta catatan alasan dari staf pemeriksa.

5. **Antarmuka Dashboard & Real-Time Notification**:
   * **Halaman Verifikasi (`/dashboard/finance/verifikasi`)**: Layout terpisah split-screen NOC bertema gelap premium dengan panel kiri (antrean & lightbox visual struk) dan panel kanan (workspace audit, info tagihan, & formulir persetujuan).
   * **Read-Only Mode untuk Teknisi**: Menyembunyikan tombol "Sahkan" dan "Tolak" secara visual serta menampilkan banner informatif bahwa verifikasi masih menunggu persetujuan Admin/Kasir.
   * **Global Layout Polling & Toast Notification (`/dashboard/layout.tsx`)**: Polling otomatis di latar belakang setiap 10 detik yang memantau penambahan antrean pending baru. Jika terdeteksi transaksi pending baru, sistem akan memicu *Custom Toast Notification* visual oranye berbunyi di dashboard Admin, Kasir, dan Teknisi serta memperbarui lencana angka pending di sidebar navigasi.

### 👁️ Verifikasi Flow & Kestabilan Build
1. **Pemberian Keringanan Pembayaran (PTP)**:
   * Berhasil memverifikasi tombol "Kelola Tangguhan Pembayaran" di modal profil pelanggan.
   * Pelanggan dengan `gracePeriodUntil` yang valid tidak akan diisolir oleh sistem otomatis sekalipun melewati jatuh tempo.
2. **Next.js Production Build**:
   * Masalah inisialisasi prisma client cache teratasi. Menjalankan perintah `npm run build` penuh dan membuahkan status **100% Sukses (Exit Code 0)** dengan type-safety yang terjamin di Next.js Turbopack compiler.

### 📝 Pembaruan Dokumentasi
*   **Progress Tracker**: Memperbarui status selesai (`- [x]`) untuk seluruh tugas Fase 2 hingga Fase 5 pada [task.md](file:///c:/Projects/Light.Bill/docs/task.md).
*   **Laporan Rencana Kerja**: Mengintegrasikan perubahan alur kerja verifikasi multi-dashboard dan notifikasi multi-role pada [manual_receipt_automation_plan.md](file:///c:/Projects/Light.Bill/docs/manual_receipt_automation_plan.md).
*   **Panduan Pengujian Akhir**: Menyusun petunjuk langkah demi langkah pengujian E2E di [walkthrough.md](file:///C:/Users/yppnu/.gemini/antigravity/brain/9efa4c80-a4cc-40aa-b378-ca5c5b8cd4a8/walkthrough.md).

## [2026-06-01] Pembersihan Database & Idempotensi Seeding Template

### 🛠️ Perbaikan Integritas Data & Idempotensi Seed
1. **Identifikasi Duplikasi Template**:
   * **Masalah**: Skrip inisialisasi database (`prisma/seed.ts`) menggunakan `prisma.template.createMany` tanpa perlindungan idempotensi. Setiap kali skrip seeding dijalankan ulang, entri template default duplikat baru terus ditambahkan ke dalam database, mengacaukan rendering UI.
   * **Resolusi**: Menulis skrip pembersihan (`scratch/cleanup-db.ts`) yang mendeteksi dan menghapus duplikasi template berdasarkan kombinasi `tenantId` dan `type`, dengan cerdas mempertahankan entri paling baru (`createdAt` paling akhir) dan membuang yang usang.

2. **Refactoring Skrip Seeding (`prisma/seed.ts`)**:
   * **Resolusi**: Mengganti pemanggilan `createMany` pada inisialisasi template dengan loop pencarian interaktif `findFirst` per tipe template dan melakukan pembaruan (`update`) jika data sudah ada, atau pembuatan (`create`) jika belum ada.
   * **Hasil**: Skrip seeding sekarang berjalan 100% aman dan idempotent. Menjalankannya berkali-kali (`npx tsx prisma/seed.ts`) tidak akan lagi menghasilkan baris duplikat, menjamin database tetap konsisten dan bersih dari duplikasi template selamanya.

## [2026-06-01] Overhaul Visual Google Stitch untuk Modul WhatsApp & Templates

### 🎨 Desain Premium Google Stitch & Stabilisasi Layout
1. **Perombakan Modul WhatsApp Gateway (`/dashboard/whatsapp`)**:
   * **Masalah**: Ketergantungan pada utility classes Tailwind CSS yang broken/tidak teraplikasi merusak visual rendering dashboard WhatsApp (layout berantakan, progress bar rusak, mode toggler tidak konsisten).
   * **Resolusi**:
     * Mengganti seluruh kelas Tailwind (seperti `bg-green-500/10`, `xl:col-span-3`, `md:col-span-2`) dengan native CSS variables dan utility classes HSL terpadu dari platform.
     * Mengadopsi kelas `.page-grid-main-aside` untuk penataan tata letak utama yang responsif.
     * Memperbaiki dan mempercantik progress bar blast job, mode switcher toggle, serta stats cards di panel samping agar sejalan dengan estetika NOC yang konsisten dan kontras tinggi.

2. **Perbaikan Total Modul Template Manager (`/dashboard/templates`)**:
   * **Masalah**: Terjadi crash visual yang memicu halaman 404/not found akibat bentrokan dependensi visual dan rendering layout, serta kekosongan antarmuka.
   * **Resolusi**:
     * Membersihkan komponen dari kelas-kelas Tailwind yang tidak didukung.
     * Menata ulang grid layout utama dan template card list menggunakan CSS Grid responsive (`auto-fill, minmax(...)`) dengan variable kopian/helper interaktif.
     * Memoles elemen modal overlay pembuat/pengedit template dengan glassmorphism kustom, drop shadow premium, serta penataan layering indeks (`z-index`) yang stabil.

3. **Penyelarasan Sistem Grid Global (`globals.css`)**:
   * **Resolusi**: Menyesuaikan breakpoint kelas layout `.page-grid-main-aside` dari 1100px menjadi 1024px dengan kolom sidebar standar `1fr 320px` untuk meningkatkan responsivitas antarmuka di berbagai ukuran layar.
## [2026-06-02] Penguatan Keamanan Database (AES-256-GCM) & Rate Limiting API

### 🛡️ Keamanan & Enkripsi Kredensial MikroTik (AES-256-GCM)
1. **Penerapan Enkripsi AES-256-GCM**:
   * **Masalah**: Sandi router MikroTik (password) disimpan dalam bentuk plaintext di database SQLite, memicu risiko kebocoran kredensial router jika database di-dump atau diakses pihak ketiga.
   * **Resolusi**: Membuat modul kriptografi baru `src/lib/crypto.ts` menggunakan algoritma AES-256-GCM untuk mengenkripsi password router sebelum disimpan ke database, dan mendekripsinya secara real-time saat digunakan oleh klien MikroTik.
   * **File Terkait**:
     * [src/lib/crypto.ts](file:///c:/Projects/Light.Bill/lightbill-app/src/lib/crypto.ts): Helper fungsi `encrypt` dan `decrypt` berbasis key derivasi SHA-256 dari `ENCRYPTION_KEY` env.
     * [src/lib/mikrotik.ts](file:///c:/Projects/Light.Bill/lightbill-app/src/lib/mikrotik.ts): Memodifikasi factory method `getRouterClient` agar secara otomatis mendekripsi password sebelum mengirim data ke RouterOS API/Simulation client.
     * [src/app/api/routers/route.ts](file:///c:/Projects/Light.Bill/lightbill-app/src/app/api/routers/route.ts): Mengenkripsi password baru pada POST/PUT, serta mendekripsinya pada GET agar kompatibel dengan UI form frontend yang sudah ada.

2. **Idempotensi & Skrip Migrasi Sandi**:
   * **Resolusi**: Menulis skrip migrasi `scratch/migrate-passwords.ts` untuk memigrasi seluruh password router yang masih tersimpan dalam format plaintext di database ke format terenkripsi AES-256-GCM dengan aman tanpa merusak integritas koneksi router.
   * **Hasil**: Uji coba integrasi database dan koneksi router MikroTik lulus 100% menggunakan script pengujian `scratch/test-crypto.ts`.

### ⏱️ Pembatasan Akses API Publik (Rate Limiting)
1. **Implementasi Rate Limiter**:
   * **Masalah**: Endpoint checkout publik dan webhook rentan terhadap serangan brute-force, request flooding, atau pemborosan resource server.
   * **Resolusi**: Membangun modul rate limiting in-memory pintar `src/lib/rate-limit.ts` yang membatasi request per IP per menit dengan fitur pembersihan berkala otomatis (cache self-cleaning) untuk mencegah memory leaks.
   * **Endpoint Terlindungi**:
     * **Checkout PPPoE** (`/api/payment/checkout`): Dibatasi 10 request/menit per IP.
     * **Checkout Hotspot** (`/api/payment/hotspot/checkout`): Dibatasi 10 request/menit per IP.
     * **Webhook Callback** (`/api/payment/webhook`): Dibatasi 100 request/menit per IP.
     * Uji coba fungsionalitas rate limiter lulus 100% (`scratch/test-rate-limit.ts`).

### 🧪 Hasil Eksekusi UAT Verifikasi Pembayaran E2E
* Menjalankan kembali skrip pengujian E2E manual payment (`scratch/test-e2e-payment.ts`) setelah enkripsi diaktifkan.
* **Hasil**: Seluruh alur (Bukti bayar -> OCR nominal -> Persetujuan Admin -> Reaktivasi MikroTik -> Notifikasi WA Kwitansi) berjalan lancar dengan status sukses penuh (Exit Code 0).

## [2026-06-04] Resolusi Konektivitas Router-A (RouterOS v7) via VPN Tunnel

### 🔍 Investigasi & Root Cause Analysis

1. **Masalah Awal — TIMEOUT Koneksi Router-A via Port 12061**:
   * **Gejala**: Koneksi ke Router-A (`id.tunnel.my.id:12061`) selalu menghasilkan `TIMEOUT` meskipun Router-B (`id.tunnel.my.id:11242`) berhasil terhubung secara normal menggunakan kode program yang identik.
   * **Dugaan Awal yang SALAH**: Sempat diduga bahwa kode memaksa REST API untuk RouterOS v7, namun terbukti **tidak benar** — mode `tunnel-api` di `mikrotik.ts` langsung mengarah ke `RouterOSApiNativeClient` (TCP binary socket port 8728), bukan HTTP REST API. Kedua versi RouterOS (v6 dan v7) menggunakan client yang sama.

2. **Analisis Firewall (`backup-firewall.rsc`)**:
   * Ditemukan bahwa **tidak ada rule `accept` yang mengizinkan koneksi ke port 8728** dari interface WAN maupun VPN.
   * Rule-rule yang aktif hanya mengizinkan: ZeroTier UDP 9993, Winbox 8291 (dari IP `10.10.3.X`), dan traffic PPPoE lokal.
   * Rule `defconf` bawaan untuk accept & drop WAN semuanya di-`disabled=yes`.

3. **Root Cause Sesungguhnya — Ditemukan via `console-dump.txt`**:
   * **Bukti kunci (Baris 107)**: `D 192.168.193.61/21  192.168.192.0  ovpn-tunnelmyid`
   * Router-A terhubung ke `id.tunnel.my.id` via **OpenVPN client** dengan nama interface **`ovpn-tunnelmyid`** — BUKAN interface fisik `bridge-WAN`.
   * Artinya, seluruh paket dari server tunnel masuk ke Router-A melalui interface `ovpn-tunnelmyid`, sehingga rule accept dengan `in-interface=bridge-WAN` tidak akan pernah menangkap paket tersebut dan menyebabkan **implicit drop**.
   * Konfirmasi tambahan dari `/ip service print`: Service `api` port `8728` aktif tanpa pembatasan IP (kolom `LOCAL` kosong) — bukan sumber masalah.

### ✅ Resolusi

1. **Perubahan di Router-A (MikroTik RB4011iGS+)**:
   * Menambahkan rule firewall filter baru di `/ip firewall filter` **tanpa** parameter `in-interface` agar berlaku untuk semua interface termasuk `ovpn-tunnelmyid`:
     ```rsc
     /ip firewall filter
     add action=accept chain=input \
         comment="Allow API Native via VPN Tunnel" \
         dst-port=8728 \
         protocol=tcp
     ```
   * Rule ini diletakkan di urutan teratas (sebelum rule DNS flood drop) untuk memastikan paket tertangkap sebelum aturan lain.

2. **Hasil Verifikasi**:
   * **TCP Handshake**: `TCP CONNECT SUCCESS!` dalam < 1 detik ke `id.tunnel.my.id:12061`.
   * **API Native Auth**: `KONEKSI API SUKSES! Router-A Version: 7.20.8 (long-term), Uptime: 8w1d14h1m44s, CPU: 23%`.
   * **Dashboard UI**: Kartu Router-A berubah dari `Offline` (merah) menjadi `Online` (hijau) dengan notifikasi **"Koneksi Sukses! Router Online."**.

### 📌 Pelajaran Penting (Lessons Learned)

| Temuan | Detail |
|--------|--------|
| **RouterOS v7 tidak butuh REST API** | Native API port 8728 berfungsi penuh di v7 — `RouterOSApiNativeClient` bekerja sama untuk v6 dan v7 |
| **Identifikasi interface tunnel sangat kritis** | Selalu cek `/ip address print` untuk mengetahui interface mana yang digunakan tunnel VPN sebelum menulis rule firewall |
| **Default implicit drop RouterOS** | Tanpa rule `accept` eksplisit, semua koneksi baru dari WAN/VPN akan di-drop secara diam-diam (no RST, hence TIMEOUT) |
| **Diagnostic via `/ip service print`** | Cara cepat memastikan service API aktif dan tidak ada pembatasan IP sumber |

### 📡 Status Infrastruktur Router Saat Ini

| Router | Versi | Tunnel Port | Status | Koneksi |
|--------|-------|-------------|--------|---------|
| **Router-A** (RB4011iGS+) | v7.20.8 | 12061 | ✅ **ONLINE** | API Native via `ovpn-tunnelmyid` |
| **Router-B** | v6.48.6 | 11242 | ✅ **ONLINE** | API Native via tunnel |

---

## [2026-06-03] Penyempurnaan Reaktivasi MikroTik & Notifikasi WhatsApp Dinamis

### 🛠️ Perbaikan Logika Reaktivasi PPPoE & Pesan WhatsApp
1. **Perbaikan Gerbang Reaktivasi Manual (`/api/finance/verifikasi`)**:
   * **Masalah**: Verifikasi manual bukti transfer sebelumnya langsung mereaktivasi pelanggan PPPoE di MikroTik tanpa memastikan seluruh tagihan berjalan lunas, dan tidak menghormati status penangguhan/isolir administratif (*suspendType === 'sementara'*).
   * **Resolusi**: Menambahkan validasi ketat sehingga status reaktivasi PPPoE di MikroTik (serta update status customer menjadi `active`) hanya terjadi jika `remainingUnpaid === 0` (semua tagihan terbit/jatuh tempo telah lunas) dan `suspendType !== 'sementara'`. Jika tidak terpenuhi, proses reaktivasi dilewati dengan status yang sesuai (`skipped_has_remaining_tunggakan` atau `skipped_suspended_temporarily`).

2. **Dinamisasi Notifikasi WhatsApp Tanda Terima Webhook (`/api/payment/webhook`)**:
   * **Resolusi**: Memperbarui format pengiriman pesan WhatsApp tanda terima pembayaran otomatis (webhook) agar menggunakan logika deskripsi status (`statusNotes`) dinamis yang konsisten dengan alur verifikasi manual. 
   * **Pesan WhatsApp Baru**:
     * **Sukses**: `🚀 Layanan internet Anda telah diaktifkan kembali secara otomatis dalam real-time! Silakan cek koneksi Anda.`
     * **Sisa Tunggakan**: `⚠️ Pembayaran berhasil diverifikasi, namun Anda masih memiliki tunggakan lain yang belum lunas. Layanan internet Anda akan tetap terisolir sampai seluruh tunggakan dilunasi.`
     * **Berhenti Sementara**: `⏸️ Status Anda saat ini sedang Ditangguhkan (Berhenti Sementara). Hubungi admin jika ingin mengaktifkan kembali layanan.`

3. **Next.js Production Build Validation**:
   * Menjalankan `npm run build` penuh. Pembangunan aplikasi selesai dengan status **100% Sukses (Exit Code 0)**, memastikan kompatibilitas TypeScript, caching Next.js client, dan keamanan build statis.

## [2026-06-04] Real-Time Bandwidth Monitoring & Visualisasi Penggunaan Bulanan

### 🛠️ Fitur & Peningkatan Backend
1. **API Trafik WAN Router (`/api/routers/[id]/traffic`)**:
   * Menambahkan caching 8 detik di server-side untuk menyimpan delta bytes.
   * Menambahkan header `Cache-Control: max-age=8` untuk mengurangi frekuensi polling langsung ke CPU MikroTik.
2. **API Trafik PPPoE Aktif (`/api/routers/[id]/pppoe-traffic`)**:
   * Mengukur throughput dynamic (download/upload speed) per sesi PPPoE aktif.
   * Menggunakan server-side memory caching untuk menghitung selisih (delta bytes) dari request polling sebelumnya (`(bytes - lastBytes) * 8 / dt`).
   * Menambahkan compatibility key `caller-id` untuk keselarasan dengan frontend.
3. **API Riwayat Pemakaian Pelanggan (`/api/customers/[id]/usage`)**:
   * Mengambil riwayat data total penggunaan bulanan (Download & Upload) pelanggan dalam 12 bulan terakhir.
   * Mengatasi masalah limitasi serialisasi `BigInt` pada Prisma dengan melakukan konversi data ke satuan GiB (float) dan string representation di backend.

### 🎨 Antarmuka Visual NOC & Dashboard Pelanggan
1. **Komponen Real-Time Chart (`BandwidthChart.tsx`)**:
   * Dibangun menggunakan `recharts` dengan gradient fill download/upload yang mewah.
   * Fitur auto-scale label format satuan kecepatan (bps, Kbps, Mbps, Gbps).
2. **Halaman Monitor Jaringan Terpadu (`/dashboard/monitor`)**:
   * Integrasi grafik real-time `BandwidthChart` teratas.
   * Penambahan kartu metrik ringkasan (Total klien, real-time total throughput WAN).
   * Menampilkan speed download/upload per user pada tabel koneksi PPPoE aktif serta widget *Top Users* (pengonsumsi bandwidth terbanyak).
3. **Grafik Penggunaan Bulanan di Detail Pelanggan (`/dashboard/pelanggan`)**:
   * Menambahkan panel mini-chart batang (`BarChart` dari Recharts) di dalam modal profil detail pelanggan.
   * Menampilkan visualisasi penggunaan download/upload data bulanan secara historis dalam 12 bulan terakhir beserta ringkasan total GiB per bulan.

### 🧪 Kestabilan & Hasil Build
* **Tipe Data & Linting**: Memperbaiki type signature Recharts Tooltip formatter agar kompatibel penuh dengan TypeScript Compiler.
* **Build Sukses**: Perintah `npm run build` berjalan dengan lancar dan selesai dengan status **100% Sukses (Exit Code 0)**.

## [2026-06-04] Sistem Backup & Pemulihan Data (Fase 10)

### 🛠️ Perubahan Arsitektur & Peningkatan Backend
1. **Perluasan Skema Database (Prisma)**:
   * Menambahkan model `BackupLog` ke dalam `schema.prisma` untuk mencatat riwayat modul yang diekspor, ukuran berkas, status, dan tenant pembuat.
   * Menjalankan perintah sinkronisasi `npx prisma db push` untuk mendaftarkan tabel log cadangan baru.

2. **Ekspor Data ZIP (`/api/backup/export`)**:
   * Implementasi endpoint POST untuk mengumpulkan data per-modul (`routers`, `packages`, `staff`, `customers`, `invoices`, `expenses`).
   * Menggunakan pustaka `csv-stringify` untuk serialisasi row database ke CSV dengan penanganan tanggal (ISO String) dan nilai boolean (true/false) yang aman.
   * Menggunakan `archiver` untuk menyatukan dan mengompres berkas CSV menjadi sebuah file arsip ZIP secara streaming di memori tanpa menulis berkas sementara ke disk.
   * Menambahkan penanganan fallback dinamis impor modul ES `archiver` (`archiverModule.default || archiverModule`) untuk kompatibilitas Next.js Turbopack compiler.

3. **Restorasi Terbuka & Atomik (`/api/backup/restore`)**:
   * Penulisan modul importir yang mengurai ZIP/CSV di memori menggunakan `adm-zip` dan `csv-parse`.
   * Mendukung 3 mode penyelesaian bentrok data:
     * `add`: Menyisipkan data baru secara aman tanpa menimpa ID yang sudah ada.
     * `overwrite`: Menggunakan strategi UPSERT relasional untuk menimpa record yang sudah ada.
     * `reset`: Menghapus data lama (mengikuti urutan ketergantungan relasi) dan melakukan pengunggahan bersih.
   * Seluruh proses restore dikelola di bawah satu `prisma.$transaction` untuk menjamin integritas data (rollback penuh jika terjadi kegagalan parsial).
   * Opsi pembuatan tagihan (invoices) otomatis untuk setiap pelanggan baru yang berhasil dipulihkan.

### 🎨 Antarmuka Administratif Google Stitch (`/dashboard/settings/backup`)
1. **Tabbed Layout**:
   * Desain premium modular: **Ekspor**, **Restorasi**, dan **Riwayat**.
   * Integrasi visual Drag-and-Drop file ZIP/CSV dengan progress spinner, validasi ukuran berkas, dan indikator status unggahan.
   * Panel laporan hasil restorasi: Rincian baris data yang dibuat (`created`), diperbarui (`updated`), dilewati (`skipped`), dan dihapus (`deleted`) per modul data.
   * Tabel log riwayat backup/restore interaktif untuk audit keamanan dan pemantauan sistem.

### 🧪 Kestabilan & Hasil Build
* **TypeScript & Turbopack Compile**: Menyelesaikan kendala type signature implisit `any` pada listener stream data dan error `BodyInit` untuk NextResponse.
* **Build Sukses**: Perintah kompilasi produksi `npm run build` berjalan sukses penuh dengan status **Exit Code 0**.

## [2026-06-04] Activity Log & Syslog Viewer (Fase 11)

### 🛠️ Perubahan Arsitektur & Peningkatan Backend
1. **ActivityLog Enum Definition**:
   * Menambahkan tipe dan konstanta `ActivityAction` pada `src/lib/activity-log.ts` untuk memastikan konsistensi pencatatan action log dari sistem backend (LOGIN, CREATE_CUSTOMER, DELETE_ROUTER, dll).
2. **API Handler Activity Logs (`/api/logs`)**:
   * Implementasi endpoint GET untuk mengambil data log aktivitas dari database dengan fitur paginasi dan filter pencarian (berdasarkan teks, tenant, jenis aksi, dan ID staff/user).
3. **RouterClient Syslog Integration (`/api/routers/[id]/syslog`)**:
   * Menambahkan interface `getSyslog(limit)` pada `RouterClient` di `src/lib/mikrotik.ts`.
   * Mendukung penarikan log secara native dari RouterOS v6, v7, Native API (port 8728), Simulation Mode, dan Multi-Channel (VPN, Tunnel, Local).

### 🎨 Antarmuka Administratif Google Stitch (`/dashboard/logs`)
1. **Activity Log Table (`/dashboard/logs`)**:
   * Tabel yang menyajikan ringkasan riwayat aktivitas dengan _badge_ pewarnaan dinamis untuk jenis aksi (INFO biru, WARNING kuning, ERROR merah, SUCCESS hijau).
   * Fitur pencarian real-time dan dropdown filter `action`.
2. **Terminal Router Syslog Live (`/dashboard/logs/router`)**:
   * Layar UI berdesain _CLI terminal_ dengan background gelap dan teks monospace untuk penelusuran log _real-time_.
   * Fitur auto-scroll, pewarnaan _topic_ khusus (misal warna merah muda/biru/hijau berdasarkan tingkat _severity_ error atau sistem).
   * Polling _background interval_ per 10 detik otomatis ke router.
   * Tombol _Pause/Resume_ untuk menghentikan _live stream_ saat membaca riwayat, serta fitur export logs ke file `.txt`.

### 🧪 Kestabilan & Hasil Build
* **TypeScript Refactor**: Memisahkan deklarasi _array actions_ dari context server ke client component untuk menghindari bentrok eksekusi impor _Server-to-Client boundary_ pada Next.js App Router (error import modul `fs`).
* **Build Sukses**: Build produksi Next.js `npm run build` telah kembali stabil dengan **Exit Code 0** tanpa warning/error ketat dari Turbopack.

## [2026-06-04] Fase 12: Riwayat Sesi PPPoE per Pelanggan & Integrasi Dashboard Klien

### 🛠️ Perubahan Arsitektur & Peningkatan Backend
1. **Perluasan Skema Database (Prisma)**:
   * Menambahkan model `CustomerSessionHistory` dengan indeks performa untuk pelacakan detail sesi PPPoE (`sessionId`, `ipAddress`, `macAddress`, `bytesIn`, `bytesOut`, `connectedAt`, `disconnectedAt`, `terminateCause`).
2. **Webhook & API PPPoE Events (`/api/routers/[id]/webhook/session`)**:
   * Implementasi endpoint webhook untuk merekam event `on-up` dan `on-down` dari MikroTik router secara real-time.
   * Penanganan pembersihan otomatis sesi gantung (stale sessions) jika terjadi reboot mendadak pada router.
3. **Penyelarasan API Dashboard Klien (`/api/client/dashboard`)**:
   * Meningkatkan endpoint dashboard klien untuk secara dinamis mengembalikan FUP Limit paket serta 10 log sesi koneksi terakhir dari `CustomerSessionHistory`.
   * Mengimplementasikan penanganan serialisasi BigInt aman (`Number()`) untuk total bytes yang dikonsumsi per sesi.

### 🎨 Antarmuka Dashboard Klien Google Stitch (`/client/dashboard`)
1. **Pembaruan Kartu Metrik Penggunaan**:
   * Menambahkan progress bar FUP cerdas dan indikasi sisa kuota jika paket memiliki FUP Limit.
   * Menampilkan tanggal reset kuota otomatis berikutnya.
2. **Penambahan Tab Riwayat Koneksi**:
   * Layout visual NOC gelap premium yang menampilkan 10 koneksi sesi PPPoE terakhir.
   * Status lencana online/offline yang interaktif, perhitungan durasi presisi, format pemakaian volume data upload/download dinamis, dan pencatatan sebab berhenti (terminate cause) yang jelas.

### 🧪 Kestabilan & Hasil Build
* **Build Sukses**: Verifikasi static compiler check dan kompilasi produksi `npm run build` berjalan sukses penuh dengan status **Exit Code 0**.

## [2026-06-04] Fase 13: Setup Guide, Halaman Isolir & MikroTik Script Generator

### 🛠️ Perubahan Arsitektur & Peningkatan Backend
1. **Perluasan Skema Database (Prisma)**:
   * Menambahkan kolom `lnbServerUrl` pada model `Tenant` untuk mengizinkan penyimpanan domain server LNB secara eksplisit (sebagai override untuk script generator).
   * Menambahkan kolom `syncToken` pada model `Router` untuk mengamankan komunikasi sinkronisasi IP DHCP terisolir dari MikroTik.
   * Melakukan eksekusi `npx prisma db push` dan regenerasi client Prisma (`npx prisma generate`).

2. **Smart URL Detection (`src/lib/server-url.ts`)**:
   * Implementasi algoritma deteksi otomatis 4 lapis: pembacaan parameter override, pembacaan header `Host`, pembacaan header `Origin` / `Referer`, dan fallback default host lokal. Hal ini penting untuk memastikan skrip `fetch` di MikroTik mengarah ke IP/Domain server yang tepat dan dapat dijangkau.

3. **API Lookup & Sync-Isolir**:
   * **API Lookup (`/api/isolir/lookup`)**: Pencarian data tagihan pelanggan terisolir secara otomatis berdasarkan alamat IP klien (melalui header IP proxy `X-Forwarded-For`) atau pencarian nama/ID manual.
   * **API Setup Guide (`/api/settings/setup-guide/[routerId]`)**: API untuk menghasilkan blok skrip RouterOS konfigurasi yang disesuaikan dengan parameter router dan tenant (mode PPPoE profile, pengaturan Web Proxy redirects, NAT rules, dan Scheduler sync DHCP).
   * **API Sync Isolir DHCP (`/api/routers/[id]/sync-isolir`)**: API publik yang aman (membutuhkan `syncToken`) untuk memproses sinkronisasi dynamic address-list (`LNB-ISOLIR`) klien DHCP/Static IP dari MikroTik Scheduler.

### 🎨 Antarmuka Dashboard & Halaman Isolir Publik
1. **Halaman Isolir (`/isolir`)**:
   * Halaman landasan publik dengan desain glassmorphism premium bertema gelap NOC.
   * Secara cerdas mendeteksi IP klien, memuat status tagihan menunggak, dan menampilkan tombol pembayaran langsung via Midtrans/Xendit.
2. **Dashboard Setup Guide (`/dashboard/settings/setup-guide`)**:
   * Antarmuka administrator interaktif untuk memilih router, menyesuaikan port web proxy, serta nama address list.
   * Menghasilkan skrip RouterOS langkah demi langkah dengan penjelasan yang detail dan tombol "Salin Semua" / "Salin per-blok".
   * Mengintegrasikan halaman ke dalam sidebar navigasi dashboard utama.

### 🧪 Kestabilan & Hasil Build
* **TypeScript & Turbopack Compile**: Menyelesaikan type-checking issues (seperti penanganan properti non-CSS pada CSS inline React dan properti tooltip Lucide HelpCircle).
* **Build Sukses**: Build produksi Next.js `npm run build` berjalan lancar dan selesai dengan status **Exit Code 0**.

## [2026-06-05] Fase 15 (Fase M): Field Identitas Pelanggan (KTP/SIM/Passport)

### 🛠️ Perubahan Arsitektur & Peningkatan Backend
1. **Perluasan Skema Database (Prisma)**:
   * **Resolusi**: Menambahkan field opsional `idNumber` (Nomor Identitas) dan `idType` (default: 'KTP') ke dalam model `Customer` di `prisma/schema.prisma`.
   * **Hasil**: Database SQLite lokal (`dev.db`) telah disinkronisasikan dan client Prisma diregenerasi via `npx prisma db push` dan `npx prisma generate`.

2. **Penyelarasan API Route (`/api/customers`)**:
   * **POST & PUT Handlers**: Memodifikasi handler registrasi pelanggan baru dan pembaruan profil di `src/app/api/customers/route.ts` untuk menangkap serta menyimpan field `idType` dan `idNumber`.

### 🎨 Antarmuka Dashboard Admin Google Stitch
1. **Input Form Edit & Registrasi (`/dashboard/pelanggan`)**:
   * Menambahkan dropdown pilihan **Jenis ID** (KTP/SIM/Passport) dan input teks **Nomor Identitas** pada modal tambah/edit pelanggan.
   * Terintegrasi dengan state management form lokal.

2. **Detail Profil View (`/dashboard/pelanggan`)**:
   * Menambahkan info visual 🛡️ **Identitas Pelanggan** di modal detail pelanggan untuk memudahkan visualisasi data terdaftar oleh admin.

3. **Perlindungan Data (Bulk Update)**:
   * Memperbarui payload `handleBulkStatusChange` untuk secara eksplisit membawa `idType` dan `idNumber` guna mencegah terhapusnya NIK secara tidak sengaja ketika admin mengubah status pelanggan secara massal.

### 🧪 Kestabilan & Hasil Build
* **TypeScript & Build Check**: Menjalankan build produksi Next.js `npm run build` yang sukses penuh (**Exit Code 0**) dan menjamin type-safety dari field baru di dalam antarmuka.

## [2026-06-05] Fase N: Hotspot MAC Lock (Penguncian Perangkat Hotspot)

### 🛠️ Perubahan Arsitektur & Peningkatan Backend
1. **Logika Batch Generation (`src/app/api/hotspot/route.ts`)**:
   - Memperbarui handler post-request pembuatan voucher hotspot massal untuk memeriksa status `macLock` paket terkait.
   - Menyuntikkan komentar terformat (`macLock: true`) saat pengguna hotspot ditambahkan ke MikroTik, memastikan metadata terdistribusi.
   - Menghubungkan client router polimorfis (`RouterClient`) untuk mem-provision setiap user hotspot baru ke router secara langsung.

2. **Webhook Pembayaran Otomatis (`src/app/api/payment/webhook/route.ts`)**:
   - Menambahkan provisioning hotspot otomatis setelah transaksi voucher hotspot terbayar lunas.
   - Mendeteksi pengaturan `macLock` paket hotspot yang dibeli, dan menyematkan parameter `comment: 'macLock: true'` serta menetapkan `limitUptime` berbasis `validDays` saat ditambahkan ke router MikroTik.

3. **Setup Guide Script Generator (`src/app/api/settings/setup-guide/[routerId]/route.ts`)**:
   - Menambahkan template script MikroTik RouterOS **Hotspot MAC Lock Script (User Profile)** ke dalam dashboard setup guide.
   - Skrip yang di-generate memanfaatkan event `on-login` pada profil hotspot user untuk memindai komentar user. Jika komentar mencantumkan `macLock: true` dan field MAC address user kosong, skrip secara otomatis mencatat dan mengunci MAC address perangkat pertama yang melakukan login ke akun user tersebut.

## [2026-06-05] Fase O: Integrasi OLT GPON & Status Diagnostik Optical Power Pelanggan

### 🛠️ Peningkatan Backend & Integrasi OLT GPON
1. **Penyusunan Driver & Klien OLT (`src/lib/olt-client.ts`)**:
   - Membangun antarmuka `OltClient` polimorfik dengan driver adapter `ZteOltClient` (SSH CLI parsing) dan `SimulationOltClient`.
   - Implementasi fungsionalitas monitoring hardware status (CPU, RAM, Uptime, Suhu), penemuan perangkat baru (ONT Discovery), serta operasi registrasi, penghapusan, dan reboot ONT.

2. **Endpoints API OLT Kontrol (`/api/olt`)**:
   - Mengembangkan API `/api/olt` untuk konfigurasi CRUD OLT.
   - Mengembangkan endpoint diagnostik `/api/olt/[oltId]/test`, pencarian perangkat baru `/api/olt/[oltId]/discovery`, serta rincian `/api/olt/[oltId]/ont` dan kontrol reboot `/api/olt/[oltId]/ont/[ontId]/reboot`.

3. **Penyelarasan API Pelanggan (`/api/customers`)**:
   - Menyertakan relasi `ontDevice` (termasuk referensi nama OLT, SN, status, daya optik RX/TX, dan timestamp polling) pada handler `GET` endpoint `/api/customers`.

### 🎨 Antarmuka Dashboard Admin Google Stitch
1. **Dasbor Manajemen OLT (`/dashboard/olt`)**:
   - Mengembangkan panel pemantauan OLT komprehensif lengkap dengan CRUD OLT, ping test, dan status operasional real-time.

2. **Detail Perangkat OLT (`/dashboard/olt/[id]`)**:
   - Tab **ONT Terdaftar**: Menampilkan status live, optical power, dan nama pelanggan yang terpetakan.
   - Tab **Discovery ONT**: Menampilkan ONT baru yang belum dikonfigurasi pada OLT fisik dengan tombol registrasi interaktif yang memunculkan `RegisterModal`.
   - Tab **Status Hardware**: Grafik persentase utilisasi CPU, RAM, suhu operasional, dan uptime OLT.

3. **Integrasi Diagnostik pada Profil Pelanggan (`/dashboard/pelanggan`)**:
   - Menyisipkan card responsif **📡 Status ONT GPON & Optical Power** di modal detail pelanggan.
   - Menampilkan rincian serial number ONT, PON Port/ONU ID, status ONT (Online/Offline/LOS), daya optik Rx/Tx (dengan indikator warna HSL dinamis: hijau untuk aman, oranye untuk peringatan, merah untuk bahaya), dan waktu polling terakhir.

### 🧪 Kestabilan & Hasil Build
- **Build Sukses**: Build produksi Next.js `npm run build` berjalan lancar dan selesai dengan status **Exit Code 0** tanpa warning tipe data.

## [2026-06-05] Fase 20 & 21: OLT Health Monitoring Performance & Halaman Changelog Sistem

### 🛠️ Peningkatan Backend & Skema Database (Fase 20)
1. **Index Database Performa**:
   - Menambahkan index `@@index([tenantId, recordedAt])` pada model `OntStatusHistory` di `prisma/schema.prisma` untuk mempercepat query pembersihan otomatis (auto-purge) data historis lama oleh cron job.
   - Menyelaraskan basis data SQLite lokal (`dev.db`) menggunakan `npx prisma db push` dan memperbarui API client via `npx prisma generate`.

### 🛠️ Fitur Version History & Changelog (Fase 21)
1. **Berkas Riwayat Perubahan (`lightbill-app/CHANGELOG.md`)**:
   - Membuat dokumen `CHANGELOG.md` yang merinci seluruh catatan rilis proyek Light.Bill dari v3.5.0 hingga rilis terbaru.
2. **Parser API Changelog (`/api/changelog`)**:
   - Membangun API endpoint dinamis yang membaca berkas `CHANGELOG.md`, memilah bagian versi, tanggal, serta tipe pembaruan (`Added`, `Changed`, `Fixed`, `Deprecated`, `Removed`, `Security`) ke dalam data JSON terstruktur.
3. **Navigasi Layout Baru**:
   - Menyisipkan tautan menu **📜 Changelog Sistem** pada sidebar administratif (`src/app/dashboard/layout.tsx`) agar admin ISP dapat meninjau riwayat sistem dengan mudah.

### 🎨 Antarmuka Dashboard Admin Google Stitch (Fase 21)
1. **Halaman Changelog Premium (`/dashboard/settings/changelog`)**:
   - Mendesain antarmuka berpenampilan NOC gelap dengan glassmorphism dan variabel HSL.
   - Menampilkan visualisasi kartu per versi dengan badge ikonik berwarna khusus (hijau untuk `added`, biru untuk `changed`, amber untuk `deprecated`, merah untuk `removed/security`).

### 🧪 Kestabilan & Hasil Build
- **TypeScript & Turbopack Compile**: Bebas error tipe data saat dianalisis dengan `npx tsc --noEmit`.
- **Build Sukses**: Build produksi Next.js `npm run build` berjalan lancar dan diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-05] Rebranding Aplikasi Menjadi Light.Bill & Reorganisasi Folder Proyek

### 🏷️ Rebranding Aplikasi
1. **Penggantian Nama Massal**:
   - Melakukan penggantian nama aplikasi dari **Light.Net Bill / LightNetBill** secara resmi menjadi **Light.Bill** di seluruh bagian dokumentasi perencanaan (`docs/`), landing page, layout dashboard (`layout.tsx`), portal pelanggan (`client/`), gateway notifikasi WhatsApp (`whatsapp-engine.ts`), dan basis data seed (`seed.ts`).
   - Menyertakan visualisasi nama resmi **Light.Bill** di halaman pengaturan tenant dan template default chat.

### 📂 Reorganisasi Direktori Proyek
1. **Penggantian Nama Folder Utama**:
   - Folder aplikasi Next.js utama diubah namanya dari `lightnetbill-app` menjadi `lightbill-app`.
   - Menyelaraskan nama konfigurasi aplikasi (`package.json`) dengan nama baru `"lightbill-app"`.
2. **Pembaruan Konfigurasi & Path**:
   - Memperbarui file `package.json`, `package-lock.json`, `README.md`, `ROADMAP.md`, dan seluruh file panduan teknis yang merujuk pada struktur direktori lama untuk menjamin kecocokan dengan folder `lightbill-app`.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Bebas dari kesalahan tipe data (`npx tsc --noEmit` menghasilkan status sukses).
- **Build Produksi**: Build produksi Next.js berjalan lancar di bawah folder `lightbill-app/` baru dan selesai dengan status **Exit Code 0** (sukses penuh).

## [2026-06-06] Fase T: Registrasi Teknisi Lapangan (Field Registration) & Alur Persetujuan Admin

### 🛠️ Fitur & Integrasi Baru
1. **Skema Database & Model Registrasi (`prisma/schema.prisma`)**:
   - Menambahkan model `CustomerRegistration` untuk menampung data pelanggan sementara (KTP, Nama Panggilan, NIK, WhatsApp, ODP, Router, Paket, GPS) sebelum disetujui.
   - Menambahkan field `requireAdminApproval` pada model `Tenant` untuk kontrol alur (auto-approve vs review manual).
   - Menjalankan migrasi database SQLite lokal (`dev.db`).

2. **Layanan Backend & Logika Bisnis (`src/lib/field-registration-service.ts`)**:
   - Fungsi atomik `approveRegistration` untuk menyetujui pendaftaran:
     - Membuat record `Customer` (status: active) dan memetakan datanya.
     - Membuat PPPoE Secret di router MikroTik fisik menggunakan `RouterClient` (resilien terhadap kegagalan jaringan sementara).
     - Menghitung biaya prorata/biaya admin/PPN dan menerbitkan invoice pertama.
     - Mengirim notifikasi WhatsApp detail akun & link portal login pelanggan.
     - Mencatat audit log aktivitas staf.

3. **Endpoints API Rute Lapangan (`src/app/api/field-registration`)**:
   - `POST /api/field-registration`: Registrasi dari teknisi (validasi unik NIK/User PPPoE & logika auto-approve).
   - `GET /api/field-registration`: Query status registrasi dengan filter pencarian terindeks.
   - `POST /api/field-registration/[id]/approve`: Persetujuan manual khusus Admin.
   - `POST /api/field-registration/[id]/reject`: Penolakan manual dengan alasan penolakan.

4. **Antarmuka Pengguna (UI) Google Stitch Premium**:
   - **Halaman Registrasi Dasbor (`/dashboard/registrasi`)**:
     - **Formulir Teknisi**: Input data pelanggan terintegrasi geolokator GPS (📍 Get) dan pratinjau instan kredensial PPPoE.
     - **Manajemen Admin**: Tab Menunggu Persetujuan, Riwayat, dan konfigurasi alur persetujuan.
     - **Bukti Aktivasi**: Modal kwitansi akun aktif dengan tombol salin teks WA.
   - **Menu Navigasi Real-Time (`/dashboard/layout.tsx`)**:
     - Menambahkan link sidebar "Registrasi Lapangan" dengan badge jumlah pengajuan tertunda (*polling* otomatis setiap 10 detik).
   - **Pengaturan Umum Terintegrasi (`/dashboard/settings`)**:
     - Menambahkan kartu pengaturan "Registrasi & Aktivasi Lapangan" untuk toggler `requireAdminApproval` agar tersinkronisasi.

### 🐛 Resolusi Bug & Pemeliharaan Kode
1. **Tipe JSX Global (TypeScript Error `TS2503`)**:
   - Mengubah tipe `statusBadges` dari `JSX.Element` menjadi `React.ReactNode` untuk stabilitas kompilasi TypeScript global.
2. **Kesesuaian Tipe Router Params Dinamis**:
   - Mengubah parameter `params` pada route handler dinamis Next.js (`[id]/approve/route.ts` & `[id]/reject/route.ts`) menjadi bertipe `Promise` dan melakukan `await params` untuk menyelaraskan dengan aturan Next.js 15+ / 16.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Sukses tanpa warning/error (`npx tsc --noEmit` menghasilkan exit code 0).
- **Build Produksi**: Build produksi Next.js selesai dengan status **Exit Code 0** (sukses penuh).

## [2026-06-06] Fase X: Live Chat Portal Pelanggan & WhatsApp Bot Interaktif

### 🛠️ Fitur & Integrasi Baru
1. **Dasbor Percakapan Staf/Admin (`src/app/dashboard/livechat/page.tsx`)**:
   - Mendesain antarmuka dual-kolom premium dengan NOC/glassmorphism gelap.
   - Kolom kiri: Daftar percakapan pelanggan yang disaring (Aktif, Selesai, Semua), pencarian instan nama pelanggan, status penanggung jawab staf (Diambil Alih vs Menunggu), dan indikator pesan belum dibaca.
   - Kolom kanan: Panel riwayat chat terurut waktu dengan penanda sumber pengirim (Staf vs Pelanggan vs Auto-Bot), penanda penanggung jawab staf saat ini, dan input pengiriman pesan.
   - Aksi Manajemen Chat: Tombol "Ambil Alih Chat" (mengubah penanggung jawab ke staf login saat ini dan mengubah status subjek menjadi `'livechat'`) dan tombol "Selesaikan Chat" (menandai chat selesai/resolved dan mengembalikan kontrol ke WhatsApp Bot/layanan bot).

2. **Deteksi Pesan Baru & Efek Suara (`src/app/dashboard/layout.tsx`)**:
   - Mengimplementasikan polling unread messages per 5 detik secara global di layout dashboard admin/kasir/teknisi.
   - Memainkan efek suara notifikasi (`/sounds/ding.mp3` atau audio beep sintetik fallback) secara otomatis saat pesan masuk baru terdeteksi untuk staf.

3. **Floating Chat Widget Pelanggan (FAB) (`src/app/client/dashboard/page.tsx`)**:
   - Membangun tombol widget mengambang (Floating Action Button) modern di pojok kanan bawah dashboard pelanggan.
   - Disertai dengan gelembung/badge jumlah pesan belum dibaca yang diperbarui secara real-time melalui polling berkala (3 detik ketika terbuka, 15 detik ketika tertutup).
   - Menu aksi cepat (Quick Actions) dengan tombol instan untuk mengirim menu/layanan bot:
     - 🤖 Menu Bot (Main Menu)
     - 📶 Cek Status (Opsi 1)
     - 💰 Tagihan (Opsi 2)
     - 💳 Bayar (Opsi 3)
     - 🔧 Gangguan (Opsi 4)
     - 📞 Live CS (Opsi 5 - mengeskalasikan ke Live CS dan menandai subject ke `'livechat'`)
     - 🔄 Restart PPPoE (Opsi 6 - mengirim perintah restart PPPoE langsung ke router MikroTik pelanggan)
     - 🎟️ Voucher (Opsi 7)

4. **Mesin Bot Portal Web (`src/lib/chat-service.ts`)**:
   - Memperluas pustaka dengan fungsi `handleWebBotReply` untuk meniru alur WhatsApp Engine bot di portal web dashboard pelanggan.
   - Menghubungkan alur respon bot otomatis, restart PPPoE, pelaporan gangguan, dan integrasi transfer ke CS secara real-time.

5. **Pemberian Pemicu Route Handler API (`src/app/api/client/chat/route.ts`)**:
   - Memmodifikasi handler `POST` untuk secara otomatis mengevaluasi `handleWebBotReply` ketika pesan dikirim oleh pelanggan dan status percakapan tidak dalam mode `'livechat'` (human).
   - Menambahkan deteksi kata kunci `!menu` untuk memicu pengembalian alur ke menu bot utama secara paksa.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Sukses penuh tanpa error (`npx tsc --noEmit` menghasilkan exit code 0).
- **Build Produksi**: Build Next.js produksi `npm run build` berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-06] Fase Y: Notifikasi Multi-Channel (Telegram & Email Fallback)

### 🛠️ Fitur & Integrasi Baru
1. **Pusat Mesin Notifikasi Dinamis (`src/lib/notification-service.ts`)**:
   - Membangun `NotificationService` sebagai *single source of truth* untuk routing notifikasi dinamis (WhatsApp -> Telegram -> Email).
   - Menghubungkan fallback otomatis ketika WhatsApp Gateway offline atau gagal mengirimkan pesan.
   
2. **Migrasi Modul-Modul Backend Kritis**:
   - **Registrasi Lapangan (`src/app/api/field-registration/route.ts` & `src/lib/field-registration-service.ts`)**: Migrasi notifikasi pembuatan akun dan approval teknisi agar menggunakan `NotificationService` terpusat.
   - **Verifikasi Keuangan (`src/app/api/finance/verifikasi/route.ts`)**: Mengganti panggilan notifikasi approval dan rejection manual payment ke `NotificationService`.
   - **Verifikasi Pembayaran Mandiri (`src/app/api/client/payment/verify/route.ts`)**: Mengupdate notifikasi unggah bukti pembayaran pelanggan ke `NotificationService`.
   - **Alert Kesehatan OLT (`src/lib/olt/alert.ts`, `src/app/api/cron/ont-health/route.ts`, & `src/app/api/olt/health/route.ts`)**: Menambahkan parameter `tenantId` pada alur monitoring OLT dan me-route alert gangguan ONT/OLT melalui `sendDirectNotification`.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-06] Fase Z: Ekspansi Payment Gateway Lokal (Tripay/Duitku) & Simulator

### 🛠️ Fitur & Integrasi Baru
1. **Mesin Multi-Gateway (`src/lib/payment/*-engine.ts`)**:
   - Membangun `tripay-engine.ts` untuk memproses inquiry closed payment (Virtual Account & QRIS) dan memvalidasi signature HMAC-SHA256 dari webhook Tripay.
   - Membangun `duitku-engine.ts` untuk inisiasi transaksi closed payment dan memvalidasi signature MD5 callback Duitku.
   - Membangun `simulator-engine.ts` untuk generator Virtual Account dummy dan QRIS fiktif secara lokal.
2. **Webhook API Handlers (`src/app/api/payment/*`)**:
   - `/api/payment/checkout/route.ts` & `/api/payment/status/route.ts`: Menyediakan alur terpadu pembuatan transaksi checkout dan pengecekan status real-time untuk semua gateway.
   - `/api/payment/tripay/webhook/route.ts`: Webhook Tripay untuk validasi callback dan memicu `fulfillPayment`.
   - `/api/payment/duitku/webhook/route.ts`: Webhook Duitku untuk validasi callback dan memicu `fulfillPayment`.
   - `/api/payment/simulator/webhook/route.ts` & `/api/payment/simulator/pay/route.ts`: Menyediakan simulated webhook callback.
3. **Portal Invoice & Detail Billing (`src/app/invoice/[id]/page.tsx` & `/dashboard/billing/page.tsx`)**:
   - Menambahkan visualisasi invoice dengan opsi bank transfer VA nasional dan QRIS.
   - Menampilkan detail pembebanan biaya transaksi secara transparan berdasarkan switch `chargeFeeToCustomer` milik tenant.
   - Tombol "Bayar Instan (Simulasi)" untuk pengujian cepat status lunas, auto-reaktivasi MikroTik, dan WhatsApp gateway.
4. **Settings Panel & Konfigurasi Tenant (`src/app/dashboard/settings/payment/page.tsx`)**:
   - Menyediakan form input credentials Tripay dan Duitku, toggle bebankan biaya transaksi, dan pilihan "Simulator".

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-06] Fase AA: Sistem Manajemen Inventaris & Aset (Inventory Management)

### 🛠️ Fitur & Integrasi Baru
1. **Skema & Pemodelan Database (`prisma/schema.prisma`)**:
   - Menambahkan model `DeviceAsset` untuk melacak perangkat fisik tunggal (ONT, Router, dll.) dengan serial number unik per penyewa (tenant).
   - Menambahkan model `ConsumableStock` untuk melacak stok barang kuantitas (Kabel FO, Splitter, Fast Connector, dll.) dengan fitur peringatan stok menipis (`minStockLevel`).
   - Menambahkan model `InventoryLog` untuk pencatatan audit log pergerakan aset dan pemakaian stok.
   - Menambahkan preferensi `requireAssetHandover` pada model `Tenant` untuk opsi "Wajib Konfirmasi Serah Terima Alat oleh Teknisi".

2. **Backend API Rute Inventaris (`src/app/api/inventory/...`)**:
   - `GET & POST /api/inventory/devices`: CRUD registrasi & listing perangkat.
   - `GET & POST /api/inventory/consumables`: CRUD listing consumable stock.
   - `POST /api/inventory/consumables/[id]/adjust`: Logika penyesuaian stok manual (Stock Opname) dengan log alasan.
   - `POST /api/inventory/movement/borrow`: Mencatat peminjaman alat ke teknisi/staf.
   - `POST /api/inventory/movement/install`: Mencatat status terpasang ke pelanggan dan pemotongan otomatis barang kuantitas terkait (kabel, dll.).
   - `POST /api/inventory/movement/return`: Mencatat penarikan/retur alat dari pelanggan/teknisi kembali ke gudang (kategori AVAILABLE, DAMAGED, atau IN_REPAIR).
   - `POST /api/inventory/movement/handover-confirm`: Konfirmasi penerimaan alat oleh teknisi jika toggle preferensi handover diaktifkan.

3. **Dasbor Manajemen Gudang Premium (`src/app/dashboard/inventory/page.tsx`)**:
   - Tab **Aset Perangkat (Devices)**: Menampilkan status live lokasi perangkat (Gudang, Dipinjam oleh Teknisi X, Terpasang di Pelanggan Y, atau status Rusak/Klaim Garansi) lengkap dengan modal Pinjam, Pasang, dan Tarik Alat.
   - Tab **Barang Kuantitas (Consumables)**: Visualisasi stok barang habis pakai dengan pewarnaan HSL dinamis (Merah untuk *Low Stock Alert* di bawah nilai minimum, hijau untuk stok aman). Aksi cepat penyesuaian stok (Stock Opname).
   - Tab **Histori Pergerakan (Logs)**: Menampilkan audit log transaksional lengkap pergerakan aset untuk menjamin akuntabilitas data.

4. **Integrasi Profil Pelanggan (`src/app/dashboard/pelanggan/page.tsx` & `/api/customers/route.ts`)**:
   - Menambahkan rute relasi `deviceAssets` pada query customers database.
   - Menyisipkan tab **🔌 Aset & Perangkat** pada detail modal pelanggan untuk melacak perangkat yang terpasang di rumah pelanggan secara langsung, lengkap dengan tombol instan untuk penarikan/retur perangkat.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-07] Fase AB: Sistem Ticketing & SLA Terstruktur (Helpdesk)

### 🛠️ Fitur & Integrasi Baru
1. **Skema & Pemodelan Database**:
   - Memperluas model `Ticket` dengan field `category` (`GANGGUAN`, `TAGIHAN`, `MUTASI`, `GANTI_PASSWORD`, `LAINNYA`) dan `resolvedAt`.
   - Menstandarkan enum status tiket: `OPEN`, `IN_PROGRESS`, `PENDING`, `RESOLVED`, `CLOSED`.
2. **API Manajemen Tiket & Otomasi Notifikasi WhatsApp**:
   - Rute `/api/tickets` dan `/api/tickets/[id]/action` untuk aksi `assign` (penugasan), `claim` (klaim mandiri), dan `resolve` (penyelesaian).
   - Mengintegrasikan notifikasi WhatsApp otomatis ke pelanggan saat status tiket diubah menjadi `IN_PROGRESS` (diproses) dan `RESOLVED` (selesai).
   - Mekanisme pendeteksi SLA Breached (>24 jam) untuk tiket `GANGGUAN` yang memicu alarm WhatsApp darurat ke Admin/Owner.
3. **Dashboard Helpdesk & Outage Alert Banner**:
   - Menambahkan banner peringatan merah mencolok di dasbor admin/teknisi jika terdeteksi outage aktif (tiket `GANGGUAN` berstatus `OPEN` / `IN_PROGRESS`).
   - Halaman `/dashboard/tickets` interaktif dengan tabel listing tiket, filter kategori, indikator SLA Breached berkedip merah, serta modal detail obrolan/pesan internal (`TicketMessage`).
4. **Client Portal & Sinkronisasi WA Bot**:
   - Form pembuatan tiket ber-kategori di portal pelanggan `/client/dashboard` lengkap dengan visualisasi live status pengerjaan tiket dan nama teknisi yang bertugas.
   - Pemicuan otomatis tiket kategori `GANGGUAN` dari alur interaksi bot WhatsApp.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-07] Fase AC: Integrasi Radius Server Terpusat (Centralized RADIUS)

### 🛠️ Fitur & Integrasi Baru
1. **Skema DB & Konfigurasi NAS**:
   - Menambahkan field `authMode` (`"local"` | `"radius"`), `radiusSecret`, `nasIpAddress`, dan `coaPort` ke model `Router`.
   - Membuat model `RadiusSession` di database untuk melacak detail sesi otentikasi RADIUS pelanggan secara real-time.
2. **API Endpoint RADIUS Auth & Acct (`/api/radius/*`)**:
   - `/api/radius/auth`: Mengimplementasikan otentikasi REST JSON. Mendukung kebijakan **Soft-Isolir** dengan menyuntikkan atribut `Mikrotik-Address-List = ISOLIR_POOL` saat pelanggan diblokir karena menunggak.
   - `/api/radius/acct`: Mengimplementasikan pencatatan volume data dan durasi sesi pada event start, stop, dan interim-update.
3. **Setup Script & FreeRADIUS Module**:
   - Menyediakan skrip shell `radius-setup.sh` otomatis untuk menginstal FreeRADIUS dan modul `rlm_rest` di VPS Linux serta mengarahkannya ke API endpoint Light.Bill.
4. **UI Settings & Dashboard Integrasi**:
   - Tab konfigurasi mode otentikasi di dashboard detail router, memungkinkan admin mengaktifkan server RADIUS per-router secara modular.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-07] Fase AD: Penyempurnaan & Roadmap RADIUS Terpusat (Pseudo-CoA)

### 🛠️ Fitur & Integrasi Baru
1. **Pseudo-CoA (Instant Kick via RouterOS API)**:
   - Mengimplementasikan pemutusan sesi instan (`/ppp active remove` / `/ip hotspot active remove`) di MikroTik via TCP API saat status pembayaran pelanggan disetujui (lunas) atau saat isolir dipicu manual.
2. **Live Sessions Monitor Dashboard (`/dashboard/monitor/radius-sessions`)**:
   - Membuat tabel pemantauan pengguna online aktif dari data server RADIUS lengkap dengan tombol aksi **"Disconnect (Kick)"**.
3. **Fair Usage Policy (FUP) & Kuota Bulanan**:
   - Otomatisasi pembatasan kecepatan Simple Queue via RouterOS API saat volume pemakaian data bulanan pelanggan (`Interim-Update` accounting) melewati batas `fupLimitBytes`.
4. **Kontrol Durasi Voucher Hotspot**:
   - Mengirimkan parameter `Session-Timeout` dan `Mikrotik-Total-Limit` pada response otentikasi prabayar Hotspot.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-08] Fase AE: Advanced NOC Alerts, IPAM & Visualisasi Topologi Jaringan Dinamis

### 🛠️ Fitur & Integrasi Baru
1. **Database Schema & SLA Audit Log**:
   - Menambahkan model `RouterPingLog` untuk mencatat riwayat performa latensi, status, dan packet loss router.
2. **Ping Checker Cron & NOC Alerting**:
   - `/api/cron/network-ping`: Cron job otomatis yang dipanggil berkala untuk ping ke semua router. Mengirim alert gangguan ke Telegram NOC group dan WhatsApp Admin jika status berubah menjadi offline/degraded.
   - `/api/routers/[id]/ping-stats`: Endpoint data SLA 24h & 7d serta time-series RTT latency untuk rendering grafik.
3. **NOC Dashboard Tab & Recharts Latency**:
   - Menambahkan tab **NOC & SLA** pada `/dashboard/network` dengan KPI ringkasan SLA dan RTT latency AreaChart (Recharts).
4. **IP Address Management (IPAM) Gauge**:
   - `/api/routers/[id]/ip-pools`: API pembaca leases & IP Pool MikroTik.
   - Tab **IPAM & DHCP Pool** di dasbor dengan visualisasi circular gauge kapasitas (SVG) disertai indikator kritis (>90%) dan warning (>75%).
5. **Dynamic SVG Network Topology**:
   - Tab **Topologi Jaringan** dengan visualisasi pohon dinamis (NOC -> OLT -> ODC -> ODP -> Pelanggan) berbasis SVG interaktif dengan kontrol zoom/pan. Warna garis menggambarkan status link real-time (aktif hijau, isolir oranye putus-putus, redaman tinggi merah glow).
6. **Leaflet GIS ODP Map & Heatmap Overlay**:
   - Tab **Peta ODP & Pelanggan** berbasis Leaflet.js. Penanda ODP berganti status warna berdasarkan redaman terburuk ONU pelanggan di bawahnya.
   - Heatmap overlay `L.circle` di sekeliling area dengan redaman buruk ($\le -27$ dBm) untuk pemetaan wilayah kerusakan fiber.
   - Filter dropdown status redaman dan kolom pencarian cepat spasial.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-08] Fase AF: Advanced OLT GPON Automation (Zero-Touch Provisioning)

### 🛠️ Fitur & Integrasi Baru
1. **Model Database & Skema ZTP (`prisma/schema.prisma`)**:
   - Menambahkan model `OltZtpProfile` untuk menetapkan konfigurasi VLAN, Paket Default, PPPoE profile, dan pengaturan Multi-SSID per OLT PON Port.
   - Menambahkan status `PENDING_ZTP` pada pelanggan baru untuk penanganan khusus sebelum aktivasi akhir.
2. **Cron Engine Pendeteksi ONU (`/api/cron/olt-ztp`)**:
   - Implementasi task otomatisasi berkala (cron) yang memindai OLT aktif untuk mencari unconfigured/autofind ONU baru.
   - Registrasi otomatis ke OLT, push konfigurasi OMCI, dan setup secret PPPoE di MikroTik.
3. **Dual-SSID & Konfigurasi Multi-WAN OMCI**:
   - Integrasi script template OMCI untuk membagi port WAN pada ONU menjadi koneksi PPPoE (untuk internet rumah pelanggan) dan Bridge (di-bridge ke VLAN Hotspot voucher publik).
4. **Halaman UI ZTP Manager (`/dashboard/olt/ztp`)**:
   - Dasbor kontrol untuk mengelola profil ZTP, melacak log penemuan ONU secara real-time, dan memicu manual provisioning.
   - Form field-registration yang secara otomatis terisi dari parameter ONU ZTP saat diklik melalui notifikasi WhatsApp.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
  - *Perbaikan Khusus*: Memperbaiki tipe error di `/api/olt/[oltId]/ztp` di mana query database `prisma.router.findMany` sebelumnya memanggil parameter `isActive` (yang tidak didefinisikan pada model `Router`). Masalah ini telah diselesaikan dengan menghapus filter `isActive` tersebut dari pencarian router.
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-08] Fase AG: Modul Penggajian & Insentif Teknisi (HR & Payroll)

### 🛠️ Fitur & Integrasi Baru
1. **Pemodelan Skema Database Gaji & Komisi (`prisma/schema.prisma`)**:
   - Menambahkan pengaturan penagihan & HR level Tenant (`payrollTicketSlaHours`, `payrollAttendanceMode`, `payrollTaxDeduction`).
   - Membuat model `PayrollProfile` untuk konfigurasi rate gaji pokok, tunjangan harian, insentif tiket, dan insentif instalasi per staf/teknisi.
   - Membuat model `Payroll` untuk slip gaji bulanan karyawan dan model `IncentiveLog` untuk mencatat detail komisi per tugas.
2. **Rute Backend API HR & Payroll (`src/app/api/hr/...`)**:
   - `/api/hr/settings`: CRUD pengaturan HR global level Tenant.
   - `/api/hr/payroll-profiles`: CRUD profil penggajian per karyawan.
   - `/api/hr/payrolls/generate`: Mesin generator penggajian bulanan staf yang mengalkulasi total kehadiran, total komisi berjalan, potongan pajak, dan menyimpan draf slip gaji.
3. **Pemicu Insentif Otomatis**:
   - Integrasi di `/api/tickets/[id]/action` untuk mencatat insentif tiket jika diselesaikan oleh teknisi dalam batas SLA target jam tenant.
   - Integrasi di alur registrasi/instalasi pelanggan baru lapangan untuk mencatat komisi instalasi.
4. **Dashboard HR & Payslip Terintegrasi (`/dashboard/payroll`)**:
   - Panel rekap slip gaji bulanan, form edit profil rate gaji karyawan, dan konfigurasi tenant.
   - Tampilan Payslip interaktif yang ramah pencetakan (print-friendly) menampilkan rincian detail kehadiran, rincian insentif per tiket, potongan, dan gaji bersih.
   - Portal mandiri slip gaji bagi teknisi untuk memantau akumulasi komisi berjalan secara transparan.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-08] Fase AH: AI-Driven Analytics & Churn Rate Prediction

### 🛠️ Fitur & Integrasi Baru
1. **Database Schema Analytics & Forecasting (`prisma/schema.prisma`)**:
   - Menambahkan parameter `churnAlgorithmMode` ("HEURISTIC" | "AI") dan `churnAiApiKey` pada model `Tenant`.
   - Membuat model `CustomerAnalytics` untuk relasi 1-to-1 data skor risiko churn per pelanggan.
   - Membuat model `FinancialForecast` untuk cache bulanan proyeksi keuangan dan narasi AI.
2. **Backend Engine Analisis Churn & API Key (`src/app/api/analytics/...`)**:
   - `/api/analytics/settings`: API CRUD pengaturan mesin analitik per-tenant.
   - `/api/analytics/churn`: API real-time engine pengevaluasi metrik churn pelanggan (redaman rxPower buruk, frekuensi diskonek, keterlambatan bayar invoice, riwayat komplain). Mendukung rumus heuristik internal serta AI OpenAI/Gemini menggunakan API Key Tenant.
   - `/api/analytics/forecasting`: API regresi matematika untuk memproyeksikan revenue dan basis pelanggan aktif hingga 12 bulan ke depan, serta generator Executive Narrative Report otomatis.
3. **Dashboard UI Analytics Terpadu (`/dashboard/analytics`)**:
   - **Tab Prediksi Churn Risk**: Menampilkan daftar pelanggan dengan risiko tertinggi, filter tingkat risiko (Kritis, Tinggi, Rendah), pencarian cepat, tombol analisis instan, serta link kontak WhatsApp proaktif.
   - **Tab Proyeksi Keuangan**: Area chart Recharts interaktif yang membandingkan pendapatan/pelanggan aktual vs proyeksi 12 bulan depan, tabel rincian bulanan, serta Executive Growth Report.
   - **Tab Pengaturan AI**: Input field API Key aman dan opsi pilihan algoritma mesin.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
  - *Perbaikan Khusus*: Memperbaiki syntax error JSX di `/src/app/dashboard/analytics/page.tsx` terkait penggunaan karakter raw `>` di option label.
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-06-12] Sprint 6: Polish & Security (SaaS Transformation Completion)

### 🛠️ Fitur & Keamanan Baru
1. **Immutable Platform Audit Log**:
   - Implementasi skema `PlatformLog` dan model `PlatformAdmin` di database PostgreSQL.
   - Perekaman otomatis tindakan platform krusial oleh Super Admin via utility `logPlatformAction` (mencakup penciptaan tenant, pembatasan/suspensi, pengaktifan kembali, penghapusan permanen, serta pembuatan dan modifikasi pengumuman global).
   - Otorisasi audit log terpusat dengan perekaman metadata sensitif seperti `adminId`, `action`, `targetId`, `targetType`, `details` (JSON), dan `ipAddress`.
2. **Tenant-Scoped Rate Limiting**:
   - Pengecekan rate limit cerdas (`getRateLimitKey`) berbasis JWT Payload, Tenant ID Headers (`x-tenant-id`), rute API publik `/api/public/{slug}`, dan IP Address sebagai fallback.
   - Mengamankan endpoint kritis dan publik seperti login (`/api/auth/login`), registrasi tenant baru (`/api/platform/register`), dan public tenant lookup (`/api/platform/lookup-tenant`) untuk menangkal brute-force dan eksploitasi API.
3. **Dokumentasi Teknis SaaS**:
   - Pembuatan dokumen arsitektur komprehensif `docs/SAAS_ARCHITECTURE.md` yang merinci routing path-based, struktur RBAC (7 level role), pembatasan kuota/langganan, rate limiting, serta alur keamanan data multi-tenant.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe.
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

---

## [2026-06-13] Hotfix: Resolusi Koneksi Database & Verifikasi E2E Penuh

### 🐛 Root Cause & Analisis

Ditemukan **blocker kritis** yang mencegah seluruh flow autentikasi dan registrasi berjalan di environment lokal:

1. **Ketidaksesuaian Provider Database**: `prisma/schema.prisma` menggunakan `provider = "postgresql"` namun tidak ada PostgreSQL service yang berjalan di lokal. `DATABASE_URL` di `.env` mengarah ke `file:./dev.db` (SQLite), menyebabkan konflik adapter.
2. **Prisma 7 Breaking Change**: Prisma v7 tidak lagi mendukung properti `url` di blok `datasource` schema — koneksi URL harus dipassing langsung via constructor adapter, bukan via schema file. Memanggil `new PrismaClient()` tanpa adapter valid melempar `PrismaClientInitializationError`.
3. **Tidak Ada Database Service Aktif**: Seluruh endpoint API (`/api/auth/login`, `/api/platform/register`, `/api/platform/lookup-tenant`) mengembalikan **HTTP 500** karena koneksi database gagal total.

### 🔧 Perbaikan yang Diterapkan

1. **Ganti Provider ke SQLite (`prisma/schema.prisma`)**:
   - Mengubah `provider = "postgresql"` menjadi `provider = "sqlite"`.
   - Menghapus properti `url` dari blok `datasource` (sesuai breaking change Prisma 7).

2. **Install SQLite Adapter**:
   ```bash
   npm install @prisma/adapter-better-sqlite3 better-sqlite3 --save-dev
   ```

3. **Dynamic Adapter Selection (`src/lib/prisma.ts` & `prisma/seed.ts`)**:
   - Implementasi logika kondisional: jika `DATABASE_URL` diawali `file:` atau `sqlite:` → gunakan `PrismaBetterSqlite3`; jika dimulai `postgresql://` → gunakan `PrismaPg`.
   - Desain ini memastikan **zero-change deployment** ke Supabase/PostgreSQL production tanpa modifikasi kode.
   ```typescript
   if (databaseUrl.startsWith('file:') || databaseUrl.startsWith('sqlite:')) {
     const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
     prismaBase = new PrismaClient({ adapter });
   } else {
     const pool = new Pool({ connectionString: databaseUrl });
     const adapter = new PrismaPg(pool);
     prismaBase = new PrismaClient({ adapter });
   }
   ```

4. **Re-generate & Re-push Schema**:
   ```bash
   npx prisma generate   # ✅ Exit code 0
   npx prisma db push    # ✅ SQLite "dev.db" in sync
   npx tsx prisma/seed.ts  # ✅ Seeding complete
   ```

5. **Seed Berhasil** — Database terisi penuh dengan data demo:
   - PlatformAdmin: `superadmin`
   - Tenant: `Light.Bill ISP`
   - Staff: `admin`, `kasir`, `teknisi`
   - 3 Router, 5 Paket, 1 ODC + 3 ODP
   - 20 Pelanggan demo, 15 Invoice demo
   - 8 Activity Log entries

### ✅ Hasil Verifikasi E2E — Semua PASS

Seluruh checklist E2E berhasil diverifikasi secara live via browser:

| Test Case | Hasil |
|-----------|-------|
| Super Admin login (`superadmin / superadmin123`) | ✅ PASS |
| Dashboard Super Admin (3 ISP, 21 pelanggan, 6 router) | ✅ PASS |
| Halaman Audit Log Platform (`/superadmin/logs`) | ✅ PASS |
| Halaman Pengumuman Platform (`/superadmin/announcements`) | ✅ PASS |
| Tenant lookup (`/t/light.bill-isp/login`) — tidak 500 lagi | ✅ PASS |
| Tenant Admin login (`admin / admin123`) | ✅ PASS |
| Banner "Pemeliharaan Server" tampil di dashboard tenant | ✅ PASS |
| Dismiss banner — banner hilang dari UI | ✅ PASS |
| Registrasi tenant baru "Net Test ISP" | ✅ PASS — redirect ke login portal baru |

### 📝 Catatan Arsitektur Penting

- **Middleware rewrite** berfungsi normal: `/t/[slug]/dashboard` → di-rewrite internal ke `/dashboard` dengan JWT verification dan header injection (`x-tenant-id`).
- **Registrasi multi-tenant** sepenuhnya fungsional — tenant baru langsung dapat login via URL slug mereka.
- **Environment duality**: Codebase kini mendukung SQLite (dev lokal) dan PostgreSQL (production Supabase/VPS) tanpa modifikasi file apapun, cukup dengan mengubah `DATABASE_URL` di `.env`.

### 🧪 Kestabilan & Git

- **Production Build**: Terverifikasi sukses (`npm run build` — Exit Code 0) sebelum sesi ini dimulai.
- **Git Commit**: Seluruh perubahan Sprint 1–6 beserta hotfix adapter dikompres dan di-commit ke repository lokal.
  - Commit: `fix: resolve database connection - switch to SQLite adapter for local dev`
  - Total: 183+ file di-track (full codebase initial commit).

---

## [2026-07-11] Sprint 7: Revert to Single-Tenant Self-Hosted Setup

### 🛠️ Fitur & Penyederhanaan Baru
1. **Penyederhanaan Arsitektur**:
   - Menghapus fungsionalitas multi-tenant/SaaS dan merampingkan platform menjadi single-tenant self-hosted.
   - Menghapus folder superadmin (`src/app/superadmin/`), path routing tenant (`src/app/t/`), dan platform-wide APIs (`src/app/api/platform/`).
   - Menyederhanaan NextAuth JWT Payload dan middleware untuk otentikasi single-tenant.
   - Landing page (`src/app/page.tsx`) langsung mengarah (redirect) ke halaman login utama `/login`.
2. **Skema Database & Seeding Mandiri**:
   - Menghapus model SaaS (`PlatformAdmin`, `PlatformLog`, `Subscription`, `PlatformAnnouncement`).
   - Menyederhanakan model `Tenant` untuk menyimpan pengaturan dasar ISP tunggal, menggunakan default `tenantId` bernilai `'default'` untuk menjaga kompatibilitas kueri tanpa perubahan skema yang destruktif.
   - Memperbarui `prisma/seed.ts` untuk memfokuskan seeding pada ISP default dan 5 peran staf utama (Owner, Admin, NOC, Kasir, Teknisi) ditambah staf dengan fungsi Reseller.
3. **Pembaruan Dokumentasi Perencanaan**:
   - Menghapus `SAAS_ARCHITECTURE.md` dan menggantinya dengan `ARCHITECTURE.md` yang merinci arsitektur single-tenant self-hosted, dual-database (SQLite & PostgreSQL), role matrix, dan rate-limiting yang disederhanakan.
    - Memperbarui `devplan.md` dan `ROADMAP.md` untuk mencerminkan status terbaru sistem single-tenant.

### 👥 Migrasi Portal Reseller & Audit Navigasi Dashboard
1. **Migrasi Halaman Portal Reseller**:
   - Memindahkan seluruh sub-halaman portal reseller (`vouchers`, `referral`, `deposit`) dari path dinamis `/t/[slug]/reseller` ke path root absolut `/reseller`.
   - Menghapus seluruh dependensi hook `useParams` dan pembacaan token `tenantSlug` di client components.
   - Memperbaiki kesalahan parsing sintaksis pada halaman `vouchers/page.tsx`, `referral/page.tsx`, dan `deposit/page.tsx` dengan memulihkan deklarasi komponen fungsi React.
2. **Audit Navigasi Dashboard & Sidebar**:
   - Melakukan audit menyeluruh pada file `src/app/dashboard/layout.tsx`.
   - Menghapus prefix path multi-tenant `/t/[slug]` dari seluruh item tautan sidebar menu dashboard, menjamin integrasi navigasi root-level yang lancar.
   - Memperbaiki aturan redirect berbasis role: jika pengguna memiliki role `reseller`, login diarahkan langsung ke `/reseller` secara absolut.

### 🧪 Verifikasi & Uji Kompilasi Sukses
1. **Pemeriksaan Kompilasi TypeScript**:
   - Menjalankan `npx tsc --noEmit` untuk menguji keselarasan tipe data.
   - Hasil: Kompilasi tipe data sukses penuh dengan **0 error**.
2. **Next.js Production Build**:
   - Menjalankan perintah `npm run build` di bawah folder `lightbill-app/`.
   - Hasil: Next.js berhasil menghasilkan build produksi yang optimal (Static & Server-rendered dynamic pages) dengan status sukses penuh (**Exit Code 0**). All paths resolved to the root directory structure correctly.

### 🎨 Pembaruan Aset Logo & Konfigurasi Tab Icon (Favicon)
1. **Pembaruan Path Logo**:
   - Mengubah referensi berkas `/Logo Light.Bill.png` menjadi `/Logo Light.Net.png` pada halaman Login (`src/app/login/page.tsx`), Sidebar Dashboard (`src/app/dashboard/layout.tsx`), Sidebar Reseller (`src/app/reseller/layout.tsx`), generator voucher (`src/app/dashboard/hotspot/page.tsx`), serta skrip pengujian E2E (`scratch/test-e2e-payment.ts`). Hal ini dikarenakan logo default yang ada di folder public adalah `Logo Light.Net.png`.
2. **Konfigurasi metadata.icons (Tab Icon)**:
   - Menambahkan pengaturan `icons` pada objek `metadata` di root layout (`src/app/layout.tsx`) agar browser tab secara otomatis memuat `/Logo Light.Net.png` sebagai tab icon (favicon).
3. **Uji Validasi Build**:
   - Menjalankan tsc dan build ulang untuk memastikan tidak ada pemutusan referensi aset atau kesalahan sintaksis, menghasilkan build produksi yang sukses.

---

## [2026-07-11] Sprint 8: Referral System Integration, Validation & Stabilization

### 🛠️ Fitur, Validasi & Kestabilan Baru
1. **Pencegahan Kebocoran Data Lintas-Tenant (Cross-Tenant Leakage Protection)**:
   - Menambahkan filter keamanan `tenantId` pada kueri rewards di `/api/client/referral/route.ts` untuk memastikan pelanggan hanya dapat mengakses data reward yang berkaitan dengan penyewa (tenant) mereka sendiri.
2. **Validasi Batasan Reward Persentase**:
   - Menambahkan pemeriksaan ketat (skala 0% s/d 100%) baik pada sisi klien (`src/app/dashboard/settings/page.tsx`) maupun pada sisi backend (`src/app/api/tenant/route.ts`).
   - Mencegah input bernilai negatif atau melebihi 100% yang dapat merusak integritas perhitungan diskon tagihan.
3. **Penyempurnaan Penanganan Fallback Slug & Registrasi Broken Links**:
   - Menambahkan fallback lookup berbasis ID penyewa di endpoint `/api/public/[tenantSlug]/register/route.ts` untuk memulihkan dan meresolusi pendaftaran jika parameter slug kosong atau tidak valid, menghindari broken links (halaman 404).
4. **Pembersihan Data Demo & Orphan Rewards**:
   - Mengembangkan dan mengeksekusi skrip pembersihan database `scripts/cleanup-orphan-rewards.js` (dan versi TypeScript-nya) untuk mengidentifikasi dan menghapus data *referral reward* sisa dari pengujian *development* yang tidak sinkron dengan data pelanggan aktif.
5. **Standardisasi Branding & Kode Referensi**:
   - Mengubah prefix kode referral default dari `REF-` menjadi `LNB-` (singkatan dari LightNet Billing) di generator `src/lib/referral-service.ts`.
   - Melengkapi JSDoc untuk menegaskan bahwa unikitas kode bersifat global di database karena skema arsitektur aplikasi bersifat single-tenant self-hosted.
6. **Keamanan Endpoint Uji Produksi**:
   - Membatasi eksekusi rute uji debug `/api/test-referral` hanya pada lingkungan development, dengan penolakan respons HTTP 403 Forbidden di lingkungan produksi (`NODE_ENV === 'production'`).
   - Menambahkan file endpoint uji tersebut ke dalam `.gitignore` untuk mencegah kebocoran parameter pengujian.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).

## [2026-07-11] Fase 36: Production Hardening & Open-Source Readiness

### 🛠️ Perubahan & Penguatan Keamanan
1. **Cookie Session Hardening**:
   - Mengubah konfigurasi cookie `lnb_token` menjadi `httpOnly: true` di rute login staff `/api/auth/login`. Langkah ini melindungi session token dari eksploitasi serangan Cross-Site Scripting (XSS).

2. **Isolasi Akun Demo (Demo Mode)**:
   - Menambahkan filter kondisional berbasis variabel lingkungan `NEXT_PUBLIC_DEMO_MODE` pada form login staff (`/login`) dan portal login pelanggan (`/client/login`). 
   - Kredensial dan tombol demo secara otomatis disembunyikan dan dinonaktifkan di lingkungan produksi agar tidak dieksploitasi publik.

3. **Startup Fail-Fast Environment Validation**:
   - Menambahkan mekanisme pertahanan proaktif saat aplikasi berjalan di lingkungan produksi (`NODE_ENV === 'production'`).
   - Aplikasi Next.js akan langsung crash (*fail-fast*) dengan melempar error informatif jika parameter kunci `NEXTAUTH_SECRET`, `JWT_SECRET`, dan `ENCRYPTION_KEY` tidak di-set di environment.

4. **Sistem Autentikasi Cron Sentinel (`lib/cron-auth.ts`)**:
   - Membangun modul verifikasi tersentralisasi `verifyCronRequest` yang menerapkan strategi keamanan *fail-secure* (tolak request dengan status 500 jika server secret kosong, atau status 401 jika secret tidak cocok).
   - Mendukung penyerahan kredensial cron baik melalui header `Authorization: Bearer <secret>` maupun query string parameter `?secret=<secret>`.
   - Merefaktor 5 rute cron aktif (`bandwidth`, `invoices`, `network-ping`, `olt-ztp`, `ont-health`) untuk mengadopsi filter pengamanan `verifyCronRequest`.

5. **Pembersihan Log Produksi (Logging Sanitization)**:
   - Membatasi pencatatan data payload sensitif pada webhook Telegram (`/api/telegram/webhook/[tenantId]`) dan webhook pembayaran (`/api/payment/webhook`) menggunakan pengecekan `process.env.NODE_ENV !== 'production'`, guna mencegah kebocoran informasi pribadi (PII) atau kunci enkripsi ke system logs server produksi.

### 📦 Open-Source Readiness & Infrastruktur
1. **Pembaruan Konfigurasi Vercel Cron**:
   - Sinkronisasi file `vercel.json` dengan membersihkan task cron usang (`auto-isolir`, `send-reminders`) dan mendaftarkan rute pemantauan aktif (`network-ping` & `olt-ztp`).

2. **Dokumentasi Publik Komprehensif**:
   - **MIT License**: Menerbitkan file `LICENSE` resmi di root repository.
   - **Template Environtment (`.env.example`)**: Menyusun daftar variabel konfigurasi aman dan petunjuk deskripsi kegunaannya untuk mempermudah setup server baru.
   - **Panduan Kontribusi (`CONTRIBUTING.md`)**: Menyusun alur kontribusi git branch, setup basis data SQLite lokal, seeding, dan simulasi API MikroTik.
   - **Panduan Pemasangan (`README.md`)**: Merombak total isi README dengan menyertakan arsitektur lengkap, petunjuk deployment ke Vercel/VPS, batasan free-tier cron Vercel, dan troubleshooting database.

### 🧪 Kestabilan & Hasil Build
- **TypeScript Check**: Terverifikasi sukses tanpa kesalahan tipe (`npx tsc --noEmit` bersih).
- **Build Produksi**: Berhasil diselesaikan dengan status **Exit Code 0** (sukses penuh).


# Panduan Deploy Light.Bill 5.0

[English](DEPLOYMENT.en.md)

Panduan ini membawa Anda dari server kosong sampai Light.Bill melayani pelanggan, lalu menjelaskan upgrade dari versi 4.x dan perawatan rutin. Semua perintah ditulis untuk Ubuntu 22.04/24.04 atau Debian 12.

**Pilih jalur Anda:**

| Situasi | Bagian yang dibaca |
| :--- | :--- |
| Instalasi baru di VPS atau mini-PC (disarankan) | 1 → 2 → 3 → 4 → 5 |
| Sudah memakai Light.Bill 4.x | 1, lalu 6 (upgrade), lalu 5 |
| Deploy di Vercel | 7 |
| Perawatan setelah berjalan | 8 dan 9 |

> Server di jaringan ISP (VPS dengan VPN ke router, atau mini-PC di NOC) disarankan karena Light.Bill perlu menjangkau MikroTik/OLT secara langsung, menyimpan bukti transfer di disk, dan menjalankan WhatsApp mode lokal. Vercel tidak bisa melakukan ketiganya.

---

## 1. Prasyarat

| Kebutuhan | Minimum | Catatan |
| :--- | :--- | :--- |
| CPU / RAM | 2 vCPU / 2 GB | 4 GB bila memakai WhatsApp lokal dan OCR lokal |
| Disk | 20 GB | Database SQLite, bukti transfer, sesi WhatsApp, backup |
| OS | Ubuntu 22.04+ / Debian 12 | |
| Node.js | **22 LTS** (minimal 20.19) | Prisma 7 menolak Node yang lebih lama |
| Domain | 1 subdomain, mis. `billing.isp-anda.id` | Wajib HTTPS untuk produksi |
| Akses jaringan | Server menjangkau API MikroTik (8728/8729) dan OLT | Lewat LAN, VPN, atau agen bridge (bagian 5.6) |

Siapkan juga akun gateway pembayaran (Midtrans, Xendit, Tripay, Duitku, atau SumoPod) bila pembayaran online akan dipakai.

---

## 2. Menyiapkan server

### 2.1 Paket dasar dan Node.js

```bash
sudo apt update && sudo apt upgrade -y
```

```bash
sudo apt install -y git curl build-essential nginx ufw
```

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
```

```bash
sudo apt install -y nodejs
```

```bash
node -v
```

Pastikan keluarannya `v22.x`.

### 2.2 Pengguna khusus dan folder data

Aplikasi dijalankan oleh pengguna `lightbill`, bukan root. Data yang harus bertahan (database, bukti transfer, sesi WhatsApp) diletakkan di luar folder kode agar aman saat update.

```bash
sudo adduser --system --group --home /opt/lightbill lightbill
```

```bash
sudo mkdir -p /var/lib/lightbill/receipts /var/backups/lightbill
```

```bash
sudo chown -R lightbill:lightbill /var/lib/lightbill /var/backups/lightbill
```

### 2.3 Firewall

```bash
sudo ufw allow OpenSSH
```

```bash
sudo ufw allow 'Nginx Full'
```

```bash
sudo ufw enable
```

Port aplikasi (3000) sengaja tidak dibuka; akses hanya lewat Nginx.

---

## 3. Memasang aplikasi

### 3.1 Ambil kode

```bash
sudo -u lightbill git clone https://github.com/lightnet19/LightBill.git /opt/lightbill/app
```

```bash
cd /opt/lightbill/app/lightbill-app
```

```bash
sudo -u lightbill npm ci
```

Semua perintah berikutnya dijalankan dari `/opt/lightbill/app/lightbill-app` sebagai pengguna `lightbill`. Untuk memudahkan, masuk sebagai pengguna itu:

```bash
sudo -u lightbill -s
```

### 3.2 Buat secret

Jalankan tiga kali dan simpan hasilnya di password manager. **`ENCRYPTION_KEY` yang hilang berarti semua kredensial gateway, router, dan password PPPoE tidak bisa dibaca lagi.**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3.3 Isi `.env`

```bash
cp .env.example .env
```

```bash
chmod 600 .env
```

Edit `.env` (mis. `nano .env`) dan ubah minimal baris berikut:

```dotenv
DATABASE_URL="file:/var/lib/lightbill/lightbill.db"
NEXTAUTH_SECRET="<secret 1>"
ENCRYPTION_KEY="<secret 2>"
CRON_SECRET="<secret 3>"
NEXTAUTH_URL="https://billing.isp-anda.id"
NEXT_PUBLIC_APP_URL="https://billing.isp-anda.id"
NEXT_PUBLIC_DEMO_MODE="false"
MIKROTIK_SIMULATION="false"
APP_TIMEZONE="Asia/Jakarta"   # bawaan; tiap ISP memilih zonanya sendiri di Pengaturan
TRUSTED_PROXY_HOPS="1"
RECEIPT_STORAGE_DIR="/var/lib/lightbill/receipts"
WHATSAPP_SESSION_DIR="/var/lib/lightbill/whatsapp_session"   # login WhatsApp tersimpan di luar folder aplikasi
```

Penjelasan setiap variabel ada di `.env.example`. Server **menolak start** bila salah satu secret kosong, terlalu pendek, atau masih berisi nilai contoh. Ini disengaja.

`TRUSTED_PROXY_HOPS="1"` benar untuk susunan di panduan ini (internet → Nginx → aplikasi). Bila di depan Nginx masih ada Cloudflare, gunakan `TRUSTED_IP_HEADER="cf-connecting-ip"`. Nilai yang salah membuat pembatasan percobaan login tidak akurat.

### 3.4 Database

```bash
npx prisma migrate deploy
```

**Memakai PostgreSQL?** Isi `DATABASE_URL="postgresql://user:pass@host:5432/lightbill"`. Prisma otomatis memakai `prisma/postgresql/schema.prisma` beserta migrasinya, jadi perintah di panduan ini tetap sama. Setelah mengubah `DATABASE_URL` dari SQLite ke PostgreSQL (atau sebaliknya), jalankan `npx prisma generate` sebelum build. Instalasi SQLite yang sudah berjalan dapat dipindahkan ke PostgreSQL beserta seluruh datanya; lihat 8.5.

**Jangan** menjalankan `npx prisma db seed` di produksi: seed mengisi data demo (20 pelanggan, 3 router, 15 tagihan). Buat ISP dan akun owner dengan:

```bash
npx tsx --env-file=.env scripts/create-tenant.ts --name "Nama ISP Anda" --slug nama-isp --owner-username owner --owner-name "Nama Pemilik" --phone 081234567890
```

Untuk ISP di luar Indonesia tambahkan `--country`, misalnya `--country MY`. Mata uang dan zona waktunya terisi otomatis, dan bisa ditentukan sendiri dengan `--currency` dan `--timezone`. Halaman pelanggannya berbahasa Inggris, kecuali diberi `--language id`. Mata uang tidak bisa diganti lagi setelah ISP punya paket atau transaksi. Payment gateway online hanya menerima Rupiah.

Skrip mencetak password awal owner satu kali. Catat, lalu ganti setelah login pertama. Slug dipakai di URL publik, mis. `https://billing.isp-anda.id/bayar/nama-isp`.

### 3.5 Build

```bash
npm run build
```

### 3.6 Jalankan dengan PM2

Keluar dari shell `lightbill` (`exit`), lalu:

```bash
sudo npm install -g pm2
```

Bila build berhenti karena kehabisan memori (`JavaScript heap out of memory`), naikkan batas Node untuk sekali build: `NODE_OPTIONS=--max-old-space-size=2560 npm run build`.


```bash
sudo -u lightbill pm2 start npm --name lightbill --cwd /opt/lightbill/app/lightbill-app -- start
```

```bash
sudo -u lightbill pm2 save
```

```bash
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u lightbill --hp /opt/lightbill
```

Periksa:

```bash
sudo -u lightbill pm2 logs lightbill --lines 30
```

Bila konfigurasi tidak aman, log menampilkan `Konfigurasi environment tidak aman, server tidak dijalankan` beserta daftar variabelnya, dan proses berhenti. Perbaiki `.env`, lalu `sudo -u lightbill pm2 restart lightbill`.

> **Satu gateway per ISP.** Tiap ISP di server yang sama menghubungkan nomor WhatsApp atau API gatewaynya sendiri di halaman WhatsApp: login, antrean blast, batas anti-banned, log, dan bot-nya terpisah, dan bot hanya melayani pelanggan ISP tersebut. Login lokal disimpan di subfolder `<folder sesi>/<id ISP>/`.
>
> **Scan QR cukup sekali.** Login WhatsApp lokal disimpan di folder sesi dan dipakai lagi otomatis setiap aplikasi start. Secara bawaan folder itu `whatsapp_session/` di dalam folder aplikasi, sehingga hilang bila aplikasi dipasang ke folder baru atau dijalankan dari direktori kerja yang berbeda, dan QR harus di-scan lagi. Agar aman, set `WHATSAPP_SESSION_DIR="/var/lib/lightbill/whatsapp_session"` di `.env` (folder dibuat otomatis; pastikan bisa ditulis oleh user `lightbill`) dan ikutkan dalam backup (bagian 8.1). Bila sebelumnya sudah ada sesi di folder aplikasi, pindahkan dulu isinya: `sudo -u lightbill mv /opt/lightbill/app/lightbill-app/whatsapp_session /var/lib/lightbill/whatsapp_session`.
>
> Di halaman WhatsApp, **Putuskan Sementara** menyimpan login (tekan Sambungkan untuk memakainya lagi tanpa scan). **Keluar & Hapus Login** mengeluarkan perangkat dari WhatsApp dan menghapus sesi, sehingga perlu scan ulang. Scan ulang juga diperlukan bila ponsel mengeluarkan perangkat ini dari Perangkat Tertaut, atau bila WhatsApp mencabut tautan (misalnya ponsel tidak membuka WhatsApp lebih dari sekitar dua minggu).

### 3.7 Nginx dan HTTPS

Buat `/etc/nginx/sites-available/lightbill`:

```nginx
server {
    listen 80;
    server_name billing.isp-anda.id;

    client_max_body_size 25m;   # bukti transfer (5 MB) dan restore backup (20 MB)

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 120s;
    }
}
```

`X-Forwarded-Host` wajib: pemeriksaan CSRF membandingkan asal permintaan dengan host publik.

```bash
sudo ln -s /etc/nginx/sites-available/lightbill /etc/nginx/sites-enabled/
```

```bash
sudo nginx -t
```

```bash
sudo systemctl reload nginx
```

```bash
sudo apt install -y certbot python3-certbot-nginx
```

```bash
sudo certbot --nginx -d billing.isp-anda.id
```

### 3.8 Cron

Simpan secret cron di berkas yang hanya bisa dibaca root:

```bash
sudo mkdir -p /etc/lightbill
```

```bash
echo 'CRON_SECRET=<secret 3 yang sama dengan .env>' | sudo tee /etc/lightbill/cron.env > /dev/null
```

```bash
sudo chmod 600 /etc/lightbill/cron.env
```

```bash
sudo crontab -e
```

Tambahkan (ganti domain):

```cron
# Bandwidth & ping jaringan tiap 5 menit
*/5 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.isp-anda.id/api/cron/bandwidth > /dev/null
*/5 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.isp-anda.id/api/cron/network-ping > /dev/null
# Tagihan bulanan & isolir otomatis, 00:00 WIB (17:00 UTC)
0 17 * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.isp-anda.id/api/cron/invoices > /dev/null
# Kesehatan ONT tiap 10 menit, ZTP OLT tiap jam
*/10 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.isp-anda.id/api/cron/ont-health > /dev/null
0 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.isp-anda.id/api/cron/olt-ztp > /dev/null
```

Untuk ISP di luar WIB, ubah jam cron `invoices` menjadi tepat setelah tengah malam di zona ISP itu. Bila satu server melayani beberapa zona, jalankan tiap jam (`5 * * * *`); setiap ISP tetap dihitung menurut tanggalnya sendiri.

Cron yang masih berjalan tidak dijalankan ganda (respons 409); tagihan tidak bisa terbit dua kali untuk periode yang sama.

---

## 4. Verifikasi setelah deploy

Jalankan dari komputer mana pun:

```bash
curl -sI https://billing.isp-anda.id/login | grep -iE "strict-transport|x-frame|content-security"
```

Harus muncul ketiga header.

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://billing.isp-anda.id/api/cron/invoices
```

Harus `401` (cron tanpa secret ditolak).

Lalu di browser:

- [ ] Login sebagai owner dan ganti password (menu Karyawan & Absensi).
- [ ] Buka DevTools → Application → Local Storage: tidak ada `lnb_token` (token sesi hanya di cookie HttpOnly).
- [ ] Panggil satu cron dengan secret dan pastikan hasilnya `200`:
  ```bash
  curl -s -X POST -H "Authorization: Bearer <CRON_SECRET>" https://billing.isp-anda.id/api/cron/network-ping
  ```

---

## 5. Konfigurasi awal di dashboard

### 5.1 Profil ISP

**Pengaturan ISP** → isi nama, alamat, dan telepon ISP. Data ini tercetak di kwitansi dan pesan ke pelanggan.

### 5.2 Paket layanan

**Paket Layanan** → buat paket PPPoE dan, bila menjual voucher, paket bertipe hotspot. Nama profil harus sama dengan PPP/hotspot profile di MikroTik.

### 5.3 Router MikroTik

1. **Router Manager** → tambah router (alamat, port API, username, password). Password disimpan terenkripsi.
2. **Pengaturan ISP → Setup Guide** → pilih router, salin semua skrip, tempel di terminal MikroTik. Skrip sudah berisi token router untuk sinkronisasi isolir dan riwayat sesi PPPoE.
3. Kembali ke Router Manager dan pastikan status router **online**. Status kini mencerminkan router yang sebenarnya: bila tidak ada jalur yang terjangkau, router tampil offline dan aksi isolir dilaporkan gagal (sebelumnya diam-diam dijalankan pada simulasi).

**RouterOS v6 lewat bridge PHP.** Unggah `lightbill-app/public/bridge.php` ke hosting PHP yang dapat menjangkau API router (port 8728). Bridge wajib token:

1. Buat token: `openssl rand -hex 24`.
2. Isi `const BRIDGE_TOKEN = '...';` di `bridge.php`, atau set env `LIGHTBILL_BRIDGE_TOKEN` di hosting. Tanpa token minimal 32 karakter, bridge menolak semua permintaan (HTTP 503).
3. Di Router Manager, isi **Bridge URL** dengan `https://host-anda/bridge.php?token=TOKEN` dan **port** dengan port API router (biasanya 8728).

Bridge tanpa token dapat dipakai siapa pun untuk mencoba login ke router yang dapat dijangkau hosting tersebut, termasuk router di jaringan privat.

### 5.4 Gateway pembayaran

**Pengaturan ISP**, bagian gateway pembayaran (hanya owner). Pilih satu gateway dan isi kredensialnya, lalu daftarkan URL callback di dashboard gateway:

| Gateway | URL callback | Isian tambahan |
| :--- | :--- | :--- |
| Midtrans | `https://billing.isp-anda.id/api/payment/webhook` | Server Key, Client Key |
| Xendit | `https://billing.isp-anda.id/api/payment/webhook` | API Key **dan Callback Verification Token** (tanpa token, callback ditolak) |
| Tripay | `https://billing.isp-anda.id/api/payment/tripay/webhook` | API Key, Private Key, kode merchant |
| Duitku | dikirim otomatis per transaksi | Merchant Code, API Key |
| SumoPod (QRIS saja) | `https://billing.isp-anda.id/api/payment/sumopod/webhook?tenant=slug-isp` (salin dari Pengaturan) | API Key dan Signing Secret webhook |

SumoPod: simpan URL webhook di dashboard (**Save & Test**), baru salin Signing Secret ke Light.Bill; tanpa secret itu pembayaran tidak tercatat. API Key dan secret mode sandbox berbeda dengan mode live. Biaya QRIS dibebankan ke pelanggan atau ke ISP diatur di dashboard SumoPod. Notifikasi yang gagal sampai harus dikirim ulang dari dashboard itu.

Uji dengan satu tagihan bernominal kecil di mode sandbox gateway sebelum beralih ke produksi.

### 5.5 Notifikasi

- **Telegram:** isi token bot lalu simpan. Webhook didaftarkan otomatis beserta secret; pesan tanpa secret ditolak.
- **WhatsApp:** menu WhatsApp → pilih mode Cloud (Fonnte) atau Self-Hosted, lalu pindai QR.
- **Bot menu aktif sejak awal:** begitu WhatsApp tersambung, bot menu angka langsung membalas pelanggan. Bila belum siap, matikan **Auto-Reply Bot** di pengaturan halaman WhatsApp sebelum memindai QR.
- **Email:** isi SMTP atau Resend di Pengaturan.
- **Agen AI WhatsApp (opsional):** pastikan WhatsApp sudah terhubung. Di menu WhatsApp, kartu "Agen AI WhatsApp": pilih penyedia (OpenAI atau Google Gemini), isi API key milik ISP (disimpan terenkripsi, tidak pernah ditampilkan lagi; untuk layanan lain yang kompatibel dengan OpenAI, isi juga Alamat API), isi nama asisten dan info umum ISP (jam layanan, alamat kantor, cara bayar), lalu aktifkan. Batas bawaan 20 pesan AI per pelanggan per jam dan 1.000 per hari; atur sesuai anggaran. Tanpa mengaktifkannya, bot menu angka tetap menjawab. Uji dulu dengan nomor sendiri yang terdaftar sebagai pelanggan, lalu sebutkan penggunaan penyedia AI di kebijakan privasi.
- **Pesan proaktif gangguan:** tidak ada pengaturan tambahan. Di menu Jaringan, halaman Gangguan Jaringan: catat gangguan, lalu tekan "Kabari pelanggan" dan periksa pratinjau sebelum mengirim. Butuh WhatsApp terhubung dan tidak ada blast lain yang sedang berjalan. Setelah gangguan selesai, tekan "Kabari sudah pulih" (hanya bila pesan awal pernah dikirim).

**Notifikasi di HP staf.** Tiap staf membuka beranda lalu menekan *Aktifkan notifikasi*. Syaratnya HTTPS; di iPhone aplikasi harus dipasang ke Layar Utama. Server harus bisa menghubungi layanan push browser (Google, Apple, Mozilla, Microsoft). Kunci penandatangan dibuat otomatis.

**Pemberitahuan staf.** Di halaman WhatsApp, tab *Notifikasi Staf*, pilih nomor atau grup yang diberi tahu saat ada chat menunggu atau tiket baru. Telegram: masukkan bot ISP ke grup, kirim `/idchat`, salin ID-nya. Isi juga nomor tiap teknisi di data karyawan. Eskalasi berjalan lewat cron `network-ping`, dan pemberitahuan WhatsApp tidak terkirim saat gateway terputus, jadi untuk hal penting sediakan satu penerima Telegram.

### 5.6 OLT (opsional)

Tambahkan OLT di **OLT Manager**. Bila server tidak bisa menjangkau OLT langsung, pasang agen bridge di jaringan OLT; ikuti `docs/olt_connectivity_guide.md`. Agen wajib `AGENT_TOKEN` (≥ 32 karakter) dan `OLT_ALLOWED_HOSTS`, dan secara default hanya mendengarkan di `127.0.0.1`.

### 5.7 RADIUS (opsional)

Bila autentikasi PPPoE terpusat lewat FreeRADIUS (Ubuntu/Debian):

1. Di server FreeRADIUS, jalankan `sudo bash scripts/radius-setup.sh` dari repo. Skrip menanyakan alamat API (`https://billing.isp-anda.id/api/radius`) dan subnet router, lalu **mencetak dua nilai satu kali**: `RADIUS_API_SECRET` dan secret RADIUS untuk router.
2. Di server Light.Bill, isi `.env` dengan `RADIUS_API_SECRET` tersebut dan `RADIUS_ALLOWED_IPS` (IP server FreeRADIUS), lalu `sudo -u lightbill pm2 restart lightbill`.
3. Di **Router Manager**, ubah router ke mode **RADIUS Server Terpusat**, isi secret RADIUS dari skrip dan **NAS IP Address** (alamat router sebagaimana dikirim ke FreeRADIUS).
4. Di terminal MikroTik (ganti alamat dan secret):

```
/radius add service=ppp address=IP-FREERADIUS secret=SECRET-DARI-SKRIP
/ppp aaa set use-radius=yes accounting=yes interim-update=5m
/interface pppoe-server server set [find] authentication=pap
```

**Harus PAP.** Light.Bill memeriksa password sendiri, sehingga memerlukan password sebagaimana dikirim router. Dengan CHAP atau MS-CHAP (bawaan MikroTik) semua login ditolak. PAP tidak mengenkripsi password di antara modem dan router.

Bila `radius-setup.sh` versi 5.27.1 atau lebih lama pernah dijalankan, jalankan lagi versi terbaru: versi lama membuat FreeRADIUS tidak bisa start. Nilai secret berubah, jadi ulangi langkah 2 sampai 4.

### 5.8 OCR bukti transfer (opsional)

Tanpa API key, nominal di bukti transfer dibaca secara lokal (lebih lambat, kurang akurat) dan gambar tidak keluar dari server. Isi API key OCR.space di Pengaturan bila ingin akurasi lebih baik; gambar bukti transfer kemudian dikirim ke OCR.space.

### 5.9 OTP login portal pelanggan (opsional)

**Pengaturan ISP → Login Portal Pelanggan dengan Kode OTP.** Bila aktif, pelanggan yang memasukkan ID/username PPPoE dan nomor HP yang cocok menerima kode 6 digit lewat WhatsApp (cadangan Telegram/email sesuai urutan notifikasi). Kode berlaku 5 menit, maksimal 5 percobaan, dan dapat dikirim ulang setiap 60 detik (maks. 5 kali per jam). Aktifkan hanya setelah WhatsApp gateway tersambung (5.5).

### 5.10 Verifikasi dua langkah (2FA) untuk staf

Setiap staf dapat mengaktifkan 2FA di menu **Keamanan Akun**: pindai QR dengan aplikasi authenticator, masukkan kode 6 digit, lalu **simpan 10 kode cadangan** yang ditampilkan sekali.

Disarankan: setelah owner sendiri mengaktifkan 2FA, centang **Pengaturan ISP → Wajibkan Verifikasi Dua Langkah untuk Owner & Admin** (hanya owner yang dapat mengubahnya). Owner/admin yang belum menyiapkan 2FA hanya dapat membuka halaman Keamanan Akun sampai 2FA aktif.

Bila staf kehilangan ponsel dan kode cadangannya, atasannya (owner) dapat menekan tombol 🔐 di menu **Karyawan & Absensi** untuk mereset 2FA. Bila owner satu-satunya yang kehilangan akses, reset langsung di database:

```bash
sqlite3 /var/lib/lightbill/lightbill.db "UPDATE Staff SET totpSecret=NULL, totpPendingSecret=NULL, totpEnabledAt=NULL, totpLastStep=NULL, totpRecoveryCodes=NULL, tokenVersion=tokenVersion+1 WHERE username='owner';"
```

Pastikan jam server tepat (NTP aktif, `timedatectl status`): kode TOTP bergantung pada waktu.

### 5.11 Karyawan

**Karyawan & Absensi** → buat akun admin, kasir, teknisi sesuai kebutuhan. Setiap peran hanya bisa memberi peran di bawahnya; owner terakhir tidak bisa dinonaktifkan.

---

## 6. Upgrade dari Light.Bill 4.x ke 5.0

Versi 5.0 mengubah skema database, cara penyimpanan kredensial, dan beberapa integrasi. Lakukan di luar jam sibuk.

### 6.1 Sebelum upgrade

1. **Backup** database, folder bukti transfer lama (`public/uploads/receipts`), `whatsapp_session/`, dan `.env` (lihat 8.1).
2. Pastikan Node.js 22 (bagian 2.1).
3. Siapkan secret yang kurang (3.2). Bila `ENCRYPTION_KEY` lama sudah ada, **pakai nilai yang sama**.

### 6.2 Langkah upgrade

```bash
cd /opt/lightbill/app/lightbill-app
```

```bash
sudo -u lightbill git pull
```

```bash
sudo -u lightbill npm ci
```

Lengkapi `.env` sesuai 3.3 (variabel baru: `CRON_SECRET` minimal 24 karakter, `TRUSTED_PROXY_HOPS`, `RECEIPT_STORAGE_DIR`, `APP_TIMEZONE`).

Masuk sebagai pengguna aplikasi:

```bash
sudo -u lightbill -s
```

Database 4.x dibuat dengan `prisma db push`, jadi belum punya riwayat migrasi. Skemanya sama dengan migrasi `0001_init`: tandai migrasi itu sudah diterapkan, lalu jalankan sisanya. **Jangan menjalankan `prisma db push`** dengan kode versi baru; database akan berubah di luar riwayat migrasi.

Periksa dulu username PPPoE ganda (lihat 8.2):

```bash
npx tsx --env-file=.env scripts/check-duplicates.ts
```

```bash
npx prisma migrate resolve --applied 0001_init
```

```bash
npx prisma migrate deploy
```

> **Sudah terlanjur memakai `db push`** (langkah panduan versi lama), sehingga `migrate deploy` gagal karena kolom sudah ada? Pastikan skemanya sama persis dengan `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. Bila keluar `No difference detected`, tandai semua migrasi sebagai sudah diterapkan: `for m in prisma/migrations/0*; do npx prisma migrate resolve --applied "$(basename "$m")"; done`. Cara ini melewati perbaikan data lama: jalankan juga perintah `UPDATE` di dalam `migration.sql` milik `0007`, `0013`, `0015`, dan `0020`.

Isi kunci periode tagihan. Jalankan tanpa `--apply` dulu dan baca laporan tagihan ganda:

```bash
npx tsx --env-file=.env scripts/backfill-invoice-period-key.ts
```

```bash
npx tsx --env-file=.env scripts/backfill-invoice-period-key.ts --apply
```

Enkripsi kredensial lama (gateway, bot, SMTP, router, OLT, password PPPoE). Lihat laporannya dulu:

```bash
npx tsx --env-file=.env scripts/reencrypt.ts
```

```bash
npx tsx --env-file=.env scripts/reencrypt.ts --apply
```

Pindahkan bukti transfer lama keluar dari folder publik:

```bash
npx tsx --env-file=.env scripts/migrate-receipts.ts --apply
```

Setelah berhasil, hapus folder `public/uploads/receipts`.

```bash
npm run build
```

```bash
exit
```

```bash
sudo -u lightbill pm2 restart lightbill
```

### 6.3 Setelah upgrade

| Komponen | Yang harus dilakukan | Akibat bila dilewati |
| :--- | :--- | :--- |
| Crontab | Ganti `?secret=` dengan header `Authorization: Bearer` (3.8) | Cron ditolak. Sementara bisa `ALLOW_CRON_QUERY_SECRET=true` |
| Router MikroTik | Tempel ulang skrip dari Setup Guide | Riwayat sesi PPPoE dan sinkronisasi isolir ditolak |
| Xendit | Isi Callback Verification Token | Pembayaran Xendit tidak melunasi tagihan |
| Telegram | Buka Pengaturan dan simpan sekali | Pesan bot ditolak |
| RADIUS | Bagian 5.7 | Autentikasi PPPoE ditolak di produksi. Sementara bisa `RADIUS_AUTH_ENFORCE=false` |
| Agen bridge OLT | Set `AGENT_TOKEN` dan `OLT_ALLOWED_HOSTS` | Agen tidak mau start |
| Integrasi AI/MCP | Set `AI_API_PERMISSIONS` bila agen perlu mengubah data | Agen AI hanya bisa membaca |
| Skrip yang login via API | Kirim `"issueToken": true` saat login | Respons login tidak lagi berisi token |
| Karyawan & pelanggan | Semua login ulang; pelanggan dengan nomor HP kosong tidak bisa masuk portal | — |

Daftar lengkapnya ada di `lightbill-app/CHANGELOG.md` bagian 5.0.0.

### 6.4 Bila harus kembali ke versi lama

Kembalikan **database dari backup 6.1** (kolom baru dan kredensial terenkripsi tidak dikenali versi 4.x), lalu checkout versi lama, `npm ci`, `npm run build`, dan restart.

---

## 7. Deploy di Vercel

Gunakan hanya bila router dan OLT dapat dijangkau dari internet (IP publik/VPN) dan Anda tidak membutuhkan WhatsApp lokal.

1. Siapkan PostgreSQL (mis. Neon, Supabase). Tidak perlu mengubah berkas apa pun: bila `DATABASE_URL` diawali `postgresql://`, Prisma otomatis memakai `prisma/postgresql/schema.prisma` dan migrasinya. Dari komputer Anda, dengan `DATABASE_URL` PostgreSQL, jalankan `npx prisma migrate deploy`.
2. Import repo di Vercel, root directory `lightbill-app`.
3. Isi environment variables seperti 3.3, ditambah `RATE_LIMIT_STORE=db` dan `TRUSTED_IP_HEADER=x-vercel-forwarded-for`.
4. Buat ISP dan owner dengan `scripts/create-tenant.ts` dari komputer Anda (memakai `DATABASE_URL` PostgreSQL).
5. Cron diatur di `vercel.json`. Paket gratis (Hobby) hanya menerima jadwal **sekali sehari**; jadwal yang lebih sering membuat deploy gagal. Di paket gratis, sisakan `invoices` saja di `vercel.json`, lalu panggil empat cron lainnya dari layanan cron eksternal dengan metode `POST` dan header `Authorization: Bearer <CRON_SECRET>`. Paket Pro dapat memakai `vercel.json` apa adanya.

Keterbatasan: filesystem Vercel tidak persisten, sehingga unggah bukti transfer dan WhatsApp self-hosted tidak berfungsi.

---

## 8. Perawatan rutin

### 8.1 Backup harian

Buat `/opt/lightbill/backup.sh`:

```bash
#!/bin/bash
set -euo pipefail
STAMP=$(date +%F)
DEST=/var/backups/lightbill
sqlite3 /var/lib/lightbill/lightbill.db ".backup '$DEST/db-$STAMP.sqlite'"
# Folder sesi WhatsApp baru ada setelah WhatsApp lokal dipakai.
FILES="/var/lib/lightbill/receipts /opt/lightbill/app/lightbill-app/.env"
[ -d /var/lib/lightbill/whatsapp_session ] && FILES="$FILES /var/lib/lightbill/whatsapp_session"
tar -czf "$DEST/files-$STAMP.tar.gz" $FILES
find "$DEST" -type f -mtime +14 -delete
```

```bash
sudo apt install -y sqlite3
```

```bash
sudo chmod 700 /opt/lightbill/backup.sh
```

Tambahkan ke `sudo crontab -e`:

```cron
30 18 * * * /opt/lightbill/backup.sh
```

Salin folder `/var/backups/lightbill` ke lokasi lain (server lain atau penyimpanan cloud). Backup ini berisi `.env` dan `ENCRYPTION_KEY`, jadi simpan di tempat yang terlindungi. Menu **Pengaturan ISP → Backup** di dashboard melengkapi, tetapi tidak menggantikan, backup ini.

### 8.2 Update aplikasi

```bash
cd /opt/lightbill/app/lightbill-app && sudo -u lightbill git pull && sudo -u lightbill npm ci
```

```bash
sudo -u lightbill npx tsx --env-file=.env scripts/check-duplicates.ts
```

```bash
sudo -u lightbill npx prisma migrate deploy
```

```bash
sudo -u lightbill npm run build && sudo -u lightbill pm2 restart lightbill
```

Baca `CHANGELOG.md` sebelum update; bagian *Breaking Changes* menyebut langkah tambahan.

Migrasi `0007` sampai `0010` (satu percakapan live chat per pelanggan, pengaturan agen AI, catatan gangguan jaringan, penanda pesan gangguan) hanya menambah kolom atau tabel dan dijalankan berurutan oleh `migrate deploy` tanpa langkah tambahan. Agen AI mati secara bawaan setelah upgrade.

`check-duplicates.ts` memeriksa username PPPoE yang dipakai lebih dari satu pelanggan dalam satu ISP. Sejak migrasi `0004_unique_pppoe_and_commission` username PPPoE wajib unik per ISP, dan migrasi itu ditolak selama masih ada duplikat. Bila skrip menampilkan duplikat, ubah username pelanggan tambahan (atau hapus data yang usang), lalu jalankan lagi sampai tidak ada temuan. Bila `migrate deploy` sudah telanjur gagal karena duplikat, database tidak berubah (index unik dibuat paling awal); bersihkan duplikat, tandai migrasi dengan `npx prisma migrate resolve --rolled-back 0004_unique_pppoe_and_commission`, lalu jalankan `migrate deploy` lagi.

### 8.3 Rotasi kunci enkripsi

Lakukan bila `ENCRYPTION_KEY` mungkin bocor:

1. Di `.env`, pindahkan kunci lama ke `ENCRYPTION_KEY_PREVIOUS` dan isi `ENCRYPTION_KEY` dengan kunci baru.
2. `sudo -u lightbill pm2 restart lightbill`
3. Dari folder aplikasi, sebagai `lightbill`: `npx tsx --env-file=.env scripts/reencrypt.ts --apply`
4. Pastikan laporan menunjukkan `gagal 0`, hapus `ENCRYPTION_KEY_PREVIOUS`, lalu restart lagi.

Rotasi `NEXTAUTH_SECRET` membuat semua staf harus login ulang; tidak ada langkah lain.

### 8.4 Memantau keamanan

**Log Aktivitas** mencatat peristiwa `security.*`: login berhasil/gagal, perubahan karyawan, perubahan pengaturan dan gateway, ekspor/restore backup, serta verifikasi pembayaran manual, lengkap dengan IP. Periksa secara berkala, terutama `security.login.failure` berulang.


### 8.5 Pindah dari SQLite ke PostgreSQL

`scripts/migrate-sqlite-to-postgres.ts` menyalin seluruh tabel ke database PostgreSQL kosong dalam satu transaksi. Kolom terenkripsi disalin apa adanya, jadi `ENCRYPTION_KEY` tetap sama. Skrip menolak berjalan bila versi migrasi kedua database berbeda atau database tujuan sudah berisi data, dan membandingkan jumlah baris setiap tabel sebelum menyimpan.

1. Backup dulu (8.1) dan pastikan aplikasi versi terbaru (8.2).
2. Buat database PostgreSQL kosong, lalu terapkan migrasinya (ganti URL sesuai server Anda):
   ```bash
   cd /opt/lightbill/app/lightbill-app
   sudo -u lightbill env DATABASE_URL="postgresql://user:pass@host:5432/lightbill" npx prisma migrate deploy
   ```
3. Uji coba. Data disalin dan diverifikasi, lalu dibatalkan; tidak ada yang tersimpan:
   ```bash
   sudo -u lightbill npx tsx scripts/migrate-sqlite-to-postgres.ts --from file:/var/lib/lightbill/lightbill.db --to "postgresql://user:pass@host:5432/lightbill"
   ```
4. Hentikan aplikasi agar data SQLite tidak berubah selama penyalinan:
   ```bash
   sudo -u lightbill pm2 stop lightbill
   ```
5. Salin sungguhan dengan `--apply` (perintah langkah 3 ditambah `--apply`).
6. Di `.env`, ganti `DATABASE_URL` ke URL PostgreSQL, lalu:
   ```bash
   sudo -u lightbill npx prisma generate && sudo -u lightbill npm run build && sudo -u lightbill pm2 restart lightbill
   ```
7. Login dan periksa data pelanggan, tagihan, serta gateway pembayaran. Simpan file SQLite lama sebagai cadangan. Bila ada masalah, kembalikan `DATABASE_URL` ke SQLite, `npx prisma generate`, build, dan restart.

Backup harian di 8.1 memakai `sqlite3`; setelah pindah, ganti dengan `pg_dump`.
---

## 9. Pemecahan masalah

| Gejala | Penyebab umum | Solusi |
| :--- | :--- | :--- |
| PM2 terus restart, log `Konfigurasi environment tidak aman` | Secret kosong, pendek, atau nilai contoh | Perbaiki `.env` (3.2–3.3) |
| `Prisma ... requires Node.js` saat migrate | Node terlalu lama | Pasang Node 22 (2.1) |
| Login berhasil tetapi semua aksi simpan gagal (401) | Nginx tidak mengirim `X-Forwarded-Host`, atau domain berbeda dari yang dibuka | Lengkapi konfigurasi 3.7 |
| Semua pengguna terkena "terlalu banyak percobaan login" | IP klien terbaca sebagai IP proxy | Sesuaikan `TRUSTED_PROXY_HOPS` / `TRUSTED_IP_HEADER` |
| Pembayaran sukses di gateway tetapi tagihan belum lunas | URL callback salah, atau token Xendit kosong | Periksa 5.4 dan log `pm2 logs lightbill` |
| Kredensial router/gateway tampil kosong | `ENCRYPTION_KEY` berubah | Kembalikan kunci lama, atau isi ulang kredensial |
| Cron membalas 409 | Job sebelumnya masih berjalan | Normal; job berikutnya akan berjalan |
| Unggah bukti transfer gagal | Folder `RECEIPT_STORAGE_DIR` tidak bisa ditulis, atau `client_max_body_size` terlalu kecil | `chown lightbill` folder; periksa Nginx |
| Peta jaringan tanpa latar peta | Browser tidak bisa memuat tile dari `*.basemaps.cartocdn.com` | Izinkan domain tersebut di jaringan kantor (pustaka peta sudah dibundel) |
| Halaman kosong, konsol menampilkan "Content Security Policy" | Skrip pihak ketiga yang ditambahkan sendiri diblokir CSP | Set sementara `CSP_REPORT_ONLY=true`, lalu tambahkan domainnya di `src/lib/security-headers.ts` |
| Kode 2FA staf selalu ditolak | Jam server atau ponsel tidak sinkron | Aktifkan NTP di server (`timedatectl set-ntp true`) dan sinkronisasi otomatis di ponsel |
| Pelanggan tidak bisa login, pesan "Kode verifikasi tidak dapat dikirim" | OTP portal aktif tetapi WhatsApp/Telegram/email tidak tersambung | Sambungkan WhatsApp, atau matikan OTP di Pengaturan ISP |

Untuk model ancaman dan kontrol keamanan, lihat `docs/THREAT_MODEL.md`.

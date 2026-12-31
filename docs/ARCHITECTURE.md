# Arsitektur Light.Bill

Dokumen ini menjelaskan susunan sistem, data, autentikasi, hak akses per peran, dan kontrol keamanan Light.Bill 5.x. Untuk instalasi lihat [`DEPLOYMENT.md`](DEPLOYMENT.md); untuk analisis ancaman lihat [`THREAT_MODEL.md`](THREAT_MODEL.md).

---

## 1. Gambaran umum

Light.Bill adalah aplikasi **Next.js 16 (App Router)** yang di-deploy mandiri oleh satu ISP. Satu proses Node.js melayani dashboard staf, portal reseller, portal pelanggan, halaman publik (pembayaran, registrasi, voucher hotspot, halaman isolir), serta API untuk router, FreeRADIUS, gateway pembayaran, dan cron.

```
 Pelanggan / publik ──┐                       ┌── MikroTik (API 8728/8729, script fetch)
 Staf & reseller ─────┼─ HTTPS ─ Nginx ─ Next.js ─┼── OLT (Telnet/SSH, atau agen bridge)
 Gateway pembayaran ──┤          (proxy)   │      ├── FreeRADIUS (rlm_rest → /api/radius/*)
 Cron (crontab) ──────┘                    │      └── WhatsApp / Telegram / SMTP / OCR
                                           │
                                     Prisma 7 ── SQLite (default) / PostgreSQL
```

| Lapisan | Lokasi | Catatan |
| :--- | :--- | :--- |
| Halaman | `src/app/**/page.tsx` | Komponen klien; data diambil dari API internal |
| Penjaga halaman | `src/proxy.ts` | Mengarahkan `/dashboard` dan `/reseller` ke login bila sesi tidak valid; membuat nonce CSP untuk setiap halaman |
| API | `src/app/api/**/route.ts` | Setiap route memeriksa otorisasinya sendiri |
| Logika domain | `src/lib/` | Billing, pembayaran, MikroTik, OLT, notifikasi, keamanan |
| Data | `prisma/schema.prisma`, `prisma/migrations/` | Migrasi diperiksa sinkron oleh CI |
| Startup | `src/instrumentation.ts` | Validasi environment; proses berhenti bila secret produksi tidak aman |

---

## 2. Data

### 2.1 Database

- **SQLite** (adapter `better-sqlite3`) adalah default dan cocok untuk VPS atau mini-PC di NOC.
- **PostgreSQL** (adapter `pg`) dipakai bila `DATABASE_URL` diawali `postgresql://`. `prisma.config.ts` lalu memakai `prisma/postgresql/schema.prisma` (salinan yang dibangkitkan dari skema SQLite oleh `scripts/sync-postgres-schema.mjs`) dan migrasi di `prisma/postgresql/migrations`. CI menerapkan migrasi itu ke PostgreSQL 16 sungguhan.
- Instalasi SQLite dapat dipindah ke PostgreSQL dengan `scripts/migrate-sqlite-to-postgres.ts` (inti di `src/lib/sqlite-to-postgres.ts`): membaca dengan `better-sqlite3`, menulis dengan `pg` langsung (bukan lewat Prisma Client, yang terikat satu provider), urutan tabel dari foreign key PostgreSQL, satu transaksi. Langkahnya di `DEPLOYMENT.md` 8.5.
- Perbedaan perilaku: pencarian teks (`contains`) di SQLite tidak membedakan huruf besar/kecil, sedangkan di PostgreSQL membedakan.

### 2.2 Tenant

Skema menyimpan `tenantId` di hampir semua tabel. Satu instalasi melayani satu ISP, tetapi setiap query tetap dibatasi ke `tenantId` pengguna yang login sehingga data tidak bercampur bila beberapa ISP berbagi database. ISP dan akun owner pertama dibuat dengan `scripts/create-tenant.ts`; `prisma db seed` hanya untuk data demo.

### 2.3 Integritas tagihan

- `Invoice.periodKey` unik per pelanggan: satu tagihan langganan per periode. Tagihan hotspot dan manual tidak memakai kunci ini.
- Tanggal tagihan, jatuh tempo, prorata, dan batas laporan dihitung dalam zona waktu tiap ISP (`Tenant.timezone`, dipilih di Pengaturan; bila kosong memakai `APP_TIMEZONE`, default `Asia/Jakarta`) lewat `src/lib/time.ts`. Zona adalah argumen wajib; ambil dari `user.timezone`, `zoneOf(tenant)`, atau `tenantZone(tenantId)`. Di browser pakai `src/lib/isp-zone.ts`.
- Nominal disimpan sebagai bilangan bulat dalam satuan terkecil mata uang ISP (`Tenant.currency`): 2999 berarti US$29,99, sedangkan Rupiah tanpa sen. Hanya `src/lib/money.ts` yang mengubahnya menjadi teks, dan input harga memakai `src/components/MoneyInput.tsx`.
- Bahasa halaman pelanggan, portal mitra, serta login, menu, dan beranda dashboard: `Tenant.language` (`id` atau `en`), atau pilihan pengunjung di cookie `lb_lang`. Teks Indonesia di kode adalah kuncinya, `t('Bayar Sekarang')` dari `useLanguage()`, dengan terjemahan di `src/lib/en.ts`. `test/i18n.test.ts` gagal bila ada teks yang belum diterjemahkan. Pesan yang dikirim server (WhatsApp, email, Telegram, bot) ditulis dua bahasa berdampingan dengan `say(lang, id, en)` dan mengikuti `Tenant.language`. Menu bot untuk WhatsApp, live chat, dan simulator ada di satu tempat, `src/lib/bot-menu.ts`.
- Nomor telepon dibaca menurut negara ISP (`Tenant.country`) lewat `src/lib/phone-format.ts`; nomor negara lain memakai `+`.
- Cron dijalankan di bawah `CronLock` (`src/lib/cron-lock.ts`), sehingga job yang sama tidak berjalan ganda.

### 2.4 Enkripsi data sensitif

Kredensial disimpan dengan **AES-256-GCM** (`src/lib/crypto.ts`, kunci `ENCRYPTION_KEY`):

| Data | Mekanisme |
| :--- | :--- |
| Kunci gateway, token bot Telegram, password SMTP, kunci Resend/OCR/AI, secret webhook | Prisma client extension (`ENCRYPTED_FIELDS` di `src/lib/prisma.ts`): enkripsi saat tulis, dekripsi saat baca, termasuk `include` dan transaksi |
| Password PPPoE pelanggan dan registrasi | Sama seperti di atas |
| Password router, kredensial OLT, token agen | Dienkripsi eksplisit di route terkait |

Data lama berupa plaintext tetap terbaca dan dienkripsi oleh `scripts/reencrypt.ts`. Rotasi kunci memakai `ENCRYPTION_KEY_PREVIOUS`. Kegagalan dekripsi tidak lagi mengembalikan ciphertext secara diam-diam.

### 2.5 Berkas

| Berkas | Lokasi | Akses |
| :--- | :--- | :--- |
| Bukti transfer | `RECEIPT_STORAGE_DIR` (default `storage/receipts`, di luar `public/`) | Hanya staf berwenang lewat `/api/finance/receipts/...`; gambar di-encode ulang dengan `sharp` |
| Sesi WhatsApp lokal | `whatsapp_session/<id ISP>/` | Lokal server |
| Backup | ZIP berisi CSV + `manifest.json` (SHA-256) | Ekspor oleh owner/admin, restore hanya owner |

---

## 3. Autentikasi

| Aktor | Kredensial | Detail |
| :--- | :--- | :--- |
| Staf & reseller (browser) | Cookie HttpOnly `lnb_token` berisi JWT HS256 (`jose`) | Berlaku 12 jam, diperpanjang otomatis maksimal 7 hari sejak login. Token tidak pernah tersedia bagi JavaScript halaman. Akun dengan 2FA: password menghasilkan *challenge* 5 menit (`/api/auth/login`), lalu kode TOTP atau kode cadangan menukarnya dengan sesi (`/api/auth/login/totp`) |
| Staf (skrip/API) | `Authorization: Bearer <JWT>` | Diperoleh dengan login `{"issueToken": true}` |
| Agen AI (API) | Header `X-AI-Key` | Bertindak sebagai admin dengan izin `AI_API_PERMISSIONS` (default hanya-baca) |
| Pelanggan | JWT bertipe `client` | Login dengan ID/username PPPoE + nomor HP, ditambah kode OTP bila `Tenant.clientLoginOtp` aktif (`src/lib/client-otp.ts`) |
| Cron | `Authorization: Bearer <CRON_SECRET>` | Dibandingkan constant-time |
| Router MikroTik | Token per router (`syncToken`) di URL skrip | Untuk sinkronisasi isolir dan webhook sesi PPPoE |
| FreeRADIUS | HTTP Basic `RADIUS_API_SECRET` + allowlist IP | `src/lib/radius-guard.ts` |
| Gateway pembayaran | Signature / callback token per gateway, lalu konfirmasi ke API gateway | `src/lib/payment/verify.ts` |
| Telegram | Header `X-Telegram-Bot-Api-Secret-Token` | Secret dibuat saat webhook didaftarkan |

**2FA (TOTP).** RFC 6238 (`src/lib/totp.ts`), rahasia terenkripsi di `Staff.totpSecret`, kode cadangan sebagai hash HMAC, `totpLastStep` mencegah pemakaian ulang kode. Bila `Tenant.requireAdminTotp` aktif, owner/admin tanpa 2FA hanya boleh memakai `/api/auth/totp`, `/api/auth/refresh`, dan `/api/auth/logout`; diperiksa dari data akun pada setiap request (`src/lib/auth.ts`), dan halaman lain dialihkan ke `/dashboard/security` oleh `src/proxy.ts`.

**Pencabutan sesi.** Token staf membawa `ver` yang harus sama dengan `Staff.tokenVersion`; versi dinaikkan saat logout dari semua perangkat, ganti password/peran, atau penonaktifan. Token pelanggan memakai `Customer.clientTokenVersion`.

**CSRF.** Permintaan berbasis cookie dengan metode POST/PUT/PATCH/DELETE harus berasal dari origin yang sama, diperiksa dengan Fetch Metadata (`Sec-Fetch-Site`) atau `Origin`/`Referer` dibandingkan dengan host (termasuk `X-Forwarded-Host`). Implementasi: `src/lib/csrf.ts`.

---

## 4. Otorisasi

### 4.1 Model

- Izin didefinisikan sebagai `Action` di `src/lib/permissions.ts`; setiap peran memiliki daftar izin (`ROLE_PERMISSIONS`), diperiksa dengan `can(user, Action.X)`.
- Route API memakai guard `requireStaff(req, Action.X)`, `requireAnyStaff`, atau `requireReseller` dari `src/lib/auth.ts`.
- `src/lib/route-policy.ts` mencatat kebijakan setiap route dan metode. Test `test/authz/coverage.test.ts` gagal bila ada route tanpa kebijakan, dan `matrix.test.ts` menguji setiap peran terhadap setiap route.
- Peringkat peran: owner 5, admin 4, noc 3, kasir 3, teknisi 2, reseller 1. Staf hanya dapat memberi atau mengubah peran di bawah peringkatnya sendiri; owner aktif terakhir tidak dapat diturunkan atau dinonaktifkan. Bila belum ada owner aktif, admin dapat membuatnya.

### 4.2 Matriks akses

✅ penuh · 👁️ lihat saja · ❌ tidak ada akses

| Modul | Owner | Admin | NOC | Kasir | Teknisi | Reseller |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Pengaturan ISP | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Pengaturan gateway pembayaran | ✅ | ✅¹ | ❌ | ❌ | ❌ | ❌ |
| Karyawan | ✅ | ✅ | 👁️ | ❌ | ❌ | ❌ |
| Absensi sendiri | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| Pelanggan | ✅ | ✅ | 👁️ | ✅ | 👁️ | ❌ |
| Password PPPoE & data sensitif pelanggan | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ |
| Billing & tagihan | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Verifikasi bukti transfer | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Laporan keuangan & pengeluaran | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Router, OLT, jaringan | ✅ | ✅ | ✅ | ❌² | 👁️ | ❌ |
| Gangguan jaringan (lihat; catat, ubah, kabari pelanggan) | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ |
| Kredensial perangkat | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Hotspot & voucher, mitra | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Registrasi lapangan (mengajukan) | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ |
| Registrasi lapangan (menyetujui) | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Tiket helpdesk | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| Job order teknisi | ✅ | ✅ | ✅ | ❌ | 👁️ | ❌ |
| Live chat | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| WhatsApp blast & template | ✅ | ✅ | ❌ | ✅³ | ❌ | ❌ |
| Pengaturan agen AI WhatsApp | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Inventaris | ✅ | ✅ | ✅ | 👁️ | 👁️⁴ | ❌ |
| Log aktivitas & audit | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| Ekspor backup | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Restore backup | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Portal reseller | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |

¹ Hanya bila belum ada owner aktif. ² Kasir menerima daftar nama router saja untuk menautkan pelanggan. ³ Mengirim pesan; pengaturan kanal WhatsApp hanya owner/admin. ⁴ Teknisi dapat memakai stok untuk pekerjaan.

Sumber kebenaran adalah `ROLE_PERMISSIONS`; tabel ini ringkasannya.

---

## 5. Pembayaran

Semua pelunasan melewati satu layanan idempoten, `settleInvoices` (`src/lib/payment/settle-invoice.ts`), baik dari pelunasan manual, verifikasi bukti transfer, maupun webhook. Callback ganda tidak melunasi atau menerbitkan voucher dua kali.

| Gateway | Endpoint callback | Verifikasi |
| :--- | :--- | :--- |
| Midtrans | `/api/payment/webhook` | Signature SHA-512, lalu cek status ke API Midtrans |
| Xendit | `/api/payment/webhook` | Callback token, lalu cek invoice ke API Xendit berdasarkan `external_id` milik kita |
| Tripay | `/api/payment/tripay/webhook` | HMAC private key (constant-time) |
| Duitku | `/api/payment/duitku/webhook` | Signature MD5 (constant-time) |
| SumoPod | `/api/payment/sumopod/webhook?tenant=<slug>` | Tanda tangan Svix (HMAC-SHA256) dengan Signing Secret per ISP; API SumoPod tidak punya cek status |
| Simulator | `/api/payment/simulator/webhook` | HMAC `SIMULATOR_SECRET`; nonaktif di produksi kecuali `ENABLE_PAYMENT_SIMULATOR=true` |

Untuk setiap gateway, nominal yang dibayar wajib mencukupi tagihan. Tripay, Duitku, SumoPod, dan simulator mengidentifikasi pembayaran lewat `PaymentTransaction.externalRef`; Midtrans dan Xendit lewat `Invoice.externalId`. Pembelian voucher hotspot ditandai catatan `HOTSPOT_VOUCHER:` pada tagihan dan dipenuhi oleh `src/lib/payment/fulfillment.ts`.

---

## 6. Integrasi jaringan

- **MikroTik:** API RouterOS (`node-routeros`) untuk PPPoE, hotspot, dan monitoring. Skrip yang dibangkitkan (Setup Guide, sinkronisasi isolir) disanitasi lewat `src/lib/routeros-script.ts`.
- **RADIUS:** FreeRADIUS `rlm_rest` memanggil `/api/radius/auth` dan `/api/radius/acct`; atribut dikembalikan dalam format objek `rlm_rest`.
- **OLT:** Telnet/SSH langsung atau lewat agen bridge (`src/lib/olt/agent`). Semua masukan CLI divalidasi di `src/lib/olt/validate.ts`.

---

## 7. Kontrol keamanan lain

| Kontrol | Implementasi |
| :--- | :--- |
| Rate limit per IP tepercaya | `src/lib/rate-limit.ts`, `src/lib/client-ip.ts`. Login 10/menit per IP + 5 kegagalan per akun per 15 menit; checkout 10/menit; login pelanggan 20/menit; lookup isolir 30/menit; webhook 300/menit. Penyimpanan `memory` atau `db` |
| Faktor kedua untuk halaman publik | `/bayar` dan pencarian manual `/isolir` meminta 4 digit terakhir nomor HP |
| Header keamanan | Halaman: CSP dengan nonce per request dari `src/proxy.ts` (`script-src 'nonce-…' 'strict-dynamic'`, tanpa `'unsafe-inline'`); API: `default-src 'none'`. Ditambah HSTS, nosniff, Referrer-Policy (`src/lib/security-headers.ts`). `CSP_REPORT_ONLY=true` untuk diagnosis |
| Error | `serverError()` mencatat detail di log server dan mengembalikan pesan umum dengan kode referensi |
| Audit | `auditSecurity()` mencatat `security.*` (login, perubahan staf/pengaturan, backup, verifikasi pembayaran) beserta IP |
| Validasi startup | `src/lib/env.ts` menolak secret kosong, pendek, atau berisi nilai contoh |

---

## 8. Agen AI WhatsApp dan gangguan jaringan

Dua fitur yang saling terhubung. Keduanya memakai mesin WhatsApp yang sama (`src/lib/whatsapp-engine.ts`), jadi batas anti-banned dan mode gateway (lokal Baileys atau cloud) berlaku untuk keduanya.

### 8.1 Agen AI untuk pelanggan

| Bagian | Lokasi | Catatan |
| :--- | :--- | :--- |
| Pengaturan per ISP | kolom `ai*` di `Tenant` (migrasi `0008`) | `aiApiKey` dienkripsi seperti rahasia lain; mati secara bawaan; batas bawaan 20 pesan/jam per pelanggan dan 1.000/hari per ISP |
| Alur pesan | `src/lib/ai/whatsapp-agent.ts` | Pesan masuk dari pelanggan yang dikenali memanggil agen. Bila agen mati, batas harian ISP terlewati, atau layanan AI gagal, bot menu angka menjawab; bila batas per jam pelanggan terlewati atau agen memutuskan, percakapan diserahkan ke live chat staf. Selama staf menangani percakapan, bot diam; aturannya di `src/lib/chat-conversation.ts` (`whoAnswers`): bot kembali setelah chat ditutup atau setelah `staffHoldMinutes` tanpa balasan staf |
| Alat | `src/lib/ai/tools.ts` | `lihat_profil`, `lihat_tagihan`, `buat_link_bayar`, `cek_gangguan_area`, `cek_modem`, `buat_tiket`, `status_tiket`, `serahkan_ke_staf`. Setiap alat menerima identitas pelanggan dari server, bukan dari model |
| Prompt | `src/lib/ai/agent.ts` | Persona, aturan jujur (mengaku asisten otomatis bila ditanya; tidak menyatakan jaringan normal tanpa data), dan batas wewenang |
| Klasifikasi ONT | `src/lib/olt/classify.ts` | Satu fungsi untuk dasbor OLT dan agen, jadi pelanggan mendengar kondisi yang sama dengan yang dilihat staf |

Prinsip: **model tidak menghitung uang dan tidak memilih identitas**. Nominal berasal dari `invoiceTotal`/`PAYABLE_STATUSES` yang sama dengan checkout; pemeriksaan modem ke router dibatasi 3 kali per 10 menit per pelanggan; pembuatan tiket tidak menduplikasi tiket sejenis yang masih berjalan; pemanggilan alat tercatat di log aktivitas.

### 8.2 Gangguan jaringan dan pesan proaktif

- **Model data:** `NetworkIncident` (migrasi `0009`) menunjuk tepat satu router, ODC, atau ODP; satu target hanya boleh punya satu gangguan aktif. Kolom `noticeAt`/`noticeCount` dan `resolvedNoticeAt`/`resolvedNoticeCount` (migrasi `0010`) menandai pesan proaktif yang sudah terkirim.
- **Cakupan:** `src/lib/network-incidents.ts` menerjemahkan target menjadi pelanggan terdampak: router menjangkau semua pelanggannya, ODC menjangkau semua ODP di bawahnya, ODP menjangkau pelanggan ODP itu. Agen dan pesan proaktif memakai fungsi cakupan yang sama.
- **Usulan:** pemantauan hanya mengusulkan, tidak pernah mencatat sendiri: router yang tidak menjawab pemeriksaan berkala, dan ODP dengan minimal 3 ONT LOS yang setengah atau lebih dari ONT-nya. ONT yang sekadar offline tidak dihitung karena bisa berarti listrik pelanggan mati.
- **Pesan proaktif** (`src/lib/incident-notices.ts`, aksi `notice_preview` dan `notice_send` di `/api/network/incidents`): pratinjau menampilkan penerima, yang dilewati, dan contoh pesan; pengiriman membutuhkan konfirmasi. Penerima hanya pelanggan aktif di bawah target, satu pesan per nomor, tanpa pelanggan ISP lain. Isi dari templat tetap tanpa teks bebas dari staf. Setiap jenis (gangguan, pulih) hanya sekali; penandanya diklaim secara atomik sebelum antrean dibuat dan dikembalikan bila antrean gagal dibuat. Dikirim lewat antrean blast (jeda acak, batas harian), sehingga hanya satu blast berjalan pada satu waktu.
- **Izin:** `VIEW_NETWORK` untuk melihat, `MANAGE_NETWORK` untuk mencatat, mengubah, dan mengabari. NOC memegang `MANAGE_NETWORK` tetapi tidak `MANAGE_MESSAGING`; itu disengaja karena pesannya templat tetap, perlu konfirmasi, dan sekali per jenis.

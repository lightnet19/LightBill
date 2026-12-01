# Model Ancaman Light.Bill

Dokumen ini menjelaskan aset yang dilindungi, batas kepercayaan, ancaman utama, kontrol yang sudah ada di kode, serta risiko yang masih diterima. Bacalah bersama [`ARCHITECTURE.md`](ARCHITECTURE.md) (autentikasi dan matriks hak akses), [`DEPLOYMENT.md`](DEPLOYMENT.md) (konfigurasi produksi), dan `lightbill-app/src/lib/route-policy.ts`.

## 1. Aset

| Aset | Lokasi | Dampak jika bocor/diubah |
|---|---|---|
| Kredensial gateway pembayaran (Midtrans, Xendit, Tripay, Duitku) | `Tenant.*` (terenkripsi AES-256-GCM) | Penarikan dana, pemalsuan transaksi |
| Token bot Telegram, SMTP, Resend, OCR, AI | `Tenant.*` (terenkripsi) | Pengiriman pesan atas nama ISP, biaya API |
| Kredensial router MikroTik & OLT | `Router.password`, `OltDevice.*` (terenkripsi) | Pengambilalihan jaringan pelanggan |
| Password PPPoE pelanggan | `Customer.pppoePass`, `CustomerRegistration.pppoePass` (terenkripsi) | Pencurian layanan |
| Sesi staf | Cookie HttpOnly `lnb_token` (JWT HS256, 12 jam, maks. 7 hari) | Akses penuh sesuai peran |
| Status tagihan & saldo reseller | `Invoice`, `Mitra.balance` | Kerugian finansial |
| Bukti transfer pelanggan | `storage/receipts` (di luar `public/`) | Kebocoran data pribadi |
| Backup | ZIP ekspor (tanpa hash password kecuali owner meminta) | Kebocoran seluruh data tenant |

## 2. Aktor & batas kepercayaan

1. **Internet publik** — halaman `/bayar`, `/invoice`, `/isolir`, `/daftar`, `/hotspot`, webhook. Tidak dipercaya.
2. **Pelanggan** — token klien (`type: client`, dicabut lewat `clientTokenVersion`).
3. **Staf** — peran `owner > admin > kasir/teknisi/cs`, `reseller` terpisah. Izin di `src/lib/permissions.ts`.
4. **Agen AI** — `X-AI-Key`, default hanya-baca (`AI_API_PERMISSIONS`).
5. **Gateway pembayaran** — dipercaya hanya setelah verifikasi tanda tangan *dan* konfirmasi ulang ke API gateway.
6. **Router/FreeRADIUS/agen OLT** — mesin di jaringan ISP; diautentikasi dengan token per router, `RADIUS_API_SECRET`, `AGENT_TOKEN`.
7. **Cron** — `CRON_SECRET` via `Authorization: Bearer`.
8. **Reverse proxy** — satu-satunya sumber IP klien yang dipercaya (`TRUSTED_PROXY_HOPS` / `TRUSTED_IP_HEADER`).

## 3. Ancaman (STRIDE) dan kontrol

| Ancaman | Contoh | Kontrol | Lokasi |
|---|---|---|---|
| **Spoofing** | Pemalsuan webhook pembayaran | Signature timing-safe + pull status ke gateway + cek nominal; settlement idempoten | `lib/payment/verify.ts`, `settle-invoice.ts` |
| | Token klien dipakai di API staf | Klaim `type` diperiksa; `tokenVersion` | `lib/auth.ts`, `auth-client.ts` |
| | Brute force login / lookup isolir | Rate limit per IP tepercaya + per akun; faktor kedua (4 digit HP) | `lib/rate-limit.ts`, `client-ip.ts` |
| **Tampering** | Injeksi skrip RouterOS / CLI OLT | Sanitasi komentar & identifier; validasi input OLT | `lib/routeros-script.ts`, `lib/olt/validate.ts` |
| | Restore backup berbahaya | Hanya owner, konfirmasi slug, manifest SHA-256, batas ukuran ZIP, validasi baris | `api/backup/restore` |
| | Bridge PHP v6 dipakai sebagai relay untuk menebak login router | Token wajib (≥ 32 karakter, `hash_equals`), hanya POST, tanpa CORS | `public/bridge.php` |
| | CSRF terhadap sesi cookie | Fetch Metadata / cek Origin untuk metode non-aman | `lib/csrf.ts` |
| | Tagihan ganda | `@@unique([customerId, periodKey])` + `CronLock` | `prisma/schema.prisma` |
| **Repudiation** | Staf menyangkal perubahan peran/pengaturan | Audit `security.*` dengan IP | `lib/audit.ts` |
| **Information disclosure** | XSS mencuri token | Token tidak pernah ke JavaScript (HttpOnly); instruksi bayar dirender sebagai teks; CSP ber-nonce tanpa `'unsafe-inline'` untuk skrip | `lib/api.ts`, `lib/security-headers.ts`, `proxy.ts` |
| **Spoofing** | Password admin bocor (phishing, dipakai ulang) | 2FA TOTP dengan kode cadangan; dapat diwajibkan untuk owner/admin; kode salah ikut mengunci akun | `lib/totp.ts`, `api/auth/login/totp`, `api/auth/totp` |
| **Spoofing** | Login portal pelanggan hanya dengan ID + nomor HP (data yang mudah diketahui orang lain) | OTP opsional per ISP: kode 6 digit, hash HMAC, 5 menit, 5 percobaan, sekali pakai | `lib/client-otp.ts` |
| | Kebocoran rahasia dari DB/backup | Enkripsi kolom; ekspor tanpa hash password & password portal | `lib/prisma.ts`, `api/backup/export` |
| | Pesan error membocorkan internal | `serverError()` dengan kode referensi | `lib/http.ts` |
| | Payload QRIS dikirim ke pihak ketiga | QR dibuat lokal | `api/public/invoice/[id]` |
| **Denial of service** | Upload bukti raksasa | Batas ukuran, re-encode `sharp` | `lib/receipt-storage.ts` |
| | Cron dipanggil berulang | Bearer secret + `CronLock` | `lib/cron-auth.ts`, `lib/cron-lock.ts` |
| **Elevation of privilege** | Admin menaikkan diri jadi owner | Aturan peringkat peran; owner terakhir dilindungi | `api/staff` |
| | Endpoint tanpa guard | Tes cakupan: setiap route wajib terdaftar di `ROUTE_POLICY` | `test/authz/coverage.test.ts` |

## 4. Konfigurasi yang wajib benar di produksi

Server menolak start (exit 1) bila `NEXTAUTH_SECRET`/`JWT_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, atau `DATABASE_URL` kosong, terlalu pendek, atau masih placeholder (`src/lib/env.ts`). Selain itu operator harus:

- Menjalankan aplikasi di belakang HTTPS (HSTS dikirim di produksi) dan mengatur `TRUSTED_PROXY_HOPS` sesuai topologi.
- Mengatur `RADIUS_API_SECRET` (dan `RADIUS_ALLOWED_IPS`) bila memakai mode RADIUS.
- Menjalankan agen OLT hanya di `127.0.0.1` atau jaringan privat dengan `AGENT_TOKEN` ≥ 32 karakter dan `OLT_ALLOWED_HOSTS`.
- Setelah upgrade: `npx tsx scripts/reencrypt.ts --apply` untuk mengenkripsi rahasia lama.
- Rotasi kunci: set kunci baru di `ENCRYPTION_KEY`, kunci lama di `ENCRYPTION_KEY_PREVIOUS`, jalankan `reencrypt.ts --apply`, lalu hapus `ENCRYPTION_KEY_PREVIOUS`.

## 5. Risiko yang masih diterima

| Risiko | Alasan | Mitigasi berikutnya |
|---|---|---|
| `style-src` mengizinkan `'unsafe-inline'` | Atribut `style` dipakai luas di UI; injeksi gaya tidak dapat menjalankan skrip | Pindahkan gaya ke kelas CSS secara bertahap |
| Tile peta dari `*.basemaps.cartocdn.com` | Data gambar saja, bukan skrip | Server tile sendiri bila dibutuhkan |
| Bukti transfer dikirim ke OCR.space bila ISP mengisi API key | Pilihan sadar ISP demi akurasi OCR | Tanpa key, OCR berjalan lokal (sejak 5.0.0) |
| `npm audit`: `prisma` CLI → `effect` (ReDoS), `archiver` → `minimatch` | Hanya tooling / jalur glob yang tidak dipakai | Pantau rilis upstream |
| 2FA staf opsional kecuali ISP mewajibkannya untuk owner/admin | Peran lain (kasir, teknisi) jarang memegang aksi berisiko tinggi | Aktifkan kewajiban 2FA; pertimbangkan untuk semua peran |
| Reset 2FA owner tunggal memerlukan akses database | Tidak ada pemulihan lewat kanal lain | Simpan kode cadangan di tempat aman; prosedur di `DEPLOYMENT.md` 5.10 |
| Kunci enkripsi berada di env proses yang sama dengan DB | Tidak ada KMS | KMS/secret manager bila tersedia |

## 6. Cara melaporkan kerentanan

Jangan membuka issue publik. Hubungi pemelihara secara privat (mis. GitHub Security Advisory di repositori ini) dan sertakan langkah reproduksi.

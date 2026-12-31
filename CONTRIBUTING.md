# Panduan Berkontribusi (Contributing Guide)

[English](CONTRIBUTING.en.md)

Terima kasih telah tertarik untuk berkontribusi dalam pengembangan **Light.Bill**! Kami menyambut segala bentuk kontribusi, mulai dari melaporkan bug, menyempurnakan dokumentasi, hingga menulis fitur baru.

---

## 🛠️ Setup Environment Pengembangan

Ikuti langkah-langkah berikut untuk menjalankan project ini di komputer lokal Anda:

1. **Fork & Kloning Repositori**
   Fork repositori ini di GitHub, lalu kloning ke komputer lokal Anda:
   ```bash
   git clone https://github.com/USERNAME/LightBill.git
   cd LightBill
   ```

2. **Instalasi Dependensi**
   Masuk ke direktori aplikasi utama dan instal dependensi menggunakan npm:
   ```bash
   cd lightbill-app
   npm install
   ```

3. **Konfigurasi Environment**
   Salin file template `.env.example` menjadi `.env` di dalam folder `lightbill-app`:
   ```bash
   cp .env.example .env
   ```
   *Catatan:* Konfigurasi default sudah menggunakan SQLite (`dev.db`) dan simulasi MikroTik (`MIKROTIK_SIMULATION="true"`), sehingga Anda tidak memerlukan perangkat keras MikroTik atau database luar untuk mulai berkontribusi.

4. **Inisialisasi Database**
   Terapkan migrasi Prisma untuk membuat schema SQLite lokal, lalu isi data demo:
   ```bash
   npx prisma migrate deploy
   npx prisma db seed
   ```
   Prasyarat: Node.js 22 LTS (minimal 20.19; Prisma 7 menolak versi lebih lama).

5. **Jalankan Aplikasi**
   Jalankan server pengembangan:
   ```bash
   npm run dev
   ```
   Buka [http://localhost:3000](http://localhost:3000) di browser Anda.

---

## 🚦 Alur Kontribusi (Git Workflow)

1. Buat branch baru dari `main` dengan nama yang deskriptif:
   - Fitur baru: `feat/nama-fitur`
   - Perbaikan bug: `fix/nama-bug`
   - Dokumentasi: `docs/nama-perubahan`
2. Lakukan perubahan kode. Pastikan Anda menulis kode dengan bersih dan mengikuti arsitektur yang sudah ada.
3. Jalankan pengecekan yang sama dengan CI sebelum commit:
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   ```
   Juga lint (wajib untuk seluruh proyek):
   ```bash
   npx eslint . --max-warnings 0
   ```
   **Pastikan type check, test, lint, dan build berhasil tanpa error/warning.** Test memakai database SQLite sementara, jadi tidak menyentuh `dev.db` Anda.

   Untuk perubahan tampilan atau alur, jalankan juga uji end-to-end (memakai build dari langkah sebelumnya dan database sendiri di `e2e/.tmp`):
   ```bash
   npx playwright install chromium   # sekali saja
   npm run test:e2e
   ```
   Halaman baru ditambahkan ke daftar di `e2e/pages.spec.ts`.
4. Bila mengubah `prisma/schema.prisma`, buat migrasi dan commit folder migrasinya:
   ```bash
   npx prisma migrate dev --name deskripsi-perubahan
   node scripts/sync-postgres-schema.mjs
   DATABASE_URL=postgresql://... SHADOW_DATABASE_URL=postgresql://... npx prisma migrate dev --name deskripsi-perubahan
   ```
   Perintah pertama membuat migrasi SQLite, kedua menyalin skema ke `prisma/postgresql/`, ketiga membuat migrasi PostgreSQL (butuh server PostgreSQL lokal). CI menolak PR bila salah satu tidak sinkron.
5. Lakukan commit dengan pesan yang jelas (disarankan mengikuti standar *Conventional Commits*, misal: `feat: add bandwidth auto monitoring`).
6. Push branch Anda ke repositori fork dan buat **Pull Request (PR)** ke branch `main` repositori utama.

---

## 📜 Panduan Gaya Penulisan Kode (Style Guide)

- **UI & Styling:**
  - Tata letak, jarak, dan huruf: utility **Tailwind v4** (skala standar, `gap-2` = 8px).
  - Komponen bersama: `card`, `btn`, `badge`, `form-input`, `data-table` dari `src/app/globals.css`. Utility selalu menang atas kelas komponen.
  - Warna: pakai token tema (`text-muted`, `bg-card`, `border-border`, `text-primary`, `text-success`), bukan warna tetap, supaya mode gelap dan terang ikut benar. Konfigurasinya di `src/app/tw.css`.
  - Preflight Tailwind tidak dipakai; gaya dasar tetap dari `globals.css`.
- **Type Safety:** Selalu tulis kode dalam TypeScript dengan mengetik type secara eksplisit. Hindari penggunaan tipe data `any` jika memungkinkan.
- **Keamanan:** Jangan pernah menyimpan kredensial, token, atau secret key secara hardcoded di dalam file kode. Gunakan environment variables.
- **Otorisasi:** Setiap route API baru wajib memakai guard dari `src/lib/auth.ts` (`requireStaff(req, Action.X)`, `requireAnyStaff`, `requireReseller`) dan didaftarkan di `src/lib/route-policy.ts`. Test `test/authz/coverage.test.ts` gagal bila ada route yang tidak terdaftar.
- **Cron:** Gunakan `verifyCronRequest` (`src/lib/cron-auth.ts`) dan `withCronLock` (`src/lib/cron-lock.ts`) untuk setiap job cron baru.
- **Error:** Kembalikan error 500 lewat `serverError()` (`src/lib/http.ts`), jangan kirim `error.message` ke klien.
- **Rahasia di database:** Kolom kredensial baru didaftarkan di `ENCRYPTED_FIELDS` (`src/lib/prisma.ts`) agar terenkripsi otomatis.
- **Peristiwa keamanan:** Catat perubahan sensitif dengan `auditSecurity()` (`src/lib/audit.ts`).

Laporkan celah keamanan secara privat ke pemelihara, bukan lewat Issues publik. Model ancaman ada di `docs/THREAT_MODEL.md`.

Jika Anda memiliki pertanyaan lebih lanjut, jangan ragu untuk membuka diskusi di tab *Issues* di GitHub. Selamat berkode! 🚀

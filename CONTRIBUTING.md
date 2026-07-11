# Panduan Berkontribusi (Contributing Guide)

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
   Jalankan migrasi Prisma untuk membuat schema SQLite lokal dan jalankan seeder untuk mengisi data pengujian:
   ```bash
   npx prisma db push
   npx prisma db seed
   ```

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
3. Jalankan pengecekan TypeScript dan build lokal sebelum melakukan commit:
   ```bash
   npx tsc --noEmit
   npm run build
   ```
   **Pastikan build berhasil tanpa error/warning!**
4. Lakukan commit dengan pesan yang jelas (disarankan mengikuti standar *Conventional Commits*, misal: `feat: add bandwidth auto monitoring`).
5. Push branch Anda ke repositori fork dan buat **Pull Request (PR)** ke branch `main` repositori utama.

---

## 📜 Panduan Gaya Penulisan Kode (Style Guide)

- **UI & Styling:** Project ini menggunakan kombinasi TailwindCSS dan Vanilla CSS custom. Harap perhatikan konsistensi desain, skema warna HSL yang premium, dark mode, dan responsivitas halaman.
- **Type Safety:** Selalu tulis kode dalam TypeScript dengan mengetik type secara eksplisit. Hindari penggunaan tipe data `any` jika memungkinkan.
- **Keamanan:** Jangan pernah menyimpan kredensial, token, atau secret key secara hardcoded di dalam file kode. Gunakan environment variables.
- **Failsafe:** Gunakan helper `verifyCronRequest` yang aman untuk setiap rute API cron baru yang Anda buat.

Jika Anda memiliki pertanyaan lebih lanjut, jangan ragu untuk membuka diskusi di tab *Issues* di GitHub. Selamat berkode! 🚀

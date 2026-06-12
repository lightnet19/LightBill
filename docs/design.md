# Dokumen Desain & Arsitektur (Design & Architecture) — Light.Bill

## 1. Panduan Visual & Tema (Aesthetic Guidelines)
Antarmuka pengguna Light.Bill mengusung estetika premium modern yang adaptif. Aplikasi tidak hanya mendukung **Mode Gelap (Dark Mode)** pekat nan futuristik untuk kenyamanan malam hari, tetapi juga mendukung **Mode Terang (Light Mode)** yang bersih, kontras tinggi, dan elegan, serta **Mode Otomatis (System Mode)** yang menyesuaikan dengan pengaturan tema sistem operasi pengguna.

Hal ini dicapai dengan memanfaatkan arsitektur **CSS Custom Properties (CSS Variables)** berbasis HSL yang di-switch secara dinamis melalui penambahan kelas pada elemen `<html>` (menggunakan library `next-themes` pada Next.js).

---

### 1.1. Palet Warna Adaptif (Adaptive HSL CSS Variables)
Dengan mendefinisikan warna dalam bentuk variabel HSL, kita dapat merancang sistem UI yang berganti tema secara instan tanpa duplikasi kode CSS.

| Elemen UI | Variabel CSS | Mode Gelap (Dark Mode) | Mode Terang (Light Mode) | Keterangan Rupa |
|---|---|---|---|---|
| **Background Utama** | `--background` | `224 25% 8%` (Deep Charcoal) | `210 40% 96%` (Ice White) | Warna dasar halaman aplikasi |
| **Background Card & Panel** | `--card` | `224 20% 13%` (Elevated Slate) | `0 0% 100%` (Pure White) | Panel, kartu info, sidebar, & header |
| **Teks Utama** | `--foreground` | `210 40% 98%` (Soft Ice White) | `224 25% 12%` (Deep Obsidian) | Judul, angka utama, & teks konten |
| **Teks Sekunder (Muted)**| `--muted-fg` | `215 20% 65%` (Slate Gray) | `215 15% 42%` (Muted Indigo) | Label kecil, info tambahan, & placeholder |
| **Garis Pembatas (Border)**| `--border` | `224 20% 18%` (Border Slate) | `220 15% 88%` (Cool Border) | Divider tabel, batas input, & garis card |
| **Aksen Utama (Primary)** | `--primary` | `250 85% 65%` (Cyber Indigo) | `250 80% 55%` (Active Indigo) | Tombol aktif, status sorot, & link |
| **Aksen Sekunder** | `--secondary` | `190 90% 55%` (Bright Cyan) | `190 85% 45%` (Ocean Blue) | Grafik transfer, indikator, & highlight |
| **Status Sukses (Lunas)** | `--success` | `145 80% 45%` (Emerald Green) | `145 75% 38%` (Deep Emerald) | Router online, lunas, aktif |
| **Status Peringatan** | `--warning` | `38 95% 55%` (Solar Amber) | `38 90% 45%` (Amber Gold) | Jatuh tempo, isolir, tugas pending |
| **Status Bahaya (Error)** | `--danger` | `355 85% 55%` (Neon Crimson) | `355 80% 50%` (Crimson Red) | Router offline, batal, gangguan |

---

### 1.2. Implementasi Sistem Toggling Tema (Theme Switcher Engine)
Tema diatur menggunakan library `next-themes` yang menyuntikkan class `.light` atau `.dark` secara otomatis pada elemen `<html>`.

#### 1.2.1. Kode CSS Sistem Variabel (`src/styles/globals.css`):
```css
/* Pengaturan Variabel Default (Mode Gelap) */
:root {
  --background: 224 25% 8%;
  --foreground: 210 40% 98%;
  --card: 224 20% 13%;
  --card-foreground: 210 40% 98%;
  --muted-fg: 215 20% 65%;
  --border: 224 20% 18%;
  --primary: 250 85% 65%;
  --secondary: 190 90% 55%;
  --success: 145 80% 45%;
  --warning: 38 95% 55%;
  --danger: 355 85% 55%;
  
  --glass-bg: rgba(26, 31, 46, 0.7);
  --glass-border: rgba(255, 255, 255, 0.05);
  --shadow-color: rgba(0, 0, 0, 0.4);
}

/* Penggantian Variabel untuk Mode Terang */
.light {
  --background: 210 40% 96%;
  --foreground: 224 25% 12%;
  --card: 0 0% 100%;
  --card-foreground: 224 25% 12%;
  --muted-fg: 215 15% 42%;
  --border: 220 15% 88%;
  --primary: 250 80% 55%;
  --secondary: 190 85% 45%;
  --success: 145 75% 38%;
  --warning: 38 90% 45%;
  --danger: 355 80% 50%;
  
  --glass-bg: rgba(255, 255, 255, 0.75);
  --glass-border: rgba(0, 0, 0, 0.06);
  --shadow-color: rgba(31, 41, 55, 0.08);
}
```

#### 1.2.2. Tombol Pemilih Tema (Theme Switcher Widget UI):
Kami merancang sebuah widget mengambang premium atau menu dropdown di navbar yang menampilkan 3 opsi interaktif:
1. **Light Mode (Ikon Matahari / Sun):** Memaksa tema terang `.light`.
2. **Dark Mode (Ikon Bulan / Moon):** Memaksa tema gelap `.dark`.
3. **System Auto (Ikon Monitor/Laptop):** Menghapus class paksaan, membiarkan browser membaca `@media (prefers-color-scheme: dark)` untuk switch otomatis di level OS.

---

### 1.3. Efek Kaca Adaptif (Glassmorphism)
Elemen utama seperti sidebar, header, dan dialog/modal akan menggunakan efek kaca semi-transparan yang menyesuaikan dengan tema aktif:
```css
.glass-panel {
  background: var(--glass-bg);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid var(--glass-border);
  box-shadow: 0 8px 32px 0 var(--shadow-color);
  transition: background 0.3s, border-color 0.3s, box-shadow 0.3s;
}
```

### 1.4. Tipografi & Tata Letak
- **Font Utama:** `Outfit` atau `Inter` (diambil dari Google Fonts) untuk kesan bersih, minimalis, dan modern.
- **Font Data/Monospace:** `Fira Code` atau `JetBrains Mono` untuk menampilkan username PPPoE, IP address, MAC address, dan status log sistem.
- **Shadows:** Bayangan dinamis (`box-shadow: 0 8px 32px 0 var(--shadow-color)`) yang akan berubah menjadi lembut pada mode terang dan bersinar redup pada mode gelap.
- **Gradients:** Gradasi warna halus digunakan secara strategis (misal: Indigo ke Violet untuk tombol utama, Teal ke Cyan untuk header dashboard).

### 1.5. Animasi Mikro (Micro-Animations)
- **Hover Transitions:** Durasi `0.2s ease-in-out` pada semua elemen interaktif (tombol, card, menu item).
- **Online Router Status Indicator:** Efek berkedip lembut (soft pulsing) pada titik hijau penanda router online:
  ```css
  @keyframes pulse {
    0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7); }
    70% { transform: scale(1); box-shadow: 0 0 0 8px rgba(16, 185, 129, 0); }
    100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
  }
  .pulse-active {
    animation: pulse 2s infinite;
  }
  ```

---

## 2. Arsitektur Komponen UI (Layout & Widgets)

### 2.1. Panel Navigasi Utama (Sidebar Navigation)
- **Desain:** Panel vertikal di sebelah kiri dengan layout *glassmorphism* (`.glass-panel`).
- **Indikator Aktif:** Menu yang aktif akan mendapat aksen garis vertikal bersinar (neon line) di sisi kiri, dengan background gradasi indigo transparan.
- **Responsive:** Di layar handphone (mobile), sidebar tersembunyi secara default dan dapat dimunculkan dengan menekan tombol menu (hamburger icon) di header yang memicu animasi geser masuk (slide-in) yang halus.

### 2.2. Kartu KPI (Key Performance Indicator Cards)
- **Komponen:**
  - Ikon khusus dengan gradasi warna yang merepresentasikan data (misalnya: ikon pengguna biru untuk total pelanggan, ikon grafik hijau untuk pendapatan, dll.).
  - Total angka dengan ukuran font besar dan tebal (`font-size: 2.25rem`) menggunakan `var(--foreground)`.
  - Label deskripsi kecil di bagian bawah (`var(--muted-fg)`) yang menunjukkan persentase kenaikan/penurunan dibanding bulan lalu.
- **Aesthetic:** Border card tipis berwarna transparan (`var(--glass-border)`) yang akan menyala perlahan (glow effect) saat kursor mouse didekatkan (hover).

### 2.3. Tabel Data Premium (Data Tables)
- **Desain:** Background baris berselang-seling (zebra striping) dengan warna abu gelap transparan (pada mode gelap) atau abu terang transparan (pada mode terang).
- **Header:** Tetap kokoh saat di-scroll (sticky header) dengan teks uppercase, tebal, dan warna `var(--muted-fg)`.
- **Badges:** Desain status berbentuk pil bulat kecil dengan border menyala:
  - *Active:* Background hijau transparan dengan border hijau terang dan teks hijau.
  - *Isolir:* Background kuning transparan dengan border kuning terang dan teks kuning.
  - *Nonaktif:* Background merah transparan dengan border merah terang dan teks merah.

### 2.4. Dialog & Form (Modals & Form Inputs)
- **Overlay:** Background transparan dengan efek blur tinggi (`backdrop-filter: blur(8px)`) untuk memusatkan perhatian pada form dialog.
- **Input Fields:** Desain border bawah menyala saat aktif, dengan background gelap pekat (mode gelap) atau putih bersih (mode terang). Kursor teks memiliki transisi halus saat berpindah antar input.

---

## 3. Desain Database & Relasi (Prisma Schema)
Database dirancang menggunakan arsitektur multi-tenant berbasis `tenantId` pada setiap tabel utama untuk memastikan keamanan isolasi data antar ISP. 

```mermaid
erDiagram
    Tenant ||--o{ Staff : owns
    Tenant ||--o{ Router : owns
    Tenant ||--o{ Package : owns
    Tenant ||--o{ Customer : owns
    Tenant ||--o{ Invoice : owns
    Tenant ||--o{ Finance : owns
    Tenant ||--o{ ODC_ODP : owns
    
    Router ||--o{ Customer : connects
    Package ||--o{ Customer : defines
    Customer ||--o{ Invoice : bills
    
    Employee ||--o{ Attendance : logs
    Employee ||--o{ Task : performs
```

### Penambahan Tabel Baru Berdasarkan Eksplorasi Beatcom Draft:
Untuk mengakomodasi temuan fungsional penting pada folder `Draft/beatcom`, kita akan mengimplementasikan tabel database berikut:

1. **Finance (Pencatatan Keuangan Lengkap):**
   Mencatat arus kas harian non-billing (pengeluaran operasional, gaji karyawan, pemasukan voucher grosir mitra, dll.).
2. **Mitra & Voucher (Keagenan):**
   Mengelola kemitraan dengan saldo deposit, area cakupan mitra, dan pelacakan voucher hotspot yang mereka beli/generate.
3. **Employee, Attendance, & Task (Operasional Staf/Teknisi):**
   Melacak data kehadiran karyawan dengan GPS serta penugasan lembar kerja lapangan (work order) untuk perbaikan dan instalasi baru.
4. **ODC_ODP (Jaringan Optik Fisik):**
   Mendata infrastruktur tiang, ODC, dan ODP, redaman red-light, port terpakai, kapasitas port, dan relasi langsung ke koordinat peta.

---

## 4. Desain Integrasi MikroTik API Client
Aplikasi menggunakan pola arsitektur **Unified Router API** di mana backend Next.js membedakan jenis koneksi secara transparan berdasarkan versi sistem operasi RouterOS (v6 vs v7).

### 4.1. Alur Komunikasi Unified Router Client

```mermaid
graph TD
    A[Request ke /api/mikrotik/*] --> B{Router Version?}
    B -->|v7+| C[RouterOS v7 Client]
    B -->|v6| D[RouterOS v6 Bridge Client]
    
    C -->|REST API via Fetch| E[Router MikroTik ROS v7]
    D -->|HTTP POST Proxy| F[PHP Bridge Script di cPanel/Hosting]
    F -->|Winbox API Port 8728| G[Router MikroTik ROS v6]
    
    E --> H[JSON Response]
    G --> F
    F -->|JSON Response| H
    H --> I[Unified Output Format untuk UI]
```

### 4.2. Logika Pembuatan & Pemutusan (Isolir) PPPoE
Untuk menyinkronkan status pelanggan dengan internet fisiknya:

- **Proses Aktivasi Pelanggan:**
  1. Admin mengisi form pelanggan dengan data paket "Speed 10M" (Package ID: xyz).
  2. Sistem mencari data Paket di database dan mendapatkan `profileName` (misal: `10Mbps_Profile`).
  3. Sistem membuat akun Secret PPPoE baru di MikroTik via API:
     - `name`: pppoe_username
     - `password`: pppoe_password
     - `profile`: `10Mbps_Profile`
     - `service`: `pppoe`
  4. Data pelanggan disimpan di database lokal dengan status `active`.

- **Proses Isolir Pelanggan (Tagihan Menunggak):**
  1. Sistem mendeteksi invoice pelanggan melewati jatuh tempo.
  2. Sistem mengubah status pelanggan di database menjadi `isolir`.
  3. Sistem mengirimkan perintah API ke MikroTik untuk mengubah profil PPPoE pelanggan:
     - Target Secret: `name` = pppoe_username
     - Update parameter `profile` = `Isolir_Profile` (Profil isolir ini memiliki DNS khusus yang mengarahkan semua lalu lintas HTTP/HTTPS non-aman ke alamat web lokal Light.Bill yang menampilkan info tagihan jatuh tempo).
  4. Sistem mengirim perintah API untuk memutuskan sesi aktif PPPoE pelanggan saat itu (`/ppp/active/remove`) agar pelanggan terpaksa melakukan dial ulang dan langsung masuk ke profil isolir yang baru.

- **Proses Pembukaan Isolir (Reaktivasi):**
  1. Pelanggan melakukan pembayaran dan disetujui (status invoice berubah menjadi `lunas`).
  2. Status pelanggan di database kembali menjadi `active`.
  3. Sistem mengirim perintah API ke MikroTik untuk mengembalikan profil PPPoE pelanggan ke profil asli:
     - Target Secret: `name` = pppoe_username
     - Update parameter `profile` = `10Mbps_Profile`
  4. Memutuskan sesi aktif saat itu di `/ppp/active/remove` untuk mengaktifkan perubahan profil secara instan.

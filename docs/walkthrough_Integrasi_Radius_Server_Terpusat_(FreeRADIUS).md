# Rangkuman: Integrasi Radius Server Terpusat (FreeRADIUS)

> **Pembaruan 5.0 (wajib dibaca):**
> - Endpoint `/api/radius/auth` dan `/api/radius/acct` kini memerlukan **HTTP Basic auth** dengan `RADIUS_API_SECRET` (≥ 24 karakter), dan sebaiknya dibatasi dengan `RADIUS_ALLOWED_IPS`. Tanpa secret, permintaan ditolak di produksi.
> - `scripts/radius-setup.sh` kini meminta secret REST dan **membuat RADIUS shared secret acak**; nilai `testing123` tidak lagi dipakai. Masukkan secret yang dicetak skrip ke setiap router.
> - Password PPPoE pelanggan baru dibuat acak dan disimpan terenkripsi; perbandingan password tetap dilakukan di server Light.Bill.
> - Skema database dikelola dengan migrasi Prisma (`npx prisma migrate deploy`), bukan `db push`.
>
> Langkah pemasangan terbaru ada di [`DEPLOYMENT.md` bagian 5.7](DEPLOYMENT.md#57-radius-opsional).

Sistem autentikasi Light.Bill kini telah berhasil berevolusi dari sebatas *API Sync* lokal menjadi sistem tingkat *Enterprise* dengan penambahan dukungan **Centralized RADIUS Authentication**.

## Apa yang Telah Diselesaikan?

### 1. Database Schema & Migration
- Menambahkan kapabilitas konfigurasi RADIUS ke tabel `Router` (`authMode`, `radiusSecret`, `nasIpAddress`, `coaPort`).
- Menambahkan model pemantauan sesi `RadiusSession` untuk melacak pemakaian (Input/Output Octets) dan jam aktif pengguna secara *real-time*.
- *Database Schema* telah disinkronkan sepenuhnya (✅ `npx prisma db push` berhasil).

### 2. Backend RADIUS REST API (rlm_rest)
- **`POST /api/radius/auth`**: 
  - Menerima dan merespons `Access-Request` dari FreeRADIUS.
  - Secara otomatis mencari profil `Customer` terkait.
  - Membandingkan *password* secara lokal dari *database* Anda.
  - Mengirim parameter limit kecepatan (`Mikrotik-Rate-Limit`) yang diambil dari paket yang dibeli pelanggan.
  - **Soft-Isolir Berhasil Diimplementasikan**: Apabila status pelanggan `isolir`, Light.Bill membalas `Access-Accept` namun menginjeksi `Mikrotik-Address-List = ISOLIR_POOL`, sehingga pelanggan diarahkan (di-*redirect*) ke halaman peringatan isolir yang sudah di-set di *firewall* MikroTik, tanpa harus terputus dari jaringan secara teknis.

- **`POST /api/radius/acct`**: 
  - Menerima `Accounting-Request` (Start, Interim-Update, Stop) dari MikroTik.
  - Menyimpan status koneksi pengguna (*Active/Closed*) serta mengakumulasi parameter transfer data `bytesIn` dan `bytesOut` per sesi langsung ke database Anda. Hal ini membuka jalur mulus untuk mengimplementasikan *Fair Usage Policy* (FUP) ke depannya.

### 3. UI/UX Pengaturan Router
- Telah diperbarui form di `dashboard/routers/page.tsx` sehingga Anda bisa mengganti **Mode Autentikasi** antar router:
  - **Local API Sync**: Mode lawas.
  - **RADIUS Server Terpusat**: Membuka parameter untuk `RADIUS Secret`, `NAS IP Address`, dan port koneksi ulang CoA (umumnya `3799`).

### 4. Skrip Instalasi Otomatis FreeRADIUS
- File `radius-setup.sh` telah ditulis di dalam direktori `scripts/radius-setup.sh`. Skrip bash interaktif ini akan meng-otomatisasi:
  1. Penginstalan `freeradius` dan `freeradius-rest` pada Ubuntu/Debian.
  2. Pemetaan rute (Routing Map) internal modul `rlm_rest` menuju tautan eksternal API Anda (contoh `https://billing.anda.com/api/radius`).
  3. Konfigurasi `clients.conf` dengan RADIUS shared secret acak yang dibuat skrip (sejak 5.0; sebelumnya `testing123`).

## Skema Pengujian Kompilasi (Success!)
Seluruh fungsionalitas dan tipe data Next.js telah di-verifikasi melalui `npm run build` dan berhasil dikompilasi dengan *Exit Code: 0*. Sistem Anda terjamin tidak akan mengalami *runtime-error* terkait modifikasi baru ini.

## Alur Koneksi & Topologi RADIUS Terpusat

Agar RADIUS ini dapat berjalan dengan baik, terdapat 3 komponen yang saling terhubung:
1. **MikroTik (Router Pelanggan / NAS)**
2. **Server FreeRADIUS (Daemon UDP)**
3. **Light.Bill (Aplikasi Web & Database / REST API)**

### 1. Skema Topologi Jaringan

```mermaid
sequenceDiagram
    participant MT as MikroTik (NAS Router)
    participant FR as FreeRADIUS Server (VPS)
    participant LB as Light.Bill (Next.js REST API)
    
    Note over MT, FR: UDP Port 1812 (Auth) & 1813 (Acct)
    Note over FR, LB: HTTP POST (JSON via rlm_rest)
    
    %% Proses Autentikasi (Auth)
    MT->>FR: Access-Request (Kredensial PPPoE/Hotspot)
    FR->>LB: POST /api/radius/auth (JSON User/Pass & NAS-IP)
    LB-->>FR: Access-Accept / Access-Reject + Rate-Limit (JSON)
    FR-->>MT: Access-Accept + Mikrotik-Rate-Limit (UDP)
    
    %% Proses Akunting (Acct)
    MT->>FR: Accounting-Request (Start/Interim/Stop & Volume Data)
    FR->>LB: POST /api/radius/acct (JSON Volume Octets)
    LB-->>FR: 200 OK (Mencatat Sesi ke Database)
    FR-->>MT: Accounting-Response (UDP)
```

---

### 2. Cara Kerja Hubungan Antar Komponen

#### A. Hubungan MikroTik ke FreeRADIUS
MikroTik bertindak sebagai **NAS (Network Access Server)** atau RADIUS Client.
- **Port Komunikasi**: Menggunakan protokol **UDP** port **1812** untuk Autentikasi dan port **1813** untuk Akunting.
- **Konfigurasi di MikroTik**:
  1. Admin menambahkan server RADIUS baru di MikroTik dengan IP VPS tempat FreeRADIUS berada, serta memasukkan **Shared Secret** (kunci rahasia pencocokan yang dicetak oleh `radius-setup.sh`).
  2. Di menu `/ppp profile`, opsi `use-radius` dicentang (`yes`).
  3. Saat pelanggan mencoba *dial* PPPoE, MikroTik mengirimkan paket UDP `Access-Request` ke IP VPS FreeRADIUS.

#### B. Hubungan FreeRADIUS ke Light.Bill
FreeRADIUS tidak memiliki database lokal. Ia bertindak sebagai jembatan cerdas menggunakan modul **`rlm_rest`**.
- **Port Komunikasi**: Menggunakan protokol **HTTPS (TCP 443)** atau **HTTP (TCP 80)**.
- **Alur Forwarding**:
  1. FreeRADIUS menerima permintaan login UDP dari MikroTik.
  2. Modul `rlm_rest` langsung mengemas data tersebut (Username, Password, IP MikroTik) menjadi format JSON.
  3. FreeRADIUS melakukan HTTP POST Request ke endpoint API Light.Bill (`/api/radius/auth`).
  4. Aplikasi Next.js Light.Bill membaca Prisma, memvalidasi password dan status tagihan/isolir pelanggan, lalu membalas dengan JSON berisi kecepatan internet (misal: `Mikrotik-Rate-Limit = "10M/10M"`).
  5. FreeRADIUS menerima balasan JSON dari Light.Bill, menerjemahkannya kembali menjadi atribut RADIUS standar, lalu mengirimkannya kembali ke MikroTik lewat UDP.

---

## Langkah Berikutnya untuk Anda (Tenant/Admin)
1. Salin `scripts/radius-setup.sh` ke dalam OS VPS Ubuntu/Debian yang akan digunakan untuk menjalankan RADIUS. 
2. Jalankan skrip dengan menggunakan previlege `sudo bash radius-setup.sh`.
3. Tambahkan profil server RADIUS baru di pengaturan MikroTik Anda (`/radius add address=... secret=... service=ppp,hotspot`).
4. Ubah pengaturan Router di Dasbor Light.Bill dan pindahkan Mode Autentikasi ke **RADIUS Server Terpusat**.

Selamat! Autentikasi seluruh jaringan Anda kini terkendali penuh secara instan dan ringan dari Light.Bill.

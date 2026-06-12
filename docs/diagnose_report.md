# Laporan Analisis Error MikroTik API — Light.Bill

Laporan ini menyajikan hasil diagnosis mendalam (Langkah 1) terhadap masalah kegagalan koneksi MikroTik API yang menyebabkan error 500 `This operation was aborted` pada antarmuka dashboard **Router Manager**.

---

## 📊 Ringkasan Temuan (Executive Summary)

Kami telah menjalankan skrip diagnosis terisolasi (`test-connection.ts`) yang langsung memanggil basis data Prisma dan melakukan pengujian jabat tangan (ping & resource fetch) secara langsung ke masing-masing router terdaftar. 

Hasilnya menunjukkan **dua jenis masalah utama**:
1. **Request Time Out (RTO)** pada Router v7 karena host IP lokal tidak dapat dijangkau dari server.
2. **Bridge Connection Failure (HTTP 404)** pada Router v6 karena URL PHP Bridge menggunakan domain tiruan (*placeholder*) yang tidak aktif.

| ID Router | Nama Router | Versi | Port | Status | Pesan Error Terdeteksi | Akar Masalah (Root Cause) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `router-rb750gr3` | RB750Gr3 - Pusat | v7 | 443 | 🔴 Offline | `AbortError: This operation was aborted` | **IP Privat Tidak Dapat Dijangkau**: Server mencoba melakukan fetch ke IP privat `192.168.88.1`. Karena server tidak berada dalam satu jaringan LAN dengan router tersebut, koneksi menggantung hingga batas timeout 10 detik terlampaui. |
| `router-ccr1036` | CCR1036 - Utara | v6 | 8728 | 🔴 Offline | `Error: PHP Bridge Error HTTP 404` | **URL PHP Bridge Tidak Valid**: URL bridge diarahkan ke `https://myhost.com/mikrotik-bridge.php`. Karena domain tersebut adalah placeholder, request mengembalikan status HTTP 404. |
| `router-hex-s` | hEX S - Selatan | v7 | 443 | 🔴 Offline | `AbortError: This operation was aborted` | **IP Privat Tidak Dapat Dijangkau**: Server mencoba melakukan fetch ke IP privat `10.0.1.1` yang berada di luar jangkauan routing server, menyebabkan RTO setelah 10 detik. |

---

## 🔍 Analisis Log & Stack Trace Detil

### 1. Kasus RouterOS v7 (`router-rb750gr3` & `router-hex-s`)
*   **Log Peristiwa:**
    ```text
    Sending ping request (timeout 5s)...
    Ping result: false (took 5009ms)
    Sending getSystemResource request (timeout 10s)...
    Error fetching resources: This operation was aborted
    Stack trace: AbortError: This operation was aborted
    ```
*   **Analisis Teknis:** 
    Fungsi `fetchWithTimeout` di `src/lib/mikrotik.ts` melacak waktu respons menggunakan `AbortController`. Ketika waktu tunggu mencapai batas (`10000ms`), controller menghentikan proses request dengan paksa (`controller.abort()`). Ini menghasilkan `AbortError` standar di Node/Next.js. 

---

### 2. Kasus RouterOS v6 (`router-ccr1036`)
*   **Log Peristiwa:**
    ```text
    Sending ping request (timeout 5s)...
    Ping result: false (took 1211ms)
    Sending getSystemResource request (timeout 10s)...
    Error fetching resources: PHP Bridge Error HTTP 404
    Stack trace: Error: PHP Bridge Error HTTP 404
        at RouterOSv6BridgeClient.postBridge (C:\Projects\Light.Bill\lightbill-app\src\lib\mikrotik.ts:285:13)
        at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
        at async RouterOSv6BridgeClient.getSystemResource (C:\Projects\Light.Bill\lightbill-app\src\lib\mikrotik.ts:305:18)
    ```
*   **Analisis Teknis:** 
    Bridge client berhasil menghubungi server penampung PHP Bridge, namun web server di sana mengembalikan kode respon HTTP `404 Not Found`. Ini berarti berkas proxy `mikrotik-bridge.php` belum diunggah atau tidak berada di path domain yang benar.

---

## 💡 Rekomendasi Solusi & Langkah Selanjutnya

Untuk membuat sistem billing ini sangat tangguh dan premium, kami menyarankan **tiga perbaikan taktis**:

### 🛠️ Langkah A: Peningkatan Error Handling Visual (User Experience)
Alih-alih membiarkan backend melempar error 500 ke browser dengan pesan mentah `"This operation was aborted"`, kita dapat memetakan pesan error tersebut menjadi ramah pengguna:
*   Jika error adalah `AbortError`, ubah menjadi: `"Koneksi gagal (RTO - Request Time Out). Pastikan IP Router online dan Port terbuka."`
*   Kembalikan status HTTP `200` dengan properti `success: false` dan `error` kustom. Hal ini mencegah konsol browser dipenuhi dengan HTTP 500 merah menyala dan menjaga integritas performa web.

### 🌟 Langkah B: Mode Simulasi/Demo (Simulation Fallback Mode)
Mengingat aplikasi ini akan dideploy di **Vercel** untuk demonstrasi/prototype, server Vercel di cloud secara alami *tidak akan pernah bisa* terhubung ke IP lokal/privat router Anda. 
*   **Solusi:** Kita dapat menambahkan mode **"Simulation / Demo Mode"** di `.env` (`MIKROTIK_SIMULATION=true`).
*   Jika mode ini diaktifkan, saat koneksi ke router asli gagal/offline, backend akan secara otomatis menghasilkan data monitoring real-time simulasi yang dinamis (CPU Load berfluktuasi, memory terpakai acak secara halus) dan PPPoE Secret simulasi.
*   **Dampaknya:** Aplikasi akan terlihat **100% fungsional dan interaktif** saat dipamerkan kepada calon klien di Vercel atau localhost tanpa router fisik!

### 📡 Langkah C: Konfigurasi Bridge yang Tepat
*   Unggah berkas `public/bridge.php` ke hosting PHP aktif Anda.
*   Perbarui kolom `bridgeUrl` di database atau form edit router dengan URL hosting Anda yang sebenarnya (misalnya: `https://billing.wifimu.net/bridge.php`).

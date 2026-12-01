# Panduan Konfigurasi Konektivitas OLT Multi-Mode

Panduan ini ditujukan bagi Administrator ISP untuk menghubungkan OLT GPON (ZTE, Huawei, VSOL, atau Simulasi) ke platform **Light.Bill** menggunakan salah satu dari tiga mode konektivitas yang didukung.

---

## 📋 Daftar Isi
1. [Mode 1: Local Direct (L2/L3 Routing)](#mode-1-local-direct-l2l3-routing)
2. [Mode 2: VPN Tunnel (Remote OLT)](#mode-2-vpn-tunnel-remote-olt)
3. [Mode 3: OLT Bridge Agent (Bypass NAT)](#mode-3-olt-bridge-agent-bypass-nat)
4. [Langkah Deployment Bridge Agent (Linux/Raspberry Pi)](#langkah-deployment-bridge-agent-linuxraspberry-pi)
5. [Pemecahan Masalah (Troubleshooting)](#pemecahan-masalah-troubleshooting)

---

## 🔌 Mode 1: Local Direct (L2/L3 Routing)
Gunakan mode ini jika server **Light.Bill** berada di jaringan yang sama atau memiliki rute L3 langsung ke IP Management OLT.

### Persyaratan:
* IP Management OLT dapat di-ping dan diakses port CLI-nya (Telnet/SSH) langsung oleh server Light.Bill.
* Tidak ada restriksi firewall/NAT di antara keduanya.

### Langkah Konfigurasi di Dashboard:
1. Buka halaman **Dashboard > OLT**.
2. Klik **+ Tambah OLT**.
3. Pilih Vendor dan Tipe OLT Anda.
4. Pilih Mode Konektivitas: **Direct L2/L3 Routing**.
5. Masukkan **Management IP / Host** (contoh: `192.168.100.2`) dan **Port** CLI OLT (default Telnet: `23`, SSH: `22`).
6. Masukkan **Username** dan **Password** CLI OLT.
7. *(Opsional)* Masukkan **Enable Password** jika OLT memerlukan eskalasi privilege (misal pada ZTE/Huawei).
8. Klik **Tes Koneksi** untuk memverifikasi. Jika sukses, klik **Simpan OLT**.

---

## 🔒 Mode 2: VPN Tunnel (Remote OLT)
Gunakan mode ini jika OLT berada di cabang remote di belakang router yang terhubung ke server Light.Bill melalui jaringan VPN (seperti L2TP/IPsec, OpenVPN, atau WireGuard).

### Persyaratan:
* Jalur VPN Tunnel sudah terbentuk antara Router OLT dengan Router Server Light.Bill.
* Rute routing ke subnet IP Management OLT dari arah server Light.Bill sudah dideklarasikan (static route / OSPF).

### Langkah Konfigurasi di Dashboard:
1. Ikuti langkah pengisian data dasar OLT.
2. Pilih Mode Konektivitas: **VPN Tunnel**.
3. Pilih tipe VPN yang Anda gunakan (L2TP, OpenVPN, WireGuard, dll).
4. Tuliskan catatan konfigurasi VPN (misal: alamat gateway VPN, alokasi IP, dsb) untuk keperluan dokumentasi internal.
5. Masukkan **Management IP / Host** OLT yang dapat dijangkau melalui jalur VPN tersebut.
6. Masukkan kredensial login CLI OLT.
7. Klik **Tes Koneksi** untuk memverifikasi, lalu klik **Simpan OLT**.

---

## 🌉 Mode 3: OLT Bridge Agent (Bypass NAT)
Gunakan mode ini jika OLT berada di jaringan lokal cabang (di belakang NAT/firewall) dan **tidak memiliki IP Publik** maupun **koneksi VPN** ke server Light.Bill. 

### Cara Kerja:
```mermaid
flowchart LR
    LB[Server Light.Bill] -- HTTP/HTTPS Request --> Agent[OLT Bridge Agent]
    Agent -- Local Telnet/SSH CLI --> OLT[OLT GPON]
```
Bridge Agent adalah microservice ringan berbasis Node.js yang dipasang di komputer lokal, server mini, atau Raspberry Pi yang berada di jaringan lokal yang sama dengan OLT. Agent ini akan mendengarkan perintah API dari Light.Bill dan mengeksekusinya ke OLT lokal.

---

## 🚀 Langkah Deployment Bridge Agent (Linux/Raspberry Pi)

Ikuti langkah berikut untuk memasang Bridge Agent di server lokal atau Raspberry Pi pada jaringan OLT Anda:

### 1. Persyaratan Sistem
* Sistem Operasi: Linux (Ubuntu/Debian) atau Raspbian OS (Raspberry Pi).
* Node.js versi 18 ke atas.
* Koneksi LAN/IP lokal ke OLT.

### 2. Persiapan Folder & Kode Agent
Salin script Bridge Agent dari server Light.Bill Anda atau buat folder baru di server lokal Anda:

```bash
mkdir -p /opt/lb-bridge-agent
cd /opt/lb-bridge-agent
```

Buat file `package.json` untuk dependensi:
```json
{
  "name": "lb-bridge-agent",
  "version": "1.0.0",
  "description": "Bridge Agent for Light.Bill OLT Proxy Connection",
  "main": "index.js",
  "dependencies": {
    "express": "^4.18.2",
    "ssh2": "^1.15.0",
    "telnet-client": "^2.2.13"
  }
}
```

Unduh dependensi tersebut:
```bash
npm install
```

Buat file utama `index.js` dengan menyalin kode Bridge Agent (`src/lib/olt/agent/index.js`):
```bash
# Salin file index.js ke folder ini
```

### 3. Konfigurasi Token Keamanan & Port
Buat file environment `.env` di folder tersebut atau atur variabel lingkungan untuk mengamankan komunikasi dari akses ilegal:

```bash
nano .env
```

Masukkan konfigurasi berikut:
```env
PORT=9090
# Wajib, minimal 32 karakter acak: openssl rand -hex 32
AGENT_TOKEN=ganti_dengan_hasil_openssl_rand
# Wajib: alamat manajemen OLT yang boleh dihubungi agen (pisahkan dengan koma)
OLT_ALLOWED_HOSTS=192.168.88.10,192.168.88.11
# Default 127.0.0.1. Isi 0.0.0.0 hanya bila agen diakses lewat VPN/jaringan privat
HOST=127.0.0.1
```

Agen menolak berjalan bila `AGENT_TOKEN` atau `OLT_ALLOWED_HOSTS` kosong, dan hanya mau terhubung ke host yang tercantum, sehingga tidak bisa dipakai sebagai proxy ke perangkat lain. Jangan membuka port agen langsung ke internet; gunakan VPN (WireGuard) atau reverse proxy dengan TLS.

### 4. Membuat Service Systemd (Auto-Run saat Boot)
Agar Bridge Agent otomatis berjalan saat sistem dinyalakan, buatlah service systemd:

```bash
sudo nano /etc/systemd/system/lb-bridge.service
```

Masukkan baris konfigurasi berikut:
```ini
[Unit]
Description=Light.Bill OLT Bridge Agent Service
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/lb-bridge-agent
EnvironmentFile=/opt/lb-bridge-agent/.env
ExecStart=/usr/bin/node index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Simpan file (`Ctrl+O`, lalu `Enter`), keluar (`Ctrl+X`), kemudian jalankan service:
```bash
sudo systemctl daemon-reload
sudo systemctl enable lb-bridge
sudo systemctl start lb-bridge
```

Verifikasi status service untuk memastikan telah berjalan dengan normal:
```bash
sudo systemctl status lb-bridge
```

---

## 🛠️ Pemecahan Masalah (Troubleshooting)

### ❌ Error: "Connection timed out" pada Mode Direct / VPN
* **Solusi**: Pastikan routing L3 berjalan dengan benar. Coba jalankan perintah `ping <IP_OLT>` dari terminal server Light.Bill. Jika ping sukses tetapi koneksi gagal, pastikan port CLI OLT (23/22) tidak diblokir oleh firewall lokal OLT atau router perantara.

### ❌ Error: "Forbidden: Invalid agent token" pada Mode Bridge
* **Solusi**: Token yang diisikan di konfigurasi OLT dashboard Light.Bill tidak cocok dengan isi variabel `AGENT_TOKEN` pada file `.env` di server Bridge Agent lokal. Samakan kedua token tersebut.

### ❌ Error: "Session not found" setelah OLT dibiarkan idle
* **Solusi**: Bridge Agent otomatis menghapus sesi tidak aktif (inactivity timeout 30 menit) untuk menghemat RAM dan menjaga performa OLT. Ini adalah perilaku normal; server Light.Bill akan secara otomatis mengirim ulang request koneksi baru ketika ada aksi provisioning.

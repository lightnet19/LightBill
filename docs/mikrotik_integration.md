# Panduan Integrasi MikroTik API (MikroTik API Integration Guide) — Light.Bill

## 1. Latar Belakang & Tantangan
Salah satu keunggulan utama Light.Bill dibanding sistem billing radius tradisional adalah kemampuannya berkomunikasi langsung dengan MikroTik tanpa memerlukan server RADIUS yang rumit dan berat. 

Namun, tantangan terbesarnya adalah adanya perbedaan versi RouterOS (ROS) di lapangan:
- **RouterOS v7+**: Memiliki dukungan native REST API berbasis HTTP/HTTPS standar yang sangat mudah diakses menggunakan protokol JSON dan `fetch` di JavaScript.
- **RouterOS v6 (atau di bawahnya)**: Tidak memiliki REST API bawaan. Komunikasi harus dilakukan menggunakan Port API Winbox standar (`8728` atau `8729` SSL) dengan protokol biner khusus. Protokol biner ini sulit diimplementasikan secara langsung di Vercel Serverless Functions karena batasan runtime, network sockets, dan port firewall.

Untuk mengatasi ini, Light.Bill menerapkan **Dual-Adapter Connection Pattern**.

---

## 2. Arsitektur Dua Adaptor (Dual-Adapter Architecture)

Kami merancang antarmuka JavaScript terpadu `RouterClient` di `src/lib/mikrotik.ts`. Saat memicu perintah API, backend Next.js akan membaca kolom `version` (v6 atau v7) pada tabel Router di database dan memanggil adapter yang sesuai secara dinamis.

```typescript
export interface RouterClient {
  ping(): Promise<boolean>;
  getSystemResource(): Promise<SystemResource>;
  getPPPoESecrets(): Promise<PPPoESecret[]>;
  createPPPoESecret(secret: PPPoEInput): Promise<boolean>;
  updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean>;
  deletePPPoESecret(name: string): Promise<boolean>;
  getPPPoEActiveConnections(): Promise<PPPoEActive[]>;
  removePPPoEActiveConnection(name: string): Promise<boolean>;
}
```

---

## 3. Adaptor 1: RouterOS v7 Native REST API
Menggunakan modul HTTP native bawaan RouterOS v7. Router harus dikonfigurasi untuk mengaktifkan service `www-ssl` atau `www`.

### 3.1. Pengaturan di MikroTik ROS v7
```routeros
/ip service set www-ssl port=443 disabled=no certificate=your_ssl_cert
# Atau menggunakan HTTP biasa (tidak direkomendasikan untuk production):
/ip service set www port=80 disabled=no
```

### 3.2. Implementasi Next.js Fetch Client
Backend Next.js melakukan request langsung menggunakan HTTP Basic Auth ke IP publik/DDNS router:
```typescript
class RouterOSv7Client implements RouterClient {
  private baseUrl: string;
  private authHeader: string;

  constructor(router: Router) {
    const protocol = router.port === 443 ? 'https' : 'http';
    this.baseUrl = `${protocol}://${router.host}:${router.port}/rest`;
    const credentials = Buffer.from(`${router.username}:${router.password}`).toString('base64');
    this.authHeader = `Basic ${credentials}`;
  }

  async getPPPoESecrets(): Promise<PPPoESecret[]> {
    const res = await fetch(`${this.baseUrl}/ppp/secret`, {
      method: 'GET',
      headers: {
        'Authorization': this.authHeader,
        'Content-Type': 'application/json'
      }
    });
    if (!res.ok) throw new Error('Gagal mengambil PPPoE secrets dari MikroTik');
    return await res.json();
  }
}
```

---

## 4. Adaptor 2: RouterOS v6 PHP Bridge Proxy
Untuk RouterOS v6, kami menggunakan script PHP perantara (PHP Bridge Script) yang diletakkan di cPanel hosting luar (atau server lokal yang mendukung PHP). Script ini berfungsi sebagai proxy translator: menerima request REST JSON dari Next.js, menerjemahkannya ke protokol biner API MikroTik port `8728`, mengirimkannya ke router, lalu mengembalikan hasilnya dalam format JSON ke Next.js.

### 4.1. Aliran Komunikasi Bridge
```text
[Next.js Backend] 
       │
       ▼ (REST API JSON - misal: POST /bridge.php?action=get_secrets)
[PHP Bridge Script (cPanel Hosting)]
       │
       ▼ (MikroTik API Protocol - Port 8728)
[Router MikroTik ROS v6]
```

### 4.2. Implementasi Next.js Bridge Client
```typescript
class RouterOSv6BridgeClient implements RouterClient {
  private bridgeUrl: string;
  private routerConfig: any;

  constructor(router: Router) {
    if (!router.bridgeUrl) throw new Error("Bridge URL harus diisi untuk RouterOS v6");
    this.bridgeUrl = router.bridgeUrl;
    // Parameter kredensial router dikirim terenkripsi ke bridge script
    this.routerConfig = {
      host: router.host,
      port: 8728, // Port API default MikroTik
      username: router.username,
      password: router.password
    };
  }

  async getPPPoESecrets(): Promise<PPPoESecret[]> {
    const res = await fetch(this.bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        router: this.routerConfig,
        action: 'ppp_secret_get'
      })
    });
    const data = await res.json();
    if (data.status === 'error') throw new Error(data.message);
    return data.result;
  }
}
```

### 4.3. Skrip PHP Bridge Bawaan (`public/bridge.php`)
Kami menyertakan file script `public/bridge.php` di dalam proyek Light.Bill yang dapat diunggah pengguna ke hosting cPanel mereka dengan mudah. Skrip ini menggunakan library PHP MikroTik API standar (seperti `routeros_api.class.php` karya Denis Kovalchuk).

---

## 5. Sinkronisasi Pelanggan (Sync Logic)
Sistem memiliki mekanisme sinkronisasi cerdas untuk menyelaraskan data database lokal dengan data real-time router:

1. **Compare (Perbandingan):**
   Sistem mengambil daftar PPPoE Secret dari MikroTik API dan membandingkannya dengan data Pelanggan di database berdasarkan `username`.
2. **Kategori Deteksi:**
   - **Match:** Username ada di database dan di MikroTik, status sinkron.
   - **Only in DB:** Akun terdaftar di database Light.Bill tapi belum dibuat di MikroTik (butuh tombol "Push to MikroTik").
   - **Only in MikroTik:** Akun ada di MikroTik tapi belum terdaftar di database Light.Bill (butuh tombol "Import to DB" untuk migrasi cepat).
   - **Mismatched Profile:** Username sama, namun profil kecepatan (PPP Profile) di MikroTik berbeda dengan paket yang dipilih di database (butuh tombol "Fix Profile").

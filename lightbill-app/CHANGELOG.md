# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Release note: database migrations `0030` and `0031` (new columns and one new table). Upgrade: back up, `npm ci`, `npx prisma migrate deploy`, `npm run build`, restart.

### Added
- **Staff notifications** (WhatsApp page, tab "Notifikasi Staf"): choose who is told when a customer is waiting in chat or a ticket is opened, by WhatsApp (number or group) or Telegram (chat or group, `/idchat` shows the id), per kind: chat, outage, billing, other. A test button checks each recipient.
- A technician assigned to a ticket is told on the WhatsApp number or Telegram id in their staff record.
- **Escalation**: open tickets and chats with no reply after the minutes you set are raised once. It runs with the `network-ping` cron.
- The bot no longer answers a colleague's number (staff record or notification recipient) that writes to the ISP's number.
- **Push notifications** to staff phones and browsers: each person presses "Aktifkan notifikasi" on the home page. Chats and tickets reach them by role, assignments reach the technician, escalations reach owner and admin. Nothing to configure; needs HTTPS (on iPhone, the app added to the Home Screen). Signing out turns it off on that device.
- **Replies typed on the ISP's phone** now appear in Live Chat as staff replies and keep the bot quiet, like replies typed in the app. It can be switched off on the WhatsApp page for a number that sends automatic messages.

## [5.31.0] - 2027-01-02

Release note: database migration `0029` (one optional column). Upgrade: back up, `npm ci`, `npx prisma migrate deploy`, `npm run build`, restart.

### Added
- AI agent: an optional API address for OpenAI-compatible services. A new address needs the API key entered again, so a saved key is never sent elsewhere.
- The WhatsApp page shows how often the AI failed to answer in the last 24 hours, and why.

### Fixed
- Phones: the quick-reply buttons in Live Chat and the tabs on the router sync page overlapped each other.
- WhatsApp: the bot now marks a message it will answer as read, shows typing for longer and at an uneven pace, then sends. Messages waiting for staff stay unread.
- AI agent: a promise to pass something on now really hands the chat to staff.
- AI agent: leftover tool-call code is removed from answers; if nothing else is left, staff take over.
- AI agent: a customer marked isolated whose session is still online on the router is no longer told the bill is the cause.
- AI agent: bills are mentioned with their due date, not only the period.
- AI requests ask for a non-streamed answer.
- **Gangguan Jaringan:** teknisi tidak lagi disodori formulir dan tombol "Catat" yang selalu ditolak server; halaman hanya bisa dibaca olehnya.
- **Dialog pembayaran portal:** label "OTOMATIS" tidak lagi keluar dari tombol di layar 320px.

## [5.30.1] - 2027-01-02

### Fixed (tampilan HP)
- **Kwitansi di HP** kembali berbentuk kwitansi. Sejak 5.30.0 tabelnya ikut diubah menjadi kartu sehingga nama paket dan nominal tidak terbaca.
- **Pengaturan:** kotak "Wajibkan 2FA" tidak lagi berada di dalam kotak "Login OTP" (di HP teksnya terjepit satu kata per baris), dan isian yang berdampingan kini bersusun.
- **Log router** di HP menampilkan jam dan pesan selebar layar, dan pilihan router tidak lagi keluar layar.
- **Portal pelanggan:** tombol "Kirim" pada live chat tidak terpotong, tombol chat tidak menutupi tombol dialog, dan nama ISP terbaca di layar 320px.
- **Topologi Pohon** terbuka pada pusat jaringan, bukan pada bidang kosong.
- Grafik bandwidth, lencana trafik, halaman log aktivitas, dan baris Telegram di portal tidak lagi keluar layar 320px. Tombol kecil di portal dan halaman publik diperbesar.
- Contoh isian Serial Number di Inventaris tidak lagi menampilkan kode `&#10;`.

## [5.30.0] - 2027-01-02

### Changed (tampilan HP untuk semua peran)
- **Portal pelanggan di HP** memakai bilah bawah (Tagihan, Tiket, Bayar, Koneksi, Akun). Jumlah yang belum dibayar dan tombol Bayar Sekarang ada di atas; riwayat tagihan, tiket, sesi, dan referral tampil sebagai kartu; jendela chat memenuhi lebar layar.
- **Portal mitra di HP** mendapat bilah bawah (Beranda, Top-Up, Voucher, Referral, Menu).
- **Tabel dashboard** (paket, karyawan, kas, registrasi, monitor, log, dan lainnya) menjadi kartu di HP, tidak perlu digeser ke samping. Laporan bulanan tetap berbentuk tabel.
- Beranda kasir dan kolektor tidak lagi menampilkan kartu Router Online.

## [5.29.0] - 2027-01-02

### Added (koneksi dan foto tiket)
- **Status sambungan di portal pelanggan** berwarna (tersambung, terputus, diisolir, berhenti sementara), dengan pemberitahuan bila ada gangguan di areanya.
- **Foto di tiket:** pelanggan dan teknisi bisa mengirim foto dari kamera atau galeri. Disimpan di folder privat `storage/ticket-photos` (atur dengan `TICKET_PHOTO_DIR`; ikutkan dalam backup).
- **Sering Putus** di Monitor Koneksi: daftar pelanggan yang koneksinya berulang kali putus; rentang dan ambangnya bisa dipilih. Perlu skrip on-up/on-down di router atau RADIUS.
- Migrasi database `0028_ticket_photo`.

### Added (pembatalan pembayaran)
- **Batalkan Pembayaran** di halaman Tagihan, untuk pembayaran yang salah catat. Alasan wajib dan tercatat di log. Owner selalu boleh; admin boleh bila owner mengizinkannya di Pengaturan.
- Tagihan kembali belum dibayar; uang setoran, komisi kolektor, bonus referral pelanggan, dan komisi mitra dari pembayaran itu ditarik. Pembayaran lewat payment gateway tidak bisa dibatalkan.
- Migrasi database `0027_cancel_payment`.

### Added (setoran kolektor)
- **Setoran & Komisi:** karyawan melihat uang pelanggan yang belum disetor; owner atau admin mencatat setoran (tidak bisa melebihi yang dipegang).
- **Aturan per ISP:** tunai selalu disetor; transfer dan QRIS bisa ikut dihitung bila kolektor menerimanya atas namanya. Berlaku untuk pembayaran sesudah diubah.
- **Komisi per karyawan:** nominal tetap atau persen per tagihan, dibayar bersama gaji atau dipotong langsung dari setoran.
- **Peran Kolektor:** bisa menerima pembayaran dan melihat pelanggan beserta tunggakannya, tanpa bisa menyetujui bukti transfer.
- Pembayaran sebelum versi ini tidak ikut dihitung sebagai uang yang belum disetor.
- Migrasi database `0026_cash_entry`.

### Added (HP)

- Beranda di HP menampilkan semua menu sebagai tombol besar, dikelompokkan dan sesuai peran.
- Kartu pelanggan di HP punya tombol Telepon, WhatsApp, dan Peta (bila koordinat diisi).
- Daftar pelanggan menampilkan jumlah dan nilai tagihan yang belum dibayar bagi yang boleh melihat tagihan; di HP, kasir bisa mengetuknya untuk langsung ke Loket.
- Aplikasi bisa dipasang di layar utama HP (perlu HTTPS).

### Changed

- **Mengutamakan HP.** Tombol dan isian di layar HP minimal setinggi 44 piksel, dan layar tidak lagi memperbesar sendiri saat isian diketuk. Judul halaman tidak terpotong; peran pengguna pindah ke menu, dan tombol tema tinggal ikonnya.
- Bilah bawah kini ada untuk semua peran. Teknisi mendapat Tiket, Registrasi, dan Pelanggan; NOC mendapat Monitor.
- Notifikasi tampil di atas bilah bawah.
- Di HP, daftar Pelanggan dan Tagihan tampil sebagai kartu, tanpa digeser ke samping. Ringkasan tagihan menjadi dua baris, dan filter status menjadi satu baris geser.
- Daftar tagihan menulis periode sebagai nama bulan (Maret 2025), bukan 2025-03.

### Added

- **Loket Kasir** (`/dashboard/loket`), dirancang untuk HP: cari pelanggan, bayar beberapa tagihan sekaligus dengan Tunai, Transfer, atau QRIS, hitung kembalian, cetak struk, dan kirim struk ke pelanggan. Total uang tunai yang diterima kasir hari itu tampil di atas, beserta daftar transaksinya untuk cetak ulang. Migrasi `0025_invoice_paid_by`.
- Di HP, pemilik, admin, dan kasir mendapat bilah bawah dengan tombol **Bayar** di tengah.


## [5.28.0] - 2027-01-01

### Added
- **Dasar komisi mitra bisa dipilih** di Pengaturan: tagihan pertama yang dibayar, tagihan bulan penuh pertama, atau harga paket penuh. Keterangan di portal mitra mengikuti pilihannya. Migrasi `0024_commission_basis`: ISP yang sudah ada tetap memakai harga paket penuh sampai mengubahnya; ISP baru memakai tagihan pertama yang dibayar.

### Fixed
- Portal mitra menulis komisi dihitung dari tagihan pertama yang dilunasi, padahal dihitung dari harga paket penuh. Pelanggan yang aktif di akhir bulan bisa menghasilkan komisi yang lebih besar daripada pembayarannya.

## [5.27.6] - 2027-01-01

### Fixed
- `scripts/backfill-invoice-period-key.ts` tidak lagi menandai tagihan tambahan sebagai tagihan bulanan, dan tidak lagi melaporkannya (atau tagihan per hari pelengkap) sebagai tagihan ganda yang perlu dibatalkan. Hanya berpengaruh bila skrip dijalankan pada database yang sudah memuat tagihan seperti itu.

## [5.27.5] - 2027-01-01

### Fixed
- Restore tidak lagi melepas pemetaan ODP secara diam-diam. Jumlah pelanggan yang pemetaannya tidak bisa dipulihkan kini dilaporkan, dan pada mode Timpa pelanggan yang sudah ada tetap memakai ODP-nya sekarang.

## [5.27.4] - 2027-01-01

### Fixed
- Backup yang menyertakan modul **Akun Staf** tidak bisa direstore oleh siapa pun: berkasnya selalu memuat akun owner, dan satu baris owner membatalkan seluruh restore. Kini baris owner dilewati dan data lainnya direstore. Berkas backup lama tidak perlu dibuat ulang.
- Restore mode **Timpa** tanpa pilihan "Pulihkan Password Karyawan" tidak lagi mengganti password akun yang sudah ada dengan password acak dan menonaktifkannya. Password dan status akun yang ada dipertahankan.

## [5.27.3] - 2027-01-01

### Fixed
- OLT lewat Telnet: perintah tidak menunggu OLT selesai menjawab, hanya menunggu 2 detik. Jawaban yang lambat terpotong, sehingga perintah yang ditolak OLT (misalnya saat registrasi atau hapus ONT) bisa tercatat berhasil. Kini menunggu prompt, dan gagal bila prompt tidak muncul dalam 30 detik.
- Bridge Agent OLT: pada instalasi menurut panduan, setiap perintah Telnet baru dijawab setelah 10 detik atau lebih. Kini dijawab begitu OLT selesai. **Pengguna agen perlu mengganti `index.js` di komputer agen** dengan `src/lib/olt/agent/index.js` versi ini, lalu menjalankan ulang layanannya.

## [5.27.2] - 2027-01-01

### Fixed
- **`scripts/radius-setup.sh` tidak bisa dipakai:** FreeRADIUS gagal start, rahasia API tidak terkirim saat login, dan balasan yang berhasil tetap menjadi penolakan. Ketiganya diperbaiki dan diuji dengan FreeRADIUS 3.2. Bila skrip versi lama pernah dijalankan, jalankan lagi, lalu perbarui `RADIUS_API_SECRET` dan secret di router.
- Panduan RADIUS kini menyebut bahwa server PPPoE harus memakai PAP saja, dan secret dicetak oleh skrip (bukan dibuat sendiri lalu dimasukkan).
- Skrip backup harian di panduan deploy gagal di server yang tidak memakai WhatsApp lokal, sehingga backup lama tidak pernah dihapus. Bila skrip itu sudah dipasang, perbarui `/opt/lightbill/backup.sh` menurut `docs/DEPLOYMENT.md` bagian 8.1.

## [5.27.1] - 2027-01-01

### Fixed
- Nama atau username karyawan dan nama, kecepatan, atau profil paket yang hanya berisi spasi kini ditolak. Sebelumnya bisa tercipta akun tanpa username yang tidak bisa dipakai masuk.
- Panduan deploy Vercel keliru menyebut paket gratis mengizinkan 2 cron. Paket gratis hanya menerima jadwal harian, sehingga `vercel.json` bawaan perlu disesuaikan.

## [5.27.0] - 2027-01-01

### Added
- **Pesan dari server dalam bahasa Inggris:** kesalahan dan hasil tindakan yang tampil di layar mengikuti bahasa pembaca, termasuk kesalahan isian pelanggan dan pesan di kotak peringatan.
- **Dokumen berbahasa Inggris:** `README.en.md`, `docs/DEPLOYMENT.en.md`, dan `CONTRIBUTING.en.md`.

### Fixed
- **Panduan upgrade dari 4.x keliru** (`docs/DEPLOYMENT.md` 6.2): langkah `prisma db push` berhenti meminta `--accept-data-loss`, dan migrasi berikutnya gagal. Urutan yang benar: tandai `0001_init`, lalu `prisma migrate deploy`. Bagi yang sudah terlanjur, cara memulihkannya ada di panduan.
- Puluhan pesan server hanya berbahasa Inggris (misalnya "Session disconnected successfully" dan "Cannot reduce stock below 0") tampil kepada pengguna berbahasa Indonesia.

## [5.26.0] - 2027-01-01

### Added
- **Seluruh dashboard kini berbahasa Inggris:** Keuangan & laporan, Penggajian, Inventaris, Karyawan, Log, Keamanan Akun, Analitik, Pengaturan (termasuk backup, panduan MikroTik, dan catatan versi).
- **Halaman jaringan dalam bahasa Inggris:** Monitor Koneksi, Router, OLT, Paket, Hotspot & Voucher, Network & ODP, dan Gangguan Jaringan. Keterangan deposit mitra mengikuti bahasa ISP.
- **Halaman Tiket, Live Chat, WhatsApp, dan Template Pesan dalam bahasa Inggris.** Yang dikirim ke pelanggan (balasan cepat, catatan riwayat tiket, template baru) mengikuti bahasa ISP, bukan bahasa staf.
- **Halaman Pelanggan, Tagihan, Verifikasi Bukti Bayar, dan Registrasi Lapangan dalam bahasa Inggris.** Tautan bayar yang dikirim dari halaman Tagihan memakai bahasa ISP.
- **Login, menu, dan beranda dashboard dalam bahasa Inggris**, mengikuti bahasa ISP; tiap staf bisa menggantinya dengan tombol ID/EN.

### Fixed
- Nama negara dan mata uang di Pengaturan selalu berbahasa Indonesia, dan narasi proyeksi di Analitik tidak mengikuti bahasa ISP.
- Laporan keuangan bulanan dan tahunan terbuka pada bulan atau tahun menurut perangkat, bukan menurut zona waktu ISP.
- Waktu di Riwayat Backup mengikuti zona perangkat, bukan zona waktu ISP.
- Halaman Gangguan menampilkan dan membaca waktu menurut zona perangkat, bukan zona waktu ISP, sehingga perkiraan selesai bisa bergeser.
- Kartu "Sesi PPPoE Aktif" di Monitor Koneksi ikut berubah saat daftar dicari.
- Catatan riwayat tiket yang dibaca pelanggan di portal tetap berbahasa Indonesia pada ISP berbahasa Inggris.
- Tombol "Simulasi Scan" di halaman WhatsApp memanggil perintah yang tidak ada di server. Tombol dihapus.
- Gagal menyambung, memutus, atau keluar dari gateway WhatsApp lokal tidak menampilkan pesan apa pun.
- Balasan cepat "Panduan Pembayaran" berakhir pada "tautan ini:" tanpa tautan. Kini berisi alamat portal pelanggan dan tidak lagi menjanjikan QRIS atau Virtual Account.
- Live Chat menampilkan pelanggan terisolir sebagai nonaktif.
- Simulator bot memakai jam perangkat, bukan zona waktu ISP, dan tidak menampilkan alasan bila server menolak.
- Template bertipe "Invoice Baru" tidak bisa dipilih di halaman WhatsApp.
- Halaman WhatsApp menyebut WAHA dan Docker, padahal gateway lokal memakai Baileys, serta mengklaim "tanpa batas kuota" walau ada batas harian Anti-Ban.
- Status "CONNECTED" pada mode Cloud selalu tampil, juga saat API key belum diisi.
- Grafik pemakaian pelanggan melabeli kedua batang "Upload", termasuk batang Download.
- Kartu jumlah di halaman Pelanggan ikut berubah saat daftar dicari atau difilter, misalnya "Pelanggan Aktif 0" saat memfilter yang terisolir.
- Status tagihan bisa tampil sebagai kode sistem "JATUH_TEMPO".
- Teks dengan tanda bintang (**Sistem Pintar**, *Teknisi*) tampil apa adanya di layar.
- Pesan tautan bayar menjanjikan Virtual Account, ShopeePay, OVO, dan DANA, padahal tidak semua gateway menyediakannya (SumoPod hanya QRIS).
- Teknisi dan kasir bisa membaca log aktivitas, termasuk nominal uang, lewat "Aktivitas Terbaru" di beranda, padahal halaman Log ditolak untuk mereka.
- Dua menu tersorot sekaligus di halaman Verifikasi Bukti Bayar, Changelog, dan Setup Guide.
- Tombol "Tinjau Tiket Gangguan" di beranda tidak rata kanan.

## [5.25.0] - 2026-12-31

### Added
- **Portal mitra dalam bahasa Inggris**: mengikuti bahasa ISP, dan mitra bisa menggantinya dengan tombol ID/EN. Pemberitahuan konfirmasi deposit ke ISP juga mengikuti bahasa ISP.
- Halaman Top-Up Saldo mitra menampilkan **rekening transfer** ISP (dari Pengaturan).

### Fixed
- Konfirmasi deposit yang menunggu atau ditolak tampil di dashboard mitra sebagai transaksi merah "Rp 0"; kini tertulis Menunggu atau Ditolak.
- Portal mitra menjanjikan "komisi bulanan", padahal komisi dibayar sekali, dari tagihan pertama pelanggan.
- Setelah membeli voucher, pilihan router dan paket kembali ke yang pertama, sehingga pembelian berikutnya bisa salah router atau paket.
- Voucher yang belum masuk router tampil "Aktif (Belum pakai)" di detail batch, dan voucher kedaluwarsa tampil "Sudah Terpakai".
- Riwayat komisi menampilkan nomor internal pelanggan.

## [5.24.0] - 2026-12-31

### Added
- **Pesan dalam bahasa Inggris**: untuk ISP yang memilih English, pesan WhatsApp, email, Telegram, bot menu, live chat, agen AI, kabar gangguan, peringatan admin, variabel blast, dan nama tagihan di halaman gateway kini berbahasa Inggris. Perintah bot juga bisa diketik dalam bahasa Inggris (misalnya `bill`, `pay`, `!buy 2`). Pilihan di Pengaturan kini bernama "Bahasa untuk Pelanggan". Template blast yang Anda tulis sendiri tidak diterjemahkan, dan dashboard staf masih berbahasa Indonesia.

### Fixed
- **Pelanggan tanpa nomor WhatsApp tidak menerima notifikasi apa pun**, walau Telegram atau emailnya terisi: kuitansi, hasil verifikasi pembayaran, bonus referral, dan detail akun. Kini dikirim lewat saluran yang tersedia.
- **Simulator bot di dashboard berbeda dari bot asli**, dan nomor yang tidak dikenal dijawab dengan data pelanggan lain, termasuk membuat tiket atas namanya. Simulator kini memakai menu yang sama dengan bot, dan nomor contoh karangan diganti isian nomor.
- Pesan kesalahan sistem tidak lagi dikirim ke pelanggan lewat bot.
- "Cek status tagihan" dijawab dengan tagihan, bukan status koneksi; "beli voucher" menampilkan daftar paket.
- Pesan voucher hotspot tidak lagi menyebut kecepatan "Up to 10 Mbps" bila paket tidak mengisinya.

## [5.23.0] - 2026-12-31

### Added
- **Halaman pelanggan dalam bahasa Inggris**: portal, tagihan, halaman bayar, kuitansi, isolir, pendaftaran, voucher, dan undangan mitra. ISP memilih bahasanya di Pengaturan, bagian Profil Identitas ISP; bawaannya tetap bahasa Indonesia. Pelanggan bisa menggantinya sendiri dengan tombol ID/EN. Pesan WhatsApp, balasan bot, portal mitra, dan dashboard staf masih berbahasa Indonesia. Perlu migrasi database `0023`.

### Fixed
- **Halaman tagihan tidak bisa dipakai membayar lewat Midtrans dan Xendit**: pilihan metodenya kosong dan tombol bayarnya mati. Tautan ini dikirim oleh bot, blast, halaman isolir, dan Billing.
- ISP tanpa pembayaran online: halaman tagihan dan halaman bayar kini menampilkan rekening transfer atau nomor WhatsApp ISP, bukan tombol yang pasti gagal. Halaman voucher menjelaskan bahwa voucher belum bisa dibeli online.
- Tagihan yang dibatalkan, belum terbit, atau tidak ditemukan tidak lagi tampil sebagai "Belum Bayar".
- Pelanggan yang berhenti sementara tidak lagi diminta melunasi tagihan di portal dan halaman isolir.
- Pembeli voucher lewat Xendit atau SumoPod kembali ke halaman voucher ISP yang benar di server dengan banyak ISP, dan "Beli voucher lain" tidak lagi menampilkan voucher lama.
- Kuitansi mencetak tanggal bayar, bukan tanggal kuitansi dibuka.
- Halaman bayar tidak lagi menyatakan "Koneksi PPPoE Aktif" tanpa memeriksanya.
- Kode referral dari satu ISP tidak lagi terisi di formulir pendaftaran ISP lain.
- "Bayar 1 Tahun Penuh" di portal sebenarnya menambah 12 bulan di luar tagihan ini; labelnya kini "Bayar 12 Bulan Tambahan".
- Tombol WhatsApp di halaman isolir tidak lagi tampil bila nomor ISP tidak diketahui.

## [5.22.0] - 2026-12-31

### Added
- **Nomor telepon dari negara mana pun.** Pilih Negara di Pengaturan, bagian Profil Identitas ISP; bawaannya tetap Indonesia. Nomor tanpa kode negara dibaca sebagai nomor negara itu, dan nomor negara lain ditulis dengan tanda "+". Berlaku untuk pengiriman WhatsApp, pengenalan pelanggan oleh bot, login portal, pencarian, pendaftaran, dan pembelian voucher. Di luar Indonesia, nomor identitas tidak harus NIK 16 digit.
- **Mata uang per ISP**, bawaannya tetap Rupiah. Harga boleh memakai sen bila mata uangnya punya pecahan (misalnya 29,99), dan perhitungan pajak serta prorata tepat sampai sen. Semua halaman, pesan, kwitansi, dan ekspor mengikuti pilihan itu. Mata uang tidak bisa diganti lagi sesudah ada paket atau transaksi. Payment gateway online hanya menerima Rupiah, jadi ISP dengan mata uang lain mencatat pembayaran secara manual. Perlu migrasi database `0022`.
- Memilih negara otomatis mengisi mata uang dan zona waktunya. `scripts/create-tenant.ts` menerima `--country` dan `--currency`.
- Nominal top up saldo mitra oleh staf bisa diketik bebas, tidak lagi hanya lima pilihan.

## [5.21.0] - 2026-12-31

### Added
- **Zona waktu untuk seluruh dunia.** Setiap ISP memilih zonanya di Pengaturan, bagian Profil Identitas ISP; bawaannya tetap WIB. Tanggal tagih, jatuh tempo, isolir, laporan, absensi, pemakaian bulanan, batas kirim WhatsApp, dan tanggal di layar mengikuti pilihan itu (kecuali halaman Gangguan, yang memakai jam perangkat), termasuk di negara dengan jam musim panas. Beberapa ISP dalam satu server boleh memakai zona berbeda. Saat zona diganti, tanggal jatuh tempo dan tanggal tagih yang sudah ada tetap sama. Perlu migrasi database `0021`.
- `scripts/create-tenant.ts` menerima `--timezone`.

### Fixed
- **Jatuh tempo tampil sehari lebih lambat di HP atau komputer berzona WITA/WIT**, misalnya 21 Mei padahal 20 Mei, sehingga pelanggan mengira masih punya waktu. Kini semua tanggal mengikuti zona waktu ISP.
- Menyimpan ulang penangguhan pembayaran dari perangkat WITA/WIT memperpanjangnya sehari. Kini tanggalnya tetap.
- Laporan harian memberi label "WIB" pada jam perangkat. Kini jam dan labelnya sesuai zona waktu ISP.
- Portal mitra: sesi yang habis hanya menampilkan "Unauthorized", dan mitra selalu dikeluarkan setelah 12 jam walau sedang bekerja. Kini diarahkan ke halaman login, dan sesi diperpanjang selama portal dipakai.
- Mencari pelanggan dengan nomor yang disalin dari WhatsApp ("+62 812-…") tidak menemukan apa pun. Kini semua bentuk penulisan dikenali di Pelanggan, Billing, Registrasi, Live Chat, dan Verifikasi.

## [5.20.13] - 2026-12-31

### Fixed
- **Nomor tagihan "INV-…" kembar pada banyak pelanggan**, karena diambil dari bagian id yang berisi waktu pembuatan. Kini setiap tagihan punya nomor sendiri, dan nomornya sama di halaman bayar, portal pelanggan, Billing, kwitansi, dan Verifikasi Bukti Bayar.
- Nomor tiket berbeda antara bot, portal pelanggan, dan halaman tiket staf, dan di daftar tiket staf hampir semuanya tampak sama. Kini satu nomor pendek di semua tempat.
- Billing kini bisa dicari dengan nomor invoice.
- Pelanggan yang melapor lagi lewat bot saat tiketnya di-pending membuat tiket baru. Kini masuk ke tiket yang sama.
- Kwitansi, e-receipt, dan slip gaji menulis periode sebagai "2026-12". Kini "Desember 2026".

## [5.20.12] - 2026-12-31

### Fixed
- **Laporan kas bulanan dan kuitansi di halaman pembayaran pelanggan tercetak kosong**, juga saat disimpan sebagai PDF. Kini tercetak lengkap.
- **Voucher terpotong di batas halaman saat dicetak**, sehingga kodenya terpisah dari kartunya. Kini setiap kartu utuh di satu halaman, dan nama yang tercetak adalah nama ISP, bukan "Light.Bill Hotspot".
- Tombol format cetak "Thermal Strip (58mm)" untuk voucher tertindih tombol cetak, sehingga sulit atau tidak bisa ditekan.
- **Rincian tagihan tidak berjumlah sama dengan totalnya** di halaman bayar, portal pelanggan, Billing, dan kwitansi: diskon tidak ditampilkan, PPN yang sudah termasuk harga ditulis sebagai tambahan, dan di halaman bayar harga prorata ditulis penuh.
- Kwitansi tagihan tambahan (misalnya biaya pemasangan) tertulis sebagai langganan paket satu bulan.
- Tagihan yang belum dibayar bisa dicetak dengan judul "Kwitansi Pembayaran". Kini tertulis "Tagihan (Belum Dibayar)".
- Kwitansi tidak lagi menyisakan satu halaman kosong. Slip gaji mencantumkan nama ISP.

## [5.20.11] - 2026-12-31

### Fixed
- **"Pendapatan Bulan Ini" di halaman depan dashboard berisi pendapatan sepanjang masa**, begitu juga jumlah tagihan lunas di bawahnya. Kini hanya bulan berjalan dan sama dengan laporan bulanan, termasuk pembelian voucher oleh mitra.
- Teknisi dan NOC melihat total pendapatan dan tunggakan di halaman depan, padahal tidak boleh membuka laporan keuangan. Kini hanya tampil bagi yang berhak.
- **"Riwayat Absensi Hari Ini" berisi absensi semua hari**, dan hanya jamnya yang tertulis. Kini hanya hari ini, dan hari lain bisa dipilih.
- "Total Teman Diundang" di portal pelanggan menghitung bonus, bukan orang, sehingga satu teman bisa terhitung dua kali atau lebih.
- Pesan tiket, log bot WhatsApp, dan waktu pembacaan ONT dari hari lain hanya menampilkan jam. Kini disertai tanggal.

## [5.20.10] - 2026-12-31

### Fixed
- **Konfirmasi transfer deposit dari mitra tidak pernah tampil di dashboard**, sehingga tidak bisa disetujui atau ditolak. Kini tampil di Hotspot > Mitra, dan jumlahnya terlihat di judul tab.
- **Pada SQLite, papan tiket, live chat, analitik churn, dan blast WhatsApp gagal** setelah datanya melewati sekitar seribu baris.
- Dialog inventaris (pinjam, pasang, tarik, sesuaikan stok), top up mitra, dan pending tiket membawa isian dari dialog yang dibatalkan ke barang, mitra, atau tiket berikutnya. Pada pemasangan, pelanggan dan material lama ikut terpilih.
- Verifikasi pembayaran selalu menulis "Tanpa Invoice", pencarian nomor invoice tidak menemukan apa pun, dan nama petugas pemeriksa tidak tampil.

## [5.20.9] - 2026-12-31

### Fixed
- **Daftar yang gagal dimuat tampak seperti daftar kosong** (mis. "Belum ada data tagihan") di hampir semua halaman dashboard. Kini muncul peringatan dengan tombol muat ulang.
- **Klik ganda mengirim perubahan dua kali** pada absensi, hapus, simpan perangkat, pengaturan HR, dan berhenti sementara. Kini permintaan yang sama hanya dikirim sekali selama yang pertama belum selesai, di seluruh dashboard.
- Tombol salin tidak menyalin apa pun, atau tetap menulis "Disalin", bila aplikasi dibuka tanpa HTTPS atau browser menolak akses clipboard.
- Tombol hapus log di halaman WhatsApp membuat halaman rusak.
- Halaman Keamanan Akun terus bertuliskan "Memuat…" bila status 2FA gagal dimuat.
- Teknisi dan NOC melihat tombol tambah, edit, hapus, dan kirim akun pelanggan yang pasti ditolak server; kasir melihat tombol kirim akun.
- Menghapus paket atau router yang sudah dihapus orang lain menghasilkan kesalahan server, kini pesan yang jelas.

### Added
- Pemeriksaan otomatis untuk semua route dan halaman: pemisahan data antar-ISP, peringatan data gagal dimuat, serta semua halaman dan tombol pada ISP baru tanpa data.

## [5.20.8] - 2026-12-30

### Fixed
- Pada database PostgreSQL, pencarian pelanggan, tagihan, registrasi, log aktivitas, dan inventaris membedakan huruf besar dan kecil, sehingga "budi" tidak menemukan "Budi". Sekarang keduanya ditemukan, sama seperti di SQLite.
- Mengubah pengaturan potongan gaji (tanpa potongan atau 5%) tidak berlaku pada slip yang sudah dihitung, walau dihitung ulang. Slip yang belum dibayar kini ikut disesuaikan; potongan yang diketik sendiri dan slip yang sudah dibayar tidak berubah.
- Halaman gaji bisa menampilkan slip bulan lain bila bulan diganti dengan cepat atau datanya gagal dimuat.
- Grafik histori sinyal, pemakai bandwidth terbesar, log router, dan hasil Cek Koneksi bisa menampilkan data ONT, router, atau pelanggan yang dipilih sebelumnya.
- Setelah pendaftaran disetujui, layar menyatakan data sudah masuk router dan pesan sudah dikirim ke pelanggan, walau router belum menerima akunnya.
- Menyimpan catatan perangkat inventaris ikut mengirim status saat formulir dibuka, sehingga perangkat yang baru dipinjam bisa kembali tercatat tersedia.
- Tanggal beli perangkat inventaris tidak bisa dikosongkan.
- Dashboard crash bila server menjawab dengan kesalahan. Sekarang tampil "Gagal memuat data".

## [5.20.7] - 2026-12-30

### Fixed
- Formulir registrasi teknisi menampilkan password PPPoE yang sama dengan username, padahal password dibuat acak. Sekarang formulir menjelaskan hal itu dan tidak menampilkan password karangan.
- Pratinjau username PPPoE di pendaftaran mandiri dan formulir teknisi berbeda dari username yang benar-benar dibuat. Keduanya kini memakai rumus yang sama dengan server.
- "Salin Teks" setelah menyetujui pendaftaran menulis username sebagai nama paket dan "Light.Bill" sebagai nama ISP. Teksnya kini sama dengan pesan WhatsApp ke pelanggan.
- Halaman beli voucher hotspot bisa menampilkan "Pembayaran berhasil" dengan kode kosong dan berhenti memeriksa. Sekarang halaman menunggu sampai kodenya terbit.
- Pencarian di Analitik membuat halaman crash bila ada pelanggan tanpa username PPPoE.
- "Live Check" ONT yang gagal menghubungi OLT tidak memberi tahu, sehingga data lama tampak seperti hasil terbaru.
- Laporan keuangan bisa menampilkan angka bulan lain bila bulan diganti dengan cepat; berlaku juga untuk laporan harian dan tahunan.
- Balasan tiket yang sedang diketik di portal, dan catatan penyelesaian tugas teknisi, terbawa ke tiket atau tugas lain.

## [5.20.6] - 2026-12-30

### Fixed

- **Halaman Tiket tidak lagi rusak setelah tiket diklaim, ditugaskan, ditunda, diselesaikan, atau ditutup.** Aksinya tersimpan, tetapi halaman berhenti bekerja sampai dimuat ulang.
- **Balasan tiket tidak lagi bisa terkirim ke pelanggan yang salah.** Draf kini tersimpan per tiket, dan pembaruan otomatis tidak mengembalikan layar ke tiket sebelumnya.
- **Nama dan alamat pelanggan di peta jaringan ditampilkan sebagai teks biasa.** Dulu HTML di dalamnya, yang bisa diisi lewat pendaftaran publik, ikut ditafsirkan sebagai bagian halaman.
- Peta jaringan kini tampil untuk ISP yang punya ODP tetapi tidak punya ODC.
- Filter periode di Billing tetap menampilkan semua periode setelah salah satunya dipilih, dan hasil pencarian tidak tertimpa hasil ketikan sebelumnya.
- Batas waktu voucher baru mengikuti paket yang terpilih sejak awal, bukan selalu 1 hari.
- Percakapan tiket tidak lagi bergulir ke bawah setiap 15 detik saat pesan lama sedang dibaca.

## [5.20.5] - 2026-12-30

### Fixed

- **Aksi massal pelanggan hanya mengenai baris yang terlihat.** Pelanggan yang dicentang lalu tersembunyi oleh pencarian atau filter dulu tetap ikut terhapus saat "Hapus" ditekan.
- **Dua proses Light.Bill dengan login WhatsApp yang sama tidak lagi saling memutus tanpa henti.** Yang tergantikan kini berhenti dan menjelaskan sebabnya di log. Nomor yang ditolak WhatsApp juga tidak lagi dicoba setiap 3 detik.
- **ONT bisa dihapus dari database walau OLT-nya mati atau sudah tidak mengenalnya**, setelah konfirmasi. Dulu datanya tertahan selamanya dan pelanggan itu tidak bisa diberi ONT baru.
- Menghentikan sementara atau mengaktifkan kembali pelanggan kini memberi tahu bila router belum menerima perubahan; dulu selalu tertulis berhasil.
- Hasil pencarian pelanggan dan registrasi tidak lagi tertimpa hasil ketikan sebelumnya yang datang terlambat.
- Catatan staf pada tagihan tidak lagi ikut terkirim ke portal pelanggan.

## [5.20.4] - 2026-12-30

### Fixed

- **WhatsApp yang diputus atau dikeluarkan staf tidak lagi tersambung sendiri** bila tombolnya ditekan saat sistem sedang menyambung ulang. Menyambungkan lagi segera setelah memutus juga tidak lagi membuat dua koneksi.
- **Bot Telegram yang gagal didaftarkan kini diberitahukan** saat Pengaturan disimpan, dan dicoba lagi pada penyimpanan berikutnya. Dulu tersimpan seolah berhasil, padahal pelanggan tidak bisa menautkan akun.
- Balasan staf pada tiket kini dikabarkan ke pelanggan lewat WhatsApp, Telegram, atau email; dulu hanya terlihat bila pelanggan membuka portal.
- Tiket tidak bisa lagi ditugaskan ke akun nonaktif atau akun mitra, dan menyelesaikan tiket tidak mengembalikan penugasan yang baru saja diganti rekan.
- Pemberitahuan ke admin ISP dikirim sekali per nomor, walau nomor yang sama ditulis `08…` dan `62…`.
- Perangkat yang masih terpasang di pelanggan atau dibawa teknisi tidak bisa dihapus dari inventaris, dan pengembalian ganda ditolak.
- Permintaan ke gateway pembayaran, Telegram, email, dan layanan AI dibatasi waktunya, sehingga halaman tidak menggantung bila layanan itu tidak menjawab.
- Memberi penangguhan kepada pelanggan yang sudah dihapus dijawab dengan pesan yang jelas.

## [5.20.3] - 2026-12-30

### Fixed

- **ZTP tidak lagi bisa menghapus ONU pelanggan lain.** Bila OLT menolak ONT baru karena nomor ONU-nya sudah dipakai perangkat yang tidak tercatat di aplikasi, pembersihan otomatis dulu tetap menghapus nomor itu. Kini hanya ONU yang baru ditambahkan yang dihapus, dan nomor berikutnya dicoba otomatis.
- ZTP: satu OLT dengan pengaturan rusak tidak lagi menghentikan OLT lainnya.
- Registrasi ONT manual yang gagal di tengah jalan dibersihkan dari OLT, sehingga bisa langsung diulang.
- OLT ZTE: perintah yang ditolak tidak lagi membuat perintah berikutnya gagal, dan ONU yang tidak mendukung pengaturan jarak jauh tetap bisa didaftarkan.
- OLT Huawei: nomor service-port yang sudah terpakai diganti otomatis.
- Grafik riwayat ONT menampilkan 100 data terbaru; sebelumnya 100 data terlama.
- Mengganti PON port profil ZTP ke port yang sudah punya profil kini ditolak dengan pesan yang jelas.
- Webhook Xendit: bila pemeriksaan ke Xendit gagal, notifikasi diminta dikirim ulang; sebelumnya dijawab berhasil dan tagihan tetap belum lunas.
- Tagihan yang pembayaran online-nya masih terbuka tidak bisa dihapus; uang yang masuk sesudahnya dulu tidak tercatat di mana pun.
- Kabar gangguan dan jumlah pelanggan terdampak tidak lagi mencakup pembeli voucher.
- Kabar gangguan tidak lagi menyebut perkiraan selesai yang sudah lewat.

## [5.20.2] - 2026-12-30

### Fixed

- Router dengan RouterOS 7.18 ke atas lewat API (port 8728): perintah tidak lagi menggantung saat hasil pencariannya kosong, misalnya memutus pelanggan yang sedang tidak tersambung.
- Koneksi API yang putus di tengah perintah kini dilaporkan gagal; sebelumnya perintah menunggu tanpa akhir.
- Memutus pelanggan atau voucher kini mengakhiri semua sesinya; sebelumnya hanya satu bila akun dipakai di beberapa perangkat. Pengguna PHP Bridge perlu memperbarui `bridge.php`.
- Mengubah profil paket (atau kecepatan, untuk router RADIUS) kini diterapkan otomatis dan bertahap ke pelanggan aktif yang sudah memakai paket itu.
- Tombol **perbaiki** di Sinkronisasi Router kini juga memutus sesi yang berjalan, sehingga isolir langsung berlaku.
- Akun login mitra tidak bisa lagi dihapus atau diganti role-nya di halaman Karyawan; saldo mitra dulu tertinggal tanpa ada yang bisa masuk.
- Masa aktif paket berupa pecahan ditolak dengan pesan yang jelas.

## [5.20.1] - 2026-12-30

### Fixed

- Tombol **Ambil Alih** di Live Chat kini benar-benar menghentikan bot; sebelumnya hanya mencatat nama staf.
- Balasan staf ke percakapan yang sudah **selesai** membukanya kembali, jadi jawaban pelanggan masuk ke percakapan yang sama, bukan ke bot di percakapan baru.
- Jawaban bot WhatsApp (menu, bukti transfer, kiriman yang tidak terbaca) kini tampil di Live Chat; sebelumnya staf hanya melihat pesan pelanggan.
- Live Chat tidak lagi menggulung ke bawah setiap 3 detik saat staf membaca pesan lama.
- Halaman Live Chat di ponsel menampilkan daftar dan percakapan bergantian; sebelumnya keduanya bertumpuk dan masing-masing hanya setengah layar.
- Pelanggan dengan dua nomor di satu kolom kini dapat masuk portal, memeriksa tagihan, dan membuka halaman isolir dengan salah satu nomornya, serta menerima pemberitahuan gangguan.
- Agen AI tidak lagi menyebut pesanan voucher yang tidak jadi dibayar sebagai tagihan.

## [5.20.0] - 2026-12-30

### Added

- **Bot berhenti menjawab begitu staf membalas** di Live Chat (WhatsApp dan portal). Bot aktif lagi setelah percakapan ditutup, atau setelah 1 jam tanpa balasan staf; lamanya dapat diatur di halaman WhatsApp (15 menit sampai 12 jam, atau hanya setelah ditutup). Pelanggan diberi tahu saat bot melanjutkan, dan dapat mengetik *chat* untuk meminta staf. Migrasi `0020`.

### Fixed

- Bukti transfer yang dikirim lewat WhatsApp saat percakapan ditangani staf kini tetap masuk antrean verifikasi bila nominalnya terbaca; sebelumnya hanya tampil sebagai gambar di Live Chat.

## [5.19.4] - 2026-12-30

### Fixed

- **Balasan staf tidak sampai ke WhatsApp** bila percakapannya dimulai di portal pelanggan lalu dilanjutkan lewat WhatsApp. Balasan kini mengikuti kanal yang terakhir dipakai pelanggan.
- Chat portal tidak lagi langsung kosong ketika staf menutup percakapan atau pelanggan mengetik `!menu`; jawaban terakhir tetap terbaca.
- Blast "Pelanggan Terisolir" tidak lagi terkirim ke pelanggan yang **berhenti sementara**, dan blast "Seluruh Pelanggan" tidak lagi terkirim ke pelanggan nonaktif dan pembeli voucher sekali pakai.
- Jumlah kontak karangan pada pilihan target blast dihapus, dan pesan batas harian kini menjelaskan bahwa blast perlu dilanjutkan secara manual.
- Pelanggan dengan dua nomor di satu kolom ("0812... / 0813...") kini menerima pesan WhatsApp di nomor pertama.

## [5.19.3] - 2026-12-30

### Fixed

- Bot dan kotak masuk WhatsApp mengabaikan semua pesan dari chat yang memakai **pesan sementara** (disappearing messages), termasuk bukti transfer. Sekarang pesan itu dibaca seperti biasa.
- Teks di bawah foto hilang, dan foto bukti yang dikirim sebagai dokumen diabaikan. PDF, pesan suara, video, dan lokasi kini tercatat di Live Chat, dan pelanggan diberi tahu apa yang perlu dikirim.
- Foto tanpa nominal dari pelanggan yang tidak punya tagihan (misalnya foto modem) tidak lagi dijawab "bukti pembayaran diterima" dan tidak masuk antrean verifikasi.
- Nomor rekening pada bukti transfer tidak lagi terbaca sebagai nominal.
- ODP tanpa ODC beserta pelanggannya kini tampil di topologi jaringan.
- Port ODP tidak lagi dikosongkan bila penugasannya gagal, dan nama pelanggan yang dilepas dari port dicatat di log aktivitas.

## [5.19.2] - 2026-12-30

### Fixed

- **Voucher hotspot yang gagal masuk router kini dikirim ulang otomatis** setiap router menjawab ping, termasuk voucher yang dibeli online. Sebelumnya kode yang sudah dibayar tidak pernah bisa dipakai. Jumlah yang masih tertunda tampil di daftar batch staf dan mitra. Memerlukan migrasi `0019`.
- Bila jawaban router hilang padahal akunnya sudah dibuat, voucher itu tidak lagi dilaporkan gagal.
- **Bot restart koneksi** tidak lagi menjawab "sukses" bila router menolak atau tidak terjangkau.
- **Balasan live chat yang tidak terkirim ke WhatsApp** kini diberitahukan ke staf di percakapan itu.
- Laporan gangguan berulang lewat bot ditambahkan ke tiket yang masih berjalan, tidak lagi membuat tiket baru setiap pesan.
- Bot tidak lagi menyatakan koneksi "terpantau normal" tanpa memeriksanya, juga kepada pelanggan yang layanannya nonaktif.

## [5.19.1] - 2026-12-30

### Fixed

- **Halaman undangan mitra** tidak lagi menjanjikan "100% serat optik", "tanpa FUP", dan "dukungan 24/7" atas nama setiap ISP.
- **Halaman invoice lunas** tidak lagi menyatakan internet sudah aktif bila pelanggan masih terisolir.
- **Portal pelanggan:** galat kecil (misalnya email salah format) tidak lagi mengganti seluruh portal dengan layar login, dan pesan chat yang gagal terkirim dikembalikan ke kolom ketik beserta alasannya.
- **Galat penyimpanan tampil di dalam jendela dialog**, tidak lagi tersembunyi di belakangnya: ODC, ODP, port, template pesan, dan pembelian voucher mitra.
- Menghapus router yang masih dipakai kini menampilkan alasan penolakannya; begitu juga jeda, lanjut, dan hapus blast.
- Riwayat koneksi tidak lagi menampilkan "0 B" untuk volume yang memang tidak dilaporkan router.
- Komisi mitra pecahan (misalnya 7,5%) tidak lagi dibulatkan menjadi 8%.
- Sisa teks "Light.Bill" di tiket, kuitansi portal, dan template pesan baru diganti nama ISP.

## [5.19.0] - 2026-12-30

### Added

- **Rekening Transfer Manual** di Pengaturan ISP: tampil di portal pelanggan dan bot tagihan. Hanya owner yang dapat mengubahnya. Memerlukan migrasi `0018`.

### Fixed

- **Portal pelanggan menampilkan nomor rekening contoh** (Bank Mandiri) sebagai tujuan transfer manual, sama untuk semua ISP. Kini yang tampil hanya rekening dari Pengaturan ISP; bila belum diisi, pelanggan diminta menanyakannya ke admin.
- **Pesan ke pelanggan memakai nama ISP**, bukan "Light.Bill": bot, tanda terima, kode voucher, detail akun, verifikasi transfer, dan bonus referral.
- **Pembeli voucher hotspot tidak lagi dihitung sebagai pelanggan** di dashboard, laporan harian, proyeksi, dan analisis churn; pesanan voucher yang batal dibayar tidak lagi masuk tunggakan.
- **Proyeksi pendapatan** tidak lagi memakai bulan yang dibayar di muka atau membaca bulan berjalan sebagai penurunan.
- **Impor dari router** mengikuti status akun di router: akun yang dimatikan menjadi Nonaktif dan yang terisolir menjadi Isolir, bukan langsung aktif dan ditagih.
- Paket Start RADIUS yang dikirim ulang router tidak lagi membuat pemakaian terhitung dua kali.

## [5.18.3] - 2026-12-29

### Fixed

- **Kuota FUP di router RADIUS dihitung per bulan, juga untuk sesi yang menyala lewat pergantian bulan.** Dahulu pemakaian sesi yang dimulai bulan lalu tidak dihitung sama sekali.
- **Kecepatan kembali normal saat bulan berganti.** Pelanggan yang dibatasi FUP dahulu tetap lambat sampai sesinya putus.
- **Pelanggan yang melewati FUP tidak lagi diputus berulang** bila router tidak dapat mengubah kecepatan sesi yang sedang berjalan. Pembatasan yang gagal karena router tidak terjangkau dicoba lagi.
- **Sesi RADIUS yang berakhir tanpa laporan** (listrik padam, router dimulai ulang) ditutup saat perangkat masuk lagi atau router melapor aktif kembali.
- **Pemakaian di portal pelanggan RADIUS** diambil dari laporan RADIUS, dan unggah serta unduh di halaman RADIUS Session tidak lagi tertukar.
- **Perangkat inventaris tidak lagi kehilangan pemegang** saat pelanggan atau karyawan yang memegangnya dihapus; penghapusan ditolak sampai perangkatnya dikembalikan.
- **Menghapus ODP** mengosongkan nomor port pelanggannya, dan registrasi yang menunggu di ODP itu tetap bisa disetujui.
- Skor risiko churn tidak lagi menganggap tagihan yang ditahan atau draft sebagai tunggakan.

## [5.18.2] - 2026-12-29

### Fixed

- **Pekerjaan teknisi setelah gajinya dibayar tidak lagi hilang.** Absensi dan insentif sesudah slip ditandai lunas masuk slip bulan berikutnya, dan slip yang belum memuat pekerjaan terbaru tidak bisa ditandai lunas sebelum dihitung ulang.
- **Shift malam dihitung sebagai hari kerja.** Pada mode masuk dan pulang, absen pulang keesokan paginya dahulu tidak dipasangkan.
- **Kredit referral tidak lagi hangus** saat tagihan yang memakainya ditahan karena pelanggan berhenti, atau ditagih ulang dengan nominal lebih kecil.
- **Mengubah status tagihan tidak lagi membatalkan pembayaran yang masuk bersamaan.**
- **Komisi mitra dihitung dari tagihan langganan**, bukan dari tagihan tambahan seperti pemasangan yang kebetulan dibayar lebih dahulu.

## [5.18.1] - 2026-12-29

### Added

- **Jenis tagihan manual: Bulanan atau Tambahan.** Formulir menyarankannya dari nominal (sama dengan harga paket berarti Bulanan), dan staf bisa mengubahnya.

### Fixed

- **Tagihan pemasangan atau alat tidak lagi membuat langganan bulan itu tidak tertagih.** Tagihan berjenis Tambahan berdiri di luar tagihan bulanan.
- **Tagihan sekali bayar tidak lagi hilang dari tunggakan** saat pelanggan berhenti sementara; hanya tagihan langganan yang ditahan.
- **Pelanggan yang dinonaktifkan sebelum versi 5.18.0 tidak ditagih untuk bulan-bulan saat ia pergi** ketika diaktifkan kembali.
- **Bayar di muka tidak lagi menagih bulan saat pelanggan berhenti.** Portal menampilkan total yang dihitung server, bukan perkiraan.
- **Bulan yang dibuka untuk bayar di muka tetapi belum dibayar** tidak lagi menjadi tunggakan pelanggan yang berhenti atau nonaktif; dibuka lagi saat ia kembali.
- **Pembayaran online yang kurang atau lebih dari tagihan kini masuk log aktivitas.** Sebelumnya kekurangan hanya tercatat di konsol server walau uangnya sudah masuk.
- Berhenti sementara ditolak untuk pelanggan nonaktif, dan pengaktifan kembali ditolak untuk yang tidak sedang berhenti sementara.
- Ubah status massal ke nonaktif memberi tahu berapa pelanggan yang ditagih untuk hari terpakai.

## [5.18.0] - 2026-12-29

### Added

- **Tagihan akhir otomatis.** Pelanggan yang dinonaktifkan langsung ditagih untuk hari yang sudah dipakai, termasuk bulan sebelumnya yang belum sempat ditagih. Bila kembali di bulan yang sama, hanya hari yang belum tertagih yang ditambahkan. Masa nonaktif tidak ditagih.
- **Pelanggan prabayar yang berhenti sementara sebelum tanggal tagihnya** ditagih untuk hari terpakai saat kembali.
- **Penangguhan menyalakan internet.** Pelanggan terisolir yang diberi penangguhan langsung aktif, lalu diisolir otomatis bila tanggalnya lewat tanpa pembayaran.
- Kedua otomatisasi aktif secara bawaan dan bisa dimatikan per ISP di Pengaturan. Memerlukan migrasi `0017`.

### Fixed
- **Mengubah jenis bayar atau tanggal tagih tidak lagi membuat satu bulan tidak tertagih** (pascabayar ke prabayar, atau tanggal tagih yang dimajukan). Bulan yang terlewat ditagih saat itu juga, dicatat di log, dan diberitahukan ke staf.
- **Menyimpan form edit pelanggan tidak lagi membatalkan pembayaran atau isolir yang terjadi saat form terbuka.** Form dan ubah status massal kini hanya mengirim yang diubah staf.
- **Tautan bayar dari bot WhatsApp, live chat, halaman isolir, dan halaman Billing tidak lagi kedaluwarsa.** Tautan gateway yang tersimpan mati setelah 24 jam dan tidak bisa dibuat ulang; kini yang dikirim halaman invoice.
- **Pelanggan yang diisolir karena satu tagihan aktif kembali** bila tagihan itu dihapus atau ditarik, dan tidak ada tunggakan lain.
- **Pembayaran ganda sebagian kini dicatat**: bila satu pembayaran online mencakup beberapa bulan dan sebagian sudah dilunasi lewat jalur lain, kelebihannya masuk log aktivitas.

## [5.17.18] - 2026-12-29

### Fixed
- **Restore tidak lagi menghilangkan dua catatan pelanggan yang dibuat ulang** (mode reset atau server baru): perubahan akun yang belum masuk router (misalnya isolir yang tertunda) dan pencabutan sesi portal. Keduanya ada di backup tetapi tidak dipulihkan.

## [5.17.17] - 2026-12-29

### Fixed
- **Permintaan hapus pelanggan tanpa ID tidak lagi menghapus pelanggan pertama yang ditemukan.** Halaman dashboard selalu mengirim ID, jadi ini hanya bisa terjadi lewat klien API atau permintaan yang cacat.
- Log aktivitas menjawab 400, bukan error server, untuk tanggal filter yang tidak valid.

### Changed
- **Halaman Backup & Restore kini menyatakan bahwa berkasnya bukan backup penuh**, beserta apa yang tidak ikut dan cara mencadangkan server.

## [5.17.16] - 2026-12-29

### Fixed
- **Dua teknisi tidak bisa lagi mengklaim tiket yang sama.** Klaim kedua sebelumnya menimpa yang pertama tanpa pemberitahuan; tiket yang sudah ditutup juga tidak bisa dibuka lewat klaim.
- **Menolak registrasi tidak bisa lagi menimpa persetujuan** yang masuk bersamaan (registrasi tercatat ditolak padahal pelanggan dan tagihannya sudah dibuat).
- **Logout tidak bisa lagi dibatalkan oleh perpanjangan sesi.** Setiap login langsung memicu perpanjangan di latar belakang; bila jawabannya tiba sesudah logout, cookie terpasang lagi dan browser tetap masuk. Kini login tidak memperpanjang sesi yang baru dibuat, dan logout menunggu perpanjangan yang sedang berjalan.

## [5.17.15] - 2026-12-29

### Fixed
- **Dua router RADIUS tidak bisa lagi disimpan dengan NAS-IP yang sama.** RADIUS mengenali router hanya dari alamat itu (juga lintas ISP), sehingga login pelanggan bisa ditolak atau sesi tercatat di router yang salah.
- **Klik ganda** pada penyesuaian stok tidak lagi menghitung dua kali, dan simpan **paket, router, atau OLT** tidak lagi membuat data kembar.
- **Kabar gangguan berhenti dikirim bila gangguan sudah selesai.** Sebelumnya sisa antrean tetap mengabarkan "sedang ada gangguan". Perubahan judul atau perkiraan selesai juga kini ikut di pesan yang belum terkirim.

## [5.17.14] - 2026-12-29

### Fixed
- **Blast WhatsApp tidak lagi menagih pelanggan yang sudah membayar.** Teks disusun saat diantrekan, padahal pengiriman berjeda dan bisa dilanjutkan esok harinya setelah batas harian. Kini tiap pesan disusun ulang tepat sebelum dikirim; pelanggan yang sudah lunas (target tunggakan) atau sudah aktif kembali (target isolir) dilewati dan tercatat sebagai "Dilewati".

## [5.17.13] - 2026-12-29

### Fixed
- **Auto-isolir tidak lagi membatalkan pembayaran yang baru masuk.** Daftar penunggak dibaca sekali lalu diproses satu per satu sambil menunggu router; pelanggan yang membayar di tengah proses dikembalikan menjadi menunggak dan diisolir. Penangguhan yang diberikan saat proses berjalan juga kini dihormati.
- **Klik ganda "Buat Tagihan"** tidak lagi menagih pelanggan dua kali, dan **klik ganda "Simpan"** tidak lagi membuat pelanggan kembar.

## [5.17.12] - 2026-12-29

### Fixed
- **Klik ganda saat membuat voucher** tidak lagi membuat dua batch (dan memotong saldo mitra dua kali). Tombol terkunci dan bertuliskan "Membuat voucher…" sampai router selesai.
- **Klik ganda saat menyimpan ODC, ODP, atau template pesan** tidak lagi membuat data kembar.

## [5.17.11] - 2026-12-29

### Fixed
- **Tagihan manual sesudah tanggal 20** tidak lagi disarankan jatuh tempo tanggal 20 bulan berjalan (sudah lewat, sehingga langsung menunggak); sarannya tujuh hari ke depan.
- **Kapasitas ODP** tidak bisa diturunkan di bawah port yang masih dipakai, dan port di luar kapasitas ditolak.

## [5.17.10] - 2026-12-29

### Fixed
- **ODP pada registrasi lapangan bisa dipilih.** Sebelumnya kolomnya teks bebas "Nama ODP" yang selalu ditolak bila diisi nama. Sekarang berupa daftar ODP dan port yang masih kosong.
- **Satu port ODP tidak lagi bisa dipakai dua pelanggan** lewat registrasi lapangan.
- **Daftar paket registrasi lapangan** tidak lagi memuat voucher hotspot (yang terpilih sebagai bawaan lalu ditolak server) dan paket nonaktif.
- **Jaringan tanpa ODP** (misalnya memakai converter LAN to fiber) tidak lagi melihat kolom ODP di registrasi lapangan, dan form gangguan langsung memilih router. Pada jaringan campuran, ODP tetap pilihan per pelanggan.
- **Form tambah pelanggan** tidak lagi memilih voucher hotspot sebagai paket bawaan, sehingga pelanggan tidak tertagih seharga voucher bila paketnya lupa diganti.

## [5.17.9] - 2026-12-29

### Fixed
- **Mengedit router atau OLT tidak lagi menghapus rahasianya.** Bila NOC menyimpan perubahan apa pun, secret RADIUS router serta enable password dan token bridge agent OLT ikut terhapus. Jawaban simpan router juga tidak lagi memuat secret RADIUS dan token sinkronisasi untuk peran tersebut.

## [5.17.8] - 2026-12-29

### Fixed
- **Kabar gangguan WhatsApp** kini memperhitungkan pesan yang sudah terkirim hari itu, sehingga tidak berhenti di tengah jalan karena batas harian.
- **Modem yang online** tidak lagi disebut offline (di dashboard OLT dan oleh agen WhatsApp) hanya karena daya optiknya tidak terbaca.

## [5.17.7] - 2026-12-29

### Fixed
- **Restore mode reset** kini ditolak bila akan ikut menghapus riwayat gaji, absensi, pembayaran gateway, atau bukti transfer yang tidak ada di backup.

## [5.17.6] - 2026-12-29

### Fixed
- **Generate payroll ulang** tidak lagi menghapus potongan yang diisi manual pada draf.
- **Alasan "pending" tiket** tidak lagi tertulis dua kali di riwayat yang dibaca pelanggan.

## [5.17.5] - 2026-12-29

### Fixed
- **Laporan harian "Diisolir Baru"** kini menghitung pelanggan yang diisolir, bukan berapa kali tugas tagihan berjalan. Hari-hari sebelum upgrade akan tampil 0.
- **Prabayar yang kembali dari berhenti sementara di bulan berikutnya** kini ditagih hari pemakaian sebelum berhenti; sebelumnya tagihan bulan itu tertahan selamanya.

## [5.17.4] - 2026-12-28

### Fixed
- **Tagihan lunas** tidak lagi bisa dihapus lewat API, dan penghapusan tagihan lain kini tercatat di log aktivitas.
- **Menghapus karyawan** tidak lagi ikut menghapus riwayat gaji, absensi, insentif, dan inventarisnya; akun seperti itu dinonaktifkan saja.

## [5.17.3] - 2026-12-28

### Fixed
- **Portal pelanggan:** membuka portal tidak lagi memindahkan percakapan WhatsApp ke web (balasan staf sebelumnya bisa tidak sampai ke ponsel), tidak membuat percakapan kosong, dan tidak menghapus tanda belum dibaca sebelum chat dibuka.
- **Riwayat tiket** di portal tidak lagi menampilkan nominal insentif teknisi, termasuk pada riwayat lama.
- Balasan pada tiket yang sudah selesai atau ditutup kini ditolak.
- **Tampilan:** kartu dashboard reseller tidak lagi berdempetan; kartu di halaman Top-Up dan Referral selebar layar di ponsel; nama ISP tidak terpotong di header portal pelanggan; badge, tombol, dan peringatan yang tanpa gaya kini berwarna.

## [5.17.2] - 2026-12-28

### Fixed
- **Generate Tagihan Bulanan** menerima periode apa pun: salah ketik seperti `2027-1` menagih semua pelanggan, dan generate yang benar menagih mereka lagi. Periode kini harus `YYYY-MM`, dan kolomnya memakai pemilih bulan.
- Prorata dari tombol Generate dan Tagihan Manual dihitung dari tanggal aktivasi, sama dengan tagihan otomatis.
- Nilai yang tidak masuk akal kini ditolak: tanggal tagih di luar 1–31, status atau tipe pelanggan tak dikenal, tanggal rusak, masa aktif/shared users/FUP paket negatif, dan kapasitas ODC/ODP di bawah 1.

## [5.17.1] - 2026-12-28

### Fixed
- Menyimpan data pelanggan yang belum punya tanggal aktivasi (misalnya hasil impor router) mengisinya dengan hari ini, sehingga tanggal tagih bergeser dan bulan berjalan bisa diprorata. Tanggal aktivasi kini hanya diisi saat pelanggan nonaktif diaktifkan.
- Admin tidak bisa menyimpan Pengaturan ISP ("Hanya owner yang dapat mengubah pengaturan payment gateway") walau tidak mengubah apa pun.
- Teknisi dan kasir melihat formulir serta tombol staf dan inventaris yang selalu ditolak; tab absensi kini langsung terbuka untuk mereka.
- Tombol "Absen Pulang" terpotong pada layar sempit.

## [5.17.0] - 2026-12-28

### Changed
- Styling memakai satu sistem di seluruh aplikasi: utility Tailwind v4 untuk tata letak, `globals.css` untuk komponen. Kelas berbasis piksel (`gap-8`) dikonversi ke skala Tailwind (`gap-2`); utility selalu menang atas kelas komponen.

### Fixed
- Banyak kelas yang selama ini tidak berpengaruh kini berfungsi, antara lain pratinjau WhatsApp di Template Pesan, warna status di Log Aktivitas, halaman referral, dan Syslog Router.
- Teks yang hampir tak terlihat di mode terang (judul Template Pesan, lencana log).
- Modal (Tagihan Manual, tambah pelanggan, router, OLT, paket, dan lainnya) terbuka di luar layar atau terpotong pada halaman yang panjang atau pendek; sekarang selalu di tengah layar.
- Modal beli dan detail voucher reseller tembus pandang.
- Filter Log Aktivitas yang sempit dan tombol header yang terjepit di ponsel.
- Syslog Router tidak lagi menggulir seluruh halaman setiap 10 detik.

## [5.16.0] - 2026-12-28

### Changed
- Tailwind CSS is now a build dependency (`tailwindcss`, `@tailwindcss/postcss`, `postcss.config.mjs`). Install with dev dependencies before `npm run build`.

### Fixed
- Light theme: table headers, the customer portal sign-in fields, and the analytics and payroll pages were dark-on-dark and unreadable.
- Fifteen colour variables were used but never defined, so buttons (such as the portal's "Masuk ke Portal") lost their background and borders disappeared.
- Secondary buttons showed the browser's grey face; the template filter did not show which one was selected.
- The connection monitor and RADIUS session pages had almost no styling: they use Tailwind classes, and Tailwind was never installed. It now compiles for those pages, scoped to them.
- The network and WhatsApp pages used many classes that did not exist (switches, spacing, status dots, column layouts). They now use the same Tailwind setup (`src/app/tw.css`); their old pixel-based classes were converted to it.
- Network and WhatsApp tabs are underlined tabs that wrap instead of being cut off; the AI agent settings have their own tab; the ODC/ODP tables use the full width on laptop screens.
- Sub-pages showed "Dashboard" as their title.
- Phone layout: the churn search box was squeezed to nothing. The template search box is full width.

## [5.15.4] - 2026-12-28

### Fixed
- The receipt review screen compared the transfer with the invoice amount before tax and fees, so a short payment was marked "100% match" and a correct one was flagged. It now shows the total of all bills the receipt pays.
- Approving a receipt recorded the OCR reading as the amount paid; a misread figure ended up in the income reports. The bill total is recorded now.
- A ticket reopened and resolved by another technician paid the SLA incentive twice.
- Receipt uploads from the customer portal are limited to 10 per hour per customer.

## [5.15.3] - 2026-12-28

### Fixed
- Isolating, reactivating or removing a customer reported success even when their running session could not be disconnected. On RADIUS routers this meant an unreachable router left an isolated customer online with nothing to retry it. The change now stays pending and is retried.

## [5.15.2] - 2026-12-28

### Fixed
- Routers with more than one connection channel: disconnecting a session, changing queue speed and creating or deleting hotspot users never tried the next channel when the first one could not be reached.
- Voucher batches on an unreachable router held the request for every voucher (up to 5 seconds each). The push now stops after three failures in a row and reports how many are missing.
- The Telegram bot silently failed to answer `/start` when the ISP name contained `_` or `*`.

## [5.15.1] - 2026-12-28

### Security
- Backup CSV files no longer let a customer's name run as a spreadsheet formula; restoring gives back the original text.
- Portal chat messages and reseller deposit confirmations are now rate limited.

### Fixed
- RADIUS sessions: "kick" and FUP actions reported success and recorded it even when the router refused or was unreachable. They now return an error and leave the session as it was.
- The new-registration notice to the admin linked to `localhost` when only `NEXTAUTH_URL` or the ISP server URL was set.
- Confirming a device handover could mark a device as borrowed after it had been returned to the warehouse.

## [5.15.0] - 2026-12-28

### Added
- SumoPod Managed Payment (QRIS only) as a payment gateway: invoice page, customer portal, pay page, hotspot vouchers and staff payment links. Each ISP sets its own API key, webhook signing secret and sandbox/live mode; the webhook URL is `/api/payment/sumopod/webhook?tenant=<slug>`. SumoPod has no status check, so a payment is recorded only when its signed webhook arrives. Who pays the QRIS fee is set in the SumoPod dashboard; Light.Bill's fee option does not apply.
- The isolation web-proxy script now lets isolated customers reach SumoPod.

### Upgrade notes
- Run `npx prisma migrate deploy` (migration `0016`).
- ISPs using SumoPod with the isolation web proxy must add the new `*sumopod*` allow rule on their routers (before the deny rule).

## [5.14.0] - 2026-12-28

Rilis **satu gateway WhatsApp per ISP** dan perbaikan **variabel pesan blast**. Tidak ada migrasi database. Upgrade: backup database dan folder sesi WhatsApp, `npm ci`, `npm run build`, lalu restart.

**Perhatian bila satu server dipakai lebih dari satu ISP:** login WhatsApp yang sudah ada dipindahkan otomatis ke satu ISP (yang sudah mengatur WhatsApp, atau ISP pertama; tetapkan lain dengan `WHATSAPP_GATEWAY_TENANT="slug-isp"` di `.env` **sebelum** restart). ISP lain tidak lagi bisa mengirim lewat nomor itu dan harus menghubungkan WhatsApp sendiri di halaman WhatsApp. Sampai itu dilakukan, pesan WhatsApp mereka tidak terkirim. Server dengan satu ISP tidak perlu melakukan apa pun. Tidak ada migrasi database.

### Keamanan
- **Server multi-ISP: tiap ISP kini punya gateway WhatsApp sendiri.** Sebelumnya hanya ada satu gateway per server, sehingga admin ISP mana pun bisa melihat API key, kode QR, dan log bersama, menggantinya, atau mengeluarkan sesinya, dan pesan semua ISP keluar lewat satu nomor. Kini nomor, login, antrean blast, batas anti-banned, log, dan bot terpisah; pesan masuk hanya dicocokkan dengan pelanggan ISP pemilik nomor.
- Nama atau teks berisi tanda `<` tidak lagi menjadi HTML di email notifikasi.

### Diperbaiki (variabel pesan blast)
- Template yang menulis "Rp {tagihan}" tidak lagi mengirim "Rp Rp 160.000".
- `{speed}` (dipakai template bawaan "Aktivasi Layanan") kini terisi kecepatan paket, tidak lagi terkirim mentah.
- `{Nama}`, `{ nama }`, dan `{{nama}}` terisi sama seperti `{nama}`.
- Target "belum bayar" dengan filter jatuh tempo: filter hanya memilih penerima; nominal, periode, dan tautan memakai tagihan tertua yang belum lunas, yaitu yang harus dibayar lebih dulu.
- Di produksi, blast berisi `{link_bayar}` atau `{link_portal}` ditolak bila alamat server masih `localhost`.

## [5.13.2] - 2026-12-28

Rilis perbaikan **keamanan API live chat dan tautan pembayaran**. Ada migrasi database `0015` (hanya membersihkan tautan bayar yang salah). Upgrade: backup database, `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart. Pastikan URL server ISP atau `NEXTAUTH_URL` berisi domain asli, bukan `localhost`.

### Keamanan
- **API live chat tidak lagi bisa membuka percakapan untuk pelanggan ISP lain.** Sebelumnya, dengan mengetahui ID-nya, staf bisa mengambil data pelanggan ISP lain di server yang sama.
- Jawaban API itu hanya memuat nama, telepon, status, dan username PPPoE pelanggan serta nama dan peran staf, bukan seluruh baris (password, hash password, rahasia 2FA).

### Tautan pembayaran
- **Tautan bayar memakai alamat ISP, bukan `localhost`.** Berlaku untuk tautan yang disimpan di tagihan dan halaman kembali setelah membayar lewat Xendit dan voucher hotspot. Alamatnya diambil dari URL server ISP, lalu `NEXTAUTH_URL`.
- Bot WhatsApp dan tombol kirim tautan di halaman Tagihan mengirim alamat lengkap, bukan `/invoice/...`.

## [5.13.1] - 2026-12-28

Rilis perbaikan **rotasi kunci enkripsi, agen AI, dan batas tebakan**. Tanpa migrasi database. Upgrade: `npm ci`, `npm run build`, lalu restart. ISP yang sudah merotasi `ENCRYPTION_KEY` dan melepas kunci lama: pasang lagi `ENCRYPTION_KEY_PREVIOUS`, lalu jalankan `npx tsx scripts/reencrypt.ts --apply`.

### Keamanan
- **Rotasi kunci enkripsi kini ikut mengenkripsi ulang rahasia 2FA staf.** Sebelumnya `scripts/reencrypt.ts` melewatkannya, sehingga setelah kunci lama dilepas staf ber-2FA tidak bisa masuk dengan kode authenticator.
- Batas salah tebak kode login pelanggan tidak bisa dilewati dengan mengirim banyak tebakan sekaligus, dan batas laju di database menghitung semua permintaan yang datang bersamaan.
- Mematikan 2FA atau membuat ulang kode cadangan dibatasi 5 kali salah per 15 menit.

### Agen AI dan lainnya
- **Agen AI dengan model Gemini 3 kini bisa memakai alatnya** (tagihan, modem, tiket): *thought signature* dikirim balik bersama hasil alat. Sebelumnya permintaan lanjutan ditolak dan percakapan jatuh ke bot menu.
- Konfirmasi penautan Telegram tetap terkirim bila nama mengandung karakter Markdown.
- Mengubah akun staf tanpa menyebut status tidak lagi mengaktifkan kembali akun nonaktif.

## [5.13.0] - 2026-12-28

Rilis perbaikan **router, penagihan, mitra/reseller, RADIUS, dan pemantauan**, serta persetujuan deposit reseller. **Memerlukan migrasi database `0014`** (menambah satu kolom). Upgrade: backup database, `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart. Sesudahnya pastikan cron `network-ping` aktif dan jalankan Sinkronisasi sekali di setiap router.

### Router dan penagihan
- **Perubahan akun yang gagal diterapkan ke router kini dicoba lagi otomatis.** Sebelumnya, pelanggan yang membayar saat router offline tetap terputus, dan pelanggan yang diisolir saat router offline tetap bisa internetan, sampai staf melakukan sinkronisasi manual. Percobaan ulang berjalan lewat cron `network-ping` begitu router kembali online.
- **Tagihan bulanan yang terlewat karena server mati pada tanggal tagih kini tetap dibuat** saat cron `invoices` berjalan lagi (paling jauh 31 hari). Kegagalan pada satu pelanggan tidak lagi menghentikan penagihan dan isolir pelanggan lain; namanya dicatat di log aktivitas.
- Gangguan saat memeriksa satu router tidak lagi menghentikan pemeriksaan router lain.

### Mitra dan reseller
- **Konfirmasi deposit** dari reseller kini tampil di halaman Hotspot dan bisa disetujui atau ditolak. Sebelumnya konfirmasi hanya dikirim lewat WhatsApp dan berstatus "Pending" selamanya.
- Jumlah dan daftar pelanggan referral reseller tidak lagi selalu kosong, dan riwayat komisi tampil lengkap. Mengganti slug referral tidak lagi menghilangkan komisi pelanggan yang sudah mendaftar lewat tautan lama.
- Voucher yang dibeli reseller kini membawa batas pemakaian sesuai masa aktif paket di router non-RADIUS. Sebelumnya tanpa batas.

### RADIUS
- Nomor sesi yang terpakai lagi setelah router restart, atau sama dengan sesi di router lain, dicatat sebagai sesi baru. Sebelumnya pemakaiannya ditolak atau menimpa catatan lama.
- Voucher dari batch tanpa paket bisa dipakai login kembali pada hari yang sama.

### Pemantauan
- Data trafik dan daftar koneksi pelanggan tidak lagi ditandai boleh disimpan oleh cache bersama (CDN atau proxy).
- Monitor PPPoE tidak lagi menampilkan koneksi router sebelumnya setelah router diganti; statistik NOC dan IP pool juga tidak menampilkan angka router lain saat gagal dimuat.
- Tombol ping manual di halaman Jaringan berfungsi (sebelumnya selalu ditolak).
- Filter log aktivitas memakai jenis aktivitas yang benar-benar ada; sebelumnya hampir semua pilihan tidak menghasilkan apa pun.
- Kegagalan menyimpan konfigurasi Anti-Ban kini ditampilkan.

## [5.12.3] - 2026-12-28

Rilis perbaikan **pembayaran, dashboard staf, dan portal pelanggan**. Tanpa migrasi database. Upgrade: `npm ci`, `npm run build`, lalu restart.

### Pembayaran
- **Duitku:** pilihan bank (BCA, Mandiri, BNI, BRI) kini benar-benar menghasilkan Virtual Account bank itu. Sebelumnya semua pilihan menjadi QRIS. Biaya QRIS Tripay dan Duitku tidak lagi dihitung sebagai biaya VA.
- **Bayar beberapa bulan sekaligus** lewat Tripay, Duitku, dan simulator (halaman bayar publik dan bayar di muka di portal) kini menagih semua bulan yang dipilih. Sebelumnya hanya satu bulan, dan di halaman bayar bulan berikutnya tidak bisa dipilih.
- Halaman invoice menampilkan nominal yang harus ditransfer, termasuk biaya gateway bila dibebankan ke pelanggan.
- Kode bayar yang kedaluwarsa tidak lagi membuat halaman invoice terus memuat ulang; pelanggan bisa memilih metode lain.
- "Kuitansi Lunas" hanya tampil bila tagihannya memang lunas. Pembayaran yang masih tertunda tampil sebagai "Menunggu Pembayaran".
- Tagihan batal dan draft tidak lagi tampil di halaman bayar, dan tagihan batal di portal ditandai "Dibatalkan".

### Dashboard staf
- Pemilik (owner) dan NOC mendapat menu yang memang menjadi haknya: penggajian, persetujuan registrasi, penugasan tiket, keringanan bayar, template, dan pengaturan analitik.
- Dashboard tidak lagi meminta data ke server tanpa henti; antrean diperiksa sesuai jedanya, dan notifikasi muncul juga untuk antrean yang tadinya kosong.
- "Ping ONT Pelanggan" yang hasilnya acak diganti **Cek Koneksi**, yang membaca sesi PPPoE dari router. Foto bukti pekerjaan palsu dihapus dari tugas lapangan.
- Filter tiket langsung berlaku, daftar teknisi di peminjaman inventaris terisi, dan draf balasan live chat tidak terbawa ke pelanggan lain.
- Ekspor CSV keuangan tidak lagi terpotong pada tanda `#`; tanggal bawaan dan tanggal aktivasi mengikuti tanggal setempat.
- Peringatan SLA tiket dikirim juga saat tidak ada yang membuka papan tiket (lewat cron `network-ping`) dan tidak terkirim ganda.
- Nominal gaji dan pengaturan penggajian yang tidak wajar ditolak; tugas yang dibuka kembali tidak lagi tercatat selesai.

### Portal pelanggan
- Grafik bandwidth langsung membaca antarmuka PPPoE yang benar di MikroTik. Sebelumnya selalu 0.
- Riwayat pemakaian menampilkan 12 bulan terbaru, bukan 12 bulan pertama.
- Tautan WhatsApp untuk nomor berawalan 08 kini bisa dibuka.

## [5.12.2] - 2026-12-28

Rilis perbaikan **pembayaran, voucher hotspot, pemulihan backup, OLT, tiket bot, dan login staf**. Satu migrasi database (`0013`). Upgrade: backup database, `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart.

### Changed
- Pembuatan voucher untuk mitra oleh staf ditolak bila saldo mitra kurang. Sebelumnya saldo bisa menjadi minus. Pemotongan saldo dan pembuatan voucher kini satu transaksi.
- Mode reset pada pemulihan backup berhenti dengan penjelasan bila data lama masih dirujuk tiket, tagihan, atau voucher. Tidak ada data yang diubah.
- Tarif PPN, biaya admin, dan bonus referral tidak bisa diisi negatif; stok dan pengeluaran menolak angka yang tidak wajar.

### Keamanan
- Pemulihan backup tidak bisa lagi mengambil alih atau menautkan data ISP lain di server yang sama.
- Password OLT, hash password portal, dan data ONT pelanggan tidak lagi dikirim ke peran yang tidak berhak (halaman OLT, ONT, dan topologi).
- Pelanggan tidak bisa mengirim "gambar" berupa alamat bebas ke live chat staf.

### Diperbaiki
- **Bukti transfer** tanpa tagihan yang dituju kini melunasi tagihan terbuka tertua. Persetujuan ditolak bila tidak ada yang dilunasi atau tagihannya sudah lunas (kemungkinan bayar ganda), dan bukti kembali ke antrean bila pelunasan gagal.
- **Voucher hotspot online:** voucher yang gagal terbit diterbitkan saat gateway mengirim ulang notifikasi, kegagalan di router dicatat di log aktivitas, dan pembeli tetap menemukan vouchernya. Bot WhatsApp menjual voucher lewat semua gateway.
- Kegagalan bonus referral tidak lagi menahan pengaktifan pelanggan yang sudah membayar.
- **Pemulihan backup** menyimpan semua kolom yang diekspor (RADIUS, siklus tagihan, email, NIK, referral, diskon) dan tidak menghapus password portal. Ekspor dengan rentang tanggal kini mencakup hari terakhir.
- **Tiket dari bot** WhatsApp dan live chat kini muncul di papan tiket. Migrasi `0013` memperbaiki tiket lama.
- **OLT:** satu pembacaan yang gagal tidak lagi dianggap ONT mati. ONT yang ditolak database tidak lagi tertinggal di OLT.
- Blast WhatsApp dijeda saat koneksi putus, bukan menandai semua sisa penerima gagal.
- Pesan Telegram berisi `_` atau `*` tidak lagi hilang.
- Staf di dua ISP dengan username yang sama bisa login; huruf besar atau kecil tidak berpengaruh.
- Persetujuan pendaftaran dan ZTP di router RADIUS tidak lagi mencoba membuat akun di router; tautan login memakai alamat ISP.
- Skrip isolir MikroTik mengizinkan domain ISP sendiri. ISP tanpa HTTPS perlu memasang ulang skrip nomor 2.
- Log ping, percobaan login, dan kode OTP lama dibersihkan otomatis.

## [5.12.1] - 2026-12-28

Rilis perbaikan **keamanan akun reseller, akun router, tagihan, voucher, dan RADIUS**. Tanpa migrasi database. Upgrade: `npm ci`, `npm run build`, lalu restart. Setelah itu ganti token sinkronisasi dan secret RADIUS bila ada akun reseller, dan jalankan Sinkronisasi di setiap router.

### Keamanan
- Reseller tidak lagi menerima data router lengkap (alamat, username, token sinkronisasi, secret RADIUS) dari halaman voucher. **Ganti token sinkronisasi dan secret RADIUS** bila ISP Anda punya akun reseller.
- Halaman deposit reseller menampilkan nomor rekening contoh seolah milik ISP. Kini reseller diarahkan menghubungi admin ISP.
- Router, paket, ODP, dan mitra milik ISP lain tidak bisa dipasang ke pelanggan atau batch voucher.
- Membuat tagihan langsung berstatus lunas memerlukan izin verifikasi pembayaran dan dicatat sebagai pembayaran.

### Diperbaiki
- Akun PPPoE di router kini mengikuti pelanggan saat ditambah, diubah (status, paket, username, password, router), atau dihapus. Bila router gagal dihubungi, form memberi tahu.
- Sinkronisasi router tidak lagi menonaktifkan akun pelanggan terisolir; akun tetap aktif di profil `isolir`.
- Pascabayar tidak lagi ditagih untuk bulan sebelum pemasangan.
- Tunggakan di dashboard memakai total tagihan termasuk pajak dan biaya admin; grafik keuangan berurutan menurut bulan; laporan bulanan, tahunan, dan insentif memakai zona waktu ISP.
- Kode voucher tidak pernah sama dengan voucher yang sudah ada; voucher yang gagal masuk ke router dilaporkan.
- RADIUS: pemakaian di atas 4 GB per sesi terhitung, FUP memakai total sebulan, dan kecepatan dikirim dalam format RouterOS. Kecepatan setelah FUP kini bisa diisi di halaman Paket.
- Pelanggan dengan username PPPoE yang sama di dua ISP pada satu server bisa login ke portal masing-masing.
- Menghapus pelanggan, paket, atau router yang masih dipakai menampilkan alasan yang jelas; aksi massal melaporkan pelanggan yang gagal.

## [5.12.0] - 2026-12-28

Rilis perbaikan alur **tagihan, pembayaran, isolir, dan WhatsApp**, serta aturan baru untuk pelanggan **berhenti sementara**. Ada migrasi database `0011` dan `0012`: hanya kolom baru, data lama tidak diubah. Upgrade: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart.

### Changed
- **Pelanggan "berhenti sementara" tidak lagi ditagih selama berhenti.** Sebelumnya tagihan bulanan tetap terbit. Tanggal berhenti dan aktif kembali kini dicatat (hari berhenti dan hari kembali dihitung aktif):
  - Bulan yang seluruhnya berhenti tidak ditagih; bulan yang sebagian berhenti ditagih sesuai jumlah hari aktif.
  - Pascabayar: pemakaian sebelum tanggal berhenti tetap ditagih pada siklus berikutnya. Prabayar: saat kembali, sisa bulan berjalan langsung ditagih bila tanggal tagihannya sudah lewat.
  - Saat pelanggan kembali, tagihan yang belum dibayar untuk bulan yang seluruhnya berhenti dilewati. Tagihan yang sudah dibayar tidak dikembalikan.
  - Pelanggan yang sudah berhenti sebelum upgrade memakai tanggal dari log aktivitas.

### Fixed
- **Bukti transfer satu bulan melunasi banyak bulan.** Bila pelanggan pernah membuka pembayaran online di muka tanpa membayarnya, persetujuan bukti transfer berikutnya ikut melunasi semua bulan itu. Setiap bukti kini mencatat tagihan mana yang dibayarnya.
- **Pembayaran lewat tautan lama tidak tercatat (Midtrans, Xendit).** Membuka checkout dua kali membuat pembayaran dari tautan pertama ditolak sebagai "tagihan tidak ditemukan". Setiap order kini disimpan beserta daftar tagihannya. Pembayaran ganda untuk tagihan yang sudah lunas dicatat di log aktivitas sebagai `payment_duplicate`.
- **Bayar di muka memakai harga yang salah.** Bulan tambahan menyalin nominal tagihan yang sedang dibayar, termasuk prorata dan diskonnya. Kini selalu harga penuh paket saat ini beserta pajak dan biaya admin, dan portal menampilkan nominal yang sama dengan yang ditagihkan. Jatuh tempo tanggal 29-31 tidak lagi meloncat ke bulan berikutnya, dan gambar yang ditolak tidak lagi meninggalkan tagihan bulan depan.
- **Pembeli voucher hotspot ikut ditagih bulanan** lalu diisolir, dan pesanan voucher yang tidak jadi dibayar ikut dalam blast "belum bayar".
- **Pelanggan tetap terisolir setelah melunasi tunggakan** bila tagihan bulan baru sudah terbit tetapi belum jatuh tempo. Kini hanya tagihan yang lewat jatuh tempo yang menahan layanan.
- **Tagihan Rp 0 mengisolir pelanggan.** Tagihan yang tertutup penuh oleh diskon referral kini langsung lunas.
- **Jatuh tempo dan janji bayar berakhir pukul 07.00 WIB** pada tanggal yang diisi staf. Kini berlaku sampai akhir hari itu.
- **Pesan WhatsApp dari alamat `@lid` diabaikan.** WhatsApp dapat menyembunyikan nomor pengirim; pelanggan seperti itu tidak pernah dijawab bot maupun masuk live chat.
- **Pelanggan WhatsApp dicocokkan dari 8 digit terakhir**, sehingga nomor lain dengan akhiran sama dapat melihat tagihan orang lain, sedangkan nomor yang disimpan dengan spasi atau tanda hubung tidak dikenali. Kini seluruh nomor harus cocok.
- Mengaktifkan pelanggan lewat form edit kini juga mengakhiri status berhenti sementara, dan mengaktifkan kembali memutus sesi terisolir agar kecepatan penuh langsung berlaku.
- Menu voucher di bot WhatsApp menampilkan paket milik ISP lain dalam satu server.

## [5.11.0] - 2026-12-28

Rilis fitur: **scan QR WhatsApp cukup sekali**, serta perbaikan **pemilihan tagihan** di semua pesan ke pelanggan. Tanpa migrasi database. Upgrade: `npm ci`, `npm run build`, lalu restart. Untuk memanfaatkannya penuh, atur `WHATSAPP_SESSION_DIR` (lihat di bawah).

### Added
- **Scan QR WhatsApp cukup sekali.** Login WhatsApp lokal sudah disimpan dan dipakai lagi otomatis saat aplikasi start; dua hal yang membuatnya hilang kini bisa dihindari:
  - **Putuskan Sementara** (tombol baru di halaman WhatsApp) menutup koneksi tanpa mengeluarkan perangkat dan tanpa menghapus sesi; **Sambungkan** memakai login yang sama tanpa QR. Tombol lama menjadi **Keluar & Hapus Login** dan kini meminta konfirmasi, karena itu satu-satunya tombol yang mengeluarkan perangkat dari WhatsApp dan menghapus sesi. Halaman menampilkan bila login tersimpan.
  - **`WHATSAPP_SESSION_DIR`** memindahkan folder sesi ke luar folder aplikasi (disarankan `/var/lib/lightbill/whatsapp_session`), sehingga memasang aplikasi ke folder baru atau menjalankannya dari direktori kerja lain tidak lagi menghilangkan login. Tanpa pengaturan ini, lokasi bawaan tidak berubah (`whatsapp_session/` di folder aplikasi).
- Log engine kini menjelaskan alasan scan ulang diperlukan: WhatsApp mengakhiri tautan perangkat (dikeluarkan dari ponsel atau dicabut WhatsApp), bukan sekadar "terputus".

### Changed
- **Satu aturan tagihan untuk semua pesan.** Blast, bot menu WhatsApp, bot live chat, dan simulator kini memakai modul yang sama (`src/lib/bot-billing.ts`): tagihan **belum lunas yang tertua**, dengan total termasuk pajak dan biaya admin. Bila tunggakan lebih dari satu bulan, bot juga menyebut jumlah seluruhnya.
- Periode di tanda terima, deskripsi pembayaran di gateway, dan pesan tautan bayar tampil sebagai "Desember 2026", bukan `2026-12`. Tanggal di pesan pelanggan dan jam di log WhatsApp memakai zona waktu ISP.

### Fixed
- **Variabel tagihan di blast** (`{tagihan}`, `{periode}`, `{jatuh_tempo}`, `{link_bayar}`) menampilkan tagihan yang sudah lunas, batal, atau draft. Sekarang hanya tagihan belum lunas; bila tidak ada, hasilnya `-`.
- **Filter jatuh tempo di blast "belum bayar"** melewatkan tagihan yang jatuh tempo pada tanggal akhir rentang.
- **Bot menu WhatsApp** memberi tahu pelanggan yang lewat jatuh tempo bahwa semua tagihannya lunas, menampilkan nominal sebelum pajak dan biaya admin, menyebut tagihan batal sebagai belum bayar, dan membuat tautan Xendit tebakan. Sekarang tautannya ke gateway atau halaman invoice.
- **Foto bukti transfer lewat WhatsApp** dari pelanggan yang lewat jatuh tempo tidak terhubung ke tagihan mana pun, sehingga persetujuannya tidak melunasi tagihan.
- **Persetujuan bukti transfer** yang nominalnya tidak terbaca mencatat pembayaran sebelum pajak dan biaya admin. Sekarang total tagihan.
- **Unggah bukti di portal** memakai nominal sebelum pajak dan menerima tagihan batal atau draft.
- **Halaman isolir** menampilkan nominal sebelum pajak dan ikut menghitung draft.
- **Ringkasan keuangan** mengelompokkan transaksi menurut jam server, sehingga transaksi tanggal 1 sebelum pukul 07.00 WIB masuk ke bulan sebelumnya.

### Security
- **Simulator bot** dapat menampilkan data pelanggan, membuat tiket, dan memakai paket voucher milik ISP lain. Sekarang terbatas pada ISP staf yang memakainya.

## [5.10.1] - 2026-12-27

Rilis perbaikan: **variabel pesan blast WhatsApp**. Tanpa migrasi database dan tanpa perubahan pengaturan. Upgrade: `npm ci`, `npm run build`, lalu restart.

### Fixed
- **Variabel pesan blast WhatsApp.** `{isp_name}` dan `{isp_phone}` tidak diisi dan terkirim apa adanya ke pelanggan; sekarang diisi dengan nama dan nomor kontak ISP (nomor kontak, atau nomor WhatsApp ISP bila nomor kontak kosong; "-" bila keduanya kosong). `{admin_phone}` dan `{link_bayar}`, yang sudah ditawarkan di halaman Template tetapi juga tidak diisi, sekarang diisi. Placeholder yang tidak dikenal dibiarkan seperti yang diketik.
- **Format `{periode}`.** Sebelumnya tampil sebagai `2026-12`; sekarang `Desember 2026`. Balasan bot WhatsApp dan live chat serta pesan bukti transfer di portal pelanggan ikut memakai format yang sama.
- Daftar variabel, tombol sisip, dan pratinjau di halaman WhatsApp dan Template kini berasal dari satu daftar, sehingga tidak bisa berbeda dari yang benar-benar diisi server.

## [5.10.0] - 2026-12-19

Rilis fitur: **pesan proaktif gangguan jaringan**. Berisi **satu migrasi database** (`0010_incident_notices`, empat kolom baru di tabel gangguan; tidak mengubah data yang ada). Upgrade: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart.

### Added
- **Pesan proaktif gangguan** (halaman Gangguan Jaringan): setelah mencatat gangguan, staf dapat mengabari pelanggan yang terdampak lewat WhatsApp tanpa menunggu mereka bertanya. Alurnya pratinjau lalu konfirmasi: sistem menampilkan jumlah penerima, berapa yang dilewati, dan contoh pesan sebelum apa pun dikirim.
  - **Siapa yang dikabari:** hanya pelanggan berstatus aktif di bawah router, ODC, atau ODP yang terdampak dan punya nomor yang bisa dipakai; satu nomor menerima satu pesan walau dipakai beberapa akun. Pelanggan ISP lain tidak pernah termasuk.
  - **Isi pesan:** templat tetap (judul gangguan, perkiraan selesai atau "belum dapat kami pastikan", dan nama ISP); staf tidak bisa menambah teks bebas, dan judul dibersihkan menjadi satu baris. Pesan menyebut bahwa ini pesan otomatis.
  - **Sekali per jenis:** pesan "ada gangguan" dan pesan "sudah pulih" masing-masing hanya bisa dikirim sekali per gangguan. Pesan pulih hanya bisa dikirim setelah gangguan ditandai selesai dan pesan awal pernah terkirim. Dua permintaan serentak hanya menghasilkan satu pengiriman (klaim atomik).
  - **Pengaman:** menolak bila WhatsApp belum terhubung, bila ada blast lain yang sedang berjalan (tidak ditandai terkirim, bisa dicoba lagi), atau bila penerima melebihi batas harian blast (tidak mengirim sebagian). Pengiriman memakai antrean blast yang sama dengan blast biasa, jadi jeda acak dan batas anti-banned tetap berlaku. Tercatat di log aktivitas (`incident_notice`).
  - **Izin:** memakai izin `MANAGE_NETWORK` yang sama dengan mencatat gangguan (owner, admin, NOC); teknisi hanya melihat dan kasir tidak punya akses.
- Migrasi `0010_incident_notices`: kolom `noticeAt`, `noticeCount`, `resolvedNoticeAt`, `resolvedNoticeCount` pada `NetworkIncident`.

### Tests
- Tes baru `incident-notices` (19), termasuk uji balapan dua permintaan serentak dan uji mutasi pada klaim atomik, penyaring pelanggan aktif, dan penghapusan duplikat nomor.

### Docs
- `README.md`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/DEPLOYMENT.md`, dan `docs/ROADMAP.md` kini menjelaskan agen AI WhatsApp, halaman Gangguan Jaringan, pesan proaktif, serta ancaman dan risiko yang menyertainya.

## [5.9.0] - 2026-12-19

Rilis fitur: **agen AI WhatsApp untuk pelanggan**. Berisi **dua migrasi database** (`0008_ai_agent_settings`, `0009_network_incidents`). Upgrade dari 5.8.x: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart. Agen **mati secara bawaan**: bot menu angka tetap menjawab sampai ISP mengaktifkannya sendiri.

### Added
- **Agen AI WhatsApp** (Pengaturan di halaman WhatsApp, kartu "Agen AI WhatsApp"): pelanggan bertanya dengan bahasa sehari-hari dan dijawab dari data miliknya sendiri. Penyedia OpenAI atau Google Gemini dengan API key milik ISP (disimpan terenkripsi, tidak pernah ditampilkan kembali). Agen mengaku sebagai asisten otomatis bila ditanya, dan menyerahkan percakapan ke live chat staf bila pelanggan memintanya, marah, atau agen tidak yakin.
  - **Tagihan dan bayar:** profil, tagihan belum lunas (total termasuk pajak dan biaya admin), dan tautan bayar ke halaman invoice. Nominal selalu dari kode yang sama dengan checkout, tidak dihitung model.
  - **Modem dan tiket:** `cek_modem` (kondisi ONT dengan klasifikasi yang sama seperti dasbor OLT, ditambah sesi PPPoE di router, dibatasi 3 kali per 10 menit per pelanggan), `buat_tiket` (tidak membuat tiket ganda selama tiket sejenis masih berjalan; hasil pemeriksaan ikut tercatat), dan `status_tiket`.
  - **Gangguan area:** `cek_gangguan_area` memberi tahu pelanggan di bawah router, ODC, atau ODP yang terdampak beserta perkiraan selesai. Bila tidak ada gangguan tercatat, agen tidak menyatakan jaringan normal.
  - **Batas dan keamanan:** identitas pelanggan ditentukan server dari nomor pengirim, tidak ada alat yang menerima ID dari model; password PPPoE dan rahasia tidak dikirim ke model. Batas bawaan 20 pesan AI per pelanggan per jam (lewat batas: diserahkan ke staf) dan 1.000 pesan per hari per ISP (lewat batas: bot menu menjawab). Bila layanan AI gagal, bot menu menjawab. Pemanggilan alat dicatat di log aktivitas.
- **Gangguan Jaringan** (menu Jaringan): staf mencatat gangguan pada router, ODC, atau ODP dengan perkiraan selesai, mengubah perkiraan, dan menandai selesai. Pemantauan hanya mengusulkan (router tidak merespons; minimal 3 ONT LOS yang merupakan setengah atau lebih dari ONT di satu ODP) dan tidak pernah mencatat sendiri. Melihat butuh `VIEW_NETWORK`, mencatat butuh `MANAGE_NETWORK`.

### Changed
- Klasifikasi kondisi ONT (online, sinyal lemah, kritis, mati) dipisah ke satu fungsi bersama yang dipakai dasbor OLT dan agen; perilaku dasbor tidak berubah.
- Router simulasi (mode demo) mengenali pelanggan yang ditambahkan setelah router dimuat.

### Tests
- Tes baru: `ai-agent` (24), `ai-agent-stage2` (19), dan `network-incidents` (18), termasuk uji isolasi antar-ISP dan uji mutasi pada perilaku kunci.

### Catatan
- Mutu jawaban dengan model AI sungguhan belum diuji; seluruh tes memakai model skrip. Disarankan uji coba terbatas di satu ISP sebelum dipakai luas.
- Isi percakapan pelanggan dikirim ke penyedia AI yang dipilih ISP; kebijakan privasi ISP perlu menyebutkannya.
- Pesan proaktif ke pelanggan terdampak gangguan belum tersedia.

## [5.8.0] - 2026-12-02

Berisi **migrasi database** (`0007_one_open_conversation`). Upgrade dari 5.7.x: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart.

### Changed
- **Satu percakapan live chat terbuka per pelanggan dijamin database** (migrasi `0007_one_open_conversation`): percakapan yang terbuka memegang penanda unik per pelanggan, dan penanda dilepas saat percakapan diselesaikan. Sebelumnya hanya kunci dalam satu proses server yang mencegah percakapan ganda, sehingga tidak berlaku bila aplikasi dijalankan di beberapa proses (PM2 cluster atau beberapa container). Berlaku untuk portal pelanggan, live chat staf, dan WhatsApp.
- Saat upgrade, percakapan terbuka terbaru tiap pelanggan yang diberi penanda; percakapan ganda yang lebih lama tetap terbuka dan bisa diselesaikan oleh staf.

### Tests
- Tes baru: `chat-open-conversation` (4), termasuk migrasi pada database lama yang berisi percakapan ganda.

## [5.7.5] - 2026-12-02

Perbaikan validasi input. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Fixed
- **Tiket pelanggan**: input divalidasi (subjek maksimal 200 karakter, pesan maksimal 5000 karakter); kategori yang tidak valid tidak lagi membuat server error. Pelanggan dibatasi 10 tiket baru dan 60 balasan per jam.
- **Tugas teknisi**: status dan tipe tugas hanya menerima nilai yang dikenal aplikasi.
- **Sesi RADIUS**: aksi putus sesi dan FUP ditolak bila pelanggan tidak punya username PPPoE, alih-alih memanggil router dengan nama kosong.
- **Inventaris perangkat**: Serial Number yang bukan teks tidak lagi membuat server error; tanggal tidak valid ditolak; satu kali input maksimal 500 perangkat; status saat edit hanya nilai yang dikenal aplikasi.

### Tests
- Tes baru: `client-tickets` (4), `inventory-devices` (2), dan satu kasus tugas.
- Pemindaian sisi baca seluruh route API: tidak ditemukan kebocoran data lintas ISP.

## [5.7.4] - 2026-12-02

Rilis keamanan. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Security
- **Data pengeluaran, ODC, dan ODP terisolasi per ISP**: staf sebuah ISP bisa mengubah atau menghapus data milik ISP lain lewat ID-nya. Kini ditolak.
- **Rujukan ke data ISP lain ditolak**: ODP ke ODC, pendaftaran lapangan ke ODP, tugas teknisi ke staf (yang juga membocorkan alamat pelanggan), dan ONT ke pelanggan kini harus milik ISP yang sama.
- **Impor akun dari router tidak lagi menyimpan password "12345"**: password diambil dari router, sehingga aksi "perbaiki" tidak lagi bisa mendorong password lemah ke router.

### Fixed
- **Akun PPPoE milik pelanggan yang ditagih tidak bisa dihapus langsung** dari halaman sinkronisasi router; penghapusan lewat halaman Pelanggan.
- **Impor dari router memakai paket ISP sendiri**, dan username ganda dijawab dengan pesan yang jelas.

### Tests
- Tes baru: `tenant-isolation-records` (7) dan `router-sync-actions` (5).

## [5.7.3] - 2026-12-02

Rilis keamanan. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Security
- **Password login reseller tidak lagi bisa ditebak**: mitra yang dibuat tanpa password sebelumnya mendapat password nomor HP-nya atau `reseller123`. Kini password acak 12 karakter yang ditampilkan sekali kepada admin; password yang diisi admin minimal 8 karakter. **Ganti password mitra yang dibuat sebelum versi ini.**

### Fixed
- **Komisi mitra divalidasi** (0–100%) saat dibuat maupun diedit; sebelumnya nilai negatif atau di atas 100% diterima.
- **Slug referral mitra dibersihkan** menjadi aman untuk URL.
- **Deposit saldo mitra dan catatan transaksinya ditulis bersamaan.**
- **Pendaftaran mandiri publik** hanya menawarkan dan menerima paket aktif non-hotspot.

### Tests
- Tes baru: `mitra-register` (7).

## [5.7.2] - 2026-12-02

Rilis keamanan. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Security
- **Profil ZTP hanya ke router dan paket ISP sendiri**: sebelumnya profil bisa diarahkan ke router ISP lain, sehingga pendaftaran ONT otomatis membuat akun PPPoE di router ISP lain. Kini ditolak.
- **Halaman referral pelanggan tidak lagi mengirim nomor HP pihak lawan.**

### Fixed
- **Pendaftaran ONT otomatis yang gagal di tengah jalan dibersihkan dari OLT**: sebelumnya ONU setengah terdaftar tertinggal di OLT dan tidak pernah dicoba lagi.
- **Port PON yang penuh (128 ONU) dilewati** alih-alih mencoba ONU ID 129.

### Tests
- Tes baru: `olt-ztp` (6, dengan OLT dan router tiruan) dan `client-referral` (1).

## [5.7.1] - 2026-12-02

Rilis keamanan dan perbaikan data. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Security
- **Template WhatsApp terisolasi per ISP**: staf sebuah ISP bisa menimpa template pesan milik ISP lain lewat ID template. Kini dijawab 404.
- **API key Gemini tidak lagi di URL**: analitik churn dan forecasting mengirimnya lewat header, sehingga tidak tercatat di log proxy.

### Fixed
- **Blast WhatsApp tanpa angka karangan**: pelanggan tanpa tagihan menerima nominal contoh "Rp 150.000" dan jatuh tempo "20 Juni 2026"; kini "-". Nominal memakai total tagihan (pajak dan biaya admin), jatuh tempo dalam WIB, dan tautan portal memakai URL ISP yang dikonfigurasi, bukan header Host permintaan.
- **Forecasting dari data nyata**: ISP tanpa riwayat tidak lagi melihat (dan menyimpan proyeksi serta narasi AI dari) angka contoh. Pendapatan memakai nominal yang dibayar, dan pelanggan baru dihitung per bulan WIB.
- **Analitik churn menghitung waktu offline**: sebelumnya selalu 0, sehingga faktor "waktu offline tinggi" tidak pernah muncul.
- **Waktu di alert OLT dalam WIB**, bukan waktu server.

### Tests
- Tes baru: `whatsapp-route` (5), `forecasting` (2), `churn` (3), `email-olt-alert` (6).

## [5.7.0] - 2026-12-02

Berisi **migrasi database** (`0006_gateway_production_mode`). Upgrade dari 5.6.x: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart.

### Added
- **Mode produksi untuk Tripay dan Duitku** (migrasi `0006_gateway_production_mode`): kotak "Aktifkan Mode Produksi (Live)" di Pengaturan. Sebelumnya keduanya selalu memakai sandbox, sehingga pembayaran sungguhan tidak bisa diterima. Bawaannya mati: ISP yang sudah ada tetap di sandbox sampai menyalakannya, dan saat menyalakan perlu memakai kunci produksi.

### Fixed
- **Payroll dihitung dalam zona waktu ISP** (`APP_TIMEZONE`, default WIB): absen masuk sebelum 07.00 WIB tidak lagi menghilangkan hari kerja pada mode masuk-dan-pulang, dan absen serta insentif tanggal 1 pagi tidak lagi masuk ke bulan sebelumnya.
- **Payroll yang sudah dibayar tidak lagi tertimpa** saat generate ulang; status hanya DRAFT/PAID, potongan antara 0 dan gaji kotor, dan nominal payroll PAID tidak bisa diubah.
- **Insentif SLA tiket dikreditkan sekali**, juga bila dua orang menyelesaikan tiket bersamaan; tiket yang sudah selesai atau ditutup tidak bisa diselesaikan ulang (dan tidak mengirim notifikasi lagi).
- **Pemasangan inventaris berlaku seluruhnya atau tidak sama sekali**: bila satu barang kurang, perangkat dan barang lain tidak ikut terpakai; stok tidak bisa minus; perangkat tidak bisa dipasang dua kali; barang yang tidak ada ditolak, bukan dilewati diam-diam.
- **Alarm "RECOVERY" router hanya setelah gangguan**: sebelumnya terkirim untuk router baru, setelah satu pemeriksaan gagal, atau setelah cron bandwidth menandai offline sekali.
- **Pemakaian bandwidth per bulan WIB**: pemakaian tanggal 1 sebelum 07.00 WIB tidak lagi masuk ke bulan sebelumnya; portal pelanggan dan daftar pemakai terbesar membaca bulan yang sama.

### Security
- Password PPPoE yang dibuat otomatis (ZTP, pembeli voucher hotspot) memakai generator acak kriptografis (10 karakter), bukan `Math.random` (6–8 karakter).

### Tests
- Tes baru: `gateway-mode` (7), `payroll` (7), `tickets-inventory` (8), `network-crons` (5).

## [5.6.2] - 2026-12-02

Perbaikan pembayaran online. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Fixed
- **Pembayaran online menagih total tagihan**: checkout portal pelanggan dan tautan bayar yang dibuat admin mengirim nominal sebelum pajak dan biaya admin ke gateway. Pada ISP yang memakai pajak atau biaya admin, pelanggan membayar kurang, lalu pelunasan ditolak karena nominal diterima kurang dari tagihan: uang masuk, tetapi tagihan tetap belum lunas dan layanan bisa tetap terisolir. Kini ditagihkan total tagihan, juga untuk pembayaran beberapa bulan sekaligus.
- **Tagihan batal atau draft tidak bisa dibayar online**: checkout portal pelanggan, tautan bayar admin, dan halaman invoice publik kini hanya menerima tagihan terbit atau jatuh tempo, dan bulan yang batal tidak ikut dalam pembayaran beberapa bulan sekaligus.

### Tests
- `test/checkout.test.ts`: 18 kasus untuk ketiga jalur checkout; 13 di antaranya gagal pada kode sebelumnya.
- Tes yang bergantung pada urutan tes lain diperbaiki (7 tes di 5 berkas), dan CI kini menjalankan seluruh tes sekali lagi dengan urutan acak (seed dicetak di log).

## [5.6.1] - 2026-12-02

Rilis keamanan dan perbaikan live chat. Tanpa migrasi database: `npm ci`, `npm run build`, lalu restart.

### Security
- **Live chat terisolasi per ISP**: staf sebuah ISP bisa mengirim pesan ke dan menutup percakapan pelanggan ISP lain bila mengetahui ID percakapannya (`POST`/`PUT /api/chat/[conversationId]`). Kini dijawab 404, sama seperti `GET`.

### Fixed
- **Balasan live chat ke pelanggan WhatsApp terkirim di mode cloud**: sebelumnya balasan staf hanya dikirim lewat Baileys, sehingga ISP yang memakai gateway cloud tidak pernah mengirim balasannya. Kini lewat gateway yang dipilih ISP.
- **Pesan bot ditandai terbaca** saat pelanggan membuka chat, sehingga penghitung belum dibaca di portal pelanggan kembali ke nol.
- **Satu percakapan terbuka per pelanggan**: dua pesan pertama yang masuk bersamaan tidak lagi membuka dua percakapan.
- **Bot chat portal pelanggan**:
  - nominal tagihan memakai total yang harus dibayar (termasuk pajak dan biaya admin), bukan nominal dasar;
  - tagihan yang sudah jatuh tempo tidak lagi dilaporkan "Lunas" pada menu pembayaran;
  - tanpa tautan dari gateway, tautan bayar mengarah ke halaman invoice Light.Bill, bukan URL Xendit tebakan yang salah untuk gateway lain;
  - info voucher hotspot hanya melihat paket milik ISP pelanggan.

### Tests
- `test/chat-service.test.ts`: 13 kasus untuk live chat dan bot web; 8 di antaranya gagal pada kode sebelumnya.

## [5.6.0] - 2026-12-02

Berisi **migrasi database** (`0005_whatsapp_settings`). Upgrade dari 5.5.x: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart; setelah itu isi sekali lagi pengaturan di halaman WhatsApp.

### Changed
- **Pengaturan gateway WhatsApp tersimpan di database** (migrasi `0005_whatsapp_settings`, cukup `npx prisma migrate deploy`): mode lokal/cloud, URL dan API key cloud (terenkripsi seperti kredensial lain), nomor, status bot, dan pengaturan anti-ban. Sebelumnya hanya di memori dan hilang setiap restart, sehingga mode cloud berhenti mengirim sampai admin mengisi ulang. Saat start, pengaturan dimuat lebih dulu; sesi Baileys hanya disambung ulang bila mode tersimpan adalah lokal. Pengaturan perlu diisi sekali lagi setelah upgrade ke versi ini.

### Fixed
- **Gateway WhatsApp mode cloud tidak pernah mengirim pesan**: blast, pesan langsung, serta peringatan jaringan dan OLT dilaporkan "terkirim" tanpa pernah dikirim. Kini benar-benar dikirim lewat API Fonnte (`POST {apiUrl}/send`, API key di header `Authorization`) dan hanya dianggap terkirim bila penyedia menjawab `status: true`. Tanpa API key, pesan tidak dikirim dan dilaporkan gagal.
- **Notifikasi pelanggan memakai WhatsApp cloud**: sebelumnya WhatsApp hanya dianggap tersedia bila mesin lokal terhubung, sehingga ISP yang memakai mode cloud tidak pernah mengirim tagihan/kuitansi lewat WhatsApp.
- **Blast tidak lagi berjalan ganda**: menjeda lalu melanjutkan blast saat jeda antarpesan menjalankan dua proses pengiriman sekaligus (melanggar jeda dan batas anti-ban). Menghapus blast kini benar-benar menghentikan pengiriman, dan blast baru ditolak (HTTP 409) selama blast lain masih berjalan atau dijeda.
- **Batas harian blast direset pada tengah malam waktu ISP** (`APP_TIMEZONE`, default WIB), bukan pukul 07.00 WIB.
- **WhatsApp lokal (Baileys) tersambung ulang otomatis saat aplikasi start** bila sesi login tersimpan (`whatsapp_session/creds.json`). Sebelumnya mesin baru berjalan setelah admin menekan Start, sehingga notifikasi WhatsApp berhenti diam-diam setiap kali server di-restart. Matikan dengan `WHATSAPP_AUTOSTART=false`.
- **Pengaturan anti-ban divalidasi**: jeda minimum 3 detik, maksimum ≥ minimum, batch 1–50, cooldown 30 detik–60 menit, batas harian 1–1000. Sebelumnya nilai apa pun diterima, termasuk tanpa jeda.

### Added
- Tes mesin WhatsApp: pengiriman lokal lewat socket Baileys (simulasi mengetik, socket terputus, blast) dan sambung ulang otomatis, pengiriman cloud, notifikasi, blast sekali per target, batas harian, jeda/lanjut tanpa pengiriman ganda, hapus blast, reset harian WIB, dan validasi pengaturan anti-ban.

## [5.5.0] - 2026-12-02

Berisi **migrasi database**. Sebelum upgrade jalankan `npx tsx --env-file=.env scripts/check-duplicates.ts`, lalu `npm ci`, `npx prisma migrate deploy`, `npm run build`, dan restart.

### Breaking Changes
- **Migrasi database `0004_unique_pppoe_and_commission`**: username PPPoE kini unik per ISP. Sebelum `npx prisma migrate deploy`, jalankan `npx tsx --env-file=.env scripts/check-duplicates.ts`; migrasi ditolak selama masih ada pelanggan dengan username PPPoE yang sama (langkah di `docs/DEPLOYMENT.md` 8.2).

### Fixed
- **Username PPPoE ganda** tidak lagi bisa lolos, termasuk saat dua registrasi dengan username sama disetujui bersamaan; API pelanggan menjawab HTTP 409.
- **Komisi mitra ganda**: dua tagihan pertama pelanggan yang dibayar bersamaan dapat mencatat komisi dua kali. Kini satu komisi per pelanggan dijamin oleh index unik (`MitraTransaction.refKey`); saldo dan transaksi dicatat dalam satu transaksi.
- **Persetujuan registrasi lapangan ganda**: dua persetujuan yang berjalan bersamaan (dua admin, atau klik ganda) membuat dua pelanggan dan dua tagihan dari satu registrasi. Registrasi kini diklaim di awal transaksi; persetujuan kedua ditolak dengan HTTP 409.
- **Periode tagihan pertama memakai zona waktu ISP** (`APP_TIMEZONE`, default WIB). Sebelumnya memakai UTC, sehingga pelanggan yang diaktifkan pada 1 Januari pukul 00.00–06.59 WIB ditagih untuk Desember lalu ditagih lagi untuk Januari oleh cron bulanan.
- **Akun PPPoE yang gagal dibuat di router kini dilaporkan** ke admin (respons dan peringatan di halaman Registrasi) dan pelanggan tidak lagi menerima WhatsApp "akun aktif" berisi kredensial yang belum berfungsi. Sebelumnya kegagalan hanya dicatat di log server.
- **Tautan portal pelanggan** di WhatsApp akun baru (dari server maupun halaman Registrasi) mengarah ke `/client/login`; sebelumnya ke `/login/pelanggan` yang tidak ada (404).
- Registrasi yang sudah diproses atau username PPPoE yang sudah dipakai kini dijawab HTTP 409 dengan pesannya, bukan 500.

### Added
- `scripts/check-duplicates.ts` untuk menemukan username PPPoE ganda sebelum migrasi.
- Tes persetujuan registrasi lapangan: pembuatan pelanggan, invoice, dan akun PPPoE; persetujuan bersamaan; username ganda; router gagal; periode WIB; insentif pemasangan.

## [5.4.1] - 2026-12-01

Rilis perbaikan. Tanpa migrasi database. Upgrade dari 5.4.0: `npm ci`, `npm run build`, lalu restart.

### Fixed
- **Sisa diskon referral hangus**: bila kredit referral lebih besar dari tagihan, seluruh hadiah ditandai terpakai sehingga sisanya hilang (mis. kredit Rp130.000 pada tagihan Rp100.000 kehilangan Rp30.000). Kini hadiah yang terpakai sebagian dipecah dan sisanya tersimpan untuk tagihan berikutnya. Hal yang sama berlaku untuk invoice pertama pendaftaran lapangan yang lebih kecil dari diskon pelanggan baru (prorata).
- **Hadiah referral ganda**: memproses kode referral dua kali untuk pelanggan yang sama (mis. persetujuan diulang) membuat hadiah kedua; kini diabaikan.
- **Menghapus tagihan belum lunas** mengembalikan kredit referral yang terpakai di tagihan itu; sebelumnya kredit hilang.

### Added
- Tes layanan referral: pembuatan hadiah, kode tidak valid/milik ISP lain/diri sendiri, pembukaan hadiah setelah lunas, komisi mitra sekali per pelanggan, pemakaian kredit tanpa ganda dan tanpa hilang, serta penghapusan tagihan.

## [5.4.0] - 2026-12-01

Tanpa migrasi database. Upgrade dari 5.3.x: `npm ci`, `npm run build`, lalu restart. **Pengguna bridge PHP RouterOS v6 wajib memasang token** (lihat Breaking Changes).

### Breaking Changes
- **Bridge PHP RouterOS v6 (`public/bridge.php`) kini wajib token.** Isi `BRIDGE_TOKEN` (≥ 32 karakter) di file atau env `LIGHTBILL_BRIDGE_TOKEN`, lalu tambahkan `?token=...` pada Bridge URL router. Tanpa token, bridge menolak semua permintaan. Sebelumnya bridge terbuka untuk siapa pun dan mengizinkan CORS dari mana saja. Langkah di `docs/DEPLOYMENT.md` 5.3.
- **Router yang tidak terjangkau tidak lagi dijawab oleh simulasi.** Bila semua jalur ke router gagal (atau mode public/vpn/tunnel dipilih tanpa alamatnya), operasi kini gagal dengan pesan jelas dan status router *offline*. Sebelumnya isolir, buka isolir, dan akun PPPoE baru dilaporkan berhasil padahal router tidak tersentuh, dan `ping` selalu *online*. Simulasi hanya aktif bila mode router `simulation` atau `MIKROTIK_SIMULATION=true`.

### Fixed
- **RouterOS v7 (REST)**: akun PPPoE dan voucher hotspot dibuat dengan `PUT` sesuai REST API RouterOS (sebelumnya `POST`, yang ditolak sebagai perintah tak dikenal); nilai boolean dikirim sebagai string; `monitor-traffic` memakai flag `once` yang benar. Fallback lalu lintas tidak lagi menampilkan total byte sebagai kecepatan.
- **Ubah kecepatan queue** (REST, API native, bridge) hanya mengenai queue pelanggan itu (`nama` atau `<pppoe-nama>`). Sebelumnya pencocokan "mengandung" bisa mengubah kecepatan pelanggan lain (mis. `budi` mengenai `budiman`).
- **Bridge PHP v6** praktis tidak berfungsi: kata atribut dikirim tanpa awalan `=` sehingga tambah/ubah/hapus akun ditolak router; setiap balasan menunggu timeout soket 5 detik; balasan tidak pernah terurai (daftar selalu kosong, error router tidak terdeteksi); lima aksi yang dipakai aplikasi (lalu lintas, log, kick hotspot, queue, IP pool) belum ada. Semua diperbaiki; port API kini mengikuti port router (sebelumnya selalu 8728).
- **API native**: perubahan `service` PPPoE kini ikut dikirim; log dibaca tanpa query yang salah.

### Added
- Tes klien MikroTik: REST v7 terhadap API REST tiruan, API native dan `bridge.php` (dijalankan dengan `php -S`) terhadap server protokol API RouterOS tiruan, perilaku multi-jalur, dan pemeriksaan bahwa setiap aksi bridge yang dipakai klien tersedia.

## [5.3.2] - 2026-12-01

Rilis perbaikan. Tanpa migrasi database. Upgrade dari 5.3.1: `npm ci`, `npm run build`, lalu restart.

### Security
- **`ws` 8.21 → 8.23.1** (dibawa gateway WhatsApp lokal): menutup celah DoS kehabisan memori lewat balasan pong yang tidak dibatasi (`npm audit`, tingkat *high*).

### Changed
- **OCR lokal tanpa internet**: data bahasa Indonesia Tesseract kini disertakan (`@tesseract.js-data/ind`) dan dibaca langsung dari `node_modules`; sebelumnya diunduh dari cdn.jsdelivr.net saat pertama dipakai. Bila CDN tidak terjangkau, error unduhan itu dapat lolos dari penanganan error dan menghentikan proses. Tidak ada lagi file `ind.traineddata` yang ditulis ke folder aplikasi.

## [5.3.1] - 2026-12-01

Rilis perbaikan OLT. Tanpa migrasi database. Upgrade dari 5.3.0: `npm ci`, `npm run build`, lalu restart.

### Fixed
- **OLT Huawei dan VSOL tidak bisa terhubung sama sekali sejak 5.0**: driver mengirim baris kosong sebagai `"\n"`, yang ditolak pemeriksaan karakter kontrol sesi. Kini dikirim sebagai perintah kosong.
- **OLT ZTE yang hostname-nya bukan "ZXAN"** (mis. sudah diganti ISP) membuat setiap perintah tertahan sampai timeout; prompt kini dikenali untuk hostname apa pun. Reboot ONU kini masuk mode konfigurasi lebih dulu.
- **Perintah yang ditolak OLT kini menjadi error** (Huawei `Failure:`, ZTE `%Error`, `% Unknown command`, dll.). Sebelumnya registrasi, hapus, atau reboot ONU yang ditolak dilaporkan berhasil. Driver VSOL tidak lagi diam-diam melewati langkah profil/VLAN yang gagal, dan driver Huawei/VSOL selalu keluar dari mode interface setelah perintah gagal.
- **ONU OLT VSOL** (alamat port `0/N`) kini lolos validasi sehingga dapat didaftarkan, dicek, dihapus, dan di-reboot.
- **Profil ZTP dengan port `ALL`** (nilai bawaan formulir) kini dapat disimpan.
- Parser keluaran OLT menerima format umum vendor: blok autofind Huawei, daya optik Huawei `Rx optical power(dBm)`, daftar `gpon-onu_` ZTE, dan redaman ZTE baris `up`/`down` (format lama tetap terbaca). Nomor seri 16 digit tidak lagi terpotong.

### Added
- Tes driver OLT ZTE, Huawei, dan VSOL terhadap CLI simulasi (mode, prompt, hostname yang diganti, error vendor).

## [5.3.0] - 2026-12-01

Tanpa migrasi database. Upgrade dari 5.2.x: `npm ci`, `npm run build`, lalu restart.

### Added
- **Pindah dari SQLite ke PostgreSQL beserta seluruh data**: `scripts/migrate-sqlite-to-postgres.ts --from file:... --to postgresql://... [--apply]`. Menyalin semua tabel dalam satu transaksi (kolom terenkripsi apa adanya), menolak bila versi migrasi berbeda atau database tujuan tidak kosong, dan memverifikasi jumlah baris sebelum menyimpan; tanpa `--apply` hanya uji coba. Diuji di CI pada PostgreSQL 16 dengan setiap tabel terisi. Langkah lengkap di `docs/DEPLOYMENT.md` 8.5.

### Fixed
- `prisma.config.ts` hanya memakai `SHADOW_DATABASE_URL` bila jenis databasenya sama dengan `DATABASE_URL`; sebelumnya shadow PostgreSQL membuat perintah Prisma pada SQLite gagal (P1013).

## [5.2.2] - 2026-12-01

Rilis perbaikan. Tanpa migrasi database. Upgrade dari 5.2.1: `npm ci`, `npm run build`, lalu restart.

### Changed
- **Seluruh proyek bebas temuan lint dan diwajibkan di CI** (`npx eslint . --max-warnings 0`): 436 temuan di halaman UI dibereskan. State hasil API kini bertipe (bukan `any`); effect tidak lagi memanggil `setState` secara sinkron: loader data berjalan sesaat setelah effect (`afterEffect`) lewat `useEffectEvent`, yang sekaligus membatalkan request ganda dari React Strict Mode; profil staf dibaca dengan `useSyncExternalStore` (`useStoredUser`); logo statis memakai `next/image`.

### Fixed
- **Hapus pengeluaran di halaman Keuangan** tidak pernah berhasil: API tidak mengirim `id` sehingga tombol ✕ selalu ditolak.
- **Halaman WhatsApp**: polling 2,5 detik menimpa isian form pengaturan gateway dan teks blast yang sedang diketik.
- **Halaman beli voucher hotspot**: tombol "Mulai internet" kini hanya mengarah ke URL `link-login` http/https; sebelumnya nilai dari query string dipakai apa adanya, sehingga `javascript:` dapat menjalankan skrip di origin aplikasi.
- **Port Manager ODP** yang dibuka dari pohon topologi kini menampilkan pelanggan per port (sebelumnya menerima node pohon, bukan data ODP).
- Banner pengumuman platform yang tidak pernah terisi dihapus dari layout dashboard.

## [5.2.1] - 2026-12-01

Rilis perbaikan. Tanpa migrasi database. Upgrade dari 5.2.0: `npm ci`, `npm run build`, lalu restart.

### Added
- **Lint wajib untuk kode server**: `src/lib`, `src/app/api`, test, dan E2E kini bebas temuan ESLint dan diperiksa wajib di CI (temuan di seluruh `src`: 935 → 436, sisanya di halaman UI).
- **Uji end-to-end di CI** (`lightbill-app/e2e`, Playwright, build produksi): semua halaman untuk setiap peran (admin, kasir, teknisi, reseller, pelanggan, publik) di lebar desktop dan HP diperiksa terhadap error JavaScript, request yang gagal, pelanggaran CSP, halaman bergeser ke samping, dan teks rusak; ditambah alur sesi cookie/CSRF, header CSP, pembelian voucher hotspot sampai voucher terbit, dan 2FA staf. Jalankan lokal dengan `npm run build && npm run test:e2e`.

### Fixed
- **Kuota data voucher hotspot** dari dashboard kini benar-benar diterapkan di MikroTik (`limit-bytes-total`); sebelumnya diabaikan sehingga voucher "2GB" tanpa batas. Nilai yang tidak valid ditolak.
- **Rollback ZTP OLT**: bila langkah setelah registrasi ONT gagal, ONT kini juga dihapus dari OLT (sebelumnya tertinggal terdaftar).
- Penanganan error di server tidak lagi bisa gagal ketika yang dilempar bukan objek `Error`.

## [5.2.0] - 2026-12-01

Verifikasi dua langkah (2FA/TOTP) untuk staf. Langkah upgrade dari 5.1.0: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart. Pastikan jam server tersinkron (NTP).

### Added
- **Verifikasi dua langkah (2FA/TOTP) untuk staf**: halaman *Keamanan Akun* (QR untuk Google/Microsoft Authenticator, Authy, dsb.), login dua langkah, 10 kode cadangan sekali pakai, buat ulang kode cadangan, dan mematikan 2FA (dengan password + kode).
- Pengaturan ISP: **wajibkan 2FA untuk owner & admin** (hanya owner yang dapat mengubah). Akun yang belum menyiapkan 2FA hanya dapat membuka halaman Keamanan Akun; berlaku juga untuk sesi yang sudah ada.
- Owner/atasan dapat **mereset 2FA** staf yang kehilangan ponsel (menu Karyawan); sesi akun tersebut diakhiri.
- Audit `security.totp.*` dan `security.settings.require_totp`.

### Security
- Rahasia TOTP disimpan terenkripsi; kode cadangan disimpan sebagai hash HMAC. Kode TOTP tidak dapat dipakai ulang (langkah waktu terakhir dicatat) dan kode salah ikut menghitung penguncian akun login.
- Respons perubahan status tugas teknisi (`/api/jobs`) tidak lagi menyertakan data staf lengkap (termasuk hash password).
- Ekspor backup staf tidak pernah menyertakan rahasia 2FA.

### Breaking Changes
- Migrasi `0003_staff_totp` harus diterapkan (`npx prisma migrate deploy`).

## [5.1.0] - 2026-12-01

Rilis fitur dan pengerasan lanjutan. Langkah upgrade dari 5.0.0: `npm ci`, `npx prisma migrate deploy`, `npm run build`, lalu restart (lihat *Breaking Changes*).

### Added
- **OTP login portal pelanggan** (opsional, Pengaturan ISP): setelah ID dan nomor HP cocok, pelanggan memasukkan kode 6 digit yang dikirim lewat WhatsApp (cadangan Telegram/email). Kode disimpan sebagai hash, berlaku 5 menit, 5 percobaan, sekali pakai; kirim ulang tiap 60 detik, maks. 5 per jam.
- **Migrasi PostgreSQL**: `prisma/postgresql/` (skema yang dibangkitkan + migrasi). Prisma memilih SQLite atau PostgreSQL otomatis dari `DATABASE_URL`; CI menguji migrasi pada PostgreSQL 16.
- `scripts/sync-postgres-schema.mjs` untuk menjaga skema PostgreSQL sinkron.

### Security
- **CSP ber-nonce ditegakkan** untuk semua halaman: `script-src 'self' 'nonce-…' 'strict-dynamic'` tanpa `'unsafe-inline'` dan tanpa host skrip pihak ketiga. Respons API memakai `default-src 'none'`.
- Leaflet dibundel bersama aplikasi; tidak ada lagi skrip dari unpkg.com.

### Changed
- `CSP_ENFORCE` dihapus (kebijakan penuh kini selalu ditegakkan); gunakan `CSP_REPORT_ONLY=true` sementara untuk diagnosis.
- Semua halaman dirender per request (dibutuhkan nonce CSP).
- `npm install` / `npm ci` kini menjalankan `prisma generate` (`postinstall`); sebelumnya instalasi bersih gagal saat skrip pertama dijalankan.

### Breaking Changes
- Instalasi PostgreSQL yang dibuat dengan `prisma db push`: jalankan sekali `npx prisma migrate resolve --applied 0001_init`, lalu `npx prisma migrate deploy`.
- Skrip pihak ketiga yang ditambahkan sendiri ke halaman akan diblokir CSP; tambahkan domainnya di `src/lib/security-headers.ts`.

## [5.0.0] - 2026-12-01

Rilis keamanan dan stabilitas. Panduan instalasi dan upgrade langkah demi langkah ada di `docs/DEPLOYMENT.md`; baca bagian **Breaking Changes** sebelum upgrade.

### Added
- `docs/DEPLOYMENT.md`: panduan deploy VPS, upgrade dari 4.x, Vercel, backup, rotasi kunci, dan pemecahan masalah.
- `docs/THREAT_MODEL.md` (model ancaman) dan `docs/ARCHITECTURE.md` yang ditulis ulang sesuai kode (autentikasi, matriks hak akses, pembayaran).
- `.env.example` berisi semua variabel yang dibaca aplikasi.
- `scripts/create-tenant.ts`: membuat ISP dan akun owner di produksi tanpa data demo.
- `scripts/reencrypt.ts`: mengenkripsi kredensial lama dan rotasi kunci (`ENCRYPTION_KEY_PREVIOUS`).
- `scripts/backfill-invoice-period-key.ts` dan `scripts/migrate-receipts.ts` untuk upgrade data lama.
- Audit trail peristiwa keamanan (`security.*`) di Log Aktivitas.
- Endpoint publik `/api/payment/hotspot/packages` untuk halaman beli voucher.
- Test otomatis (`npm test`, 1.200+ test) dan workflow CI.

### Security
- Otorisasi berbasis izin (permission) untuk seluruh route API (125), terdokumentasi di `src/lib/route-policy.ts` dan diverifikasi test otomatis.
- Data rahasia pelanggan (password PPPoE, nomor identitas), kredensial perangkat, dan data pairing WhatsApp hanya untuk role yang berwenang.
- Sesi dapat dicabut: logout dari semua perangkat, serta otomatis saat password/role/status staf atau nomor HP pelanggan berubah. Logout kini menghapus cookie sesi.
- Pembatasan percobaan login berdasarkan IP tepercaya dan per akun; konfigurasi `TRUSTED_PROXY_HOPS` / `TRUSTED_IP_HEADER`.
- Aturan pengelolaan staf: role hanya dapat diberikan di bawah peringkat pemberi, owner aktif terakhir dilindungi, panjang password minimum.
- Restore backup memvalidasi data staf dan membatasi ukuran/isi arsip.
- Pencarian tagihan publik (`/bayar`) memerlukan 4 digit terakhir nomor HP terdaftar.
- Pelunasan tagihan melalui satu layanan yang atomik dan idempoten (manual, verifikasi bukti transfer, dan semua webhook gateway); callback ganda tidak lagi melunasi atau menerbitkan voucher dua kali.
- Webhook pembayaran diverifikasi penuh: signature Midtrans, callback token Xendit (pengaturan baru), signature Tripay/Duitku secara constant-time, dan nominal yang dibayar wajib mencukupi tagihan.
- Simulator pembayaran memakai signature HMAC (`SIMULATOR_SECRET`).
- Pengaturan payment gateway hanya dapat diubah owner.
- Saldo reseller tidak bisa minus akibat pembelian bersamaan; opsi batch voucher divalidasi.
- Bukti transfer disimpan di luar `public/`, divalidasi sebagai gambar, dan hanya dapat dilihat staf berwenang.
- ID pesanan voucher hotspot tidak lagi dapat ditebak.
- Script RouterOS `sync-isolir` tidak lagi dapat disusupi perintah lewat nama pelanggan; token router dibandingkan secara constant-time.
- Endpoint RADIUS (`/api/radius/auth`, `/acct`) memerlukan HTTP Basic auth (`RADIUS_API_SECRET`) dan opsional allowlist IP; jawaban penolakan seragam; voucher diaktifkan atomik; sesi accounting tidak bisa dipalsukan untuk pelanggan lain.
- Password PPPoE pelanggan baru dibuat acak (sebelumnya sama dengan username yang berasal dari nama + NIK).
- Webhook sesi PPPoE router memerlukan token router.
- Input ke CLI OLT (SN, port, VLAN, profil, SSID, kredensial PPPoE) divalidasi; agen bridge OLT wajib token kuat dan allowlist host.
- Webhook Telegram diverifikasi dengan `secret_token`; token pairing lebih kuat.
- Pencarian manual halaman isolir memerlukan 4 digit terakhir nomor HP.
- Validasi data pelanggan (nama, alamat, HP, NIK, IP, MAC, kredensial PPPoE) di form staf, pendaftaran publik, dan registrasi lapangan.
- Secret cron dibandingkan constant-time; `?secret=` di URL hanya diterima dengan `ALLOW_CRON_QUERY_SECRET=true`.
- Ekspor backup tidak lagi menyertakan hash password karyawan (kecuali diminta owner) dan password portal pelanggan; backup memuat manifest integritas.
- Respons error API tidak lagi menyertakan pesan error internal; diganti pesan umum dengan kode referensi log.
- Server menolak start (exit 1) di produksi bila secret wajib kosong, terlalu pendek, atau masih placeholder.
- Dekripsi gagal tidak lagi diam-diam mengembalikan ciphertext; mendukung rotasi kunci (`ENCRYPTION_KEY_PREVIOUS`).
- Kredensial gateway, bot, SMTP, API pihak ketiga, dan password PPPoE kini dienkripsi di database.
- Sesi staf hanya disimpan di cookie HttpOnly (tidak lagi di localStorage) dengan perlindungan CSRF (Fetch Metadata/Origin).
- Header keamanan (CSP, X-Frame-Options, HSTS, dll.); instruksi pembayaran tidak lagi dirender sebagai HTML; QR QRIS dibuat lokal.
- Dependensi rentan diperbarui (Next.js 16.4.6, Prisma 7.10, nodemailer 10, sharp 0.35, csv-parse 7); `next-auth` dan `jimp` dihapus.
- Bukti transfer hanya dikirim ke OCR.space bila ISP mengisi API key sendiri; tanpa key OCR berjalan lokal (Tesseract.js). Kunci demo publik `helloworld` tidak lagi dipakai.
- Audit trail peristiwa keamanan (`security.*` di log aktivitas). Model ancaman: `docs/THREAT_MODEL.md`.

### Breaking Changes
- **AI Agent API key kini read-only secara default.** Atur `AI_API_PERMISSIONS` (mis. `*`) agar integrasi MCP/n8n dapat mengubah data.
- Beberapa role kehilangan akses yang sebelumnya terbuka (mis. reseller/teknisi ke modul admin). Tinjau role staf setelah upgrade.
- Halaman `/bayar` meminta 4 digit terakhir nomor HP pelanggan.
- Skema database menambah kolom `Staff.tokenVersion`, `Customer.clientTokenVersion`, `Tenant.xenditCallbackToken`, `Tenant.telegramWebhookSecret`, `Invoice.periodKey` (unik per pelanggan), serta tabel `RateLimitBucket` dan `CronLock` — lihat butir "Migrasi database" di bawah dan `docs/DEPLOYMENT.md` bagian 6.
- **Xendit:** isi *Callback Verification Token* di Pengaturan ISP; tanpa itu webhook Xendit ditolak.
- **Bukti transfer lama** di `public/uploads/receipts` perlu dipindahkan: `npx tsx --env-file=.env scripts/migrate-receipts.ts --apply`, lalu hapus folder tersebut. Folder penyimpanan baru (`RECEIPT_STORAGE_DIR`, default `storage/receipts`) harus persisten dan ikut di-backup.
- Simulator pembayaran di produksi memerlukan `SIMULATOR_SECRET`.
- **RADIUS:** set `RADIUS_API_SECRET` (dan disarankan `RADIUS_ALLOWED_IPS`) sebelum upgrade, lalu jalankan ulang `scripts/radius-setup.sh` atau tambahkan Basic auth di konfigurasi `rlm_rest`. Tanpa secret, endpoint RADIUS menolak permintaan di produksi; untuk transisi singkat dapat diset `RADIUS_AUTH_ENFORCE=false`. Script setup kini membuat secret RADIUS acak (bukan `testing123`), jadi perbarui secret di semua router.
- **Webhook sesi PPPoE:** salin ulang script "PPPoE Session History" dari Setup Guide ke setiap router (kini menyertakan token).
- **Telegram:** simpan Pengaturan ISP sekali agar webhook didaftarkan ulang dengan secret; sebelum itu pesan bot ditolak.
- **Agen bridge OLT:** wajib `AGENT_TOKEN` (≥ 32 karakter) dan `OLT_ALLOWED_HOSTS`; agen kini default mendengarkan di `127.0.0.1` (atur `HOST`).
- Halaman isolir meminta 4 digit terakhir nomor HP untuk pencarian manual.
- **Migrasi database:** repo kini memiliki migrasi Prisma. Instalasi baru: `npx prisma migrate deploy`. Instalasi lama: `npx prisma db push`, lalu `npx prisma migrate resolve --applied 0001_init`, lalu `npx tsx --env-file=.env scripts/backfill-invoice-period-key.ts` (laporan, `--apply` untuk menulis).
- **Cron:** crontab sebaiknya mengirim header `Authorization: Bearer <CRON_SECRET>`; parameter `?secret=` ditolak kecuali `ALLOW_CRON_QUERY_SECRET=true`.
- `prisma db seed` di `NODE_ENV=production` membuat password akun demo acak (set `SEED_DEMO_PASSWORDS=true` untuk demo publik).
- **Node.js 20.19+** (disarankan 22 LTS).
- **Env produksi wajib:** `NEXTAUTH_SECRET` (≥ 32), `ENCRYPTION_KEY` (≥ 32), `CRON_SECRET` (≥ 24), `DATABASE_URL`. Tanpa itu server berhenti saat start.
- **Enkripsi rahasia lama:** jalankan `npx tsx --env-file=.env scripts/reencrypt.ts` (laporan) lalu `--apply`.
- **OCR bukti transfer:** tanpa OCR.space API key, pembacaan nominal memakai Tesseract.js lokal (lebih lambat/kurang akurat). Isi key di Pengaturan ISP bila ingin tetap memakai OCR.space.
- **API login:** respons tidak lagi berisi `token`. Klien skrip yang butuh Bearer token mengirim `"issueToken": true`. Permintaan POST/PUT/DELETE berbasis cookie dari origin lain ditolak.

### Fixed
- Pembayaran lewat halaman invoice publik dengan Tripay, Duitku, atau simulator kini melunasi tagihan (webhook sebelumnya mencari tagihan dengan referensi yang tidak pernah disimpan).
- Halaman beli voucher hotspot: tampilan dibangun ulang (sebelumnya tanpa gaya karena memakai kelas Tailwind), paket dimuat dari endpoint publik baru, dan checkout berfungsi untuk semua gateway.
- `/bayar` mendukung Tripay, Duitku, dan simulator (diarahkan ke halaman invoice).
- Tampilan mobile: halaman tidak lagi bergeser ke samping karena tabel, tab, atau grid lebar; tiket, peta jaringan, dan keuangan menyesuaikan layar kecil.
- Halaman invoice publik tidak lagi crash untuk tagihan tanpa `totalAmount`; halaman log router tidak lagi crash.
- Kasir kini melihat daftar pelanggan (sebelumnya kosong karena tidak berhak membaca router) dan opsi pembayaran online di Billing.
- Dashboard tidak lagi memanggil endpoint yang tidak ada atau tidak diizinkan untuk perannya.
- Kwitansi cetak, pesan tautan pembayaran, dan pratinjau template memakai nama ISP dari pengaturan, bukan "Light.Bill ISP, Jember".
- Absensi tidak lagi memakai koordinat NOC palsu saat izin GPS ditolak.
- Log koneksi WhatsApp lokal tidak lagi gagal diam-diam (sebelumnya ditulis ke tenant `default` yang tidak ada).
- Ekspor backup gagal di build produksi.
- Form restore backup tidak mengirim token sehingga selalu ditolak.
- Role `owner` tertolak di sejumlah endpoint yang hanya memeriksa role `admin`.
- Menyimpan pengaturan dua kali tanpa memuat ulang halaman menimpa kunci gateway dengan teks placeholder.
- Unggah bukti transfer dapat menggantung bila OCR tidak tersedia.
- `next build` gagal bila addon native `ssh2` terpasang.
- Sinkronisasi isolir tidak pernah menghapus entri address-list lama, sehingga pelanggan yang sudah membayar tetap terisolir di router.
- Webhook sesi PPPoE selalu membalas 500 (nilai BigInt pada respons JSON).
- Prompt berflag (mis. `/Password:/i`) tidak pernah cocok di agen bridge OLT.
- Hari tagihan mode CYCLE, jatuh tempo, prorata, dan batas laporan keuangan harian/bulanan/tahunan dihitung dengan zona waktu ISP (`APP_TIMEZONE`, default Asia/Jakarta), bukan zona waktu server.
- Tagihan langganan ganda untuk periode yang sama bila cron berjalan bersamaan; cron kini tidak berjalan tumpang-tindih.
- Endpoint `cron/ont-health` hanya menerima GET, sementara panduan crontab memakai POST.
- Error tagihan dan router dibalas dengan HTTP 200; halaman sinkronisasi router crash saat router tidak terjangkau.
- Panduan Vercel memakai `prisma migrate deploy` ke PostgreSQL padahal skema dan migrasi untuk SQLite.

### Changed
- Kebutuhan Node.js naik menjadi 20.19+ (disarankan 22 LTS) karena Prisma 7.
- Halaman Changelog di aplikasi menampilkan bagian "Breaking Changes".
- `middleware.ts` diganti `proxy.ts` (konvensi Next.js 16).
- Menu dashboard mengikuti izin API.

### Removed
- Dependensi `next-auth` dan `jimp` (tidak dipakai).
- Kunci demo publik OCR.space (`helloworld`); tanpa key milik ISP, OCR berjalan lokal.
- Pemanggilan endpoint pengumuman platform yang tidak ada.

## [4.0.1] - 2026-11-30

### Security
- Memperketat otorisasi pada beberapa endpoint API (manajemen mitra, voucher hotspot, backup & restore, statistik router).
- Token sesi portal pelanggan kini ditandatangani dan memiliki masa berlaku; sesi lama otomatis berakhir dan pelanggan perlu login ulang.
- Login portal pelanggan memverifikasi nomor WhatsApp secara penuh dan dibatasi jumlah percobaannya.
- Simulator pembayaran dinonaktifkan secara default di produksi.
- Mengurangi data pribadi pelanggan pada endpoint publik.
- **Semua pengguna disarankan segera memperbarui** dan merotasi `NEXTAUTH_SECRET`, `CRON_SECRET`, serta `AI_API_KEY`.

### Changed
- Impor `staff.csv` pada fitur restore dinonaktifkan sementara.
- Restore backup hanya untuk role `owner` (atau `admin` bila belum ada akun owner aktif); ekspor backup untuk `owner`/`admin`.

### Removed
- Endpoint pengujian internal `/api/test-referral`.

## [4.0.0] - 2026-06-05

### Added
- **OLT Health Monitoring & Auto-Alert**: Automated polling of ONT optical status with warning and critical thresholds, sending alerts to administrators and technicians via WhatsApp Baileys integration.
- **OLT GPON Multi-Vendor Integration**: Support for ZTE OLT (SSH/Telnet) and Simulation Mode, enabling discovery, registration, deletion, and remote reboot of ONT devices.
- **Konektivitas OLT Multi-Mode**: Support for Local Direct, VPN Tunnel, and Bridge Agent connections to private OLT management interfaces.
- **Hotspot MAC Lock**: Device-binding protection for hotspot users, automatically locking the MAC address of the first device that logs in.
- **Identitas Pelanggan**: Document verification fields (KTP, SIM, Passport) to comply with ISP regulatory standards.
- **Siklus Tagihan Fleksibel**: Support for Fixed Date (1-28) billing and Billing Cycle billing based on activation date, as well as Prepaid/Postpaid payment types.
- **MikroTik Setup Guide & Script Generator**: Dynamic script generation for RouterOS v6/v7 to configure PPPoE profiles, web proxy redirections, and DHCP auto-sync list.
- **Riwayat Sesi PPPoE**: Session logging detailing connected time, disconnected time, total bytes transferred, and termination reason, with client dashboard integration.
- **Laporan Keuangan Lanjutan**: Monthly financial calendar matrices, hourly daily transaction summaries, and yearly income/expense charts.
- **Backup & Restore**: Modules checklist to export database tables to ZIP/CSV formats and atomic import/restore mechanism.
- **Activity Log & Syslog Viewer**: Complete audit log table of administrative actions and terminal-styled real-time MikroTik syslog streaming.
- **Payment Gateway & OCR**: Webhook integrations for Midtrans & Xendit and manual transfer proof verification with OCR.Space API.

### Changed
- Refactored `BandwidthChart` and settings configurations to follow unified HSL CSS theme custom properties.
- Optimized database models for `OntStatusHistory` with index optimization to speed up daily cleanup cron tasks.

## [3.5.0] - 2026-05-15

### Added
- Leaflet.js interactive maps for ODP/ODC paths and customer placement.
- WhatsApp dynamic messaging templates and H-3, H-1, H+1 billing reminder cron notifications.
- Cash/Transfer toggle on income entry and daily bookkeeping exports to PDF.
- Ticket support portal inside customer dashboard.

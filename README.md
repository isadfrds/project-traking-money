# Finera

Finera adalah aplikasi pencatatan keuangan pribadi: catat pemasukan dan pengeluaran,
atur anggaran, kejar target tabungan, dan lihat analisis pengeluaran. Frontend statis
(HTML + CSS + JavaScript) dan API Node.js yang **dijalankan sebagai serverless function
di Vercel**, dengan database **PostgreSQL** (mis. Neon).

Nama **Finera** dipilih dari gabungan *finance* dan *era*: "era baru keuangan",
terasa finansial, tenang, dan modern. Tagline-nya **"Uang rapi, hidup tenang."** Logo
dan favicon ada di `Frontend/assets/` (`logo-mark.svg`, `favicon.svg`).

## Fitur

- **Navigasi per halaman**: Dashboard, Anggaran, Target, Transaksi, dan Analisis masing-masing
  punya halaman sendiri (hash `#dashboard`, `#budget`, `#goals`, `#transactions`,
  `#analytics`), bukan satu halaman panjang yang di-scroll.
- **Dashboard ringkas**: saldo, pemasukan, pengeluaran, dana di target, ringkasan anggaran,
  target terdekat, dan 4 transaksi terbaru. Kartu bisa diklik untuk pindah halaman.
- **Grafik interaktif**: klik bagian donat untuk melihat transaksi per kategori, atau batang
  tren untuk melihat rincian per bulan.
- **Anggaran & target tabungan** dengan setor/tarik dana.
- **Filter transaksi** (pencarian, jenis, periode, rentang tanggal) + ekspor PDF/CSV.
- **Foto profil**: unggah dari menu akun (dikompres otomatis) atau hapus kembali.
- **Responsif**: sidebar di desktop, bottom navigation + tombol tambah cepat di HP/tablet.

```
.
├── api/[...path].js        # entry point serverless Vercel (/api/*)
├── Backend/
│   ├── src/                # kode API (Express)
│   ├── schema.sql          # skema PostgreSQL (dibuat otomatis saat request pertama)
│   ├── scripts/init-db.js  # buat tabel manual
│   └── server.js           # server lokal (port 8000)
├── Frontend/               # file statis yang dilayani Vercel
├── package.json
└── vercel.json
```

## Kenapa bukan PHP?

**Vercel tidak menyediakan runtime PHP.** Vercel hanya mendukung Node.js, Python, Go,
dan Ruby untuk serverless function. Supaya backend tetap bisa dideploy di Vercel
(satu project dengan frontend), backend ditulis ulang memakai **Node.js + Express +
PostgreSQL** (driver `pg`). Frontend tidak perlu diubah alur API-nya: tetap memanggil `/api/...`.

Kalau suatu saat tetap ingin PHP, backend harus pindah ke shared hosting/cPanel,
bukan Vercel. Struktur API di folder `Backend/` bisa dijadikan acuan porting.

## Yang diperbaiki

Versi sebelumnya memakai Django (Python) dan rewrite Vercel yang tidak jalan:

- `https://project-traking-money-frontend.vercel.app/api/health/` menghasilkan **404**
  dari Vercel, sedangkan backend Django-nya hidup di domain lain. Artinya request
  frontend ke `/api/*` tidak pernah sampai ke backend.
- `Frontend/vercel.json` mengarahkan `/api/*` ke URL deployment backend secara manual.
  Kalau URL berubah atau rewrite tidak terpasang, seluruh aplikasi gagal memuat data.
- Backend Django di Vercel memakai filesystem sementara. Kalau `DATABASE_URL` tidak
  diisi, SQLite-nya hilang setiap deploy/instance sehingga data tidak pernah muncul.

Sekarang frontend dan API berada di **satu project Vercel**. Request `/api/*`
langsung ditangani serverless function di project yang sama, jadi tidak ada
masalah CORS, cookie third-party, atau rewrite ke domain lain.

## 1. Siapkan database PostgreSQL

Finera memakai **PostgreSQL**. Pilihan gratis yang cocok untuk Vercel: **Neon**
(<https://neon.tech>) — bisa juga lewat Vercel Marketplace → Neon.

1. Buat project di Neon (atau pakai database Neon yang sudah ada).
2. Salin **connection string** (pilih *pooled connection*), contoh:

   ```
   postgresql://USER:PASSWORD@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/finera?sslmode=require
   ```

3. Simpan sebagai `DATABASE_URL`. Tabel (`users`, `sessions`, `goals`,
   `transactions`, `budgets`) dibuat otomatis saat request pertama.

## 2. Jalankan lokal (opsional)

```bash
npm install
copy Backend\.env.example Backend\.env
# edit Backend/.env, isi DATABASE_URL
npm run db:init     # membuat tabel
npm run dev         # API di http://127.0.0.1:8000
```

Buka frontend lewat Live Server di `http://127.0.0.1:5500` atau `5501`,
lalu buka `index.html` (beranda) atau `login.html`. Jangan buka lewat `file://`.

Cek API: <http://127.0.0.1:8000/api/health/>.

## 3. Deploy ke Vercel

1. Push repo ini ke GitHub.
2. Di Vercel, buka project frontend yang sudah ada → **Settings → General →
   Root Directory**.
3. Ubah Root Directory menjadi **root repo** (kosongkan / `.`), **bukan** `Frontend`.
   Ini wajib: kalau Root Directory tetap `Frontend`, folder `api/` tidak ikut terdeploy
   dan `/api/*` akan 404 lagi.
4. Tambahkan Environment Variables (Production + Preview):

   | Nama | Nilai |
   | --- | --- |
   | `DATABASE_URL` | `postgresql://USER:PASSWORD@HOST/finera?sslmode=require` |
   | `DB_SSL` | opsional; `true` kalau URL tidak memuat `sslmode=require` |
   | `CORS_ALLOWED_ORIGINS` | `https://domain-frontend-kamu.vercel.app` (opsional; tidak perlu kalau satu domain) |
   | `SESSION_DAYS` | `30` (opsional) |

5. Deploy ulang (Redeploy). Tabel dibuat otomatis saat request pertama.
6. Cek `https://domain-kamu.vercel.app/api/health/`. Hasil yang benar:

   ```json
   {"status":"ok","service":"Finera API","database":"ok"}
   ```

Kalau hasilnya `503` dengan `"database":"error"`, berarti `DATABASE_URL`/`DB_SSL`
salah, database belum dibuat, atau IP Vercel diblokir oleh penyedia database.
Pesan detail hanya muncul saat development; cek **Vercel → Logs** untuk error asli.

## Halaman & SEO

| Alamat | Isi |
| --- | --- |
| `/` (`index.html`) | Landing page publik, bisa diindeks Google |
| `/app.html` | Dashboard aplikasi (butuh login, `noindex`) |
| `/login.html`, `/regist.html` | Masuk & daftar akun |
| `/robots.txt`, `/sitemap.xml` | Aturan crawler & peta situs |

Landing page sudah memuat `<title>`, meta description, canonical, Open Graph,
JSON-LD (`SoftwareApplication` + `FAQPage`), serta tautan ke halaman daftar.
Setelah deploy, daftarkan alamatnya di **Google Search Console** (gratis):
tambahkan property `https://project-traking-money-frontend.vercel.app/`, pilih
verifikasi lewat **HTML tag** (tempel tag-nya di `<head>` `Frontend/index.html`),
lalu **Sitemaps → submit** `sitemap.xml` dan minta indexing URL utama.
Pengindeksan butuh beberapa hari sampai beberapa minggu.

## API

Semua endpoint memakai prefix `/api` dan cookie sesi 30 hari.

| Method | Endpoint | Keterangan |
| --- | --- | --- |
| GET | `/api/health/` | status API + database |
| GET | `/api/csrf/` | set cookie CSRF |
| POST | `/api/register/` | daftar (tidak otomatis login) |
| POST | `/api/login/` | login |
| POST | `/api/logout/` | logout |
| GET | `/api/me/` | user yang sedang login |
| POST/DELETE | `/api/profile/avatar/` | unggah / hapus foto profil |
| POST | `/api/change-password/` | ubah password |
| GET/POST | `/api/transactions/` | daftar / tambah transaksi |
| PUT/DELETE | `/api/transactions/<id>/` | edit / hapus transaksi |
| GET/PUT/DELETE | `/api/budget/` | anggaran |
| GET/POST | `/api/goals/` | target tabungan |
| DELETE | `/api/goals/<id>/` | hapus target |
| POST | `/api/goals/<id>/deposit/` | setor ke target |
| POST | `/api/goals/<id>/withdraw/` | tarik dari target |
| POST | `/api/reset/` | hapus semua data user |
| POST | `/api/restore/` | pulihkan data (undo reset) |

Aturan saldo tetap sama seperti versi sebelumnya: saldo = pemasukan - pengeluaran
(termasuk setoran/tarikan target), dan saldo tidak boleh minus.

## Melihat isi database

Database Finera adalah **Neon PostgreSQL** (region Singapura), database `neondb`.

1. **Neon Console** — buka <https://console.neon.tech>, pilih project yang terhubung
   ke Vercel, lalu:
   - tab **Tables** untuk melihat/mengubah baris tanpa SQL, atau
   - tab **SQL Editor** untuk query bebas, misalnya
     `SELECT id, name, email FROM users ORDER BY id;`.
2. **Dashboard Vercel** — project → **Storage** / **Integrations** untuk membuka
   Neon yang sama (login lewat akun Vercel).
3. **Aplikasi desktop** — DBeaver, pgAdmin, atau TablePlus. Connection string-nya
   ada di `Backend/.env` (`DATABASE_URL`). Jangan bagikan nilai itu.
4. **Ringkasan cepat dari terminal** — `npm run db:info` menampilkan jumlah baris
   tiap tabel dan ukuran database.

Tabel yang dipakai Finera: `users`, `sessions`, `transactions`, `goals`, `budgets`
(schema `public`). Tabel lama Django (`auth_*`, `django_*`, `finance_*`) masih ada
di database yang sama, tidak dipakai Finera, dan boleh dihapus.

## Kapasitas & batas paket gratis

- **Frontend** dilayani CDN Vercel, jadi tidak menjadi bottleneck.
- **API** berjalan sebagai Vercel Functions di region `sin1` (Singapura, dekat
  database dan pengguna Indonesia). Paket Hobby: 1 juta invokasi/bulan,
  4 jam *active CPU*, 100 GB transfer.
- **Database Neon Free**: 100 CU-hours/bulan per project, 1 GB storage, 5 GB
  egress. Saat idle 5 menit, compute tidur dan query pertama terasa
  ~300–800 ms; setelah itu normal.
- **Hasil uji beban** (60 request `GET /transactions/`, 20 bersamaan):
  0 gagal, p50 ±205 ms, p95 ±903 ms. Sebelum function dipindah ke `sin1`
  angkanya p50 ±2,1 detik karena function di AS sedangkan database di Singapura.
- **Perkiraan**: nyaman untuk puluhan hingga ±100 pengguna aktif bersamaan dan
  ratusan pengguna harian dengan pola pemakaian wajar. Semua yang dipakai di sini
  tetap di paket gratis; kalau kuota bulanan hampir habis, Neon menangguhkan
  compute sampai awal bulan berikutnya (data tidak hilang) dan aplikasi pulih
  sendiri tanpa biaya tambahan.
- **Cara tetap gratis saat ramai**: perbesar jeda tidur database tidak perlu,
  cukup (1) kompres foto profil lebih kecil (mis. 200 KB), (2) kurangi jumlah
  query per halaman, dan (3) pakai index database supaya query cepat selesai
  sehingga CU-hours lebih hemat.
- **Storage 1 GB**: teks transaksi sangat kecil, tetapi foto profil disimpan di
  database (hingga ~300 KB per akun), jadi 1 GB kira-kira cukup untuk beberapa
  ribu akun dengan foto.

## Keamanan

- Password di-hash dengan bcrypt.
- Sesi disimpan di tabel `sessions` (token di-hash SHA-256, cookie `HttpOnly`).
- CSRF memakai double-submit cookie (`csrftoken` + header `X-CSRFToken`).
- Foto profil dikompres di browser menjadi maksimal 320×320 px (~300 KB), lalu disimpan
  sebagai data URL di kolom `users.avatar`. Tidak ada file yang ditulis ke filesystem
  serverless, jadi foto tetap ada setelah redeploy.
- Jangan commit `Backend/.env`. File itu sudah masuk `.gitignore`.
- Ganti password database kalau pernah terkirim/terbagi.

## v9.1: perpindahan tahap halus & ringan

- Tombol tahap (panah, titik tahap, "Mulai", "Ulangi") memakai gerak **ease-in-out**: mulai pelan, cepat di tengah, melambat di akhir.
  Durasi menyesuaikan jarak (1,4 detik + 0,55 detik per layar, maks 3,4 detik), dan gulir pengguna dikunci selama animasi supaya tidak bertabrakan.
  Ubah di `smoothTo()` (`components/LongsorScene.vue`) dan `scrollToEl()` (`lib/longsor/scene.js`).
- Kamera 3D mengikuti gulir dengan peredaman lebih lembut (`dt * 4.2` di `scene.js`, sebelumnya 8). Angka lebih kecil = lebih lambat/halus.
- **Lebih ringan, tidak ngeframe**:
  - Saat longsor digambar ulang, hanya baris terrain di wilayah longsor yang dikirim ke GPU (`updateRange`), bukan seluruh terrain.
  - Pohon hanya dihitung ulang saat lereng bergerak, dan hanya rentang pohon di jalur longsor yang dikirim ke GPU.
  - Perubahan kelembapan tidak lagi memicu gambar ulang terrain bila belum ada longsor.

## v9: panel 3D jadi satu, edukasi & dashboard dirapikan

- **Satu panel di atas 3D** (`components/LongsorScene.vue`, `assets/longsor.css`): chip status, panel Pantauan EWS, bar Simulasi 3D, dan kartu tahap digabung jadi satu `.lg-panel`.
  Desktop: di kiri. HP/tablet: di bawah, bisa diciutkan (tombol panah). Tinggi panel tetap (semua tahap ditumpuk), jadi **tidak ada scroll di dalam kartu**.
- Angka besar 1, 2, 3, 4 diganti penunjuk **"04/07"** + bar tahap yang bisa diklik, dengan tombol sebelumnya/berikutnya.
- Kamera 3D otomatis bergeser (`setViewOffset` di `scene.js`, fungsi `layoutView`) supaya gunung selalu di tengah area yang tidak tertutup panel.
- Lebih halus: posisi panel tidak lagi dibaca tiap frame, teks/label hanya diubah bila nilainya berubah, resolusi desktop maks 1,75x.
- **Font**: judul Poppins, isi Inter. **Skala ukuran teks** satu untuk semua halaman: `--fs-xs` sampai `--fs-h2` di `assets/main.css`. Sudut kartu `--rad` 16px.
- Edukasi: jarak, ukuran font, dan sudut kartu dirapikan; nomor diganti label "LANGKAH 01".
- Dashboard: ukuran font memakai skala yang sama; kartu suhu pindah ke bawah status; responsif di tablet dan HP.
- **Favicon gunung** (`public/favicon.svg`) + `apple-touch-icon.png`, `icon-192/512.png`, `site.webmanifest`.
- **SEO**: gambar Open Graph `public/og-image.png` (1200x630), meta Twitter, keywords, JSON-LD WebPage + logo. Isi `NUXT_PUBLIC_SITE_URL` supaya semua URL absolut benar.
- `package-lock.json` disinkronkan ulang (sebelumnya `npm ci` gagal karena `lucide-vue-next` belum tercatat), `vue` dikunci ke `^3.5`.

---

## v8: permukiman sekitar + longsor lebih besar

- **`lib/longsor/outskirts.js`** (baru): kanan = jalan + rumah + sawah; kiri = pantai pesisir (pasir, laut beranimasi, buih, perahu cadik, kelapa, rumah di sepanjang jalan pantai); belakang gunung = dusun sampai kaki pegunungan jauh. Dekorasi saja: tidak ikut longsor dan tidak terkait data pantauan.
  Ubah tata letak lewat konstanta di bagian atas file (`coastX`, daftar jalan `ns(...)` / `ew(...)`, `density`). Jumlah rumah ±700 di desktop, ±550 di HP.
- **Volume longsor ±2x**: faktor `VOL = { w: 1.4, h: 1.45 }` di `lib/longsor/terrain.js` (lebar x1,4, tebal x1,45, panjang jalur tetap). Ubah angkanya untuk memperbesar atau memperkecil; semua kode yang bergantung pada lebar longsor ikut menyesuaikan.
- Batu yang menimpa rumah naik dari 9 menjadi 13 (`NT` di `scene.js`).
- Kamera tahap 1, 2, dan 7 sedikit dimundurkan supaya sisi kiri dan kanan terlihat.

---

## Tampilan, font, dan warna (v3)

Semua pengaturan tampilan ada di **`assets/main.css`**, blok `:root` paling atas:

| Yang ingin diubah | Variabel |
|---|---|
| Font judul / isi | `--font-display` (Poppins), `--font-body` (Inter). Ganti juga link Google Fonts di `nuxt.config.ts` |
| Hijau utama | `--g-600` (dan turunannya `--g-50` sampai `--g-950`) |
| Lengkung sudut, bayangan | `--r`, `--r-lg`, `--sh-card` |
| Tinggi navbar | `--nav-h` |

Efek hijau glossy dibuat dari warna solid + kilap tegas (class `.gloss`, `.btn`, `.chip-ic`), tanpa gradasi.
Kartu bernomor besar transparan di pojok: `<div class="card" data-num="01">`. Tambah `card--flip` untuk memindahkan nomor ke pojok kiri.
Ikon memakai `lucide-vue-next` (logo = ikon `Mountain`). Jalankan `npm install` sekali setelah ekstrak.

SEO: isi `NUXT_PUBLIC_SITE_URL` di `.env` dengan alamat situs final. Canonical, Open Graph, `robots.txt`, dan `sitemap.xml` otomatis mengikutinya.

---

# GeoSiaga · EWS Longsor Desa Japan

Satu situs, dua halaman:

| Halaman | File | Isi |
|---|---|---|
| `/` Landing | `pages/index.vue` | Simulasi 3D (scroll, Lenis) -> ringkasan status lereng -> edukasi -> kontak |
| `/pantauan` Dashboard | `pages/pantauan.vue` | Dashboard EWS lengkap (sama seperti sebelumnya) |

Tombol **Pantauan Lereng** di navbar membuka dashboard. Three.js hanya dimuat di landing (dynamic import), jadi dashboard tetap ringan.

```
app.vue                        navbar + <NuxtPage/>
plugins/lenis.client.ts        smooth scroll seluruh situs
components/LongsorScene.vue    markup simulasi 3D + layar pembuka
lib/longsor/scene.js           scene Three.js (three@0.128.0 dari npm)
lib/longsor/stages.js          teks 7 tahap simulasi
components/LiveStrip.vue       ringkasan status live di landing
assets/longsor.css             CSS 3D (semua kelas berawalan .lg-)
assets/site.css                navbar, edukasi, footer, ringkasan status
```

Penting: simulasi 3D adalah **animasi edukasi** dan berlabel "SIMULASI EDUKASI". Status resmi hanya dari `/api/monitoring`
(lihat bagian di bawah). Jangan sampai keduanya tertukar di mata warga.

Menjalankan: `npm install` lalu `npm run dev`.

---


Dashboard pantauan longsor untuk warga Desa Japan, Kudus. Dibuat dengan Nuxt 3.
Saat ini memakai **mode demo** (data dari API gratis + simulator). Saat alat dari tim electrical selesai, cukup pindah ke **mode live**.

## Menjalankan

```bash
npm install
cp .env.example .env     # lalu isi koordinat alat dan nomor kontak
npm run dev              # buka http://localhost:3000
npm test                 # uji logika status dan adapter (tanpa internet)
```

## Alur data

```
Browser (refresh tiap 30 detik)
  -> /api/monitoring
       -> server/utils/adapter.ts   <- satu-satunya tempat sumber data diganti
            demo: Open-Meteo (cuaca) + simulator (kemiringan, getaran)
            live: API alat tim electrical
            gempa: selalu BMKG
       -> server/utils/status.ts    (hitung Normal / Waspada / Siaga / Bahaya)
  -> app.vue (tampilan)
```

## Sumber data mode demo

| Data | Sumber | Catatan |
|---|---|---|
| Suhu, kelembapan udara, curah hujan | Open-Meteo | Estimasi model cuaca, bukan alat di lereng |
| Kelembapan tanah | Open-Meteo | Lapisan atas saja; dikonversi kasar ke persen (m³/m³ ÷ 0,5) |
| Kemiringan, getaran | Simulator | Tidak ada API gratis |
| Gempa | BMKG `autogempa.json` | Wajib mencantumkan BMKG sebagai sumber (sudah ada di footer). Koordinat pusat gempa ikut ditampilkan di peta |

Hasil dari API gratis disimpan sementara (cuaca 5 menit, gempa 1 menit) supaya tidak membebani layanan mereka.
Kalau Open-Meteo gagal, web tetap jalan memakai nilai simulasi dan menampilkan peringatan.

## Peta lokasi

Bagian "Lokasi" di dashboard memakai Leaflet + OpenStreetMap dan menampilkan:
- **Titik pemantauan** (warna mengikuti status). Koordinatnya diatur manual lewat `.env`.
- **Titik data cuaca** (hanya mode demo). Open-Meteo mengambil cuaca dari kotak data di sekitar koordinat kita, dan titik kotaknya dikembalikan di respons API. Jadi bisa terlihat seberapa jauh data cuaca dari lereng.
- **Pusat gempa terakhir** dari BMKG, dengan tombol untuk memperlihatkan jaraknya dari titik pemantauan.

Koordinat bawaan (-6,7086; 110,8917) adalah titik tengah Kecamatan Dawe, hanya sementara. Ambil koordinat alat sebenarnya dari Google Maps lalu isi di `.env`.
Ubin peta OpenStreetMap cukup untuk pengembangan dan trafik kecil. Kalau web dipakai luas, pertimbangkan penyedia peta sendiri (kebijakan OSM: https://operations.osmfoundation.org/policies/tiles/).

## Pindah ke mode live (saat tim electrical selesai)

1. Isi di `.env`:
   ```
   NUXT_DATA_MODE=live
   NUXT_LIVE_API_URL=https://alamat-api-alat
   NUXT_LIVE_API_TOKEN=token-jika-ada
   ```
2. Buka `server/utils/adapter.ts`, fungsi `mapLive()`. Sesuaikan dengan format JSON dari tim electrical.
   Format yang diharapkan saat ini (usulan kontrak data):
   ```json
   {
     "timestamp": "2026-11-02T14:02:40+07:00",
     "sensors": {
       "airTempC": 28, "airHumidityPct": 80, "soilMoisturePct": 40,
       "rainfallMmPerH": 0, "tiltDeg": 0.3, "vibration": 0.01
     },
     "device": { "solar": "baik", "signal": "terhubung", "batteryPct": 94 }
   }
   ```
3. Selesai. Tampilan, perhitungan status, dan Telegram nanti tidak perlu diubah.

Di mode live **tidak ada cadangan simulasi**. Kalau alat tidak menjawab, web menampilkan "TIDAK ADA DATA", bukan angka palsu.
Panel simulasi dan data demo otomatis hilang.

## Yang wajib diperiksa sebelum dipakai warga

- **Ambang batas** di `server/utils/status.ts` (`THRESHOLDS`) hanya angka sementara. Tentukan angka final bersama tim electrical dan BPBD.
- **Satuan getaran** perlu disepakati dengan tim electrical (di sini diasumsikan g).
- **Koordinat alat**: ganti `NUXT_STATION_LAT` dan `NUXT_STATION_LNG`. Nilai bawaan hanya titik tengah kecamatan.
- **Nomor kontak** (BPBD, Karang Taruna, posko) kosong sengaja. Isi dengan nomor asli lewat `.env`.
- **Jangan menjalankan mode demo untuk publik.** Status simulasi berlaku untuk semua pengunjung, dan datanya bukan dari lereng.
- Nilai Open-Meteo adalah estimasi area, bukan pembacaan alat.

## Struktur

```
app.vue                      tampilan dashboard
components/LocationMap.client.vue  peta lokasi (Leaflet)
assets/main.css              gaya (Inter, warna solid, tanpa gradasi)
types/monitoring.ts          bentuk data bersama
server/api/monitoring.get.ts endpoint utama
server/api/simulasi.*.ts     panel simulasi (hanya mode demo)
server/utils/adapter.ts      sumber data demo / live  <- titik integrasi
server/utils/sources.ts      Open-Meteo dan BMKG
server/utils/simulator.ts    skenario simulasi
server/utils/status.ts       ambang batas dan level
test/logic.test.ts           pengujian
```


## Backend bersama Desa Japan

Frontend GeoSiaga tetap aplikasi Nuxt terpisah (port lokal 3001). Untuk memakai API EWS pada backend bersama, isi `NUXT_EWS_API_URL` di `.env` GeoSiaga dengan alamat backend API Desa Japan (lokal: `http://localhost:4000`). Endpoint `/api/monitoring` di Nuxt menjadi proxy server-side, sehingga browser tidak menerima token sensor atau token bot.

Polling API sensor, status EWS, dan notifikasi Telegram dikonfigurasi di `.env` backend Desa Japan melalui variabel `EWS_*`; lihat `.env.example` pada root project Desa Japan. Mode demo lokal GeoSiaga tetap tersedia bila `NUXT_EWS_API_URL` dikosongkan. Saluran WhatsApp disiapkan sebagai adapter webhook dan perlu disesuaikan dengan penyedia yang dipilih.

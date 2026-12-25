# Pindai & Luruskan Dokumen (Mesh Deskew)

Ubah foto dokumen menjadi PDF atau JPG yang rapi, langsung di browser.
Foto tidak diunggah ke server mana pun — semua pemrosesan berjalan di
perangkat pengguna.

**▶ Coba langsung: [scanner.makusi.dev](https://scanner.makusi.dev/)**

> A free, privacy-first document scanner that runs entirely in your browser.
> Straighten photos of documents with corner correction or a deskew mesh for
> curved paper, then export to PDF (with optional searchable OCR text) or JPG.
> No uploads, no account, no build step.

## Kenapa dibuat

Aplikasi scanner biasanya mengunggah foto dokumen ke server mereka. Padahal
dokumen yang dipindai sering bersifat pribadi: KTP, ijazah, hasil lab, EKG,
surat resmi. Alat ini membuktikan pemindaian yang layak bisa dilakukan
sepenuhnya di sisi klien, dengan kode yang bisa diaudit dan di-host sendiri.

## Fitur

- **Deteksi dokumen otomatis** — deteksi awal memilih satu dokumen terbaik;
  dokumen lain dalam foto yang sama dicari satu per satu lewat tombol
  **Tambah dokumen**, jadi unggahan satu dokumen tidak ikut terganggu.
- **Koreksi Sudut** — luruskan perspektif dengan empat sudut yang bisa
  digeser, lengkap dengan kaca pembesar (loupe) untuk penempatan presisi.
- **Deskew mesh** — grid titik kontrol untuk kertas yang melengkung atau
  bergelombang, misalnya struk panjang dan strip EKG, tanpa meregangkan
  isi dokumen.
- **Banyak dokumen dalam satu foto** — tiap dokumen bisa dikoreksi, diputar,
  dan diurutkan sendiri; hasilnya bisa menjadi halaman PDF terpisah,
  digabung ke satu halaman, atau dikelompokkan per halaman.
- **Ukuran kertas & resolusi** — A4, A5, Letter, Legal, atau sesuai dokumen,
  pada 150–400 DPI.
- **Filter** — Asli, Dokumen (abu-abu kontras tinggi), atau Hitam putih.
- **OCR opsional** — sertakan lapisan teks yang bisa dicari di PDF
  (Bahasa Indonesia + Inggris) memakai Tesseract.js.
- **Tanpa akun, tanpa unggahan** — situs statis murni: tidak ada server,
  database, atau build step.

## Cara pakai

1. Buka [scanner.makusi.dev](https://scanner.makusi.dev/) dan pilih foto
   dokumen (atau seret berkas, tempel dari clipboard).
2. Periksa sudut hasil deteksi, geser bila perlu, lalu pilih **Luruskan**.
   Untuk kertas melengkung, ganti mode ke **Deskew mesh**.
3. Pilih ukuran kertas, DPI, dan filter, lalu unduh sebagai PDF atau JPG.

## Jalankan lokal

Tidak ada dependensi yang perlu diinstal. Dari folder repo ini:

```sh
python3 -m http.server 8000
# buka http://localhost:8000
```

Membuka `index.html` langsung lewat `file://` juga bisa untuk koreksi manual,
deskew mesh, dan ekspor. Catatan: sebagian browser memblokir Web Worker dari
`file://`, sehingga deteksi otomatis jatuh ke detektor lokal di halaman
(tanpa penyempurnaan OpenCV) — aplikasi tetap berfungsi, hanya deteksinya
lebih sederhana. Untuk hasil penuh, sajikan lewat http(s).

## Deploy sendiri

Repo ini adalah situs statis siap unggah apa adanya:

- **GitHub Pages** — aktifkan Pages dari branch utama (root). Path di dalam
  repo sudah relatif, jadi jalan dari root domain maupun subpath
  (mis. `namamu.github.io/pindai/`).
- **Cloudflare Pages** — Workers & Pages → Create → Pages → Upload assets,
  lalu unggah isi repo ini. Berkas `_headers` mengatur cache: aset ber-hash
  di `assets/` di-cache immutable 1 tahun, `index.html` selalu dicek ulang.
- **Netlify** — seret folder repo ini ke Netlify Drop; `_headers` otomatis
  dihormati.

Di host lain `_headers` diabaikan dan situs tetap jalan normal.

## Struktur repo

| Berkas | Isi |
| --- | --- |
| `index.html` | Aplikasi lengkap: UI, koreksi sudut, deskew mesh, ekspor PDF/JPG |
| `assets/detect-worker.*.js` | Web Worker deteksi dokumen |
| `assets/detect-local.*.js` | Detektor lokal (dipakai worker dan sebagai cadangan di halaman) |
| `_headers` | Aturan cache untuk Cloudflare Pages / Netlify |
| `LICENSE` | Lisensi MIT untuk kode dan dokumentasi asli repo ini |
| `NOTICE` | Cakupan lisensi, brand, dan atribusi komponen pihak ketiga |

## Dependensi CDN (lazy, versi terpin)

Tidak ada yang dimuat dari CDN saat halaman dibuka. Dua mesin berikut baru
diunduh saat pertama kali dibutuhkan, diverifikasi dengan SRI, lalu
tersimpan di cache perangkat:

- [OpenCV.js](https://opencv.org/) `@techstark/opencv-js@4.10.0-release.1`
  (jsDelivr) — penyempurnaan deteksi dokumen di dalam worker.
- [Tesseract.js](https://github.com/naptha/tesseract.js) `5.1.1` + core
  `5.1.0` (jsDelivr) — OCR Indonesia + Inggris, hanya bila opsi
  "Sertakan teks (OCR)" dinyalakan.

Tanpa internet, deteksi lokal, koreksi manual, deskew mesh, dan ekspor
PDF/JPG tetap jalan; yang tidak tersedia hanya penyempurnaan OpenCV dan OCR.
Foto pengguna tidak pernah dikirim ke CDN maupun server mana pun.

## Batasan yang diketahui

- OCR pada dokumen bergaris sangat padat (mis. grid EKG) hasilnya bisa
  kacau; untuk dokumen seperti itu, ekspor tanpa lapisan teks lebih aman.
- Deteksi otomatis adalah saran awal — untuk hasil terbaik, periksa dan
  geser sudutnya sebelum meluruskan.

## Kontribusi

Issue dan pull request dipersilakan. Karena tidak ada build step, perubahan
cukup diuji dengan menyajikan folder ini lewat server statis lokal seperti
di atas, di desktop dan ponsel.

## Lisensi

Kode dan dokumentasi asli repo ini dilisensikan di bawah
[MIT License](LICENSE) — bebas dipakai, diubah, dan di-host sendiri,
termasuk untuk keperluan komersial, selama pemberitahuan copyright dan
lisensinya disertakan.

Nama, logo, dan domain makusi.dev tidak ikut dilisensikan, dan dokumen
hasil proses pengguna tetap milik penggunanya. Komponen pihak ketiga yang
dimuat dari CDN (OpenCV.js, Tesseract.js, dan data bahasa Tesseract) tetap
tunduk pada lisensinya masing-masing (Apache-2.0); lihat [NOTICE](NOTICE).

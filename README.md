# Pindai & Luruskan Dokumen (Mesh Deskew)

**[Buka demo langsung di scanner.makusi.dev](https://scanner.makusi.dev/)**

Luruskan satu atau beberapa dokumen dalam satu foto, lalu simpan sebagai PDF
atau JPG. Aplikasi berjalan di browser tanpa akun. Situs statis ini bisa
langsung dijalankan tanpa proses build.

**Foto diproses secara lokal di browser dan tidak pernah diunggah.**
Hanya OpenCV.js, Tesseract.js beserta komponen intinya, dan data bahasa OCR
yang dimuat dari CDN saat dibutuhkan.

> **English** — Straighten documents with four-corner correction or a mesh
> grid for curved paper. Export JPGs or a PDF with optional searchable
> Indonesian and English text. Photos stay in your browser and are never uploaded.

## Fitur

- **Deteksi otomatis** memilih satu dokumen terlebih dahulu. Anda bisa
  menambahkan dokumen lain hingga total enam dokumen dalam satu foto.
- **Sudut** mengoreksi perspektif dengan empat titik. Kaca pembesar membantu
  Anda menempatkan setiap titik tepat di sudut kertas.
- **Deskew mesh** meratakan kertas melengkung atau panjang, seperti struk
  dan strip EKG, mengikuti grid titik kontrol yang Anda atur.
- **Tata letak** memungkinkan Anda memutar dan mengurutkan dokumen, lalu
  memisahkannya per halaman, menggabungkan semuanya dalam satu halaman,
  atau mengelompokkannya berdasarkan nomor halaman.

| Pengaturan hasil | Pilihan |
| --- | --- |
| Ukuran halaman | A4, A5, Letter, Legal, Sesuai dokumen |
| Resolusi | 150, 200, 300, atau 400 DPI |
| Filter | Asli, Dokumen (abu-abu kontras tinggi), Hitam putih |
| Ekspor | Satu PDF untuk seluruh halaman atau satu berkas JPG per halaman |
| OCR opsional untuk PDF | Lapisan teks bahasa Indonesia dan Inggris yang bisa dicari dan disalin |

## Cara pakai

1. Buka [demo](https://scanner.makusi.dev/). Klik **Pilih foto**, seret
   gambar ke editor, atau tempel gambar dari papan klip.
2. Periksa hasil deteksi. **Deteksi ulang** mempertahankan jumlah dokumen.
   Untuk mencari satu dokumen lagi, klik **Tambah dokumen**. Jika dokumen
   tidak ditemukan, pilih **Tambah manual**.
3. Pilih setiap dokumen secara bergiliran. Dalam mode **Sudut**, geser empat
   titik ke sudut kertas. Untuk kertas melengkung, pilih **Deskew mesh**
   dan sesuaikan grid dengan lengkungannya.
4. Atur urutan, tata letak, ukuran halaman, DPI, dan filter. Jika memilih
   **Grup halaman**, beri nomor halaman yang sama pada dokumen yang ingin
   digabung.
5. Klik **Luruskan** dan periksa pratinjau. Jika Anda mengubah sudut atau
   grid, klik **Luruskan** lagi.
6. Aktifkan **Sertakan teks (OCR)** jika ingin mencari teks dalam PDF.
   Pilih **Unduh PDF** atau **Unduh JPG**, lalu klik **Unduh berkas**
   untuk setiap berkas yang ingin disimpan. Untuk menyiapkan JPG seluruh
   halaman sekaligus, pilih **Siapkan semua JPG (per halaman)**.

## Jalankan lokal

Jika Python 3 tersedia, jalankan server statis dari direktori utama repo
`maxiluckiesgin/deskew-scanner` setelah mengunduh atau mengkloningnya.

```sh
python3 -m http.server 8000
```

Buka <http://localhost:8000>. Server statis lain juga bisa digunakan.
Gunakan HTTP(S) karena sebagian browser membatasi Web Worker saat
`index.html` dibuka langsung lewat `file://`.

## Deploy sendiri

Publikasikan `index.html` dan folder `assets/` dari direktori utama repo.
Kosongkan perintah build.

- **GitHub Pages** — Pilih cabang yang akan dipublikasikan dan folder
  `/ (root)`. Jalur aset relatif mendukung situs di subdirektori repo.
- **Cloudflare Pages** — Unggah berkas situs secara langsung atau hubungkan
  repo dan gunakan direktori utama sebagai direktori keluaran.
- **Netlify** — Unggah folder situs melalui Netlify Drop atau gunakan
  direktori utama repo sebagai direktori publikasi.

Untuk Cloudflare Pages dan Netlify, sertakan [_headers](_headers) di samping
`index.html` agar aturan cache diterapkan. GitHub Pages mengabaikan berkas ini.

## Struktur repo

| Lokasi | Isi |
| --- | --- |
| [index.html](index.html) | Antarmuka, koreksi gambar, tata letak, OCR, dan ekspor |
| [assets/](assets/) | Detektor lokal dan Web Worker untuk deteksi |
| [_headers](_headers) | Aturan cache untuk hosting |
| [LICENSE](LICENSE) | Lisensi MIT |
| [NOTICE](NOTICE) | Cakupan lisensi, merek, dan atribusi pihak ketiga |

## CDN dan penggunaan offline

Deteksi awal memakai detektor lokal di `assets/`. Membuka halaman dan
memilih foto pertama tidak memicu unduhan dari CDN.

| Komponen | Kapan dimuat | Sumber |
| --- | --- | --- |
| OpenCV.js | Saat pertama kali memilih **Deteksi ulang** atau **Tambah dokumen** | jsDelivr |
| Tesseract.js dan komponen intinya | Saat pengenalan teks dijalankan | jsDelivr |
| Data bahasa Indonesia dan Inggris (`ind` dan `eng`) | Saat OCR memerlukan data bahasa | tessdata.projectnaptha.com |

Jika halaman dan aset lokal sudah tersedia, deteksi lokal, koreksi gambar,
dan ekspor PDF/JPG tanpa OCR dapat berjalan offline. Membuka kembali situs
saat offline bergantung pada ketersediaan halaman dan aset tersebut.

OpenCV.js dan OCR memerlukan koneksi internet jika komponennya belum tersedia
di cache perangkat. Jika OpenCV.js gagal dimuat, aplikasi memakai detektor
lokal. Jika OCR gagal, Anda tetap bisa mengunduh PDF tanpa lapisan teks.

## Batasan

- Deteksi bisa meleset. Periksa sudut dan grid sebelum mengekspor.
- OCR bisa salah membaca teks, terutama pada kertas bergaris rapat seperti
  strip EKG.
- Detail hasil bergantung pada foto sumber. Jika memori perangkat terbatas,
  aplikasi dapat menurunkan DPI dan menampilkan pemberitahuan.
- **Sesuai dokumen** mengikuti proporsi dokumen atau susunan dokumen pada
  halaman. Hasil diskalakan agar muat dalam batas A4. Ukuran fisik
  kertas asli bisa berbeda.

## Kontribusi

Issue dan pull request dipersilakan. Untuk laporan masalah, sertakan langkah
reproduksi, browser, dan perangkat yang digunakan. Gunakan contoh tanpa data
pribadi. Sebelum mengajukan perubahan, uji fitur yang terdampak melalui
server statis lokal di desktop dan ponsel.

## Lisensi

Kode dan dokumentasi asli menggunakan [lisensi MIT](LICENSE). Anda boleh
menggunakan, mengubah, dan menghostingnya sendiri, termasuk untuk keperluan
komersial. Sertakan pemberitahuan hak cipta dan izin MIT dalam setiap
salinan atau bagian substansial dari perangkat lunak.

Lisensi ini tidak memberikan hak atas nama **Pindai & Luruskan Dokumen**,
nama atau domain **makusi.dev**, logo, maupun merek terkait. Dokumen pengguna
dan berkas hasil pemrosesan tetap milik pemiliknya masing-masing.

Komponen pihak ketiga mengikuti lisensi masing-masing. Lihat [NOTICE](NOTICE)
untuk rincian cakupan lisensi, versi komponen, dan atribusi.

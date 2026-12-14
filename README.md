# CeliOmniAPI 0.1.1

API workbench lokal, tanpa akun dan tanpa cloud sync. UI tiga panel terinspirasi Bruno, dengan request builder dan pemeriksaan respons mirip API client pada umumnya. Ini MVP, bukan implementasi penuh PLAN.md.

Dokumentasi tambahan: [indeks docs](docs/README.md), [panduan penggunaan](docs/PANDUAN-PENGGUNA.md), [arsitektur dan API lokal](docs/ARSITEKTUR.md), [keamanan](docs/KEAMANAN.md), dan [pengembangan dan tes](docs/PENGEMBANGAN.md).

## Windows
1. Ekstrak ZIP seluruhnya, lalu buka `CeliOmniAPI.exe` pada Windows x64.
2. Biarkan jendela console terbuka selama penggunaan. Aplikasi mencoba membuka Microsoft Edge dalam mode app, lalu menggunakan browser default sebagai cadangan. Jika perlu, buka `http://127.0.0.1:47831` di browser. Untuk berhenti, tutup console atau tekan Ctrl+C di sana, kemudian tutup jendela browser.
3. File ini build lintas platform, belum diuji di Windows dan belum ditandatangani. Jika diblokir kebijakan kantor atau perangkat, jangan menonaktifkan proteksi; minta persetujuan admin atau gunakan lingkungan pengembangan yang diizinkan.

## Yang tersedia
- GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS melalui mesin lokal; respons status, waktu, ukuran, header, JSON yang dirapikan, atau teks. Respons dibatasi 2 MiB.
- Query params, headers, body, variabel non-rahasia per request, Bearer/Basic, timeout 1–60 detik, dan pembatalan. Redirect otomatis tidak aktif, sehingga status 3xx bisa diperiksa tanpa mengirim ulang kredensial.
- Koleksi dan profil environment tersimpan di browser. **Ekspor JSON** mencadangkan struktur koleksi, request, variabel non-rahasia, dan mode auth. Profil environment dan kredensial sesi berada di luar cadangan. Data lama dan cadangan JSON v1 masih bisa dibuka.
- Impor file Bruno `.bru` untuk request HTTP. Jika file memakai auth warisan, buka folder induknya supaya metadata koleksi dan folder bisa dibaca. Impor membuat salinan lokal, dan skrip dalam sumber tetap tidak dijalankan.

### Folder, HTTP, dan pengujian respons

- Pilih **Koleksi** dan isi **Folder** saat menyimpan request, misalnya `Users / Admin`. **Buka folder** membaca `bruno.json`, `collection.bru`, `folder.bru`, request `.bru`/`.http`, dan environment `.bru`. Folder bernama sama pada dua koleksi punya identitas masing-masing. Pratinjau menunjukkan file yang dilewati dan alasannya.
- **Impor file** menerima file `.http` berisi metode dan URL absolut, header, body teks/JSON, variabel `@nama = nilai`, serta beberapa request yang dipisah dengan `###`. Tab **Raw .http** menampilkan dan mengunduh request aktif. Kredensial dari Auth dan nilai profil environment tidak disertakan.
- Buat profil lewat **Kelola** di sebelah **Environment** atau impor file environment Postman. Environment yang berasal dari folder Bruno ditawarkan saat koleksi itu dipilih. Urutan prioritas dari rendah ke tinggi adalah koleksi → environment aktif → folder induk sampai folder terdekat → **Vars** request. Di bawah URL, aplikasi menunjukkan asal nilai yang terpilih.
- **Pengaturan koleksi** membuka editor variabel dan auth koleksi atau folder. Pada request, pilih **Warisi dari induk**, **Tidak ada**, **Bearer Token**, atau **Basic Auth**. Tab **Auth** memperlihatkan sumber auth. Kredensial yang diisi untuk sumber warisan dapat dipakai kembali oleh request lain yang memakai sumber yang sama selama halaman terbuka. Restart atau muat ulang halaman untuk mengakhiri sesi kredensial.
- Tab **Assert** mengecek status HTTP, durasi dalam milidetik, header, atau body JSON. Contoh `status == 200`, `body.items[0].id isDefined`, `headers.content-type contains "application/json"`, dan `duration < 500`. Hasil muncul di tab **Assert** pada panel respons.
- Tab **Timeline** menampilkan waktu koneksi, request terkirim, byte pertama, dan respons selesai. Tema terang, gelap, dan sistem tersedia di header.

### Impor Postman
- Di Postman, ekspor koleksi sebagai **Collection v2.1 JSON**, tanpa kredensial. Buka **Impor** di CeliOmniAPI lalu pilih file tersebut. Impor menampilkan jumlah item yang didukung dan yang dilewati sebelum disimpan; tidak menjalankan request atau menulis file sumber.
- Mendukung hierarki folder, variabel default koleksi, URL mentah dengan query aktif, header aktif, body raw, serta mode auth Basic, Bearer, dan No Auth pada koleksi, folder, atau request. Referensi variabel auth dapat muncul sebagai petunjuk, dan nilai kredensial diisi melalui tab **Auth** saat diperlukan.
- Pratinjau melaporkan request dengan skrip aktif, mode auth yang belum didukung, body selain raw, atau parameter URL nonaktif. Dukungan file koleksi saat ini mencakup Postman v2.1 JSON dan folder Bruno `.bru`. Postman v3 Local View dan Bruno OpenCollection YAML belum didukung.

## Keamanan dan batas
Gunakan tab Auth atau pengaturan induk untuk Bearer atau Basic. Username, token, dan password yang diisi di sana hanya hidup di memori halaman. Impor menyaring variabel yang ditandai rahasia, nama kredensial umum, dan referensi auth yang dikenali pada ruang lingkup impor. Jangan masukkan rahasia di Body, URL, Params, Headers, atau Vars. Pakai HTTPS untuk kredensial. Hanya kirim ke endpoint yang berhak Anda akses. Mesin lokal hanya menerima koneksi melalui loopback dan memeriksa Origin serta token sesi lokal.

## Build dari source
Butuh Go 1.23 atau lebih baru. Parser Go YAML ikut dikompilasi ke executable.
```sh
go build -buildvcs=false -trimpath -o CeliOmniAPI .
./CeliOmniAPI
```
Cross-build dari Linux/macOS untuk Windows x64:
```sh
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -o CeliOmniAPI.exe .
```
Di Windows, jalankan versi hasil build lokal dengan PowerShell.

```powershell
go build -o .\dist\CeliOmniAPI.exe .
.\dist\CeliOmniAPI.exe
```

## Struktur frontend

```text
app/
├── layout.html    # Dokumen HTML, stylesheet, dan urutan pemuatan skrip
├── page.html      # Komposisi halaman workspace
├── page.js        # Inisialisasi workspace
├── components/    # Koleksi, editor, tab, auth, respons, dan dialog
├── lib/           # Parser impor, penyimpanan lokal, dan logika bersama
└── styles/        # Tema, tata letak, dan gaya panel
```

Go menyematkan folder `app/` ke executable dan merender template HTML. Frontend memakai JavaScript browser dan CSS. Node hanya diperlukan saat menjalankan tes JavaScript.

## Pengujian

- `go test ./...` menguji server lokal.
- `node tests/collections.test.cjs` menguji impor, prioritas variabel, dan auth warisan dengan fixture dummy.
- `node tests/imports.playwright.cjs` menjalankan impor Postman dan Bruno di Chromium hingga request diterima server dummy di loopback. Siapkan Playwright untuk Node dan build executable ke `dist/`. Gunakan `CHROMIUM` untuk memilih browser terpasang dan `CELI_APP` untuk memilih lokasi binary.

## Params, Headers, dan Globals

- Query Params tersinkron dua arah dengan URL. Checkbox menentukan baris yang dikirim. URL dengan path seperti `/users/:id` menampilkan tabel Path Variables dan pratinjau URL.
- Request Headers memakai baris Key, Value, dan Description. Header yang aktif dikirim dengan request dan bisa memiliki nama berulang.
- **Bulk Edit** di Params dan Headers menerima satu pasangan per baris, seperti `page: 2` atau `Accept: application/json`. Params juga menerima `page=2`. Awali baris dengan `//` untuk menonaktifkannya. Saat semua baris valid, tabel dan URL langsung mengikuti perubahan query.
- Buka **Globals** untuk mengisi variabel non-rahasia yang tersedia di seluruh workspace. Urutan dari prioritas terendah ialah global, koleksi, environment, folder, request, lalu variabel sementara dari skrip.

## Skrip request dan respons

Tab **Pre-request** menjalankan JavaScript sebelum request dibentuk. Tab **Tests** berjalan setelah respons diterima. Hasil `pm.test` dan `console.log` tersedia di tab **Skrip** pada panel respons.

```javascript
// Pre-request
pm.variables.set('page', 2);
pm.request.headers.upsert({key: 'X-Client', value: 'CeliOmniAPI'});

// Tests
pm.test('Status 200', () => pm.response.to.have.status(200));
pm.globals.set('lastStatus', pm.response.code);
```

Runtime menyediakan bagian dari API `pm`, termasuk variabel, header request, akses status dan body respons, serta assertion dasar. Setiap skrip berjalan dalam worker terisolasi dengan batas 2 detik dan akses jaringan diblokir.

## Menu workspace

| Menu | Alur lokal |
| --- | --- |
| Collections | Buat koleksi, impor Postman atau Bruno, atur folder, dan jalankan request tersimpan. |
| Environments | Lihat profil, buat atau edit variabel, lalu aktifkan untuk request. |
| Documents | Impor, edit, pratinjau Markdown dasar, dan unduh dokumen. |
| Specs | Impor atau edit OpenAPI 3.x dan Swagger 2.0 dalam JSON atau YAML (`.yaml` atau `.yml`), lihat operasi, lalu buat koleksi dari operasi HTTP. |
| Mocks | Simpan contoh rute JSON dan jalankan endpoint HTTP di loopback. Rute yang berjalan berakhir saat proses aplikasi ditutup. |
| Datasets | Impor CSV atau array objek JSON, lihat pratinjau, lalu pilih dataset di Collection Runner. Setiap baris menjadi satu iterasi. |
| Toolsets | Definisikan nama, deskripsi, input schema, dan respons dummy untuk tool. Uji argumen objek JSON di editor. |
| Flows | Susun request tersimpan, ubah urutan, dan teruskan nilai `status` atau `body.id` ke langkah berikutnya. |

Untuk mock, gunakan path dan metode yang sama dengan konfigurasi. Tombol **Perbarui mock** menerbitkan rute yang sedang diedit. Untuk flow, isi **Simpan ke variabel** dan **Ambil dari** pada langkah sumber, lalu gunakan `{{namaVariabel}}` pada langkah berikutnya.

Untuk membuat koleksi dari YAML, buka **Specs → Impor file**, pilih satu dokumen OpenAPI, lalu klik **Buat koleksi** setelah daftar operasi tampil. **Unduh** menyimpan teks YAML asli dari editor.

## Impor cURL dan Code Snippet

- Paste `curl` atau `curl.exe` ke kolom **URL request**. Snippet Bash, Windows CMD, dan PowerShell dapat mengisi draft dari method, query, header, timeout, Basic/Bearer, serta body inline JSON, form-urlencoded, atau multipart.
- Klik **Code** pada editor untuk menghasilkan dan menyalin cURL Bash, cURL PowerShell, JavaScript Fetch, Python, atau Go dari draft aktif. Header dan parameter kredensial disamarkan secara default. Centang **Sertakan kredensial** bila perlu menyalin nilai asli.
- Paste dan pembuatan snippet bekerja secara lokal. Request baru dikirim setelah Anda memilih **Kirim**. Untuk opsi yang menunjuk ke file, masukkan isi body secara terpisah.

## Berikutnya

1. Editor koleksi dua arah untuk file `.bru`/`.http`, deteksi konflik, integrasi Git, dan penyimpanan kredensial OS.
2. Collection Runner, CLI untuk CI, serta dukungan GraphQL, OpenAPI, mock, dan protokol lain.
3. Sandbox skrip, aplikasi desktop native, ekstensi VS Code, web mandiri, dan sinkronisasi.

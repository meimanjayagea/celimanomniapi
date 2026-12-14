# Panduan penggunaan

## Menjalankan aplikasi

Jalankan binary CeliOmniAPI yang sesuai sistem operasi. Secara default aplikasi mendengarkan pada `http://127.0.0.1:47831` dan mencoba membuka browser. Jika browser tidak terbuka, masukkan URL tersebut secara manual. Untuk menutup aplikasi, hentikan proses server (misalnya `Ctrl+C` di terminal).

Server hanya menerima alamat bind loopback `127.0.0.1`. Jangan mengubahnya agar dapat diakses dari jaringan; opsi `-listen` hanya menerima host loopback tersebut.

## Membuat dan mengirim request

1. Isi nama, metode, dan URL absolut `http://` atau `https://`.
2. Tambahkan query params, headers, body, serta timeout melalui tab request. Metode yang didukung: GET, POST, PUT, PATCH, DELETE, HEAD, dan OPTIONS.
3. Jika perlu, pilih autentikasi di tab **Auth** dan masukkan kredensial di sana.
4. Tekan **Kirim**. Tombol berubah menjadi **Batalkan** selama request berjalan.
5. Periksa status, body, headers, durasi, timeline, assertion, atau hasil skrip pada panel respons.

Response body dibatasi 2 MiB. Jika lebih besar, respons dipotong dan ditandai. Timeout request dapat diatur dari 1 hingga 60 detik. Redirect tidak diikuti otomatis, sehingga respons 3xx tetap dapat diperiksa.

### Path dan query

- Query params dapat diedit pada URL atau tabel Params. Baris yang tidak aktif tidak dikirim.
- Path seperti `/users/:id` dapat menggunakan tabel Path Variables.
- Variabel ditulis sebagai `{{nama}}`. Nilainya di-encode sesuai konteks URL saat request dibentuk.
- Bulk Edit menerima satu pasangan per baris; gunakan `//` di awal baris untuk menonaktifkannya.
- Tab **Raw .http** menampilkan dan mengunduh representasi request. Kredensial Auth dan nilai profil environment tidak dimasukkan.

## Menyimpan request dan mengelola variabel

Pilih atau buat koleksi, lalu isi **Folder** untuk menyimpan request dalam hierarki. Pengaturan koleksi dan folder dapat berisi variabel serta konfigurasi auth yang diwariskan.

Urutan variabel dari prioritas terendah ke tertinggi:

1. Globals
2. Variabel koleksi
3. Environment aktif
4. Variabel folder, dari induk ke folder terdekat
5. Vars pada request
6. Variabel sementara dari skrip

Nilai dengan prioritas lebih tinggi menimpa nilai dengan nama sama. UI menampilkan sumber variabel yang dipakai untuk URL. Environment yang terikat ke koleksi hanya tersedia ketika koleksi tersebut dipilih.

Autentikasi yang tersedia di UI meliputi No Auth, Bearer, Basic, API Key, OAuth 2.0 Client Credentials, OAuth 2.0 Authorization Code dengan PKCE, dan Digest. Dukungan impor format eksternal dapat lebih terbatas daripada dukungan UI. Kredensial untuk auth dimasukkan melalui tab **Auth**; jangan menyimpan kredensial sebagai variabel biasa.

## Mengimpor dan mengekspor

- **Postman:** ekspor sebagai Collection v2.1 JSON lalu gunakan dialog Impor. Pratinjau menghitung item yang didukung dan dilewati. Request berskrip tidak dijalankan saat impor.
- **Bruno:** impor file `.bru` atau buka folder koleksi agar metadata, folder, request, dan environment dapat dikenali. File yang tidak didukung dicantumkan di pratinjau.
- **HTTP:** impor file `.http` dengan metode, URL absolut, header, body teks, variabel `@nama = nilai`, dan request yang dipisahkan `###`.
- Impor spesifikasi OpenAPI 3.x atau Swagger 2.0 tersedia dari menu Specs dalam JSON atau YAML. Operasi HTTP yang didukung dapat dijadikan request koleksi.

Ekspor koleksi adalah cadangan struktur request dan variabel non-rahasia yang didukung. Profil environment dan kredensial sesi tidak termasuk. Simpan file ekspor dengan perlindungan yang sesuai dan uji proses pemulihan sebelum menghapus data sumber.

## Resource workspace

- **Documents:** simpan dan pratinjau Markdown dasar.
- **Specs:** baca OpenAPI 3.x/Swagger 2.0 dan buat koleksi dari operasi HTTP.
- **Mocks:** definisikan rute JSON atau teks, lalu terbitkan endpoint mock sementara di server lokal.
- **Datasets:** impor CSV atau array objek JSON untuk digunakan sebagai iterasi Collection Runner.
- **Toolsets:** uji argumen objek JSON terhadap schema sederhana dan tampilkan respons contoh; ini tidak menjalankan tool eksternal.
- **Flows:** jalankan request tersimpan berurutan dan teruskan nilai status atau body ke langkah berikutnya.
- **Collection Runner:** jalankan request koleksi berurutan, satu kali atau untuk setiap baris dataset. Proses dapat dibatalkan.

Resource dan workspace disimpan pada profil browser lokal. Mock yang sedang berjalan berada di memori proses dan berhenti ketika aplikasi ditutup.

## Skrip dan assertion

Tab Assert mendukung ekspresi seperti:

```text
status == 200
duration < 500
headers.content-type contains "application/json"
body.items[0].id isDefined
```

Assertion status dan durasi menggunakan angka. Untuk `body.*`, body harus berupa JSON yang utuh.

Pre-request dan Tests menjalankan subset API `pm.*` di worker terisolasi. Skrip dapat mengelola variabel, beberapa header request, assertion dasar, dan log. Batas waktu eksekusi skrip adalah 2 detik. Akses jaringan dan filesystem tidak disediakan oleh runtime skrip. Skrip yang diimpor tidak otomatis dijalankan; tinjau skrip sebelum mengaktifkannya.

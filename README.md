# CeliOmniAPI 0.1.0

API workbench lokal, tanpa akun dan tanpa cloud sync. UI tiga panel terinspirasi Bruno, dengan request builder dan pemeriksaan respons mirip API client pada umumnya. Ini MVP, bukan implementasi penuh PLAN.md.

## Windows
1. Ekstrak ZIP seluruhnya, lalu buka `CeliOmniAPI.exe` pada Windows x64.
2. Biarkan jendela console terbuka selama penggunaan. Aplikasi mencoba membuka Microsoft Edge dalam mode app, lalu menggunakan browser default sebagai cadangan. Jika perlu, buka `http://127.0.0.1:47831` di browser. Untuk berhenti, tutup console atau tekan Ctrl+C di sana, kemudian tutup jendela browser.
3. File ini build lintas platform, belum diuji di Windows dan belum ditandatangani. Jika diblokir kebijakan kantor atau perangkat, jangan menonaktifkan proteksi; minta persetujuan admin atau gunakan lingkungan pengembangan yang diizinkan.

## Yang tersedia
- GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS melalui mesin lokal; respons status, waktu, ukuran, header, JSON yang dirapikan, atau teks. Respons dibatasi 2 MiB.
- Query params, headers, body, variabel non-rahasia per request, Bearer/Basic, timeout 1–60 detik, dan pembatalan. Redirect otomatis tidak aktif, sehingga status 3xx bisa diperiksa tanpa mengirim ulang kredensial.
- Koleksi lokal di penyimpanan profil browser. Ekspor JSON untuk cadangan atau Git. Mengganti profil browser, menghapus data browser, atau mengganti port membuat koleksi tidak langsung terlihat; impor cadangan JSON jika diperlukan.
- Impor satu file Bruno `.bru` subset HTTP (meta, metode, headers, query, body JSON/teks, tanpa auth warisan). Impor bersifat satu arah dan file sumber tidak disentuh; blok di luar subset ditolak. Tidak ada eksekusi skrip.

## Keamanan dan batas
Gunakan tab Auth untuk Bearer atau Basic; token/password tab ini tidak disimpan atau ikut ekspor. Jangan masukkan rahasia di Body, URL, Params, Headers atau Vars. Penyaringan nama parameter bukan deteksi rahasia yang lengkap. Pakai HTTPS untuk kredensial. Hanya kirim ke endpoint yang berhak Anda akses. Mesin lokal hanya menerima koneksi melalui loopback dan memeriksa Origin serta token sesi lokal. Belum memakai OS Keychain; belum ada update otomatis atau dukungan browser cloud. Jangan mengekspos port ini ke jaringan.

## Build dari source
Butuh Go 1.23 atau lebih baru, tanpa dependensi pihak ketiga:
```sh
go build -buildvcs=false -trimpath -o CeliOmniAPI .
./CeliOmniAPI
```
Cross-build dari Linux/macOS untuk Windows x64:
```sh
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -o CeliOmniAPI.exe .
```
Uji browser opsional dari Linux: build binary lokal, lalu jalankan `python3 tests/browser.py` dengan Playwright Python dan Chromium. Gunakan fixture lokal, bukan API produksi.

## Berikutnya
1. CLI runner deterministik untuk koleksi CI dan fixture kompatibilitas berformat teks.
2. Editor folder .bru/.http dengan deteksi konflik, serta import Postman. Tambah tab GraphQL dan mock OpenAPI setelah REST stabil.
3. VS Code, web, protokol lain, scripting terbatas, dan sync sebagai milestone terpisah.

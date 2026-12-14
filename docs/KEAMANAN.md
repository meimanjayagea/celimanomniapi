# Keamanan dan batasan

Dokumen ini menjelaskan proteksi yang ada di implementasi, bukan sertifikasi keamanan atau janji bahwa aplikasi aman untuk setiap lingkungan. Gunakan hanya endpoint yang Anda berhak akses.

## Batas jaringan

- Server UI hanya bind ke `127.0.0.1`; permintaan ke host yang tidak cocok ditolak.
- Endpoint internal yang mengubah atau mengirim data memeriksa `Origin` dan token sesi acak yang dibuat saat aplikasi mulai.
- Request target keluar dibuat oleh backend Go. Aplikasi dapat menghubungi URL HTTP(S) yang dimasukkan pengguna; validasi loopback server tidak membatasi tujuan request target.
- Redirect tidak diikuti. Ini mencegah kredensial otomatis diteruskan ke host redirect.
- Transport tidak menggunakan proxy sistem. Rencanakan akses jaringan dan inspeksi TLS sesuai kebijakan lingkungan Anda.
- Jangan mengekspos listener dengan port forwarding, reverse proxy, atau perubahan kode bind ke interface jaringan.

## Kredensial dan data lokal

- Masukkan token, password, API key, dan kredensial OAuth melalui tab Auth, bukan URL, body, Params, Headers, Vars, atau globals.
- Nilai kredensial Auth disimpan di memori halaman dan tidak ikut ekspor koleksi. Muat ulang halaman atau tutup sesi untuk menghapusnya.
- Koleksi, variabel non-rahasia, profil environment, globals, dan resource disimpan oleh `localStorage` browser. `localStorage` tidak dienkripsi oleh aplikasi dan dapat dibaca oleh profil browser atau proses lokal yang memiliki akses ke profil tersebut.
- Impor menyaring sejumlah nama variabel sensitif, penanda secret, dan referensi auth yang dikenali. Penyaringan bukan pengganti pemeriksaan file impor.
- Jangan menyimpan data sensitif dalam koleksi atau file ekspor. Berkas cadangan mengandung data workspace non-rahasia dan perlu diperlakukan sesuai kebijakan Anda.

## Skrip

Skrip berjalan dalam iframe sandbox dan worker dengan kebijakan keamanan konten yang membatasi koneksi, serta batas waktu eksekusi 2 detik. Runtime hanya menyediakan subset API `pm.*`; tidak ada jaminan kompatibilitas penuh dengan Postman/Bruno. Skrip yang diimpor tidak otomatis dijalankan. Tetap tinjau skrip sebelum eksekusi dan jangan menganggap sandbox sebagai batas keamanan sempurna terhadap kode berbahaya.

## Penggunaan yang disarankan

1. Gunakan binary dari sumber yang Anda percaya dan perbarui dari distribusi tepercaya.
2. Gunakan HTTPS untuk endpoint yang menerima kredensial.
3. Uji impor dan ekspor dengan fixture non-rahasia terlebih dahulu.
4. Hindari memasukkan secret ke body/header/URL manual karena dapat tersimpan di workspace.
5. Jangan gunakan listener lokal bersama atau membuka aksesnya ke jaringan.
6. Periksa file `.bru`, `.http`, JSON, YAML, dan skrip sebelum mengimpor atau menggunakannya.

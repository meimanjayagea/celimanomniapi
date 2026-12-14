# Dokumentasi CeliOmniAPI

CeliOmniAPI adalah API workbench yang berjalan sebagai server lokal dan menyajikan antarmuka dari browser. Dokumen ini melengkapi [README utama](../README.md), yang tetap menjadi ringkasan fitur dan panduan cepat.

## Mulai di sini

- [Panduan penggunaan](PANDUAN-PENGGUNA.md) — request, koleksi, variabel, autentikasi, impor, resource, dan ekspor.
- [Arsitektur dan API lokal](ARSITEKTUR.md) — komponen aplikasi, alur request, dan endpoint internal.
- [Keamanan dan batasan](KEAMANAN.md) — lokasi data, kredensial, sandbox skrip, dan penggunaan yang aman.
- [Pengembangan dan pengujian](PENGEMBANGAN.md) — prasyarat, build, tes, serta peta direktori.
- [Roadmap kompatibilitas Postman](../POSTMAN-ROADMAP.md) — rencana fitur, bukan jaminan dukungan saat ini.

## Gambaran singkat

- Backend Go memulai server HTTP yang hanya bind ke `127.0.0.1`.
- Frontend HTML, CSS, dan JavaScript disematkan ke binary.
- Data workspace disimpan di `localStorage` browser; aplikasi tidak menyediakan sinkronisasi cloud.
- Request API dikirim backend Go dari mesin pengguna. Redirect HTTP tidak diikuti otomatis.
- Fitur yang disebut sebagai subset atau MVP memiliki batas dukungan; periksa catatan pada panduan sebelum mengandalkannya.

## Menjaga dokumentasi tetap akurat

README dan dokumen ini menjelaskan perilaku implementasi saat ini. Untuk perubahan fitur, perbarui bagian yang terkait dan jalankan tes yang mencakup alur tersebut. Roadmap menyatakan rencana dan tidak boleh dipakai sebagai daftar fitur yang sudah tersedia.

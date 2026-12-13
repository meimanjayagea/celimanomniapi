# CeliOmniAPI: roadmap kompatibilitas Postman

Tujuan: menggantikan alur kerja praktis, bukan menjanjikan salinan identik atau kompatibilitas 100%. Aplikasi inti tetap lokal tanpa akun. Fitur tim dan cloud, bila dibangun, menjadi layanan opsional.

| Milestone | Cakupan | Syarat selesai |
|---|---|---|
| 0.1.1 (ada) | Import Postman Collection v2.1 subset HTTP | Impor menampilkan jumlah didukung/dilewati; tidak menjalankan skrip atau mengirim request; variabel tidak disalin. |
| Kompatibilitas request | Folder asli, environment dan precedence variabel, cURL, OpenAPI, multipart/form, API Key, OAuth 2.0/PKCE, cookie jar, mTLS, penyimpanan secret OS | Fixture per bentuk request; kredensial tidak masuk ke ekspor, riwayat, atau log; impor yang belum setara memberi alasan. |
| Pengujian lokal & CI | Collection Runner dengan fixture CSV/JSON lokal, assertion deklaratif, laporan JUnit/JSON, CLI, exit code konsisten | Pipeline dummy lulus/gagal sesuai fixture serta dapat dibatalkan. Jalankan hanya koleksi yang dipilih pengguna terhadap endpoint berizin. |
| Scripting | Dukungan subset API `pm.*` yang terdokumentasi; trust dan isolasi script | Skrip dari impor nonaktif; default tanpa akses filesystem, proses, jaringan, atau secret; batas waktu dan memori diuji sebelum rilis. Tidak menjanjikan kompatibilitas sandbox 1:1. |
| Desain & protokol | OpenAPI docs, mock lokal, contoh tersimpan, GraphQL, lalu WebSocket/gRPC/SSE | Mock hanya bind loopback secara default. Tiap protokol punya tes koneksi dan parsing lokal terpisah. |
| Opsional: tim & hosted | Share workspace, sinkronisasi, peran, audit, monitor terjadwal, hosted mock, dokumentasi terbit | Ada autentikasi, izin ruang kerja, pemisahan tenant, perlindungan secret, kuota dan audit sebelum digunakan dengan data asli. |
| Opsional: fitur enterprise | Workflow visual, Integrations, SSO/SCIM, governance, dan katalog privat | Tentukan kebutuhan organisasi; integrasi dengan layanan vendor bukan bagian dari desktop. Tidak bergantung pada layanan proprietary Postman. |

Format yang diutamakan untuk migrasi pertama adalah **ekspor Collection v2.1 JSON**, bukan format v3 Local View. Simpan parser berdasarkan format/versi supaya keduanya dapat diuji terpisah.

Rujukan: [Ekspor koleksi Postman](https://learning.postman.com/docs/getting-started/importing-and-exporting/exporting-data), [Collection Runner](https://learning.postman.com/docs/tests-and-scripts/running-collections/intro-to-collection-runs/configure-collection-run), [Perbedaan format Newman/CLI](https://learning.postman.com/docs/reference/newman-cli/migrate-to-postman-cli), dan [Monitor](https://learning.postman.com/docs/monitoring-your-api/setting-up-monitor).

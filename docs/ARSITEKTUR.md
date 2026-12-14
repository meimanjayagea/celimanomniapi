# Arsitektur dan API lokal

## Komponen

```text
Browser
  ├─ HTML/CSS/JavaScript dari / dan /assets/*
  ├─ localStorage untuk workspace, globals, dan resource
  └─ fetch ke API internal pada origin lokal
       └─ Go HTTP server (127.0.0.1)
            ├─ request HTTP keluar ke API target
            ├─ konversi YAML OpenAPI ke JSON
            ├─ callback dan pertukaran OAuth 2.0
            └─ registry mock in-memory
```

- [`main.go`](../main.go) memvalidasi konfigurasi listener, membuat token sesi acak, membangun mux, dan menangani request HTTP keluar.
- [`frontend.go`](../frontend.go) menyajikan template dan asset dari filesystem yang disematkan.
- [`specs.go`](../specs.go) memvalidasi dan mengonversi satu dokumen YAML menjadi representasi JSON.
- [`mocks.go`](../mocks.go) mengelola rute mock sementara dalam memori.
- `app/lib/` berisi penyimpanan workspace, parser, request builder, dan sesi skrip.
- `app/components/` berisi logika UI yang dikelompokkan berdasarkan fitur; `app/styles/` berisi CSS.

Browser menyimpan koleksi dan resource. Ketika pengguna mengirim request, frontend membentuk payload dan mengirimnya ke server lokal; backend Go membuat request target dan mengembalikan status, headers, body yang dibatasi, durasi, dan timeline.

## Endpoint internal

Endpoint berikut adalah API internal UI, bukan API publik atau kontrak stabil untuk integrasi pihak ketiga. Endpoint terlindungi membutuhkan header `Origin` yang cocok dengan origin server aktif dan header `X-Celi-Token` dari halaman aplikasi.

| Endpoint | Fungsi |
| --- | --- |
| `GET /` | Render workspace dan menyuntikkan token sesi ke halaman. |
| `GET /assets/*.js`, `GET /assets/*.css` | Menyajikan asset frontend yang disematkan. |
| `GET /script-sandbox` | Menyajikan halaman sandbox skrip dengan CSP khusus. |
| `POST /api/request` | Mengirim request HTTP(S) sesuai payload JSON. Menerima hanya metode yang didukung dan timeout 1–60 detik. |
| `POST /api/specs/yaml` | Mengubah satu dokumen YAML menjadi JSON; input dan hasil dibatasi 2 MiB. |
| `POST /api/oauth2/token-cc` | Menukar Client Credentials dengan access token. |
| `POST /api/oauth2/state` | Membuat state sementara untuk alur Authorization Code. |
| `GET /api/oauth2/wait?state=...` | Menunggu callback OAuth untuk state yang masih valid. |
| `GET /api/oauth2/callback` | Menerima authorization code atau error dari penyedia OAuth. |
| `POST /api/oauth2/token-code` | Menukar authorization code dan PKCE verifier dengan access token. |
| `GET /api/mocks/{id}` | Membaca status dan rute mock untuk ID tersebut. |
| `POST /api/mocks/{id}` | Menerbitkan 1–200 rute mock yang divalidasi. |
| `DELETE /api/mocks/{id}` | Menghentikan dan menghapus rute mock dengan ID tersebut. |
| `GET` atau metode terkait `/mocks/{id}/{path}` | Menyajikan rute mock yang telah diterbitkan. |

Semua payload request internal memiliki batas ukuran. Respons target dibatasi 2 MiB. Redirect tidak diikuti, dan transport request menonaktifkan penggunaan proxy.

## Payload request

`POST /api/request` memakai JSON dengan field utama berikut:

```json
{
  "method": "GET",
  "url": "https://api.example.test/items",
  "headerEntries": [["Accept", "application/json"]],
  "body": "",
  "timeout": 15,
  "authMode": "none"
}
```

`headers` (map) masih diterima; `headerEntries` mempertahankan pasangan header berulang. Mode auth internal yang ditangani backend mencakup `none`, `bearer`, `basic`, `api-key-header`, `api-key-query`, dan `digest`. Token OAuth yang didapat UI dikirim sebagai Bearer. Jangan menganggap format payload ini sebagai API publik yang stabil.

## Konfigurasi proses

- `-listen` default `127.0.0.1:47831`; port `0` memilih port bebas dan dipakai oleh tes.
- `-no-open` mencegah aplikasi mencoba membuka browser.
- Host selain `127.0.0.1` ditolak saat startup.
- Binary mencetak URL listener ke stdout saat siap.

Mock dan state callback OAuth disimpan dalam memori proses. Tidak ada database server atau layanan sinkronisasi cloud.

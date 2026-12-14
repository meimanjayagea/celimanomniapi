# Pengembangan dan pengujian

## Prasyarat

- Go 1.23 atau lebih baru.
- Node.js untuk tes JavaScript.
- Tes browser memerlukan modul Playwright untuk Node serta Chromium.

## Build dan jalankan

Pada Windows PowerShell:

```powershell
go build -buildvcs=false -trimpath -o .\dist\CeliOmniAPI.exe .
.\dist\CeliOmniAPI.exe -no-open
```

Server mencetak URL lokal saat siap. Untuk build di sistem lain:

```sh
go build -buildvcs=false -trimpath -o CeliOmniAPI .
./CeliOmniAPI -no-open
```

Frontend disematkan ke binary Go melalui `go:embed`; perubahan `app/` memerlukan build ulang.

## Menjalankan tes

```sh
go test ./...
node tests/collections.test.cjs
```

Tes browser menguji impor dan alur UI dengan browser Chromium:

```sh
go build -o dist/CeliOmniAPI.exe .
node tests/imports.playwright.cjs
```

Pada Windows, bila binary tidak berada di lokasi default, setel variabel lingkungan sebelum menjalankan tes:

```powershell
$env:CELI_APP = (Resolve-Path .\dist\CeliOmniAPI.exe).Path
node .\tests\imports.playwright.cjs
```

`CELI_PLAYWRIGHT_MODULE` dapat menunjuk ke modul Playwright Node yang dipakai tes. `CHROMIUM` memilih binary Chromium jika lokasi otomatis tidak sesuai. Tes browser menjalankan aplikasi dan server fixture di loopback; gunakan build lokal, bukan endpoint produksi.

## Peta direktori

```text
.
├── main.go                 # Startup server dan request HTTP keluar
├── frontend.go             # Template dan asset embedded
├── specs.go                # Parser YAML OpenAPI
├── mocks.go                # Registry mock in-memory
├── main_test.go            # Tes unit/integrasi backend
├── app/
│   ├── components/         # Komponen UI
│   ├── lib/                # State, parser, request, dan utilitas
│   ├── styles/             # CSS
│   └── *.html, page.js     # Template dan entry point frontend
├── tests/                  # Tes Node.js dan browser
└── docs/                   # Dokumentasi proyek
```

## Praktik perubahan

- Ikuti pola file dan format yang sudah ada; frontend tidak memakai bundler.
- Tambahkan tes terarah untuk perilaku baru atau bug yang diperbaiki.
- Jangan memasukkan kredensial riil ke fixture. Gunakan nilai dummy.
- Jalankan tes terdekat dengan perubahan, lalu `go test ./...` dan tes browser bila perubahan menyentuh alur UI yang dicakup olehnya.
- Perbarui dokumentasi fitur dan batas dukungan ketika perilaku produk berubah.

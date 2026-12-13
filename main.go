package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed ui/*
var ui embed.FS

type Request struct {
	Method   string            `json:"method"`
	URL      string            `json:"url"`
	Headers  map[string]string `json:"headers"`
	Body     string            `json:"body"`
	Timeout  int               `json:"timeout"`
	AuthMode string            `json:"authMode"`
	AuthUser string            `json:"authUser"`
	Secret   string            `json:"secret"`
}
type Result struct {
	Status    string      `json:"status"`
	Duration  int64       `json:"duration"`
	Headers   http.Header `json:"headers"`
	Body      string      `json:"body"`
	Bytes     int         `json:"bytes"`
	Truncated bool        `json:"truncated"`
	Timeline  []Timing    `json:"timeline"`
}

type Timing struct {
	Phase string `json:"phase"`
	MS    int64  `json:"ms"`
}

var methods = map[string]bool{"GET": true, "POST": true, "PUT": true, "PATCH": true, "DELETE": true, "HEAD": true, "OPTIONS": true}

const limit = 2 << 20

var transport = func() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.Proxy = nil
	return t
}()

func exchange(ctx context.Context, in Request) (Result, error) {
	if !methods[in.Method] {
		return Result{}, errors.New("Metode HTTP tidak didukung.")
	}
	u, err := url.Parse(in.URL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil {
		return Result{}, errors.New("Masukkan URL HTTP(S) tanpa username/password di URL.")
	}
	if in.Timeout < 1 || in.Timeout > 60 {
		return Result{}, errors.New("Timeout harus antara 1 dan 60 detik.")
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(in.Timeout)*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, in.Method, u.String(), strings.NewReader(in.Body))
	if err != nil {
		return Result{}, errors.New("Request tidak valid.")
	}
	for k, v := range in.Headers {
		if k == "" || strings.ContainsAny(k+v, "\r\n") {
			return Result{}, errors.New("Header tidak valid.")
		}
		req.Header.Set(k, v)
	}
	if strings.ContainsAny(in.Secret+in.AuthUser, "\r\n") {
		return Result{}, errors.New("Auth tidak valid.")
	}
	switch in.AuthMode {
	case "", "none":
	case "bearer":
		if in.Secret == "" {
			return Result{}, errors.New("Masukkan Bearer token.")
		}
		req.Header.Set("Authorization", "Bearer "+in.Secret)
	case "basic":
		req.SetBasicAuth(in.AuthUser, in.Secret)
	default:
		return Result{}, errors.New("Mode auth tidak valid.")
	}
	client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	start := time.Now()
	var timingMu sync.Mutex
	timeline := []Timing{{Phase: "start"}}
	record := func(phase string) {
		timingMu.Lock()
		defer timingMu.Unlock()
		timeline = append(timeline, Timing{Phase: phase, MS: time.Since(start).Milliseconds()})
	}
	trace := &httptrace.ClientTrace{
		GotConn: func(info httptrace.GotConnInfo) {
			if info.Reused {
				record("reused")
			} else {
				record("connected")
			}
		},
		WroteRequest: func(info httptrace.WroteRequestInfo) {
			if info.Err == nil {
				record("sent")
			}
		},
		GotFirstResponseByte: func() { record("first-byte") },
	}
	req = req.WithContext(httptrace.WithClientTrace(req.Context(), trace))
	resp, err := client.Do(req)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return Result{}, errors.New("Request melewati batas waktu.")
		}
		return Result{}, errors.New("Koneksi gagal. Periksa alamat, jaringan, atau sertifikat TLS.")
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return Result{}, errors.New("Respons melewati batas waktu.")
		}
		return Result{}, errors.New("Respons gagal dibaca.")
	}
	cut := len(data) > limit
	if cut {
		data = data[:limit]
	}
	timingMu.Lock()
	duration := time.Since(start).Milliseconds()
	milestones := append([]Timing(nil), timeline...)
	timingMu.Unlock()
	milestones = append(milestones, Timing{Phase: "finished", MS: duration})
	return Result{Status: resp.Status, Duration: duration, Headers: resp.Header, Body: string(data), Bytes: len(data), Truncated: cut, Timeline: milestones}, nil
}
func muxFor(host, token string) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.Error(w, "Invalid host", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; connect-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.URL.Path == "/api/request" {
			if r.Method != "POST" {
				http.Error(w, "Method not allowed", 405)
				return
			}
			if r.Header.Get("Origin") != "http://"+host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 {
				http.Error(w, "Forbidden", 403)
				return
			}
			if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
				http.Error(w, "JSON required", 415)
				return
			}
			var in Request
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit+65536))
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			if dec.Decode(&in) != nil || dec.Decode(new(any)) != io.EOF {
				w.WriteHeader(400)
				json.NewEncoder(w).Encode(map[string]string{"error": "Request JSON tidak valid atau terlalu besar."})
				return
			}
			out, err := exchange(r.Context(), in)
			if err != nil {
				w.WriteHeader(422)
				json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
				return
			}
			json.NewEncoder(w).Encode(out)
			return
		}
		if r.Method != "GET" {
			http.Error(w, "Method not allowed", 405)
			return
		}
		files := map[string][2]string{
			"/":               {"index.html", "text/html"},
			"/app.js":         {"app.js", "text/javascript"},
			"/collections.js": {"collections.js", "text/javascript"},
			"/workbench.js":   {"workbench.js", "text/javascript"},
			"/style.css":      {"style.css", "text/css"},
		}
		f, ok := files[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		b, _ := ui.ReadFile("ui/" + f[0])
		w.Header().Set("Content-Type", f[1]+"; charset=utf-8")
		if r.URL.Path == "/" {
			b = []byte(strings.Replace(string(b), "__CELI_TOKEN__", token, 1))
		}
		w.Write(b)
	})
	return mux
}
func main() {
	noOpen := flag.Bool("no-open", false, "do not launch browser")
	addr := flag.String("listen", "127.0.0.1:47831", "loopback address; set port 0 for ephemeral tests")
	flag.Parse()
	h, _, err := net.SplitHostPort(*addr)
	if err != nil || h != "127.0.0.1" {
		log.Fatal("Only 127.0.0.1 is supported.")
	}
	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatal("CeliOmniAPI tidak bisa membuka port lokal: ", err)
	}
	key := make([]byte, 32)
	if _, err = rand.Read(key); err != nil {
		log.Fatal(err)
	}
	host := ln.Addr().String()
	base := "http://" + host
	fmt.Println(base)
	if !*noOpen {
		launch(base)
	}
	srv := &http.Server{Handler: muxFor(host, hex.EncodeToString(key)), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 70 * time.Second, IdleTimeout: 30 * time.Second}
	if err = srv.Serve(ln); err != nil {
		log.Fatal(err)
	}
}
func launch(u string) {
	switch runtime.GOOS {
	case "windows":
		for _, key := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			if root := os.Getenv(key); root != "" {
				p := filepath.Join(root, "Microsoft", "Edge", "Application", "msedge.exe")
				if _, err := os.Stat(p); err == nil {
					if exec.Command(p, "--app="+u).Start() == nil {
						return
					}
				}
			}
		}
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	case "darwin":
		exec.Command("open", u).Start()
	default:
		exec.Command("xdg-open", u).Start()
	}
}

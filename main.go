package main

import (
	"context"
	"crypto/md5"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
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

type Request struct {
	Method      string            `json:"method"`
	URL         string            `json:"url"`
	Headers     map[string]string `json:"headers"`
	HeaderEntries [][2]string     `json:"headerEntries"`
	Body        string            `json:"body"`
	Timeout     int               `json:"timeout"`
	AuthMode    string            `json:"authMode"`
	AuthUser    string            `json:"authUser"`
	Secret      string            `json:"secret"`
	ApiKeyName  string            `json:"apiKeyName"`
	ApiKeyIn    string            `json:"apiKeyIn"`
}

// OAuth2 client-credentials request from frontend
type OAuth2CCReq struct {
	TokenURL     string `json:"tokenUrl"`
	ClientID     string `json:"clientId"`
	ClientSecret string `json:"clientSecret"`
	Scope        string `json:"scope"`
	Timeout      int    `json:"timeout"`
}

type OAuth2Token struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	ExpiresIn   int    `json:"expires_in,omitempty"`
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
	for _, entry := range in.HeaderEntries {
		name, value := entry[0], entry[1]
		if name == "" || strings.ContainsAny(name+value, "\r\n") {
			return Result{}, errors.New("Header tidak valid.")
		}
		req.Header.Add(name, value)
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
	case "api-key-header":
		if in.ApiKeyName == "" || in.Secret == "" {
			return Result{}, errors.New("Masukkan nama dan nilai API Key.")
		}
		req.Header.Set(in.ApiKeyName, in.Secret)
	case "api-key-query":
		if in.ApiKeyName == "" || in.Secret == "" {
			return Result{}, errors.New("Masukkan nama dan nilai API Key.")
		}
		q := req.URL.Query()
		q.Set(in.ApiKeyName, in.Secret)
		req.URL.RawQuery = q.Encode()
	case "digest":
		if in.AuthUser == "" {
			return Result{}, errors.New("Masukkan username Digest Auth.")
		}
		// First pass: get WWW-Authenticate challenge
		probeClient := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		probeReq, _ := http.NewRequestWithContext(ctx, in.Method, u.String(), nil)
		probeResp, probeErr := probeClient.Do(probeReq)
		if probeErr == nil {
			defer probeResp.Body.Close()
			io.Copy(io.Discard, probeResp.Body)
			if probeResp.StatusCode == 401 {
				challenge := probeResp.Header.Get("WWW-Authenticate")
				if digest, err := buildDigestAuth(challenge, in.Method, u.RequestURI(), in.AuthUser, in.Secret); err == nil {
					req.Header.Set("Authorization", digest)
				}
			}
		}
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
func buildDigestAuth(challenge, method, uri, user, password string) (string, error) {
	if !strings.HasPrefix(strings.ToLower(challenge), "digest ") {
		return "", errors.New("bukan Digest challenge")
	}
	params := map[string]string{}
	for _, part := range strings.Split(challenge[7:], ",") {
		part = strings.TrimSpace(part)
		idx := strings.IndexByte(part, '=')
		if idx < 0 {
			continue
		}
		key := strings.TrimSpace(part[:idx])
		val := strings.Trim(strings.TrimSpace(part[idx+1:]), `"`)
		params[key] = val
	}
	realm := params["realm"]
	nonce := params["nonce"]
	qop := params["qop"]
	nc := "00000001"
	cnonce := hex.EncodeToString(func() []byte { b := make([]byte, 8); rand.Read(b); return b }())
	h := func(s string) string { return fmt.Sprintf("%x", md5.Sum([]byte(s))) }
	ha1 := h(user + ":" + realm + ":" + password)
	ha2 := h(method + ":" + uri)
	var response string
	if strings.Contains(qop, "auth") {
		response = h(ha1 + ":" + nonce + ":" + nc + ":" + cnonce + ":auth:" + ha2)
	} else {
		response = h(ha1 + ":" + nonce + ":" + ha2)
	}
	hdr := fmt.Sprintf(`Digest username="%s", realm="%s", nonce="%s", uri="%s", response="%s"`,
		user, realm, nonce, uri, response)
	if strings.Contains(qop, "auth") {
		hdr += fmt.Sprintf(`, qop=auth, nc=%s, cnonce="%s"`, nc, cnonce)
	}
	return hdr, nil
}

func handleOAuth2CC(w http.ResponseWriter, r *http.Request, host, token string) {
	if r.Header.Get("Origin") != "http://"+host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 {
		http.Error(w, "Forbidden", 403)
		return
	}
	var req OAuth2CCReq
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF {
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": "Request JSON tidak valid."})
		return
	}
	tu, err := url.Parse(req.TokenURL)
	if err != nil || tu.Hostname() == "" || (tu.Scheme != "https" && tu.Scheme != "http") {
		w.WriteHeader(422)
		json.NewEncoder(w).Encode(map[string]string{"error": "Token URL tidak valid."})
		return
	}
	timeout := req.Timeout
	if timeout < 1 || timeout > 60 {
		timeout = 15
	}
	ctx, cancel := context.WithTimeout(r.Context(), time.Duration(timeout)*time.Second)
	defer cancel()
	form := url.Values{"grant_type": {"client_credentials"}}
	if req.Scope != "" {
		form.Set("scope", req.Scope)
	}
	tokenReq, _ := http.NewRequestWithContext(ctx, "POST", tu.String(), strings.NewReader(form.Encode()))
	tokenReq.SetBasicAuth(req.ClientID, req.ClientSecret)
	tokenReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokenReq.Header.Set("Accept", "application/json")
	client := &http.Client{Transport: transport, Timeout: time.Duration(timeout+2) * time.Second}
	resp, err := client.Do(tokenReq)
	if err != nil {
		w.WriteHeader(502)
		json.NewEncoder(w).Encode(map[string]string{"error": "Gagal menghubungi token endpoint: " + err.Error()})
		return
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 65536))
	if resp.StatusCode != 200 {
		w.WriteHeader(502)
		json.NewEncoder(w).Encode(map[string]string{"error": "Token endpoint error " + resp.Status + ": " + string(body)})
		return
	}
	var tok OAuth2Token
	if json.Unmarshal(body, &tok) != nil || tok.AccessToken == "" {
		w.WriteHeader(502)
		json.NewEncoder(w).Encode(map[string]string{"error": "Respons token tidak valid."})
		return
	}
	json.NewEncoder(w).Encode(tok)
}

// OAuth2 Authorization Code — state store (in-memory, per server lifetime)
var oauth2States sync.Map // state string -> redirect chan

func handleOAuth2Callback(w http.ResponseWriter, r *http.Request) {
	code := r.URL.Query().Get("code")
	state := r.URL.Query().Get("state")
	errParam := r.URL.Query().Get("error")
	if state == "" {
		http.Error(w, "Missing state", 400)
		return
	}
	val, ok := oauth2States.LoadAndDelete(state)
	if !ok {
		http.Error(w, "Unknown or expired state", 400)
		return
	}
	ch := val.(chan string)
	if errParam != "" {
		ch <- "error:" + errParam
	} else {
		ch <- code
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write([]byte(`<!doctype html><html><head><title>CeliOmniAPI Auth</title></head><body style="font-family:system-ui;padding:40px;background:#111;color:#eee"><h2>✓ Autentikasi berhasil</h2><p>Kembali ke CeliOmniAPI. Tab ini bisa ditutup.</p><script>window.close()</script></body></html>`))
}

func handleOAuth2Code(w http.ResponseWriter, r *http.Request, host, token string) {
	if r.Header.Get("Origin") != "http://"+host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 {
		http.Error(w, "Forbidden", 403)
		return
	}
	var req struct {
		TokenURL     string `json:"tokenUrl"`
		ClientID     string `json:"clientId"`
		ClientSecret string `json:"clientSecret"`
		Code         string `json:"code"`
		RedirectURI  string `json:"redirectUri"`
		CodeVerifier string `json:"codeVerifier"`
		Timeout      int    `json:"timeout"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF {
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": "Request JSON tidak valid."})
		return
	}
	timeout := req.Timeout
	if timeout < 1 || timeout > 60 {
		timeout = 30
	}
	ctx, cancel := context.WithTimeout(r.Context(), time.Duration(timeout)*time.Second)
	defer cancel()
	form := url.Values{
		"grant_type":   {"authorization_code"},
		"code":         {req.Code},
		"redirect_uri": {req.RedirectURI},
		"client_id":    {req.ClientID},
	}
	if req.CodeVerifier != "" {
		form.Set("code_verifier", req.CodeVerifier)
	}
	tokenReq, _ := http.NewRequestWithContext(ctx, "POST", req.TokenURL, strings.NewReader(form.Encode()))
	if req.ClientSecret != "" {
		tokenReq.SetBasicAuth(req.ClientID, req.ClientSecret)
	}
	tokenReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokenReq.Header.Set("Accept", "application/json")
	client := &http.Client{Transport: transport}
	resp, err := client.Do(tokenReq)
	if err != nil {
		w.WriteHeader(502)
		json.NewEncoder(w).Encode(map[string]string{"error": "Gagal menukar code: " + err.Error()})
		return
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 65536))
	if resp.StatusCode != 200 {
		w.WriteHeader(502)
		json.NewEncoder(w).Encode(map[string]string{"error": "Token endpoint error " + resp.Status + ": " + string(body)})
		return
	}
	var tok OAuth2Token
	if json.Unmarshal(body, &tok) != nil || tok.AccessToken == "" {
		w.WriteHeader(502)
		json.NewEncoder(w).Encode(map[string]string{"error": "Respons token tidak valid."})
		return
	}
	json.NewEncoder(w).Encode(tok)
}

func handleOAuth2State(w http.ResponseWriter, r *http.Request, host, token string) {
	if r.Header.Get("Origin") != "http://"+host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 {
		http.Error(w, "Forbidden", 403)
		return
	}
	stateBytes := make([]byte, 16)
	rand.Read(stateBytes)
	state := base64.RawURLEncoding.EncodeToString(stateBytes)
	ch := make(chan string, 1)
	oauth2States.Store(state, ch)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(map[string]string{"state": state})
	// Auto-expire after 5 minutes
	go func() {
		time.Sleep(5 * time.Minute)
		if _, loaded := oauth2States.LoadAndDelete(state); loaded {
			close(ch)
		}
	}()
}

func handleOAuth2Wait(w http.ResponseWriter, r *http.Request, host, token string) {
	if r.Header.Get("Origin") != "http://"+host || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 {
		http.Error(w, "Forbidden", 403)
		return
	}
	state := r.URL.Query().Get("state")
	val, ok := oauth2States.Load(state)
	if !ok {
		http.Error(w, "Unknown state", 404)
		return
	}
	ch := val.(chan string)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	select {
	case code, open := <-ch:
		if !open {
			w.WriteHeader(408)
			json.NewEncoder(w).Encode(map[string]string{"error": "State expired."})
			return
		}
		if strings.HasPrefix(code, "error:") {
			w.WriteHeader(400)
			json.NewEncoder(w).Encode(map[string]string{"error": code[6:]})
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"code": code})
	case <-r.Context().Done():
		w.WriteHeader(408)
		json.NewEncoder(w).Encode(map[string]string{"error": "Timeout menunggu callback."})
	}
}

func muxFor(host, token string) *http.ServeMux {
	mux := http.NewServeMux()
	mocks := mockRegistry{servers: make(map[string]map[string]mockRoute)}
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.Error(w, "Invalid host", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.URL.Path == "/api/specs/yaml" {
			serveSpecYAML(w, r, host, token)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/mocks/") {
			mocks.control(w, r, host, token)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/mocks/") {
			mocks.serve(w, r)
			return
		}
		if r.URL.Path == "/api/oauth2/callback" {
			handleOAuth2Callback(w, r)
			return
		}
		if r.URL.Path == "/api/oauth2/token-cc" {
			if r.Method != "POST" { http.Error(w, "Method not allowed", 405); return }
			handleOAuth2CC(w, r, host, token)
			return
		}
		if r.URL.Path == "/api/oauth2/token-code" {
			if r.Method != "POST" { http.Error(w, "Method not allowed", 405); return }
			handleOAuth2Code(w, r, host, token)
			return
		}
		if r.URL.Path == "/api/oauth2/state" {
			if r.Method != "POST" { http.Error(w, "Method not allowed", 405); return }
			handleOAuth2State(w, r, host, token)
			return
		}
		if r.URL.Path == "/api/oauth2/wait" {
			if r.Method != "GET" { http.Error(w, "Method not allowed", 405); return }
			handleOAuth2Wait(w, r, host, token)
			return
		}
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
		serveFrontend(w, r, token)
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

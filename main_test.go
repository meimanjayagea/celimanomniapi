package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestExchangeRedirectNeverForwardsBasicAuth(t *testing.T) {
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("unexpected redirect")
	}))
	defer peer.Close()
	first := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, p, ok := r.BasicAuth()
		if !ok || u != "demo" || p != "fixture" {
			t.Error("missing Basic Auth")
		}
		http.Redirect(w, r, peer.URL, http.StatusFound)
	}))
	defer first.Close()
	result, err := exchange(context.Background(), Request{Method: "GET", URL: first.URL, AuthMode: "basic", AuthUser: "demo", Secret: "fixture", Timeout: 3})
	if err != nil || !strings.HasPrefix(result.Status, "302") {
		t.Fatalf("wanted 302; %+v %v", result, err)
	}
}

func TestResponseCap(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(strings.Repeat("x", limit+42)))
	}))
	defer s.Close()
	result, err := exchange(context.Background(), Request{Method: "GET", URL: s.URL, Timeout: 3})
	if err != nil || !result.Truncated || len(result.Body) != limit {
		t.Fatal("response size cap did not apply", err)
	}
}

func TestRejectInvalidInputAndOrigin(t *testing.T) {
	for _, uri := range []string{"file:///tmp/example", "http://user:password@localhost", "mailto:user@example.invalid"} {
		if _, err := exchange(context.Background(), Request{Method: "GET", URL: uri, Timeout: 3}); err == nil {
			t.Fatal("invalid URL accepted")
		}
	}
	for _, data := range []struct{ host, origin, token string }{
		{"127.0.0.1:47831", "https://example.invalid", "fixture"},
		{"127.0.0.1:47831", "http://127.0.0.1:47831", "bad"},
		{"example.invalid", "http://127.0.0.1:47831", "fixture"},
	} {
		request := httptest.NewRequest("POST", "http://"+data.host+"/api/request", strings.NewReader("{}"))
		request.Header.Set("Origin", data.origin)
		request.Header.Set("X-Celi-Token", data.token)
		recorder := httptest.NewRecorder()
		muxFor("127.0.0.1:47831", "fixture").ServeHTTP(recorder, request)
		if recorder.Code != 403 {
			t.Fatalf("expected 403 got %d", recorder.Code)
		}
	}
}

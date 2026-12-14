package main

import (
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"sort"
	"strings"
	"sync"
)

var mockIDPattern = regexp.MustCompile(`^[a-zA-Z0-9-]{1,64}$`)

type mockRoute struct {
	Method      string `json:"method"`
	Path        string `json:"path"`
	Status      int    `json:"status"`
	ContentType string `json:"contentType"`
	Body        string `json:"body"`
}

type mockRegistry struct {
	mu      sync.RWMutex
	servers map[string]map[string]mockRoute
}

func (m *mockRegistry) control(w http.ResponseWriter, r *http.Request, host, token string) {
	id := strings.TrimPrefix(r.URL.Path, "/api/mocks/")
	if !mockIDPattern.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Celi-Token")), []byte(token)) != 1 ||
		(r.Method != http.MethodGet && r.Header.Get("Origin") != "http://"+host) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	switch r.Method {
	case http.MethodGet:
		m.mu.RLock()
		routes, active := m.servers[id]
		m.mu.RUnlock()
		type routeInfo struct {
			Method string `json:"method"`
			Path   string `json:"path"`
			Status int    `json:"status"`
		}
		summary := make([]routeInfo, 0, len(routes))
		for _, route := range routes {
			summary = append(summary, routeInfo{route.Method, route.Path, route.Status})
		}
		sort.Slice(summary, func(i, j int) bool {
			return summary[i].Path+summary[i].Method < summary[j].Path+summary[j].Method
		})
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		json.NewEncoder(w).Encode(struct {
			Active bool        `json:"active"`
			Routes []routeInfo `json:"routes"`
		}{active, summary})
	case http.MethodPost:
		var routes []mockRoute
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
		if decoder.Decode(&routes) != nil || decoder.Decode(new(any)) != io.EOF || len(routes) == 0 || len(routes) > 200 {
			http.Error(w, "Isi 1–200 rute mock yang valid.", http.StatusBadRequest)
			return
		}
		next := make(map[string]mockRoute, len(routes))
		for _, route := range routes {
			decoded, err := url.PathUnescape(route.Path)
			clean := path.Clean(decoded)
			key := route.Method + " " + decoded
			_, duplicate := next[key]
			if err != nil || !methods[route.Method] || duplicate || !strings.HasPrefix(decoded, "/") ||
				strings.ContainsAny(route.Path, "?#\r\n\t ") || strings.ContainsAny(decoded, "\r\n\t") ||
				(clean != decoded && clean+"/" != decoded) ||
				route.Status < 200 || route.Status > 599 ||
				(route.ContentType != "text/plain" && (route.ContentType != "application/json" || !json.Valid([]byte(route.Body)))) {
				http.Error(w, "Rute mock tidak valid: "+key, http.StatusBadRequest)
				return
			}
			next[key] = route
		}
		m.mu.Lock()
		m.servers[id] = next
		m.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	case http.MethodDelete:
		m.mu.Lock()
		delete(m.servers, id)
		m.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	default:
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

func (m *mockRegistry) serve(w http.ResponseWriter, r *http.Request) {
	id, routePath, ok := strings.Cut(strings.TrimPrefix(r.URL.Path, "/mocks/"), "/")
	if !ok {
		http.NotFound(w, r)
		return
	}
	m.mu.RLock()
	routes := m.servers[id]
	route, exists := routes[r.Method+" /"+routePath]
	m.mu.RUnlock()
	if !exists {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", route.ContentType+"; charset=utf-8")
	w.WriteHeader(route.Status)
	if r.Method != http.MethodHead && route.Status != 204 && route.Status != 205 && route.Status != 304 {
		io.WriteString(w, route.Body)
	}
}

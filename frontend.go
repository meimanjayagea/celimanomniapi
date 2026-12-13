package main

import (
	"bytes"
	"embed"
	"html/template"
	"log"
	"net/http"
	"path"
	"strings"
)

//go:embed app
var frontend embed.FS

var pages = template.Must(template.New("workbench").Delims("[[", "]]").ParseFS(
	frontend, "app/layout.html", "app/page.html", "app/components/*.html",
))

func serveFrontend(w http.ResponseWriter, r *http.Request, token string) {
	if r.URL.Path == "/script-sandbox" {
		content, err := frontend.ReadFile("app/sandbox.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-eval'; script-src-elem 'self'; worker-src blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-scripts")
		w.Write(content)
		return
	}
	if r.URL.Path == "/" {
		var html bytes.Buffer
		if err := pages.ExecuteTemplate(&html, "layout", struct{ Token string }{token}); err != nil {
			log.Printf("render frontend: %v", err)
			http.Error(w, "Cannot render workspace", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(html.Bytes())
		return
	}
	name, ok := strings.CutPrefix(r.URL.Path, "/assets/")
	if !ok {
		http.NotFound(w, r)
		return
	}
	var contentType string
	switch path.Ext(name) {
	case ".js":
		contentType = "text/javascript"
	case ".css":
		contentType = "text/css"
	default:
		http.NotFound(w, r)
		return
	}
	content, err := frontend.ReadFile("app/" + name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType+"; charset=utf-8")
	w.Write(content)
}

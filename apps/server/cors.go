package main

import (
	"mime"
	"net/http"
	"net/url"
	"strings"
)

// devOrigin is one extra browser origin (the Next dev server) allowed to call
// the API and open the websocket. Everything else must be same-origin.
var devOrigin string

func allowOrigin(o string) {
	devOrigin = strings.TrimRight(strings.TrimSpace(o), "/")
	if devOrigin != "" {
		upgrader.CheckOrigin = checkOrigin
	}
}

// checkOrigin accepts same-origin websocket upgrades plus devOrigin.
func checkOrigin(r *http.Request) bool {
	o := r.Header.Get("Origin")
	if o == "" {
		return true // not a browser
	}
	if devOrigin != "" && o == devOrigin {
		return true
	}
	u, err := url.Parse(o)
	return err == nil && strings.EqualFold(u.Host, r.Host)
}

// withCORS lets devOrigin call /api/* and load avatars.
func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if devOrigin != "" && r.Header.Get("Origin") == devOrigin {
			w.Header().Set("Access-Control-Allow-Origin", devOrigin)
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Vary", "Origin")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// writesFromOffice guards the API calls that change something (sending a
// prompt, posting chat, entering with an invite). A browser may only make
// them from the office's own page (or devOrigin), and only as JSON. Another
// site can't: its request carries its own Origin, and the hidden "simple"
// request it could send without asking first can't be JSON. Tools like the
// MCP server send no Origin and pass.
func writesFromOffice(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
			if !checkOrigin(r) {
				http.Error(w, "not from this office's page", http.StatusForbidden)
				return
			}
			if mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt != "application/json" {
				http.Error(w, "send JSON (Content-Type: application/json)", http.StatusUnsupportedMediaType)
				return
			}
		}
		next(w, r)
	}
}

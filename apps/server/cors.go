package main

import (
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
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

// ---- host names ----

// knownHosts are extra host names (HOST_NAMES) a private office answers to.
var knownHosts = map[string]bool{}

// privateSuffixes are names nobody can register on the public internet, so a
// web page can't re-point one of them at this office (DNS rebinding).
var privateSuffixes = []string{".ts.net", ".local", ".lan", ".home", ".internal", ".home.arpa", ".test", ".localhost"}

// addKnownHosts adds a comma-separated list, plus this machine's own name.
func addKnownHosts(list string) {
	if h, err := os.Hostname(); err == nil && h != "" {
		knownHosts[strings.ToLower(h)] = true
	}
	for _, h := range strings.Split(list, ",") {
		if h = strings.ToLower(strings.TrimSpace(h)); h != "" {
			knownHosts[h] = true
		}
	}
}

// privateHostName reports whether a Host header is one a private office can
// trust: an address, localhost, a one-word (MagicDNS or LAN) name, a private
// suffix like .ts.net, this machine's name, or one listed in HOST_NAMES.
// Anything else is a public domain someone pointed at this office: a web
// page using DNS rebinding to reach it from a teammate's browser.
func privateHostName(hostport string) bool {
	h := hostport
	if host, _, err := net.SplitHostPort(hostport); err == nil {
		h = host
	}
	h = strings.TrimSuffix(strings.ToLower(strings.Trim(h, "[]")), ".")
	if h == "" || net.ParseIP(h) != nil || h == "localhost" || !strings.Contains(h, ".") || knownHosts[h] {
		return true
	}
	for _, s := range privateSuffixes {
		if strings.HasSuffix(h, s) {
			return true
		}
	}
	return false
}

// withHostCheck refuses requests for host names a private office doesn't
// answer to (see privateHostName). A public office has a real domain and
// trusts no address, so it skips this.
func withHostCheck(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" && !privateHostName(r.Host) {
			http.Error(w, "this office doesn't answer to that host name: start it with HOST_NAMES="+hostOnly(r.Host)+" if it's yours", http.StatusMisdirectedRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func hostOnly(hostport string) string {
	if h, _, err := net.SplitHostPort(hostport); err == nil {
		return h
	}
	return hostport
}

// withSecurityHeaders tells browsers what the page may do: load only its
// own scripts, never be framed by another site, send no address of the page
// (it can carry a personal link) to anyone else, and not guess file types.
func withSecurityHeaders(next http.Handler, https bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Content-Security-Policy", contentPolicy())
		h.Set("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self), geolocation=()")
		if https && secureRequest(r) {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		next.ServeHTTP(w, r)
	})
}

// contentPolicy is the page's Content-Security-Policy. Next's static export
// puts small inline scripts in each page, so scripts may be inline but only
// ever from this office; nothing may be fetched from or framed by elsewhere.
func contentPolicy() string {
	connect := "'self' ws: wss:"
	if devOrigin != "" {
		connect += " " + devOrigin
	}
	return "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
		"img-src 'self' data: blob: https://avatars.githubusercontent.com; media-src 'self' blob: mediastream:; " +
		"font-src 'self' data:; connect-src " + connect + "; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self' https://github.com"
}

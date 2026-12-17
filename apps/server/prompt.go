package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Sender delivers a prompt to an AO session.
type Sender interface {
	Send(ctx context.Context, sessionID, message string) error
}

// AOSender posts to the local AO daemon: POST /api/v1/sessions/{id}/send.
// The daemon's port is read from ~/.ao/running.json on every send, so a
// daemon restart on a new port is picked up.
type AOSender struct {
	BaseURL string // optional override, e.g. http://127.0.0.1:3001
	RunFile string // path to running.json
	Client  *http.Client
}

func (s *AOSender) base() (string, error) {
	if s.BaseURL != "" {
		return strings.TrimRight(s.BaseURL, "/"), nil
	}
	b, err := os.ReadFile(s.RunFile)
	if err != nil {
		return "", fmt.Errorf("AO daemon not running? (%v)", err)
	}
	var rf struct {
		Port int `json:"port"`
	}
	if err := json.Unmarshal(b, &rf); err != nil || rf.Port == 0 {
		return "", fmt.Errorf("no port in %s", s.RunFile)
	}
	return fmt.Sprintf("http://127.0.0.1:%d", rf.Port), nil
}

func (s *AOSender) client() *http.Client {
	if s.Client != nil {
		return s.Client
	}
	return &http.Client{Timeout: 8 * time.Second}
}

func (s *AOSender) Send(ctx context.Context, id, message string) error {
	base, err := s.base()
	if err != nil {
		return err
	}
	body, _ := json.Marshal(map[string]any{"message": message, "userAuthored": true})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/api/v1/sessions/"+url.PathEscape(id)+"/send", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 200))
		return fmt.Errorf("AO said %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}
	return nil
}

// Probe checks the daemon answers, without sending anything.
func (s *AOSender) Probe(ctx context.Context) error {
	base, err := s.base()
	if err != nil {
		return err
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, base+"/api/v1/sessions?active=true", nil)
	resp, err := s.client().Do(req)
	if err != nil {
		return err
	}
	resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("probe got HTTP %d", resp.StatusCode)
	}
	return nil
}

// PromptHandler serves POST /api/prompt {id, name, prompt, personId}.
type PromptHandler struct {
	Office   *Office
	Hub      *Hub
	AllowAny bool   // accept from any address, not only loopback + Tailscale
	WakeLog  string // wakes.jsonl path
	mu       sync.Mutex
}

var tailnetV4 = mustCIDR("100.64.0.0/10")
var tailnetV6 = mustCIDR("fd7a:115c:a1e0::/48")

func mustCIDR(s string) *net.IPNet {
	_, n, err := net.ParseCIDR(s)
	if err != nil {
		panic(err)
	}
	return n
}

// peerIP is the address the connection came from.
func peerIP(r *http.Request) net.IP {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return net.ParseIP(host)
}

// remoteIP is the caller's address for deciding trust. A loopback connection
// that asks for some other host name isn't this machine's own browser: it is
// a web page that re-pointed its domain at 127.0.0.1 (DNS rebinding), or a
// tunnel or proxy on this machine passing visitors along. Either way it gets
// no address, so no trust as "this machine".
func remoteIP(r *http.Request) net.IP {
	ip := peerIP(r)
	if ip != nil && ip.IsLoopback() && !localHostName(r.Host) {
		return nil
	}
	return ip
}

// localHostName reports whether a Host header names this machine:
// localhost, a .localhost name, or a loopback address.
func localHostName(hostport string) bool {
	h := hostport
	if host, _, err := net.SplitHostPort(hostport); err == nil {
		h = host
	}
	h = strings.ToLower(strings.Trim(h, "[]"))
	if h == "localhost" || strings.HasSuffix(h, ".localhost") {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

// Allowed reports whether a client address may send prompts.
func Allowed(ip net.IP) bool {
	if ip == nil {
		return false
	}
	return ip.IsLoopback() || tailnetV4.Contains(ip) || tailnetV6.Contains(ip)
}

func (p *PromptHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "POST only", http.StatusMethodNotAllowed)
		return
	}
	ip := remoteIP(r)
	if !p.AllowAny && !Allowed(ip) {
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "prompts only from this machine or the tailnet"})
		return
	}
	var req struct {
		ID       string `json:"id"`
		Name     string `json:"name"`
		Prompt   string `json:"prompt"`
		PersonID string `json:"personId"`
		Key      string `json:"key"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 32<<10)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad json"})
		return
	}
	req.Prompt = strings.TrimSpace(req.Prompt)
	if req.Prompt == "" || len([]rune(req.Prompt)) > 8000 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "empty or too long"})
		return
	}
	bot, send, ok := p.Office.Route(req.ID)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "no live session " + req.ID})
		return
	}
	if !p.Office.CanMessage(bot, strings.TrimSpace(req.Key), ip) {
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "only " + bot.Owner + " can message " + bot.Name})
		return
	}
	from := p.Hub.PersonName(req.PersonID)
	// Everyone else in the office sees the walk-over; the sender already did it.
	p.Hub.Broadcast(map[string]any{"type": "visit", "personId": req.PersonID, "botId": bot.ID, "clip": Clip(req.Prompt)})

	msg := req.Prompt
	if !ip.IsLoopback() && from != "" {
		msg = "[" + from + " via Coworking space] " + req.Prompt
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	err := send(ctx, msg) // one try, no retry
	p.logWake(bot, req.Prompt, from, err)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (p *PromptHandler) logWake(b BotView, prompt, from string, err error) {
	if p.WakeLog == "" {
		return
	}
	rec := map[string]any{"ts": time.Now().UTC().Format(time.RFC3339), "id": b.ID, "name": b.Name, "from": from, "ok": err == nil}
	if p.Office != nil && b.OwnerID != "" && b.OwnerID != p.Office.Host.ID {
		// a teammate's agent: the text is theirs and stays on their machine
		rec["chars"] = utf8.RuneCountInString(prompt)
	} else {
		rec["prompt"] = prompt
	}
	if err != nil {
		rec["error"] = err.Error()
	}
	line, _ := json.Marshal(rec)
	p.mu.Lock()
	defer p.mu.Unlock()
	f, ferr := os.OpenFile(p.WakeLog, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if ferr != nil {
		return
	}
	f.Write(append(line, '\n'))
	f.Close()
}

// Clip is the one-line, ~22 character version shown in a speech bubble.
func Clip(s string) string { return clipRunes(Snippet(s), 22) }

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

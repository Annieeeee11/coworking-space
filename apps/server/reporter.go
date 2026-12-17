package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"net"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gorilla/websocket"
)

// Reporter streams this machine's AO agents to someone else's office (the hub)
// and runs prompts the hub forwards for them.
type Reporter struct {
	HubURL string // http://host:8040
	Name   string
	Key    string
	Token  string // the hub's join token, needed for public hubs
	Sender Sender
	// NoPrompts turns away every prompt from the office: the teammate's
	// agents show there, but whoever runs the office can't message them.
	NoPrompts bool
	// ShowTasks sends session titles and project names to the office. Off by
	// default: AO titles a session with the start of its first prompt.
	ShowTasks bool
	mu        sync.Mutex
	conn      *websocket.Conn
	views     func() []BotView
	sends     chan struct{} // prompts being delivered right now (see maxSending)
	sent      []time.Time   // recent prompts, for the rate limit
}

// The office runs on someone else's machine, so the reporter guards its
// own agents: prompts are size-capped, rate-limited and labelled by the
// reporter itself (an office could leave out its own label).
const (
	reporterReadLimit = 64 << 10 // largest message taken from the office
	maxPromptRunes    = 8000
	maxSending        = 4  // prompts delivered at once
	promptsPerMinute  = 20 // across all of this machine's agents
)

func reporterWSURL(hub string) (string, error) {
	u, err := url.Parse(strings.TrimRight(hub, "/"))
	if err != nil {
		return "", err
	}
	switch u.Scheme {
	case "https":
		u.Scheme = "wss"
	default:
		u.Scheme = "ws"
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/reporter"
	return u.String(), nil
}

// Emit is the local watcher's event sink.
func (r *Reporter) Emit(v any) {
	switch e := v.(type) {
	case Activity:
		// Only who is busy and in what role leaves this machine. The message
		// text stays here: the hub never shows it, so it never needs it.
		e.Snippet = ""
		r.send(e)
	case map[string]any:
		if e["type"] == "roster" {
			r.sendRoster()
		}
	}
}

func (r *Reporter) send(v any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.conn == nil {
		return
	}
	r.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	if err := r.conn.WriteJSON(v); err != nil {
		r.conn.Close()
		r.conn = nil
	}
}

func (r *Reporter) sendRoster() {
	if r.views != nil {
		r.send(map[string]any{"type": "roster", "bots": r.listed()})
	}
}

// listed is the roster as the office gets it.
func (r *Reporter) listed() []BotView {
	bots := r.views()
	if r.ShowTasks {
		return bots
	}
	out := make([]BotView, len(bots))
	for i, b := range bots {
		b.Task, b.Project = b.Kind, ""
		b.Title = b.Kind
		if b.Harness != "" {
			b.Title += " · " + b.Harness
		}
		out[i] = b
	}
	return out
}

// Run keeps a connection to the hub open, reconnecting with backoff.
func (r *Reporter) Run(ctx context.Context) {
	wsURL, err := reporterWSURL(r.HubURL)
	if err != nil {
		log.Fatalf("bad --join URL: %v", err)
	}
	backoff := time.Second
	for ctx.Err() == nil {
		conn, _, err := websocket.DefaultDialer.DialContext(ctx, wsURL, nil)
		if err != nil {
			log.Printf("hub %s unreachable: %v (retrying in %s)", r.HubURL, err, backoff)
			select {
			case <-ctx.Done():
				return
			case <-time.After(backoff):
			}
			backoff = min(backoff*2, 30*time.Second)
			continue
		}
		backoff = time.Second
		conn.WriteJSON(map[string]any{"type": "hello", "name": r.Name, "key": r.Key, "token": r.Token})
		r.mu.Lock()
		r.conn = conn
		r.mu.Unlock()
		r.sendRoster()
		r.readLoop(ctx, conn)
		r.mu.Lock()
		if r.conn == conn {
			r.conn = nil
		}
		r.mu.Unlock()
		conn.Close()
		if ctx.Err() == nil {
			log.Printf("lost the hub; reconnecting")
			time.Sleep(time.Second)
		}
	}
}

func (r *Reporter) readLoop(ctx context.Context, conn *websocket.Conn) {
	go func() { <-ctx.Done(); conn.Close() }()
	conn.SetReadLimit(reporterReadLimit) // a huge message from the office can't fill memory
	for {
		var m reporterMessage
		if err := conn.ReadJSON(&m); err != nil {
			return
		}
		switch m.Type {
		case "welcome":
			log.Printf("joined the office as %q. To message your agents there, open:\n    %s/?key=%s", m.Owner.Name, strings.TrimRight(r.HubURL, "/"), r.Key)
		case "error":
			log.Printf("hub refused: %q", clipRunes(m.Error, 300)) // quoted: no terminal control codes from the office
		case "prompt":
			if !r.isMine(m.ID) {
				// only agents this machine listed: the hub can't reach any
				// other AO session on this machine
				r.send(map[string]any{"type": "result", "req": m.Req, "ok": false, "error": "not one of this machine's agents"})
				continue
			}
			if why := r.refusePrompt(m.Message); why != "" {
				r.send(map[string]any{"type": "result", "req": m.Req, "ok": false, "error": why})
				continue
			}
			go func(m reporterMessage) {
				defer func() { <-r.sends }()
				pctx, cancel := context.WithTimeout(ctx, 8*time.Second)
				defer cancel()
				err := r.Sender.Send(pctx, m.ID, "[sent from the office at "+officeHost(r.HubURL)+"] "+m.Message)
				res := map[string]any{"type": "result", "req": m.Req, "ok": err == nil}
				if err != nil {
					// the details (AO's address, paths on this machine) stay in this log
					log.Printf("prompt for %s not delivered: %v", m.ID, err)
					res["error"] = "AO on this teammate's machine didn't take the prompt: they can see why in their reporter's log"
				}
				r.send(res)
			}(m)
		}
	}
}

// refusePrompt says why a prompt from the office is turned away, or "" to
// deliver it; when it returns "", a delivery slot is taken (free it after).
func (r *Reporter) refusePrompt(msg string) string {
	switch {
	case r.NoPrompts:
		return "this teammate doesn't take prompts from the office"
	case strings.TrimSpace(msg) == "" || utf8.RuneCountInString(msg) > maxPromptRunes:
		return "empty or too long"
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	recent := r.sent[:0]
	for _, t := range r.sent {
		if now.Sub(t) < time.Minute {
			recent = append(recent, t)
		}
	}
	r.sent = recent
	if len(r.sent) >= promptsPerMinute {
		return "too many prompts: try again in a minute"
	}
	if r.sends == nil {
		r.sends = make(chan struct{}, maxSending)
	}
	select {
	case r.sends <- struct{}{}:
	default:
		return "busy delivering other prompts: try again"
	}
	r.sent = append(r.sent, now)
	return ""
}

// isMine reports whether id is one of the agents this reporter listed.
func (r *Reporter) isMine(id string) bool {
	if r.views == nil || id == "" {
		return false
	}
	for _, v := range r.views() {
		if v.ID == id {
			return true
		}
	}
	return false
}

// OfficeKey is the key this machine uses with one office: derived from the
// owner key and the office's address, so each office sees a different key
// and none of them can use it anywhere else. http and https, a trailing
// slash and the default port all give the same key.
func OfficeKey(ownerKey, office string) string {
	mac := hmac.New(sha256.New, []byte(ownerKey))
	mac.Write([]byte("coworking-space office:" + officeHost(office)))
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

func officeHost(office string) string {
	u, err := url.Parse(strings.TrimSpace(office))
	if err != nil || u.Host == "" {
		return strings.ToLower(strings.TrimRight(strings.TrimSpace(office), "/"))
	}
	host := strings.ToLower(u.Host)
	if h, port, err := net.SplitHostPort(host); err == nil && (port == "80" || port == "443") {
		host = h
	}
	return host
}

// CheckJoinURL refuses to send an owner key in the clear over the internet:
// plain http is fine to this machine, a private network or the tailnet,
// anything else needs https.
func CheckJoinURL(office string) error {
	u, err := url.Parse(strings.TrimSpace(office))
	if err != nil || u.Host == "" {
		return fmt.Errorf("bad --join URL %q", office)
	}
	switch u.Scheme {
	case "https", "wss":
		return nil
	case "http", "ws":
	default:
		return fmt.Errorf("bad --join URL %q: use https:// (or http:// on your own network)", office)
	}
	host := strings.ToLower(u.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".ts.net") || strings.HasSuffix(host, ".local") || !strings.Contains(host, ".") {
		return nil
	}
	if ip := net.ParseIP(host); ip != nil && (ip.IsLoopback() || ip.IsPrivate() || Allowed(ip)) {
		return nil
	}
	return fmt.Errorf("%s is on the internet: use https:// so your key isn't sent in the clear", office)
}

package main

import (
	"context"
	"log"
	"net/url"
	"strings"
	"sync"
	"time"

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
	mu     sync.Mutex
	conn   *websocket.Conn
	views  func() []BotView
}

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
		r.send(map[string]any{"type": "roster", "bots": r.views()})
	}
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
	for {
		var m reporterMessage
		if err := conn.ReadJSON(&m); err != nil {
			return
		}
		switch m.Type {
		case "welcome":
			log.Printf("joined the office as %q. To message your agents there, open:\n    %s/?key=%s", m.Owner.Name, strings.TrimRight(r.HubURL, "/"), r.Key)
		case "error":
			log.Printf("hub refused: %s", m.Error)
		case "prompt":
			go func(m reporterMessage) {
				pctx, cancel := context.WithTimeout(ctx, 8*time.Second)
				defer cancel()
				err := r.Sender.Send(pctx, m.ID, m.Message)
				res := map[string]any{"type": "result", "req": m.Req, "ok": err == nil}
				if err != nil {
					res["error"] = err.Error()
				}
				r.send(res)
			}(m)
		}
	}
}

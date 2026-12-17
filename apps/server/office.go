package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// Owner is a person whose agents sit in the office.
type Owner struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// OwnerID derives a short public id from a secret owner key.
func OwnerID(key string) string {
	sum := sha256.Sum256([]byte("coworking-space:" + key))
	return hex.EncodeToString(sum[:])[:10]
}

// LoadOrCreateKey reads an owner key file, creating it (mode 600) if missing.
func LoadOrCreateKey(path string) (string, error) {
	if b, err := os.ReadFile(path); err == nil {
		if k := strings.TrimSpace(string(b)); len(k) >= 16 {
			return k, nil
		}
	}
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	key := hex.EncodeToString(buf)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return "", err
	}
	return key, os.WriteFile(path, []byte(key+"\n"), 0o600)
}

func defaultKeyFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	return filepath.Join(dir, "coworking-space", "owner.key")
}

// remote is one teammate's reporter connected to this hub.
type remote struct {
	owner   Owner
	bots    []BotView
	conn    *websocket.Conn
	wmu     sync.Mutex
	mu      sync.Mutex
	pending map[string]chan error
}

func (r *remote) write(v any) error {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	r.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return r.conn.WriteJSON(v)
}

// Office merges the host's own agents with every connected reporter's agents
// and routes prompts back to whoever owns the agent.
type Office struct {
	Host     Owner
	Policy   string // "owner": only an agent's owner may message it; "anyone"
	hub      *Hub
	local    localRoster
	localSnd Sender
	mu       sync.Mutex
	remotes  map[string]*remote // by owner id

	// Public: the office is reachable from the internet (a cloud host, a
	// tunnel or a proxy). Then "this machine" proves nothing, because proxied
	// visitors look local, so ownership comes only from personal links, and
	// reporters must present JoinToken.
	Public    bool
	JoinToken string
}

// trustLoopback reports whether a loopback address may act as the host.
func (o *Office) trustLoopback(ip net.IP) bool { return !o.Public && ip != nil && ip.IsLoopback() }

// reporterAllowed checks a reporter's address or join token.
func (o *Office) reporterAllowed(ip net.IP, token string) bool {
	if o.JoinToken != "" && subtle.ConstantTimeCompare([]byte(token), []byte(o.JoinToken)) == 1 {
		return true
	}
	return !o.Public && Allowed(ip)
}

// emptyRoster is the hub's own roster when it runs without local agents.
type emptyRoster struct{}

func (emptyRoster) Views() []BotView          { return nil }
func (emptyRoster) Lookup(string) (Bot, bool) { return Bot{}, false }

// localRoster is the host's own watcher (an interface so tests can fake it).
type localRoster interface {
	Views() []BotView
	Lookup(id string) (Bot, bool)
}

func NewOffice(host Owner, policy string, hub *Hub, local localRoster, localSnd Sender) *Office {
	return &Office{Host: host, Policy: policy, hub: hub, local: local, localSnd: localSnd, remotes: map[string]*remote{}}
}

// Views is the merged roster: host agents keep their ids, remote agents are
// prefixed "<ownerId>.<id>".
func (o *Office) Views() []BotView {
	var out []BotView
	if o.local != nil {
		for _, b := range o.local.Views() {
			b.Owner, b.OwnerID = o.Host.Name, o.Host.ID
			out = append(out, b)
		}
	}
	o.mu.Lock()
	for _, r := range o.remotes {
		out = append(out, r.bots...)
	}
	o.mu.Unlock()
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

func (o *Office) Owners() []Owner {
	out := []Owner{o.Host}
	o.mu.Lock()
	for _, r := range o.remotes {
		out = append(out, r.owner)
	}
	o.mu.Unlock()
	sort.Slice(out[1:], func(i, j int) bool { return out[1+i].Name < out[1+j].Name })
	return out
}

func (o *Office) broadcastRoster() {
	o.hub.Broadcast(map[string]any{"type": "roster", "bots": o.Views(), "owners": o.Owners()})
}

// FromLocal receives the host watcher's events.
func (o *Office) FromLocal(v any) {
	switch e := v.(type) {
	case Activity:
		e.Owner = o.Host.Name
		o.hub.Broadcast(e)
	case map[string]any:
		if e["type"] == "roster" {
			o.broadcastRoster()
		}
	}
}

// Route finds an agent and how to deliver a prompt to it.
func (o *Office) Route(id string) (BotView, func(ctx context.Context, msg string) error, bool) {
	if dot := strings.IndexByte(id, '.'); dot > 0 {
		oid, local := id[:dot], id[dot+1:]
		o.mu.Lock()
		r := o.remotes[oid]
		o.mu.Unlock()
		if r != nil {
			for _, b := range r.bots {
				if b.ID == id {
					return b, func(ctx context.Context, msg string) error { return o.sendRemote(ctx, r, local, msg) }, true
				}
			}
		}
	}
	if o.local != nil {
		if b, ok := o.local.Lookup(id); ok {
			v := b.View()
			v.Owner, v.OwnerID = o.Host.Name, o.Host.ID
			return v, func(ctx context.Context, msg string) error { return o.localSnd.Send(ctx, id, msg) }, true
		}
	}
	return BotView{}, nil, false
}

func (o *Office) sendRemote(ctx context.Context, r *remote, id, msg string) error {
	req := newID()
	ch := make(chan error, 1)
	r.mu.Lock()
	r.pending[req] = ch
	r.mu.Unlock()
	defer func() { r.mu.Lock(); delete(r.pending, req); r.mu.Unlock() }()
	if err := r.write(map[string]any{"type": "prompt", "req": req, "id": id, "message": msg}); err != nil {
		return fmt.Errorf("%s's reporter is offline", r.owner.Name)
	}
	select {
	case err := <-ch:
		return err
	case <-ctx.Done():
		return fmt.Errorf("%s's reporter did not answer", r.owner.Name)
	}
}

// CanMessage applies the prompt policy.
func (o *Office) CanMessage(bot BotView, key string, ip net.IP) bool {
	if o.Policy == "anyone" {
		return true
	}
	if bot.OwnerID == o.Host.ID && o.trustLoopback(ip) {
		return true
	}
	return key != "" && OwnerID(key) == bot.OwnerID
}

// Resolve tells a browser which owner it is, from its key or from being on
// this machine.
func (o *Office) Resolve(key string, ip net.IP) (Owner, bool) {
	if key != "" {
		id := OwnerID(key)
		if id == o.Host.ID {
			return o.Host, true
		}
		o.mu.Lock()
		defer o.mu.Unlock()
		if r := o.remotes[id]; r != nil {
			return r.owner, true
		}
		return Owner{ID: id}, true // their reporter may connect later
	}
	if o.trustLoopback(ip) {
		return o.Host, true
	}
	return Owner{}, false
}

func (o *Office) uniqueName(name, id string) string {
	name = clipRunes(strings.Join(strings.Fields(name), " "), 16)
	if name == "" {
		name = "teammate"
	}
	taken := func(n string) bool {
		if strings.EqualFold(n, o.Host.Name) {
			return true
		}
		for oid, r := range o.remotes {
			if oid != id && strings.EqualFold(r.owner.Name, n) {
				return true
			}
		}
		return false
	}
	base, n := name, 2
	for taken(name) {
		name = fmt.Sprintf("%s-%d", base, n)
		n++
	}
	return name
}

// ServeReporter is the /reporter websocket a teammate's reporter connects to.
func (o *Office) ServeReporter(w http.ResponseWriter, r *http.Request) {
	ip := remoteIP(r)
	if o.Public && o.JoinToken == "" {
		http.Error(w, "this office takes no reporters (no join token set)", http.StatusForbidden)
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetReadLimit(1 << 20)
	var hello struct {
		Type  string `json:"type"`
		Name  string `json:"name"`
		Key   string `json:"key"`
		Token string `json:"token"`
	}
	conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	if err := conn.ReadJSON(&hello); err != nil || hello.Type != "hello" || len(hello.Key) < 16 {
		return
	}
	if !o.reporterAllowed(ip, hello.Token) {
		conn.WriteJSON(map[string]any{"type": "error", "error": "wrong or missing join token (--join-token / JOIN_TOKEN)"})
		return
	}
	conn.SetReadDeadline(time.Time{})
	id := OwnerID(hello.Key)
	if id == o.Host.ID {
		conn.WriteJSON(map[string]any{"type": "error", "error": "that key belongs to the hub itself; use a different --key-file"})
		return
	}
	o.mu.Lock()
	if old := o.remotes[id]; old != nil {
		old.conn.Close() // a reconnect replaces the old link
	}
	rm := &remote{owner: Owner{ID: id, Name: o.uniqueName(hello.Name, id)}, conn: conn, pending: map[string]chan error{}}
	o.remotes[id] = rm
	o.mu.Unlock()
	rm.write(map[string]any{"type": "welcome", "owner": rm.owner})
	log.Printf("reporter joined: %s (%s)", rm.owner.Name, id)

	for {
		var msg struct {
			Type  string    `json:"type"`
			Bots  []BotView `json:"bots"`
			Req   string    `json:"req"`
			OK    bool      `json:"ok"`
			Error string    `json:"error"`
			Activity
		}
		if err := conn.ReadJSON(&msg); err != nil {
			break
		}
		switch msg.Type {
		case "roster":
			// AO ids like "standalone-2" repeat across machines, so re-derive
			// nicknames from the prefixed id, unique across the whole office.
			used := map[string]bool{}
			for _, v := range o.Views() {
				if v.OwnerID != id {
					used[v.Name] = true
				}
			}
			bots := make([]BotView, 0, len(msg.Bots))
			for _, b := range msg.Bots {
				if !validID.MatchString(b.ID) || len(bots) >= 60 {
					continue
				}
				b.ID = id + "." + b.ID
				b.Owner, b.OwnerID = rm.owner.Name, id
				b.Name = Nickname(Bot{ID: b.ID, Kind: b.Kind, Name: b.Name}, used)
				b.Task = clipRunes(b.Task, 48)
				b.Title = clipRunes(b.Title, 64)
				bots = append(bots, b)
			}
			o.mu.Lock()
			rm.bots = bots
			o.mu.Unlock()
			o.broadcastRoster()
		case "activity":
			a := msg.Activity
			a.Type = "activity"
			a.BotID = id + "." + a.BotID
			a.Owner = rm.owner.Name
			a.Snippet = "" // reporters send none; drop it anyway in case an older one does
			o.hub.Broadcast(a)
		case "result":
			rm.mu.Lock()
			ch := rm.pending[msg.Req]
			rm.mu.Unlock()
			if ch != nil {
				if msg.OK {
					ch <- nil
				} else {
					ch <- errors.New(clipRunes(msg.Error, 200))
				}
			}
		}
	}
	o.mu.Lock()
	if o.remotes[id] == rm {
		delete(o.remotes, id)
	}
	o.mu.Unlock()
	log.Printf("reporter left: %s", rm.owner.Name)
	o.broadcastRoster()
}

// reporterMessage is what a reporter reads from the hub.
type reporterMessage struct {
	Type    string `json:"type"`
	Req     string `json:"req"`
	ID      string `json:"id"`
	Message string `json:"message"`
	Owner   Owner  `json:"owner"`
	Error   string `json:"error"`
}

// marshal helper for tests and the reporter.
func mustJSON(v any) []byte { b, _ := json.Marshal(v); return b }

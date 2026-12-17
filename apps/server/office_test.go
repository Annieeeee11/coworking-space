package main

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestOwnerKeys(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "owner.key")
	k1, err := LoadOrCreateKey(path)
	if err != nil || len(k1) < 16 {
		t.Fatalf("key %q err %v", k1, err)
	}
	k2, _ := LoadOrCreateKey(path)
	if k1 != k2 {
		t.Error("key not reused")
	}
	if fi, _ := os.Stat(path); fi.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", fi.Mode().Perm())
	}
	if OwnerID(k1) == OwnerID(k1+"x") || len(OwnerID(k1)) != 10 || strings.Contains(OwnerID(k1), k1[:6]) {
		t.Error("owner id should be a short hash, not the key")
	}
}

func TestReporterRoundTrip(t *testing.T) {
	hostKey, aliceKey := "host-key-0123456789", "alice-key-0123456789"
	hostSnd := &fakeSender{}
	hub := NewHub()
	office := NewOffice(Owner{ID: OwnerID(hostKey), Name: "vaanya"}, "owner", hub, fakeLocal{map[string]Bot{"h1": {ID: "h1", Name: "Juno"}}}, hostSnd)
	office.SetHostKey(hostKey)
	mux := http.NewServeMux()
	mux.HandleFunc("/reporter", office.ServeReporter)
	mux.Handle("/api/prompt", &PromptHandler{Office: office, Hub: hub})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	// Alice's machine: a reporter with one agent.
	aliceSnd := &fakeSender{}
	rep := &Reporter{HubURL: srv.URL, Name: "vaanya", Key: aliceKey, Sender: aliceSnd} // same name as host: must be renamed
	rep.views = func() []BotView {
		return []BotView{{ID: "s-1", Name: "Pixel", Task: "Fix CI"}, {ID: "bad id!", Name: "x"}}
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go rep.Run(ctx)

	var views []BotView
	for i := 0; i < 100; i++ {
		views = office.Views()
		if len(views) == 2 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if len(views) != 2 {
		t.Fatalf("merged roster = %+v", views)
	}
	var alice BotView
	for _, v := range views {
		if v.ID != "h1" {
			alice = v
		}
	}
	if alice.ID != OwnerID(aliceKey)+".s-1" || alice.OwnerID != OwnerID(aliceKey) || alice.Owner != "vaanya-2" {
		t.Fatalf("remote agent = %+v", alice)
	}
	owners := office.Owners()
	if len(owners) != 2 || owners[0].Name != "vaanya" {
		t.Errorf("owners = %+v", owners)
	}

	post := func(body string) (int, string) {
		resp, err := http.Post(srv.URL+"/api/prompt", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var j map[string]any
		json.NewDecoder(resp.Body).Decode(&j)
		e, _ := j["error"].(string)
		return resp.StatusCode, e
	}
	// The host (loopback, no key) may not message Alice's agent...
	if code, _ := post(`{"id":"` + alice.ID + `","prompt":"hi"}`); code != 403 {
		t.Errorf("host messaging alice's agent: %d", code)
	}
	// ...but Alice with her key can, and it lands on her machine unprefixed.
	if code, e := post(`{"id":"` + alice.ID + `","prompt":"hi from alice","key":"` + aliceKey + `"}`); code != 200 {
		t.Fatalf("alice messaging her agent: %d %s", code, e)
	}
	aliceSnd.mu.Lock()
	got := strings.Join(aliceSnd.sent, "|")
	aliceSnd.mu.Unlock()
	if got != "s-1: hi from alice" {
		t.Errorf("alice's AO got %q", got)
	}
	// Her AO failing comes back as the error.
	aliceSnd.mu.Lock()
	aliceSnd.err = os.ErrPermission
	aliceSnd.mu.Unlock()
	if code, e := post(`{"id":"` + alice.ID + `","prompt":"again","key":"` + aliceKey + `"}`); code != 502 || !strings.Contains(e, "permission") {
		t.Errorf("remote failure: %d %q", code, e)
	}
	// When the reporter leaves, her agents leave too.
	cancel()
	for i := 0; i < 100 && len(office.Views()) != 1; i++ {
		time.Sleep(20 * time.Millisecond)
	}
	if n := len(office.Views()); n != 1 {
		t.Errorf("after reporter left: %d agents", n)
	}
}

func TestReporterURL(t *testing.T) {
	for in, want := range map[string]string{
		"http://hub:8040":        "ws://hub:8040/reporter",
		"http://hub:8040/":       "ws://hub:8040/reporter",
		"https://x.ts.net/":      "wss://x.ts.net/reporter",
		"http://100.64.1.2:8040": "ws://100.64.1.2:8040/reporter",
	} {
		if got, _ := reporterWSURL(in); got != want {
			t.Errorf("%s -> %s, want %s", in, got, want)
		}
	}
}

func TestResolve(t *testing.T) {
	o := NewOffice(Owner{ID: OwnerID("host-key-0123456789"), Name: "vaanya"}, "owner", NewHub(), fakeLocal{}, &fakeSender{})
	o.SetHostKey("host-key-0123456789")
	if who, ok := o.Resolve("", parseIP("127.0.0.1")); !ok || who.Name != "vaanya" {
		t.Errorf("loopback = %+v %v", who, ok)
	}
	if _, ok := o.Resolve("", parseIP("100.64.0.9")); ok {
		t.Error("tailnet without key should be nobody")
	}
	if who, _ := o.Resolve("someone-else-key-123", parseIP("100.64.0.9")); who.ID != OwnerID("someone-else-key-123") {
		t.Errorf("key owner = %+v", who)
	}
}

func parseIP(s string) net.IP { return net.ParseIP(s) }

func TestCleanChat(t *testing.T) {
	if got := cleanChat("  hi\nthere\x07  "); got != "hi there" {
		t.Errorf("got %q", got)
	}
	if cleanChat(" \n\t ") != "" {
		t.Error("blank should be empty")
	}
	if n := len([]rune(cleanChat(strings.Repeat("x", 1000)))); n != chatMaxRunes {
		t.Errorf("len %d", n)
	}
	h := NewHub()
	for i := 0; i < chatKeep+20; i++ {
		h.addChat(Person{ID: "p", Name: "vaanya"}, "office", "m")
	}
	if n := len(h.ChatHistory()); n != chatKeep {
		t.Errorf("history %d", n)
	}
}

func TestPublicMode(t *testing.T) {
	hostKey := "host-key-0123456789"
	o := NewOffice(Owner{ID: OwnerID(hostKey), Name: "vaanya"}, "owner", NewHub(), fakeLocal{map[string]Bot{"a": {ID: "a", Name: "Juno"}}}, &fakeSender{})
	o.SetHostKey(hostKey)
	o.Public, o.JoinToken = true, "join-token-0123456789"
	bot := o.Views()[0]
	lo := parseIP("127.0.0.1")
	if o.CanMessage(bot, "", lo) {
		t.Error("public: loopback without a key must not count as the host (proxies look local)")
	}
	if !o.CanMessage(bot, hostKey, lo) {
		t.Error("public: the host's personal link should still work")
	}
	if _, ok := o.Resolve("", lo); ok {
		t.Error("public: loopback should resolve to nobody")
	}
	if o.reporterAllowed(lo, "") || o.reporterAllowed(parseIP("100.64.0.5"), "wrong") {
		t.Error("public: reporters need the token, whatever their address")
	}
	if !o.reporterAllowed(parseIP("203.0.113.9"), "join-token-0123456789") {
		t.Error("public: right token should be accepted")
	}
	o.Public = false
	if !o.reporterAllowed(parseIP("100.64.0.5"), "") || o.reporterAllowed(parseIP("203.0.113.9"), "") {
		t.Error("private: tailnet ok without token, internet not")
	}
}

func TestPublicReporterToken(t *testing.T) {
	hub := NewHub()
	o := NewOffice(Owner{ID: OwnerID("host-key-0123456789"), Name: "host"}, "owner", hub, emptyRoster{}, nil)
	o.SetHostKey("host-key-0123456789")
	o.Public, o.JoinToken = true, "join-token-0123456789"
	srv := httptest.NewServer(http.HandlerFunc(o.ServeReporter))
	defer srv.Close()
	run := func(token string) int {
		rep := &Reporter{HubURL: srv.URL, Name: "alice", Key: "alice-key-0123456789", Token: token, Sender: &fakeSender{}}
		rep.views = func() []BotView { return []BotView{{ID: "s-1", Name: "Pixel"}} }
		ctx, cancel := context.WithTimeout(context.Background(), 700*time.Millisecond)
		defer cancel()
		go rep.Run(ctx)
		n := 0
		for i := 0; i < 30; i++ {
			if n = len(o.Views()); n > 0 {
				break
			}
			time.Sleep(20 * time.Millisecond)
		}
		<-ctx.Done()
		return n
	}
	if n := run("nope"); n != 0 {
		t.Errorf("wrong token let %d agents in", n)
	}
	if n := run("join-token-0123456789"); n != 1 {
		t.Errorf("right token: %d agents", n)
	}
}

// A reporter sends who is busy and in what role, never the message text.
func TestReporterKeepsMessageTextLocal(t *testing.T) {
	got := make(chan map[string]any, 4)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			var m map[string]any
			if conn.ReadJSON(&m) != nil {
				return
			}
			got <- m
		}
	}))
	defer srv.Close()

	rep := &Reporter{HubURL: srv.URL, Name: "alice", Key: "alice-key-0123456789", Sender: &fakeSender{}}
	rep.views = func() []BotView { return []BotView{{ID: "s-1", Name: "Pixel"}} }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go rep.Run(ctx)

	next := func() map[string]any {
		select {
		case m := <-got:
			return m
		case <-time.After(3 * time.Second):
			t.Fatal("reporter sent nothing")
			return nil
		}
	}
	for next()["type"] != "roster" { // hello, then the roster: now it's connected
	}
	rep.Emit(Activity{Type: "activity", BotID: "s-1", Role: "user", Roles: []string{"user"}, Snippet: "deploy with key sk-123", Count: 1})
	m := next()
	if m["type"] != "activity" || m["role"] != "user" || m["botId"] != "s-1" {
		t.Fatalf("activity = %v", m)
	}
	if s, _ := m["snippet"].(string); s != "" {
		t.Errorf("message text left the machine: %q", s)
	}
}

// A key that only matches an owner's short public id is not their key: it
// can't message their agents, act as the host, or take over their reporter.
// (A real match takes brute force; here the office holds a different full
// fingerprint for the id, which is what a forged key looks like.)
func TestShortIDIsNotAKey(t *testing.T) {
	forged := "forged-key-0123456789"
	id := OwnerID(forged)

	// pretend the forged key shares the host's short id
	o := NewOffice(Owner{ID: id, Name: "vaanya"}, "owner", NewHub(), fakeLocal{map[string]Bot{"a": {ID: "a", Name: "Juno"}}}, &fakeSender{})
	o.Public = true
	o.SetHostKey("the-real-host-key-0123")
	if o.CanMessage(BotView{ID: "a", OwnerID: id}, forged, nil) {
		t.Error("forged key messaged the host's agent")
	}
	if _, ok := o.Resolve(forged, nil); ok {
		t.Error("forged key resolved as the host")
	}
	o.SetHostKey(forged)
	if !o.CanMessage(BotView{ID: "a", OwnerID: id}, forged, nil) {
		t.Error("the real host key should work")
	}

	// and a teammate's id: the office holds their real fingerprint
	o2 := NewOffice(Owner{ID: OwnerID("host-key-0123456789"), Name: "host"}, "owner", NewHub(), emptyRoster{}, nil)
	o2.keys[id] = keyHash("alices-real-key-0123")
	if o2.CanMessage(BotView{ID: id + ".s-1", OwnerID: id}, forged, nil) {
		t.Error("forged key messaged a teammate's agent")
	}
	if _, ok := o2.Resolve(forged, nil); ok {
		t.Error("forged key resolved as a claimed teammate id")
	}

	// a reporter bringing the forged key can't replace the real one
	mux := http.NewServeMux()
	mux.HandleFunc("/reporter", o2.ServeReporter)
	srv := httptest.NewServer(mux)
	defer srv.Close()
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/reporter", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.WriteJSON(map[string]any{"type": "hello", "name": "mallory", "key": forged})
	var reply map[string]any
	conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	if err := conn.ReadJSON(&reply); err != nil || reply["type"] != "error" {
		t.Fatalf("impostor reporter got %v (%v)", reply, err)
	}
	if len(o2.Views()) != 0 {
		t.Error("impostor's agents joined")
	}
}

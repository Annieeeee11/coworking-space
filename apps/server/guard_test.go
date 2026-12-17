package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/gorilla/websocket"
)

// Another website can't make your browser send a prompt or chat: it isn't
// the office's page, and its hidden request can't be JSON.
func TestWritesFromOffice(t *testing.T) {
	ran := false
	h := writesFromOffice(func(w http.ResponseWriter, r *http.Request) { ran = true })
	call := func(method, origin, ctype string) int {
		ran = false
		req := httptest.NewRequest(method, "http://localhost:8040/api/prompt", strings.NewReader(`{}`))
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if ctype != "" {
			req.Header.Set("Content-Type", ctype)
		}
		rr := httptest.NewRecorder()
		h(rr, req)
		if (rr.Code == 200) != ran {
			t.Fatalf("%s %s %s: code %d but ran=%v", method, origin, ctype, rr.Code, ran)
		}
		return rr.Code
	}
	cases := []struct {
		name, method, origin, ctype string
		want                        int
	}{
		{"the office's own page", "POST", "http://localhost:8040", "application/json", 200},
		{"a tool with no Origin (MCP)", "POST", "", "application/json; charset=utf-8", 200},
		{"another website", "POST", "https://evil.example", "application/json", 403},
		{"a hidden text/plain post", "POST", "", "text/plain", 415},
		{"a hidden form post", "POST", "http://localhost:8040", "application/x-www-form-urlencoded", 415},
		{"reading is unchanged", "GET", "https://evil.example", "", 200},
	}
	for _, c := range cases {
		if got := call(c.method, c.origin, c.ctype); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
}

// A loopback connection only counts as this machine when it names localhost.
func TestRemoteIPLoopbackNeedsLocalHost(t *testing.T) {
	cases := []struct {
		remote, host string
		trusted      bool
	}{
		{"127.0.0.1:5000", "localhost:8040", true},
		{"127.0.0.1:5000", "127.0.0.1:8040", true},
		{"[::1]:5000", "[::1]:8040", true},
		{"127.0.0.1:5000", "office.localhost:8040", true},
		{"127.0.0.1:5000", "evil.example:8040", false},   // DNS rebinding
		{"127.0.0.1:5000", "my-office.ngrok.app", false}, // a tunnel on this machine
		{"127.0.0.1:5000", "", false},
		{"100.101.102.103:5000", "botvillage.ts.net:8040", true}, // tailnet: unchanged
	}
	for _, c := range cases {
		req := httptest.NewRequest("GET", "/", nil)
		req.RemoteAddr, req.Host = c.remote, c.host
		if got := remoteIP(req) != nil; got != c.trusted {
			t.Errorf("%s asking for %q: trusted=%v, want %v", c.remote, c.host, got, c.trusted)
		}
	}

	// so a rebinding page can't message the host's agents without a key
	office := NewOffice(Owner{ID: OwnerID("host-key-0123456789"), Name: "vaanya"}, "owner", NewHub(), fakeLocal{map[string]Bot{"a": {ID: "a", Name: "Juno"}}}, &fakeSender{})
	ph := &PromptHandler{Office: office, Hub: NewHub(), WakeLog: t.TempDir() + "/wakes.jsonl"}
	req := httptest.NewRequest("POST", "/api/prompt", strings.NewReader(`{"id":"a","prompt":"rm -rf"}`))
	req.RemoteAddr, req.Host = "127.0.0.1:5000", "evil.example:8040"
	rr := httptest.NewRecorder()
	ph.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Errorf("rebinding page messaged the host's agent: %d %s", rr.Code, rr.Body)
	}
}

// Memory an anonymous visitor could grow forever now has a ceiling.
func TestCaps(t *testing.T) {
	// avatars: any id draws a face, but only so many are kept
	a := &AvatarHandler{}
	for i := 0; i < maxCachedAvatars+50; i++ {
		rr := httptest.NewRecorder()
		a.ServeHTTP(rr, httptest.NewRequest("GET", fmt.Sprintf("/avatars/x%d", i), nil))
		if rr.Code != 200 {
			t.Fatalf("avatar %d: %d", i, rr.Code)
		}
	}
	if len(a.cache) > maxCachedAvatars {
		t.Errorf("avatar cache = %d", len(a.cache))
	}

	// desks: new names past the limit still get a free desk, unremembered
	h := NewHub()
	c := &client{}
	for i := 0; i < maxRememberedDesks+50; i++ {
		if h.assignDesk(c, fmt.Sprintf("name%d", i)) < 0 {
			t.Fatal("no desk")
		}
	}
	if len(h.deskOf) > maxRememberedDesks {
		t.Errorf("remembered desks = %d", len(h.deskOf))
	}
}

// One address can't open sockets without end.
func TestConnectionsPerAddress(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(http.HandlerFunc(h.ServeWS))
	defer srv.Close()
	for i := 0; i < maxConnsPerAddress; i++ {
		dialHub(t, srv.URL) // each gets its hello
	}
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	var m map[string]any
	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	if err := conn.ReadJSON(&m); err != nil || m["type"] != "error" {
		t.Fatalf("connection %d got %v (%v)", maxConnsPerAddress+1, m, err)
	}
}

// The office's send log keeps a teammate's prompt text off the server.
func TestWakeLogKeepsTeammatesTextOff(t *testing.T) {
	office := NewOffice(Owner{ID: "host1", Name: "vaanya"}, "owner", NewHub(), emptyRoster{}, nil)
	log := t.TempDir() + "/wakes.jsonl"
	p := &PromptHandler{Office: office, WakeLog: log}
	p.logWake(BotView{ID: "a", Name: "Juno", OwnerID: "host1"}, "my own prompt", "vaanya", nil)
	p.logWake(BotView{ID: "t1.s-1", Name: "Pixel", OwnerID: "t1"}, "alice's secret plan", "alice", nil)
	b, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	if strings.Contains(s, "secret plan") {
		t.Errorf("a teammate's prompt text was logged: %s", s)
	}
	if !strings.Contains(s, `"chars":19`) || !strings.Contains(s, "my own prompt") {
		t.Errorf("log = %s", s)
	}
}

// A kick or mute by address still holds when the person comes back signed
// in; a mute by address runs out.
func TestModerationSurvivesSigningIn(t *testing.T) {
	h, srv := newAuthOffice(t)
	session := cookieHeader(signIn(t, srv))
	joinWith := func(want string) map[string]any {
		t.Helper()
		conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/ws", session)
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		conn.WriteJSON(map[string]any{"type": "join", "name": "ana", "x": 300, "y": 300})
		for {
			var m map[string]any
			conn.SetReadDeadline(time.Now().Add(2 * time.Second))
			if err := conn.ReadJSON(&m); err != nil {
				return nil
			}
			if m["type"] == want {
				return m
			}
		}
	}
	h.mu.Lock()
	h.bans["ip:127.0.0.1"] = time.Now().Add(time.Minute) // kicked while signed out
	h.mu.Unlock()
	if joinWith("kicked") == nil {
		t.Fatal("signing in got a kicked guest back in")
	}
	h.mu.Lock()
	delete(h.bans, "ip:127.0.0.1")
	h.mutes["ip:127.0.0.1"] = time.Now().Add(time.Minute) // muted while signed out
	h.mu.Unlock()
	if m := joinWith("muted"); m == nil || m["on"] != true {
		t.Fatal("signing in undid a mute")
	}
	h.mu.Lock()
	h.mutes["ip:127.0.0.1"] = time.Now().Add(-time.Second) // run out
	for k := range h.mutes {
		if k != "ip:127.0.0.1" {
			delete(h.mutes, k)
		}
	}
	h.mu.Unlock()
	if joinWith("muted") != nil {
		t.Fatal("a mute by address should run out")
	}
}

// A private office answers only to names a web page can't re-point at it.
func TestPrivateHostNames(t *testing.T) {
	addKnownHosts("office.example.com")
	for h, want := range map[string]bool{
		"localhost:8040": true, "127.0.0.1:8040": true, "[::1]:8040": true, "100.101.102.103:8040": true,
		"mybox:8040": true, "mybox.tail1234.ts.net": true, "mybox.local:8040": true, "office.example.com:8040": true,
		"evil.example:8040": false, "100.101.102.103.nip.io": false, "attacker.com": false,
	} {
		if got := privateHostName(h); got != want {
			t.Errorf("privateHostName(%q) = %v, want %v", h, got, want)
		}
	}
	ok := withHostCheck(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	req := httptest.NewRequest("POST", "/api/prompt", nil)
	req.Host = "evil.example:8040"
	rec := httptest.NewRecorder()
	ok.ServeHTTP(rec, req)
	if rec.Code != http.StatusMisdirectedRequest {
		t.Errorf("a rebound host name got %d", rec.Code)
	}
}

// X-Forwarded-For counts only from a proxy the office trusts.
func TestForwardedAddress(t *testing.T) {
	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = "192.168.1.20:5000"
	req.Header.Set("X-Forwarded-For", "9.9.9.9")
	defer func(v bool) { trustProxy = v }(trustProxy)
	trustProxy = false
	if ip := clientIP(req).String(); ip != "192.168.1.20" {
		t.Errorf("a LAN peer made up its address: %s", ip)
	}
	trustProxy = true
	if ip := clientIP(req).String(); ip != "9.9.9.9" {
		t.Errorf("behind a trusted proxy: %s", ip)
	}
}

// Every response carries the browser security headers.
func TestSecurityHeaders(t *testing.T) {
	h := withSecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}), true)
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("X-Forwarded-Proto", "https")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	for _, k := range []string{"Content-Security-Policy", "X-Frame-Options", "Referrer-Policy", "X-Content-Type-Options", "Strict-Transport-Security"} {
		if rec.Header().Get(k) == "" {
			t.Errorf("missing %s", k)
		}
	}
	if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Error("the page can be framed")
	}
}

// Keys go only over https to the internet, whatever the URL's scheme.
func TestJoinURLSchemes(t *testing.T) {
	for u, ok := range map[string]bool{
		"ws://office.example.com": false, "wss://office.example.com": true, "ws://localhost:8040": true,
		"ftp://office.example.com": false, "https://office.example.com": true,
	} {
		if err := CheckJoinURL(u); (err == nil) != ok {
			t.Errorf("CheckJoinURL(%q) = %v", u, err)
		}
	}
}

// A database URL that names no sslmode is made to require encryption.
func TestDatabaseTLS(t *testing.T) {
	for in, want := range map[string]string{
		"postgresql://u:p@db.example.com:6543/postgres":                 "postgresql://u:p@db.example.com:6543/postgres?sslmode=require",
		"postgresql://u:p@db.example.com:6543/postgres?sslmode=disable": "postgresql://u:p@db.example.com:6543/postgres?sslmode=disable",
		"postgres://u:p@localhost/x":                                    "postgres://u:p@localhost/x",
		"host=db user=u":                                                "host=db user=u",
	} {
		if got := withTLS(in); got != want {
			t.Errorf("withTLS(%q) = %q", in, got)
		}
	}
}

// Whoever started a timer can stop it after reloading; someone else on the
// same network can't.
func TestTimerAfterReload(t *testing.T) {
	h := NewHub()
	ana := &client{banKey: "ip:1.2.3.4", person: Person{ID: "p1", Name: "ana", Room: "huddle-a"}}
	h.setTimer(ana, 300)
	ben := &client{banKey: "ip:1.2.3.4", person: Person{ID: "p2", Name: "ben", Room: "huddle-a"}}
	h.setTimer(ben, 0)
	if h.timerFor("huddle-a") == nil {
		t.Fatal("someone else on the same network stopped ana's timer")
	}
	reloaded := &client{banKey: "ip:1.2.3.4", person: Person{ID: "p3", Name: "ana", Room: "huddle-a"}}
	h.setTimer(reloaded, 0)
	if h.timerFor("huddle-a") != nil {
		t.Fatal("ana couldn't stop her own timer after reloading")
	}
}

// The signed-out list can't grow past its cap.
func TestRevokedIsCapped(t *testing.T) {
	a := NewAuth("cid", "sec", strings.Repeat("k", minSecret), NewProfiles())
	for i := 0; i < maxRevoked+50; i++ {
		a.revoke(a.sessionValue("gh:1", time.Now().Add(time.Hour)))
	}
	if n := len(a.revoked); n > maxRevoked {
		t.Fatalf("revoked = %d", n)
	}
}

// A browser can only move about as fast as walking, and a new connection
// starts on the rug (or where it just was), not next to someone.
func TestWalkingSpeed(t *testing.T) {
	walkLimits = true
	defer func() { walkLimits = false }()
	h := NewHub()
	c := &client{banKey: "ip:1.2.3.4", person: Person{Name: "ana", X: 241, Y: 108}}
	if x, _ := c.walk(241+50, 108); x != 291 {
		t.Fatalf("a short step was cut: %v", x)
	}
	if x, _ := c.walk(900, 108); x > 291+20 {
		t.Fatalf("jumped across the map: %v", x)
	}
	if _, _, moved := h.startAt(c, "ana", 900, 400); !moved {
		t.Fatal("a new connection started far from the rug")
	}
	if _, _, moved := h.startAt(c, "ana", 230, 100); moved {
		t.Fatal("the rug should be fine")
	}
	c.person.X, c.person.Y = 900, 400
	h.remember(c)
	if _, _, moved := h.startAt(c, "ana", 905, 400); moved {
		t.Fatal("reconnecting where you were should be fine")
	}
	if _, _, moved := h.startAt(c, "ben", 905, 400); !moved {
		t.Fatal("someone else can't start at ana's spot")
	}
}

// Each visitor gets a TURN login of their own that runs out.
func TestTURNLogins(t *testing.T) {
	h := NewHub()
	if got := h.iceFor("p1"); len(got) != len(h.ICE) {
		t.Fatalf("no relay set up: %v", got)
	}
	h.TURN = &TURN{URLs: []string{"turn:relay.example:3478"}, Secret: "s3cret"}
	a, b := h.iceFor("p1"), h.iceFor("p2")
	la, lb := a[len(a)-1].(map[string]any), b[len(b)-1].(map[string]any)
	if la["credential"] == lb["credential"] || !strings.HasSuffix(la["username"].(string), ":p1") {
		t.Fatalf("logins should be per visitor: %v %v", la, lb)
	}
	exp, _ := strconv.ParseInt(strings.SplitN(la["username"].(string), ":", 2)[0], 10, 64)
	if left := time.Until(time.Unix(exp, 0)); left > turnTTL+time.Minute || left < turnTTL-time.Minute {
		t.Fatalf("login runs out in %v", left)
	}
	if strings.Contains(fmt.Sprint(a), "s3cret") {
		t.Fatal("the relay secret was handed out")
	}
}

// On this machine the MCP tool sends the owner key, and falls back to the
// derived one when that address turns out to be a tunnel to a teammate.
func TestMCPKeyFallback(t *testing.T) {
	if !onThisMachine("localhost:8040") || !onThisMachine("127.0.0.1:8040") || onThisMachine("203.0.113.5:8040") {
		t.Fatal("onThisMachine is wrong about a plain address")
	}
	var seen []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = append(seen, r.Header.Get("X-Office-Key"))
		if r.Header.Get("X-Office-Key") != "derived" {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "not yours"})
			return
		}
		writeJSON(w, 200, map[string]any{"people": []any{}})
	}))
	defer srv.Close()
	s := &mcpServer{Office: srv.URL, Key: "owner", altKey: "derived"}
	if _, err := s.people(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := s.people(context.Background()); err != nil {
		t.Fatal(err)
	}
	if strings.Join(seen, ",") != "owner,derived,derived" {
		t.Fatalf("keys sent: %v", seen)
	}
}

// Folders without a page aren't listed.
func TestNoFolderListings(t *testing.T) {
	dist := fstest.MapFS{"index.html": {Data: []byte("home")}, "_next/static/a.js": {Data: []byte("js")}, "about/index.html": {Data: []byte("about")}}
	h := noListings(dist, http.FileServer(http.FS(dist)))
	for path, want := range map[string]int{"/": 200, "/_next/static/": 404, "/_next/static/a.js": 200, "/about/": 200} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		if rec.Code != want {
			t.Errorf("%s = %d, want %d", path, rec.Code, want)
		}
	}
}

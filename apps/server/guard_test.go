package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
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

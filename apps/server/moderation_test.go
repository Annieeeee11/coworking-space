package main

import (
	"net"
	"net/http"
	"net/http/httptest"
	"strings"

	"github.com/gorilla/websocket"
	"path/filepath"
	"testing"
	"time"
)

// newModOffice: "hostkey" is the office host's personal link, so whoever
// joins with it is an admin.
func newModOffice(t *testing.T) (*Hub, *httptest.Server) {
	h := NewHub()
	h.HostID = "host"
	h.resolve = func(key string, _ net.IP) (Owner, bool) {
		if key == "hostkey" {
			return Owner{ID: "host", Name: "boss"}, true
		}
		if key != "" {
			return Owner{ID: "other"}, true
		}
		return Owner{}, false
	}
	srv := httptest.NewServer(httptestHandler(h))
	t.Cleanup(srv.Close)
	return h, srv
}

func joinAs(t *testing.T, srv *httptest.Server, name, key string) *wsPeer {
	p := dialHub(t, srv.URL)
	p.send(map[string]any{"type": "join", "name": name, "key": key, "x": 241, "y": 108})
	p.until("you")
	return p
}

func TestAdminsAndKick(t *testing.T) {
	h, srv := newModOffice(t)
	boss := joinAs(t, srv, "boss", "hostkey")
	eve := joinAs(t, srv, "eve", "somebody-elses-key")
	if p := personNamed(h, "boss"); !p.Admin {
		t.Fatal("the host should be an admin")
	}
	if p := personNamed(h, "eve"); p.Admin {
		t.Fatal("another owner key must not make you an admin")
	}

	// a non-admin's mod actions do nothing
	eve.send(map[string]any{"type": "mod", "action": "kick", "to": boss.self})
	eve.send(map[string]any{"type": "mod", "action": "announce", "text": "free pizza"})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "boss").ID == "" {
		t.Fatal("a non-admin removed the admin")
	}

	// the admin removes eve; she's told, disconnected, and can't come back for a while
	boss.send(map[string]any{"type": "mod", "action": "kick", "to": eve.self})
	if m := eve.until("kicked"); m["by"] != "boss" {
		t.Fatalf("kicked = %v", m)
	}
	if n := boss.until("modNote"); n["text"] == "" {
		t.Fatal("admins should get a note")
	}
	deadline := time.Now().Add(2 * time.Second)
	for personNamed(h, "eve").ID != "" && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if personNamed(h, "eve").ID != "" {
		t.Fatal("eve is still in the office")
	}
	again := dialHub(t, srv.URL)
	again.send(map[string]any{"type": "join", "name": "eve2", "x": 241, "y": 108})
	again.until("kicked")
	if personNamed(h, "eve2").ID != "" {
		t.Fatal("a removed person got back in at once")
	}
	// the admin (same address, in this test) is never locked out
	joinAs(t, srv, "boss2", "hostkey")
}

func TestMuteDeleteAnnounce(t *testing.T) {
	h, srv := newModOffice(t)
	boss := joinAs(t, srv, "boss", "hostkey")
	ben := joinAs(t, srv, "ben", "")

	ben.send(map[string]any{"type": "chat", "channel": "office", "text": "spam spam"})
	id := boss.until("chat")["msg"].(map[string]any)["id"].(string)
	boss.send(map[string]any{"type": "mod", "action": "delete", "channel": "office", "id": id})
	if m := ben.until("chatDeleted"); m["id"] != id {
		t.Fatalf("chatDeleted = %v", m)
	}
	if len(h.ChatHistory()) != 0 {
		t.Fatalf("history still has it: %v", h.ChatHistory())
	}

	ben.send(map[string]any{"type": "media", "mic": true})
	ben.peopleState(func(map[string]string) bool { return personNamed(h, "ben").Mic })
	boss.send(map[string]any{"type": "mod", "action": "mute", "to": ben.self})
	if m := ben.until("muted"); m["on"] != true {
		t.Fatalf("muted = %v", m)
	}
	if p := personNamed(h, "ben"); !p.Muted || p.Mic {
		t.Fatalf("after mute: %+v", p)
	}
	ben.send(map[string]any{"type": "chat", "channel": "office", "text": "still here"})
	if e := ben.until("chatError"); e["error"] != "an admin muted you" {
		t.Fatalf("chatError = %v", e)
	}
	ben.send(map[string]any{"type": "media", "mic": true})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "ben").Mic {
		t.Fatal("a muted person turned their mic back on")
	}
	// reloading (a new socket from the same place) doesn't undo the mute
	again := dialHub(t, srv.URL)
	again.send(map[string]any{"type": "join", "name": "ben-again", "x": 241, "y": 108})
	if m := again.until("muted"); m["on"] != true {
		t.Fatalf("after a reload: muted = %v", m)
	}
	if p := personNamed(h, "ben-again"); !p.Muted {
		t.Fatalf("a reload undid the mute: %+v", p)
	}
	boss.send(map[string]any{"type": "mod", "action": "unmute", "to": ben.self})
	ben.match("muted", func(m map[string]any) bool { return m["on"] == false })
	// once unmuted, coming back starts unmuted
	third := joinAs(t, srv, "ben-third", "")
	_ = third
	if p := personNamed(h, "ben-third"); p.Muted {
		t.Fatalf("still muted after unmute: %+v", p)
	}

	boss.send(map[string]any{"type": "mod", "action": "announce", "text": "  standup in 5  "})
	if a := ben.until("announce"); a["text"] != "standup in 5" || a["name"] != "boss" {
		t.Fatalf("announce = %v", a)
	}
	// admins can't be muted by other admins
	boss2 := joinAs(t, srv, "boss2", "hostkey")
	boss2.send(map[string]any{"type": "mod", "action": "mute", "to": boss.self})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "boss").Muted {
		t.Fatal("an admin muted another admin")
	}
}

func TestAdminByGitHubLogin(t *testing.T) {
	h, srv := newAuthOffice(t)
	h.Admins["annie"] = true
	session := signIn(t, srv)
	hdr := http.Header{}
	hdr.Add("Cookie", session.Name+"="+session.Value)
	conn, _, err := websocketDial(srv.URL, hdr)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.WriteJSON(map[string]any{"type": "join", "name": "Annie"})
	for {
		var m map[string]any
		conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		if err := conn.ReadJSON(&m); err != nil {
			t.Fatal(err)
		}
		if m["type"] == "you" {
			if m["admin"] != true {
				t.Fatalf("you = %v", m)
			}
			return
		}
	}
}

func TestHandsAndTimer(t *testing.T) {
	h, srv := newModOffice(t)
	ana := dialHub(t, srv.URL)
	ana.send(map[string]any{"type": "join", "name": "ana", "x": 40, "y": 150}) // Huddle A
	ana.until("room")
	ben := joinAs(t, srv, "ben", "")

	ana.send(map[string]any{"type": "hand", "on": true})
	ben.peopleState(func(map[string]string) bool { return personNamed(h, "ana").Hand > 0 })

	// the open office has no timer; a room does, and newcomers see it
	ben.send(map[string]any{"type": "timer", "seconds": 300})
	ana.send(map[string]any{"type": "timer", "seconds": 300})
	tm := ana.until("timer")["timer"].(map[string]any)
	if end := int64(tm["end"].(float64)); end < time.Now().Add(290*time.Second).UnixMilli() || tm["by"] != "ana" {
		t.Fatalf("timer = %v", tm)
	}
	ben.send(map[string]any{"type": "move", "x": 60, "y": 150, "dir": "up"})
	r := ben.until("room")
	if r["timer"] == nil {
		t.Fatalf("walking in should show the running timer: %v", r)
	}
	if tm["byId"] != ana.self {
		t.Fatalf("timer should say who started it: %v", tm)
	}
	// ben can't stop or replace ana's running timer; ana can (the first
	// timer message ana sees is her own stop, so ben's did nothing)
	ben.send(map[string]any{"type": "timer", "seconds": 0})
	ben.send(map[string]any{"type": "timer", "seconds": 60})
	ben.send(map[string]any{"type": "chat", "channel": "office", "text": "sync"})
	ben.until("chat") // ben's messages are handled before ana's stop below
	ana.send(map[string]any{"type": "timer", "seconds": 0})
	if m := ana.until("timer"); m["timer"] != nil || m["by"] != "ana" {
		t.Fatalf("after ben's tries and ana's stop: %v", m)
	}
	// an admin can stop anyone's
	ana.send(map[string]any{"type": "timer", "seconds": 300})
	ana.until("timer")
	boss := dialHub(t, srv.URL)
	boss.send(map[string]any{"type": "join", "name": "boss", "key": "hostkey", "x": 50, "y": 150})
	boss.until("room")
	boss.send(map[string]any{"type": "timer", "seconds": 0})
	if m := ana.until("timer"); m["timer"] != nil || m["by"] != "boss" {
		t.Fatalf("admin stop: %v", m)
	}

	// leaving the room lowers your hand
	ana.send(map[string]any{"type": "move", "x": 241, "y": 108, "dir": "up"})
	ben.peopleState(func(map[string]string) bool { return personNamed(h, "ana").Hand == 0 })
}

func TestMapEditor(t *testing.T) {
	path := filepath.Join(t.TempDir(), "chat.db")
	st, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	h, srv := newModOffice(t)
	h.UseStore(st)
	boss := joinAs(t, srv, "boss", "hostkey")
	ben := joinAs(t, srv, "ben", "")

	objects := func(p *wsPeer, n int) []any {
		t.Helper()
		m := p.match("map", func(m map[string]any) bool { o, _ := m["objects"].([]any); return len(o) == n })
		o, _ := m["objects"].([]any)
		return o
	}
	ben.send(map[string]any{"type": "map", "op": "add", "kind": "plant", "x": 100, "y": 100}) // not an admin
	boss.send(map[string]any{"type": "map", "op": "add", "kind": "spaceship", "x": 100, "y": 100})
	boss.send(map[string]any{"type": "map", "op": "add", "kind": "plant", "x": 100, "y": 100})
	plant := objects(ben, 1)[0].(map[string]any)
	boss.send(map[string]any{"type": "map", "op": "add", "kind": "sign", "x": 120, "y": 90, "text": "Quiet zone please, thank you all"})
	sign := objects(ben, 2)[1].(map[string]any)
	if sign["text"] != "Quiet zone please, than…" {
		t.Fatalf("sign text should be clipped to 24: %q", sign["text"])
	}
	boss.send(map[string]any{"type": "map", "op": "move", "id": plant["id"], "x": 150, "y": 99999})
	moved := objects(ben, 2)[0].(map[string]any)
	if moved["x"] != 150.0 || moved["y"].(float64) > 1000 {
		t.Fatalf("moved = %v", moved)
	}
	boss.send(map[string]any{"type": "map", "op": "del", "id": sign["id"]})
	objects(ben, 1)
	time.Sleep(150 * time.Millisecond) // let the store write
	st.Close()

	st2, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	defer st2.Close()
	h2 := NewHub()
	h2.UseStore(st2)
	if o := h2.MapObjects(); len(o) != 1 || o[0].Kind != "plant" || o[0].X != 150 {
		t.Fatalf("after restart: %+v", o)
	}
}

func TestClientIP(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.5:1234" // a proxy (a public office trusts one)
	defer func(v bool) { trustProxy = v }(trustProxy)
	trustProxy = true
	r.Header.Add("X-Forwarded-For", "6.6.6.6, 203.0.113.9")
	if ip := clientIP(r).String(); ip != "203.0.113.9" {
		t.Fatalf("behind a proxy: %s", ip)
	}
	r.RemoteAddr = "198.51.100.7:1234" // not a proxy: the header is ignored
	if ip := clientIP(r).String(); ip != "198.51.100.7" {
		t.Fatalf("direct: %s", ip)
	}
}

func websocketDial(url string, hdr http.Header) (*websocket.Conn, *http.Response, error) {
	return websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(url, "http")+"/ws", hdr)
}

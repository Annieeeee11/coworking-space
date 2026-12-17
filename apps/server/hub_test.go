package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type wsPeer struct {
	t    *testing.T
	conn *websocket.Conn
	self string
	in   chan map[string]any
}

func dialHub(t *testing.T, url string) *wsPeer {
	t.Helper()
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(url, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	p := &wsPeer{t: t, conn: conn, in: make(chan map[string]any, 256)}
	go func() { // a read timeout would break the conn, so read in the background
		for {
			var m map[string]any
			if conn.ReadJSON(&m) != nil {
				close(p.in)
				return
			}
			p.in <- m
		}
	}()
	hello := p.until("hello")
	p.self, _ = hello["self"].(string)
	if rooms, _ := hello["rooms"].([]any); len(rooms) != len(Rooms) {
		t.Fatalf("hello rooms = %v", hello["rooms"])
	}
	return p
}

func (p *wsPeer) send(v map[string]any) {
	p.t.Helper()
	if err := p.conn.WriteJSON(v); err != nil {
		p.t.Fatal(err)
	}
}

// match waits (2s) for a message of type typ that ok accepts.
func (p *wsPeer) match(typ string, ok func(map[string]any) bool) map[string]any {
	p.t.Helper()
	deadline := time.After(2 * time.Second)
	for {
		select {
		case m, open := <-p.in:
			if !open {
				p.t.Fatalf("closed while waiting for %s", typ)
			}
			if m["type"] == typ && (ok == nil || ok(m)) {
				return m
			}
		case <-deadline:
			p.t.Fatalf("timed out waiting for %s", typ)
		}
	}
}

func (p *wsPeer) until(typ string) map[string]any { p.t.Helper(); return p.match(typ, nil) }

// chats collects chat texts that arrive within d.
func (p *wsPeer) chats(d time.Duration) []string {
	var out []string
	deadline := time.After(d)
	for {
		select {
		case m := <-p.in:
			if m["type"] == "chat" {
				msg := m["msg"].(map[string]any)
				out = append(out, msg["channel"].(string)+":"+msg["text"].(string))
			}
		case <-deadline:
			return out
		}
	}
}

// peopleState waits for a people list where want(name→"room/status") holds.
func (p *wsPeer) peopleState(want func(map[string]string) bool) map[string]string {
	p.t.Helper()
	var last map[string]string
	p.match("people", func(m map[string]any) bool {
		last = map[string]string{}
		for _, x := range m["people"].([]any) {
			q := x.(map[string]any)
			last[q["name"].(string)] = q["room"].(string) + "/" + q["status"].(string)
		}
		return want(last)
	})
	return last
}

func TestRoomAt(t *testing.T) {
	for _, c := range []struct {
		x, y float64
		want string
	}{{40, 150, "huddle-a"}, {140, 150, "huddle-b"}, {100, 220, "repo"}, {260, 220, "lounge"}, {400, 240, "game"}, {241, 108, ""}, {12, 150, ""}} {
		if got := RoomAt(c.x, c.y); got != c.want {
			t.Errorf("RoomAt(%v,%v) = %q, want %q", c.x, c.y, got, c.want)
		}
	}
}

func TestHubRoomsChatWaveStatus(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(httptestHandler(h))
	defer srv.Close()

	a, b, c := dialHub(t, srv.URL), dialHub(t, srv.URL), dialHub(t, srv.URL)
	a.send(map[string]any{"type": "join", "name": "ana", "look": "cat", "x": 40, "y": 150, "status": "focus"}) // starts in Huddle A
	if r := a.until("room"); r["room"] != "huddle-a" {
		t.Fatalf("ana's room = %v", r["room"])
	}
	b.send(map[string]any{"type": "join", "name": "ben", "x": 241, "y": 108})
	c.send(map[string]any{"type": "join", "name": "cy", "x": 241, "y": 108})
	time.Sleep(100 * time.Millisecond)

	// ben walks into Huddle A and gets its (empty) history
	b.send(map[string]any{"type": "move", "x": 60, "y": 150, "dir": "up"})
	if r := b.until("room"); r["room"] != "huddle-a" {
		t.Fatalf("ben's room = %v", r["room"])
	}
	c.peopleState(func(m map[string]string) bool {
		return m["ana"] == "huddle-a/focus" && m["ben"] == "huddle-a/active" && m["cy"] == "/active"
	})

	a.send(map[string]any{"type": "chat", "channel": "room", "text": "standup in here"})
	a.send(map[string]any{"type": "chat", "channel": "dm", "to": c.self, "text": "psst cy"})
	a.send(map[string]any{"type": "chat", "text": "hi office"})
	a.send(map[string]any{"type": "chat", "channel": "room:huddle-b", "text": "still my room"}) // the room you stand in wins
	a.send(map[string]any{"type": "chat", "channel": "lobby", "text": "lost"})                  // unknown: refused, not office
	if e := a.until("chatError"); e["error"] != "unknown chat channel" {
		t.Fatalf("unknown channel: %v", e)
	}
	if got := strings.Join(b.chats(300*time.Millisecond), "|"); got != "room:huddle-a:standup in here|office:hi office|room:huddle-a:still my room" {
		t.Errorf("ben got %q", got)
	}
	if got := strings.Join(c.chats(300*time.Millisecond), "|"); got != "dm:psst cy|office:hi office" {
		t.Errorf("cy got %q", got)
	}

	// cy can't use a room chat outside a room
	c.send(map[string]any{"type": "chat", "channel": "room", "text": "hello?"})
	if e := c.until("chatError"); !strings.Contains(e["error"].(string), "room") {
		t.Errorf("error = %v", e)
	}

	// a late joiner to the room gets its history
	c.send(map[string]any{"type": "move", "x": 50, "y": 160, "dir": "up"})
	r := c.until("room")
	hist, _ := json.Marshal(r["chat"])
	if !strings.Contains(string(hist), "standup in here") {
		t.Errorf("room history = %s", hist)
	}

	// waves go to one person; everyone sees the wave emote
	b.send(map[string]any{"type": "wave", "to": a.self})
	if w := a.until("wave"); w["name"] != "ben" || w["from"] != b.self {
		t.Errorf("wave = %v", w)
	}
	if e := c.until("emote"); e["id"] != b.self || e["emote"] != "wave" {
		t.Errorf("emote = %v", e)
	}

	// status changes reach everyone; junk statuses are ignored
	b.send(map[string]any{"type": "status", "status": "nonsense"})
	b.send(map[string]any{"type": "status", "status": "away"})
	c.peopleState(func(m map[string]string) bool { return m["ben"] == "huddle-a/away" })
}

func httptestHandler(h *Hub) http.Handler { return http.HandlerFunc(h.ServeWS) }

func TestChatStoreSQLite(t *testing.T) {
	path := filepath.Join(t.TempDir(), "chat.db")
	st, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHub()
	if err := h.UseStore(st); err != nil {
		t.Fatal(err)
	}
	p := Person{ID: "p1", Name: "ana", Look: "cat"}
	for i := 0; i < chatKeep+5; i++ {
		h.addChat(p, "office", fmt.Sprintf("m%d", i))
	}
	h.addChat(p, "room:lounge", "in the lounge")
	st.Enqueue(ChatMessage{ID: "dm1", Channel: "dm", From: "p1", Text: "secret", TS: 1}) // never stored
	time.Sleep(300 * time.Millisecond)                                                   // saves are async
	st.Close()

	st2, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	defer st2.Close()
	h2 := NewHub()
	if err := h2.UseStore(st2); err != nil {
		t.Fatal(err)
	}
	office := h2.ChatHistory()
	if len(office) != chatKeep || office[len(office)-1].Text != fmt.Sprintf("m%d", chatKeep+4) || office[0].Name != "ana" {
		t.Errorf("office after restart: %d msgs, last %+v", len(office), office[len(office)-1])
	}
	if r := h2.RoomHistory("lounge"); len(r) != 1 || r[0].Text != "in the lounge" {
		t.Errorf("lounge = %+v", r)
	}
	if dm, _ := st2.Recent("dm", 10); len(dm) != 0 {
		t.Error("direct messages must not be stored")
	}
	if st2.q("a = ? AND b = ?") != "a = ? AND b = ?" {
		t.Error("sqlite placeholders changed")
	}
	pg := &ChatStore{pg: true}
	if got := pg.q("a = ? AND b = ?"); got != "a = $1 AND b = $2" {
		t.Errorf("postgres placeholders = %q", got)
	}
}

func TestCheckOrigin(t *testing.T) {
	req := func(origin, host string) *http.Request {
		r := httptest.NewRequest("GET", "http://"+host+"/ws", nil)
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		return r
	}
	allowOrigin("")
	if !checkOrigin(req("http://office:8040", "office:8040")) || !checkOrigin(req("", "office:8040")) {
		t.Error("same origin and non-browser should pass")
	}
	if checkOrigin(req("http://evil.example", "office:8040")) || checkOrigin(req("http://localhost:3000", "localhost:8040")) {
		t.Error("other origins should fail without --dev-origin")
	}
	allowOrigin("http://localhost:3000/")
	defer allowOrigin("")
	if !checkOrigin(req("http://localhost:3000", "localhost:8040")) {
		t.Error("dev origin should pass")
	}
}

func TestDesksMediaAndRTC(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(httptestHandler(h))
	defer srv.Close()

	// the layout is consistent: desks don't sit inside rooms, rooms stay in the building
	for i, d := range Desks {
		if x, y := d.Seat(); RoomAt(x, y) != "" || x > World.BW || y > World.BH {
			t.Fatalf("desk %d seat (%v,%v) is in room %q or outside", i, x, y, RoomAt(x, y))
		}
	}
	for _, r := range Rooms {
		if r.X+r.W > World.BW || r.Y+r.H > World.BH {
			t.Fatalf("room %s leaves the building", r.ID)
		}
	}

	a, b := dialHub(t, srv.URL), dialHub(t, srv.URL)
	a.send(map[string]any{"type": "join", "name": "ana", "desk": true})
	a.until("you") // ana is in before ben asks for a desk
	b.send(map[string]any{"type": "join", "name": "ben", "desk": true})
	// ben's first people list (he only gets them once he's in) has both
	var me map[string]any
	b.match("people", func(m map[string]any) bool {
		ben := false
		for _, p := range m["people"].([]any) {
			pp := p.(map[string]any)
			if pp["name"] == "ana" {
				me = pp
			}
			ben = ben || pp["name"] == "ben"
		}
		return me != nil && ben
	})
	sx, sy := Desks[0].Seat()
	if me["desk"] != float64(0) || me["x"] != sx || me["y"] != sy {
		t.Fatalf("ana should start at desk 0's seat: %v", me)
	}

	// mic/cam state is broadcast
	a.send(map[string]any{"type": "media", "mic": true, "cam": false})
	b.match("people", func(m map[string]any) bool {
		for _, p := range m["people"].([]any) {
			if pp := p.(map[string]any); pp["name"] == "ana" && pp["mic"] == true && pp["cam"] == false {
				return true
			}
		}
		return false
	})

	// so is screen sharing, and turning it off again
	a.send(map[string]any{"type": "media", "mic": true, "cam": false, "screen": true})
	sharing := func(want bool) func(map[string]any) bool {
		return func(m map[string]any) bool {
			for _, p := range m["people"].([]any) {
				if pp := p.(map[string]any); pp["name"] == "ana" && pp["screen"] == want && pp["mic"] == true {
					return true
				}
			}
			return false
		}
	}
	b.match("people", sharing(true))
	a.send(map[string]any{"type": "media", "mic": true, "cam": false})
	b.match("people", sharing(false))

	// rtc goes only to the named person, with the sender's id
	a.send(map[string]any{"type": "rtc", "to": b.self, "data": map[string]any{"sdp": "v=0"}})
	r := b.until("rtc")
	if r["from"] != a.self || r["data"].(map[string]any)["sdp"] != "v=0" {
		t.Fatalf("rtc relay: %v", r)
	}

	// across the map, a call offer is dropped; a hang-up still gets through
	// (the bye arriving first shows the offer never did)
	a.send(map[string]any{"type": "move", "x": 40.0, "y": 40.0, "dir": "down"})
	b.match("pos", func(m map[string]any) bool { return m["id"] == a.self && m["x"] == 40.0 })
	time.Sleep(50 * time.Millisecond)
	a.send(map[string]any{"type": "rtc", "to": b.self, "data": map[string]any{"sdp": "far"}})
	a.send(map[string]any{"type": "rtc", "to": b.self, "data": map[string]any{"bye": true}})
	if r := b.until("rtc"); r["data"].(map[string]any)["bye"] != true {
		t.Fatalf("a far-away offer was relayed: %v", r)
	}

	// a returning name gets the same desk back
	if d := h.deskOf["ben"]; d != 1 {
		t.Fatalf("ben's desk = %d", d)
	}
}

func TestMayCall(t *testing.T) {
	near := Person{X: 100, Y: 100}
	cases := []struct {
		name string
		a, b Person
		want bool
	}{
		{"close in the open office", near, Person{X: 150, Y: 100}, true},
		{"far in the open office", near, Person{X: 600, Y: 100}, false},
		{"same room, far apart", Person{Room: "lounge"}, Person{Room: "lounge", X: 900}, true},
		{"one inside a room, one at its door", Person{Room: "huddle-a", X: 100, Y: 100}, Person{X: 105, Y: 100}, false},
		{"different rooms", Person{Room: "lounge"}, Person{Room: "huddle-a"}, false},
		{"spotlit reaches anyone", Person{Spot: true}, Person{Room: "lounge", X: 900}, true},
	}
	for _, c := range cases {
		if got := mayCall(c.a, c.b); got != c.want {
			t.Errorf("%s: mayCall = %v, want %v", c.name, got, c.want)
		}
	}
	if !isHangUp(json.RawMessage(`{"bye":true}`)) || isHangUp(json.RawMessage(`{"sdp":{"type":"offer"}}`)) {
		t.Error("isHangUp")
	}
}

// A flood of state changes from one socket turns into a handful of people
// broadcasts, and the last state still wins.
func TestPeopleBroadcastsAreBatched(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(http.HandlerFunc(h.ServeWS))
	defer srv.Close()
	a, b := dialHub(t, srv.URL), dialHub(t, srv.URL)
	a.send(map[string]any{"type": "join", "name": "ana", "look": "simple"})
	b.send(map[string]any{"type": "join", "name": "ben", "look": "simple"})
	b.peopleState(func(s map[string]string) bool { return s["ana"] != "" && s["ben"] != "" })

	for i := 0; i < 200; i++ {
		st := "busy"
		if i%2 == 0 {
			st = "away"
		}
		a.send(map[string]any{"type": "status", "status": st})
	}
	a.send(map[string]any{"type": "status", "status": "focus"})

	// count the people lists ben gets until ana's last status shows up
	n, deadline := 0, time.After(3*time.Second)
	for {
		select {
		case m := <-b.in:
			if m["type"] != "people" {
				continue
			}
			n++
			for _, x := range m["people"].([]any) {
				if q := x.(map[string]any); q["name"] == "ana" && q["status"] == "focus" {
					if n > 25 {
						t.Errorf("%d people broadcasts for 201 status changes", n)
					}
					return
				}
			}
		case <-deadline:
			t.Fatalf("ana's last status never arrived (%d broadcasts)", n)
		}
	}
}

// Nobody can pass as someone else: a taken or reserved name gets a number.
func TestNamesAreProtected(t *testing.T) {
	h, srv := newModOffice(t) // the host's key is "hostkey", owner name "boss"
	h.owners = func() []Owner { return []Owner{{ID: "host", Name: "boss"}, {ID: "t1", Name: "alice"}} }
	h.Admins["annie"] = true
	joinAs(t, srv, "Ben", "")
	joinAs(t, srv, "ben", "")         // someone already goes by it
	joinAs(t, srv, "BOSS", "")        // the host's name
	joinAs(t, srv, "annie", "")       // an admin's login
	joinAs(t, srv, "boss", "hostkey") // the host themself keeps it
	for _, want := range []string{"Ben", "ben 2", "BOSS 2", "annie 2", "boss"} {
		if personNamed(h, want).ID == "" {
			t.Errorf("nobody named %q; people: %v", want, h.People())
		}
	}
	if p := personNamed(h, "boss"); !p.Admin {
		t.Error("the real host should be the one called boss")
	}
}

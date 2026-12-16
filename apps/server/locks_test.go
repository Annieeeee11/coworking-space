package main

import (
	"net/http/httptest"
	"testing"
	"time"
)

func TestPrivateRooms(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(httptestHandler(h))
	defer srv.Close()

	locked := func(p *wsPeer, room string, want bool) map[string]any {
		t.Helper()
		return p.match("locks", func(m map[string]any) bool {
			_, has := m["locks"].(map[string]any)[room]
			return has == want
		})
	}

	a, b := dialHub(t, srv.URL), dialHub(t, srv.URL)
	a.send(map[string]any{"type": "join", "name": "ana", "x": 40, "y": 150}) // inside Huddle A
	a.until("room")
	b.send(map[string]any{"type": "join", "name": "ben", "x": 241, "y": 108})
	b.until("you")

	// the open office isn't lockable, nor is the town hall
	b.send(map[string]any{"type": "lock", "on": true})
	a.send(map[string]any{"type": "lock", "on": true})
	locked(b, "huddle-a", true)
	if l := h.Locks(); len(l) != 1 || len(l["huddle-a"]) != 1 {
		t.Fatalf("locks = %v", l)
	}

	// ben walks in, but a locked room he wasn't let into counts as outside
	b.send(map[string]any{"type": "move", "x": 60, "y": 150, "dir": "up"})
	time.Sleep(150 * time.Millisecond)
	if p := personNamed(h, "ben"); p.Room != "" {
		t.Fatalf("ben got into the locked room: %q", p.Room)
	}
	b.send(map[string]any{"type": "move", "x": 241, "y": 108, "dir": "up"})

	// he knocks; ana hears it and lets him in
	b.send(map[string]any{"type": "knock", "room": "huddle-a"})
	k := a.until("knock")
	if k["name"] != "ben" || k["room"] != "huddle-a" {
		t.Fatalf("knock = %v", k)
	}
	a.send(map[string]any{"type": "admit", "to": k["from"]})
	if m := b.until("admitted"); m["room"] != "huddle-a" || m["name"] != "ana" {
		t.Fatalf("admitted = %v", m)
	}
	time.Sleep(50 * time.Millisecond)
	b.send(map[string]any{"type": "move", "x": 60, "y": 150, "dir": "up"})
	if r := b.until("room"); r["room"] != "huddle-a" {
		t.Fatalf("ben's room after being let in = %v", r["room"])
	}

	// once everyone has left, the room unlocks itself
	a.send(map[string]any{"type": "move", "x": 241, "y": 100, "dir": "up"})
	time.Sleep(60 * time.Millisecond)
	b.send(map[string]any{"type": "move", "x": 241, "y": 108, "dir": "up"})
	locked(a, "huddle-a", false)
	if l := h.Locks(); len(l) != 0 {
		t.Fatalf("room should be unlocked once empty: %v", l)
	}
	// knocking on an open room does nothing
	b.send(map[string]any{"type": "knock", "room": "huddle-a"})

	// summon: ana asks ben over; only ben hears it, and not twice in a row
	a.send(map[string]any{"type": "summon", "to": personNamed(h, "ben").ID})
	if m := b.until("summon"); m["name"] != "ana" || m["from"] != personNamed(h, "ana").ID {
		t.Fatalf("summon = %v", m)
	}
	a.send(map[string]any{"type": "summon", "to": personNamed(h, "ben").ID})
	a.send(map[string]any{"type": "chat", "channel": "office", "text": "after"})
	b.match("chat", nil)
	for len(b.in) > 0 {
		if m := <-b.in; m["type"] == "summon" {
			t.Fatal("a second summon within 3s got through")
		}
	}
}

func TestLockedRoomUnlocksWhenLastOneDisconnects(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(httptestHandler(h))
	defer srv.Close()
	a, b := dialHub(t, srv.URL), dialHub(t, srv.URL)
	a.send(map[string]any{"type": "join", "name": "ana", "x": 40, "y": 150})
	a.until("room")
	b.send(map[string]any{"type": "join", "name": "ben", "x": 241, "y": 108})
	b.until("you")
	a.send(map[string]any{"type": "lock", "on": true})
	b.match("locks", func(m map[string]any) bool { return len(m["locks"].(map[string]any)) == 1 })
	a.conn.Close()
	b.match("locks", func(m map[string]any) bool { return len(m["locks"].(map[string]any)) == 0 })
}

func personNamed(h *Hub, name string) Person {
	for _, p := range h.People() {
		if p.Name == name {
			return p
		}
	}
	return Person{}
}

package main

import (
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func TestReactions(t *testing.T) {
	h := NewHub()
	srv := httptest.NewServer(httptestHandler(h))
	defer srv.Close()

	a, b := dialHub(t, srv.URL), dialHub(t, srv.URL)
	a.send(map[string]any{"type": "join", "name": "ana"})
	a.until("you")
	b.send(map[string]any{"type": "join", "name": "ben"})
	b.until("you")
	a.send(map[string]any{"type": "chat", "channel": "office", "text": "ship it?"})
	id := b.until("chat")["msg"].(map[string]any)["id"].(string)

	reactions := func(p *wsPeer) map[string]any {
		m := p.until("reaction")
		if m["id"] != id || m["channel"] != "office" {
			t.Fatalf("reaction event = %v", m)
		}
		r, _ := m["reactions"].(map[string]any)
		return r
	}
	// everyone in the office sees the same reactions
	seen := func() map[string]any {
		ra, rb := reactions(a), reactions(b)
		if !reflect.DeepEqual(ra, rb) {
			t.Fatalf("ana sees %v, ben sees %v", ra, rb)
		}
		return ra
	}

	b.send(map[string]any{"type": "react", "channel": "office", "id": id, "emoji": "👍"})
	if r := seen(); !reflect.DeepEqual(r["👍"], []any{"ben"}) {
		t.Fatalf("after ben's 👍: %v", r)
	}
	a.send(map[string]any{"type": "react", "channel": "office", "id": id, "emoji": "👍"})
	if r := seen(); !reflect.DeepEqual(r["👍"], []any{"ben", "ana"}) {
		t.Fatalf("after ana's 👍: %v", r)
	}
	b.send(map[string]any{"type": "react", "channel": "office", "id": id, "emoji": "👍"}) // toggles off
	if r := seen(); !reflect.DeepEqual(r["👍"], []any{"ana"}) {
		t.Fatalf("after ben's toggle: %v", r)
	}

	// emoji outside the set, unknown messages and DMs are ignored
	b.send(map[string]any{"type": "react", "channel": "office", "id": id, "emoji": "💩"})
	b.send(map[string]any{"type": "react", "channel": "office", "id": "nope", "emoji": "👍"})
	b.send(map[string]any{"type": "react", "channel": "dm", "id": id, "emoji": "👍"})
	b.send(map[string]any{"type": "react", "channel": "office", "id": id, "emoji": "🎉"})
	if r := seen(); !reflect.DeepEqual(r, map[string]any{"👍": []any{"ana"}, "🎉": []any{"ben"}}) {
		t.Fatalf("only the 🎉 should have landed: %v", r)
	}

	// the history newcomers get carries the reactions
	hist := h.ChatHistory()
	if got := hist[len(hist)-1].Reactions; !reflect.DeepEqual(got, map[string][]string{"👍": {"ana"}, "🎉": {"ben"}}) {
		t.Fatalf("history reactions = %v", got)
	}

	// room reactions only reach the room: nobody is in a room, so they are dropped
	a.send(map[string]any{"type": "react", "channel": "room", "id": id, "emoji": "👀"})
	select {
	case m := <-b.in:
		if m["type"] == "reaction" {
			t.Fatalf("a room reaction from outside a room got through: %v", m)
		}
	case <-time.After(200 * time.Millisecond):
	}
}

func TestReactionSnapshotsAreStable(t *testing.T) {
	h := NewHub()
	m := h.addChat(Person{ID: "p1", Name: "ana"}, "office", "hi")
	h.toggleReaction("office", m.ID, "👍", "ana")
	before := h.ChatHistory()
	h.toggleReaction("office", m.ID, "👍", "ben")
	if got := before[0].Reactions["👍"]; !reflect.DeepEqual(got, []string{"ana"}) {
		t.Fatalf("an earlier snapshot changed: %v", got)
	}
	if _, _, ok := h.toggleReaction("room:lounge", m.ID, "👍", "ana"); ok {
		t.Fatal("a message must be found only in its own channel")
	}
}

func TestReactionsSurviveRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "chat.db")
	st, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHub()
	if err := h.UseStore(st); err != nil {
		t.Fatal(err)
	}
	m := h.addChat(Person{ID: "p1", Name: "ana"}, "room:lounge", "lunch?")
	h.toggleReaction("room:lounge", m.ID, "🎉", "ana")
	h.toggleReaction("room:lounge", m.ID, "🎉", "ben")
	h.toggleReaction("room:lounge", m.ID, "👀", "ben")
	h.toggleReaction("room:lounge", m.ID, "👀", "ben") // and off again
	st.Close()                                        // drains the queue

	st2, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	defer st2.Close()
	h2 := NewHub()
	if err := h2.UseStore(st2); err != nil {
		t.Fatal(err)
	}
	r := h2.RoomHistory("lounge")
	if len(r) != 1 || !reflect.DeepEqual(r[0].Reactions, map[string][]string{"🎉": {"ana", "ben"}}) {
		t.Fatalf("after restart: %+v", r)
	}
}

func TestStage(t *testing.T) {
	staged := 0
	for _, r := range Rooms {
		if r.Stage == nil {
			continue
		}
		staged++
		s := *r.Stage
		if s.X < r.X || s.Y < r.Y || s.X+s.W > r.X+r.W || s.Y+s.H > r.Y+r.H {
			t.Fatalf("%s's stage leaves the room", r.ID)
		}
		if !s.Contains(s.X+1, s.Y+1) || s.Contains(s.X+s.W, s.Y) {
			t.Fatal("Contains is off")
		}
	}
	if staged != 1 {
		t.Fatalf("want one room with a stage (town hall), got %d", staged)
	}
}

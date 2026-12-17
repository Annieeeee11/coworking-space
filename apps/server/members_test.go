package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// newMembersOffice is newModOffice plus /api/enter and a gated /api/people.
func newMembersOffice(t *testing.T, h *Hub) *httptest.Server {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/enter", h.Enter)
	mux.HandleFunc("/api/people", h.Gate(func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]any{"ok": true}) }))
	mux.HandleFunc("/", h.ServeWS)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

// firstMessage dials the office and returns the type of what it says first.
func firstMessage(t *testing.T, url string, hdr http.Header) string {
	t.Helper()
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(url, "http")+"/ws", hdr)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	var m map[string]any
	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	if err := conn.ReadJSON(&m); err != nil {
		t.Fatal(err)
	}
	return m["type"].(string)
}

func enter(t *testing.T, url string, body map[string]any, hdr http.Header) (*http.Response, *http.Cookie) {
	t.Helper()
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest(http.MethodPost, url+"/api/enter", bytes.NewReader(b))
	for k, v := range hdr {
		req.Header[k] = v
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	for _, c := range res.Cookies() {
		if c.Name == passCookie {
			return res, c
		}
	}
	return res, nil
}

func getStatus(t *testing.T, url string, hdr http.Header) int {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	for k, v := range hdr {
		req.Header[k] = v
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func cookieHeader(c *http.Cookie) http.Header {
	return http.Header{"Cookie": {c.Name + "=" + c.Value}}
}

func TestMembersOnly(t *testing.T) {
	h, _ := newModOffice(t)
	srv := newMembersOffice(t, h)

	// open by default
	if typ := firstMessage(t, srv.URL, nil); typ != "hello" {
		t.Fatalf("open office said %q first", typ)
	}
	boss := joinAs(t, srv, "boss", "hostkey")
	boss.until("access") // admins get the settings
	eve := joinAs(t, srv, "eve", "")

	// only admins change it
	eve.send(map[string]any{"type": "access", "action": "membersOnly", "on": true})
	time.Sleep(100 * time.Millisecond)
	if h.membersOnly {
		t.Fatal("a visitor turned members only on")
	}
	boss.send(map[string]any{"type": "access", "action": "membersOnly", "on": true})
	acc := boss.match("access", func(m map[string]any) bool { return m["membersOnly"] == true })
	invite, _ := acc["invite"].(string)
	if len(invite) != 32 {
		t.Fatalf("invite = %q", invite)
	}

	// eve came in through the open door: she's shown out, the admin stays
	eve.until("gated")
	deadline := time.Now().Add(2 * time.Second)
	for personNamed(h, "eve").ID != "" && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if personNamed(h, "eve").ID != "" || personNamed(h, "boss").ID == "" {
		t.Fatalf("people = %+v", h.People())
	}

	// strangers see nothing: no hello, no API
	if typ := firstMessage(t, srv.URL, nil); typ != "gated" {
		t.Fatalf("stranger got %q", typ)
	}
	if code := getStatus(t, srv.URL+"/api/people", nil); code != http.StatusForbidden {
		t.Fatalf("api for a stranger = %d", code)
	}
	if code := getStatus(t, srv.URL+"/api/people", http.Header{"X-Office-Key": {"somebody-elses-key"}}); code != http.StatusForbidden {
		t.Fatalf("an unknown key opened the api: %d", code)
	}
	if code := getStatus(t, srv.URL+"/api/people", http.Header{"X-Office-Key": {"hostkey"}}); code != 200 {
		t.Fatalf("the host's key = %d", code)
	}

	// a wrong invite gets nothing; the right one gets a pass that opens the door
	if res, c := enter(t, srv.URL, map[string]any{"invite": "nope"}, nil); res.StatusCode != http.StatusForbidden || c != nil {
		t.Fatalf("wrong invite = %d %v", res.StatusCode, c)
	}
	res, pass := enter(t, srv.URL, map[string]any{"invite": invite}, nil)
	if res.StatusCode != 200 || pass == nil || !pass.HttpOnly {
		t.Fatalf("invite = %d %+v", res.StatusCode, pass)
	}
	if typ := firstMessage(t, srv.URL, cookieHeader(pass)); typ != "hello" {
		t.Fatalf("with a pass got %q", typ)
	}

	// a teammate's known key also gets a pass
	if res, c := enter(t, srv.URL, map[string]any{"key": "hostkey"}, nil); res.StatusCode != 200 || c == nil {
		t.Fatalf("host key enter = %d", res.StatusCode)
	}

	// a new invite link turns old passes off
	boss.send(map[string]any{"type": "access", "action": "newInvite"})
	boss.match("access", func(m map[string]any) bool { return m["invite"] != invite })
	if typ := firstMessage(t, srv.URL, cookieHeader(pass)); typ != "gated" {
		t.Fatalf("old pass got %q", typ)
	}

	// back to open
	boss.send(map[string]any{"type": "access", "action": "membersOnly", "on": false})
	boss.match("access", func(m map[string]any) bool { return m["membersOnly"] == false })
	if typ := firstMessage(t, srv.URL, nil); typ != "hello" {
		t.Fatalf("reopened office said %q", typ)
	}
}

func TestMembersSignedIn(t *testing.T) {
	h, srv := newAuthOffice(t)
	mux := http.NewServeMux()
	mux.HandleFunc("/api/enter", h.Enter)
	mux.HandleFunc("/ws", h.ServeWS)
	h.Auth.Routes(mux)
	srv.Config.Handler = mux
	h.membersOnly = true
	session := cookieHeader(signIn(t, srv))

	if typ := firstMessage(t, srv.URL, session); typ != "gated" {
		t.Fatalf("signed in but not a member got %q", typ)
	}
	// coming in with the invite while signed in makes annie a member for good
	res, pass := enter(t, srv.URL, map[string]any{"invite": h.invite}, session)
	if res.StatusCode != 200 {
		t.Fatalf("enter = %d", res.StatusCode)
	}
	if pass != nil {
		t.Fatal("a member got an invite pass: it would outlive their membership")
	}
	if !h.members["annie"] {
		t.Fatalf("members = %v", h.members)
	}
	h.mu.Lock()
	h.invite = newInvite()
	h.mu.Unlock()
	if typ := firstMessage(t, srv.URL, session); typ != "hello" {
		t.Fatalf("a member got %q after a new invite", typ)
	}
	// removing her shuts the door again, whatever her browser kept (a
	// guest's pass from the current invite is still honoured on its own);
	// admins by login always get in
	delete(h.members, "annie")
	if typ := firstMessage(t, srv.URL, session); typ != "gated" {
		t.Fatalf("removed member got %q", typ)
	}
	guest := &http.Cookie{Name: passCookie, Value: h.passFor(h.invite)}
	if typ := firstMessage(t, srv.URL, cookieHeader(guest)); typ != "hello" {
		t.Fatalf("a guest pass for the current invite got %q", typ)
	}
	// an admin removing her sticks: the invite her browser saved can't add
	// her back, nor can a guest pass she got before; adding her back can
	h.members["annie"] = true
	h.setAccess(&client{admin: true, person: Person{Name: "boss"}}, &wsMsg{Action: "removeMember", Text: "annie"})
	if res, _ := enter(t, srv.URL, map[string]any{"invite": h.invite}, session); res.StatusCode != http.StatusForbidden || h.members["annie"] {
		t.Fatalf("a removed member re-entered with the invite: %d %v", res.StatusCode, h.members)
	}
	withPass := http.Header{"Cookie": {session.Get("Cookie") + "; " + guest.Name + "=" + guest.Value}}
	if typ := firstMessage(t, srv.URL, withPass); typ != "gated" {
		t.Fatalf("a removed member got in with an old guest pass: %q", typ)
	}
	h.setAccess(&client{admin: true, person: Person{Name: "boss"}}, &wsMsg{Action: "addMember", Text: "annie"})
	if typ := firstMessage(t, srv.URL, session); typ != "hello" || h.removed["annie"] {
		t.Fatalf("added back: %q removed=%v", typ, h.removed)
	}
	delete(h.members, "annie")
	h.Admins["annie"] = true
	if typ := firstMessage(t, srv.URL, session); typ != "hello" {
		t.Fatalf("admin got %q", typ)
	}
}

func TestMembersSaved(t *testing.T) {
	path := t.TempDir() + "/chat.db"
	st, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHub()
	if err := h.UseStore(st); err != nil {
		t.Fatal(err)
	}
	invite := h.invite
	c := &client{admin: true, person: Person{Name: "boss"}}
	h.setAccess(c, &wsMsg{Action: "membersOnly", On: true})
	h.setAccess(c, &wsMsg{Action: "addMember", Text: "@Annie"})
	h.setAccess(c, &wsMsg{Action: "addMember", Text: "not a login!"})
	h.setAccess(c, &wsMsg{Action: "addMember", Text: "ben"})
	h.setAccess(c, &wsMsg{Action: "removeMember", Text: "ben"})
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
	if !h2.membersOnly || h2.invite != invite || !h2.members["annie"] || len(h2.members) != 1 {
		t.Fatalf("after restart: only=%v invite same=%v members=%v", h2.membersOnly, h2.invite == invite, h2.members)
	}
	if !h2.removed["ben"] {
		t.Fatalf("the removed list didn't survive a restart: %v", h2.removed)
	}
}

func TestSpotlight(t *testing.T) {
	h, srv := newModOffice(t)
	boss := joinAs(t, srv, "boss", "hostkey")
	eve := joinAs(t, srv, "eve", "")
	bob := joinAs(t, srv, "bob", "")

	// visitors can't spotlight
	eve.send(map[string]any{"type": "mod", "action": "spotlight", "to": eve.self})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "eve").Spot {
		t.Fatal("a visitor spotlighted herself")
	}

	boss.send(map[string]any{"type": "mod", "action": "spotlight", "to": eve.self})
	if m := eve.until("spotlit"); m["on"] != true || m["by"] != "boss" {
		t.Fatalf("spotlit = %v", m)
	}
	bob.match("people", func(m map[string]any) bool { return strings.Contains(toJSON(m), `"spot":true`) })

	// she can end her own; bob can't end hers
	boss.send(map[string]any{"type": "mod", "action": "spotlight", "to": boss.self}) // admins can spotlight themselves
	time.Sleep(100 * time.Millisecond)
	bob.send(map[string]any{"type": "spotlight", "on": false})
	eve.send(map[string]any{"type": "spotlight", "on": false})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "eve").Spot || !personNamed(h, "boss").Spot {
		t.Fatalf("eve=%v boss=%v", personNamed(h, "eve").Spot, personNamed(h, "boss").Spot)
	}

	// muting ends a spotlight, and a muted person can't get one
	boss.send(map[string]any{"type": "mod", "action": "spotlight", "to": bob.self})
	time.Sleep(100 * time.Millisecond)
	boss.send(map[string]any{"type": "mod", "action": "mute", "to": bob.self})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "bob").Spot {
		t.Fatal("a muted person is still spotlighted")
	}
	boss.send(map[string]any{"type": "mod", "action": "spotlight", "to": bob.self})
	time.Sleep(100 * time.Millisecond)
	if personNamed(h, "bob").Spot {
		t.Fatal("spotlighted a muted person")
	}
}

func toJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// newAPITest starts a hub websocket server and returns the hub, an API over
// it, and the server URL for websocket peers.
func newAPITest(t *testing.T, hostKey string) (*Hub, *API, string) {
	t.Helper()
	h := NewHub()
	office := NewOffice(Owner{ID: OwnerID(hostKey), Name: "vaanya"}, "owner", h, fakeLocal{map[string]Bot{"a": {ID: "a", Name: "Juno"}}}, &fakeSender{})
	office.SetHostKey(hostKey)
	h.resolve = office.Resolve
	srv := httptest.NewServer(http.HandlerFunc(h.ServeWS))
	t.Cleanup(srv.Close)
	return h, &API{Hub: h, Office: office}, srv.URL
}

func apiCall(a *API, method, target, remote, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.RemoteAddr = remote
	req.Host = "localhost:8040" // a browser on this machine names localhost
	rr := httptest.NewRecorder()
	if strings.HasPrefix(target, "/api/people") {
		a.People(rr, req)
	} else {
		a.Chat(rr, req)
	}
	return rr
}

func TestAPIPeopleAndChatHistory(t *testing.T) {
	_, a, url := newAPITest(t, "host-key-0123456789")
	ana, cy := dialHub(t, url), dialHub(t, url)
	ana.send(map[string]any{"type": "join", "name": "ana", "x": 40, "y": 150, "status": "focus"}) // Huddle A
	ana.until("room")
	cy.send(map[string]any{"type": "join", "name": "cy", "x": 241, "y": 108})
	cy.peopleState(func(m map[string]string) bool { return m["ana"] == "huddle-a/focus" && m["cy"] == "/active" })

	rr := apiCall(a, "GET", "/api/people", "8.8.8.8:1", "")
	var people struct {
		People []map[string]any `json:"people"`
	}
	json.Unmarshal(rr.Body.Bytes(), &people)
	if rr.Code != 200 || len(people.People) != 2 {
		t.Fatalf("people: %d %s", rr.Code, rr.Body)
	}
	for _, p := range people.People {
		if _, ok := p["id"]; ok {
			t.Errorf("people should not carry ids: %v", p)
		}
		if p["name"] == "ana" && (p["room"] != "huddle-a" || p["status"] != "focus" || p["roomName"] != "Huddle A") {
			t.Errorf("ana = %v", p)
		}
	}

	ana.send(map[string]any{"type": "chat", "channel": "dm", "to": cy.self, "text": "secret dm"})
	ana.send(map[string]any{"type": "chat", "channel": "room", "text": "room talk"})
	for i := range 3 {
		ana.send(map[string]any{"type": "chat", "text": "office " + string(rune('a'+i))})
	}
	cy.match("chat", func(m map[string]any) bool { return m["msg"].(map[string]any)["text"] == "office c" })

	get := func(q string) (int, string) {
		rr := apiCall(a, "GET", "/api/chat"+q, "8.8.8.8:1", "")
		return rr.Code, rr.Body.String()
	}
	code, body := get("")
	if code != 200 || !strings.Contains(body, "office a") || !strings.Contains(body, "office c") {
		t.Errorf("office chat: %d %s", code, body)
	}
	if code, body = get("?channel=office&limit=1"); strings.Contains(body, "office b") || !strings.Contains(body, "office c") {
		t.Errorf("limit 1: %d %s", code, body)
	}
	// a room's chat: not for anyone who asks, only the office's own tools
	if code, body = get("?channel=room:huddle-a"); code != http.StatusForbidden || strings.Contains(body, "room talk") {
		t.Errorf("room chat without a key: %d %s", code, body)
	}
	withKey := func(q string) (int, string) {
		req := httptest.NewRequest("GET", "/api/chat"+q, nil)
		req.RemoteAddr, req.Host = "8.8.8.8:1", "localhost:8040"
		req.Header.Set("X-Office-Key", "host-key-0123456789")
		rr := httptest.NewRecorder()
		a.Chat(rr, req)
		return rr.Code, rr.Body.String()
	}
	if code, body = withKey("?channel=room:huddle-a"); code != 200 || !strings.Contains(body, "room talk") || strings.Contains(body, "office a") {
		t.Errorf("room chat: %d %s", code, body)
	}
	a.Hub.mu.Lock()
	a.Hub.locks["huddle-a"] = map[string]bool{}
	a.Hub.mu.Unlock()
	if code, _ = withKey("?channel=room:huddle-a"); code != http.StatusForbidden {
		t.Errorf("a locked room's chat was served: %d", code)
	}
	a.Hub.addChat(Person{ID: "x", Name: "ana"}, "room:huddle-a", "locked talk")
	if strings.Contains(fmt.Sprint(a.Hub.RoomHistory("huddle-a")), "locked talk") {
		t.Error("a locked room's chat was kept")
	}
	a.Hub.mu.Lock()
	delete(a.Hub.locks, "huddle-a")
	a.Hub.mu.Unlock()
	for _, q := range []string{"", "?channel=room:huddle-a", "?channel=dm", "?channel=room:nowhere", "?channel=" + cy.self} {
		code, body := get(q)
		if strings.Contains(body, "secret dm") {
			t.Errorf("%q leaked a DM: %s", q, body)
		}
		if (q == "?channel=dm" || q == "?channel=room:nowhere") && code != 400 {
			t.Errorf("%q: want 400, got %d", q, code)
		}
	}
}

func TestAPIPostChat(t *testing.T) {
	hostKey := "host-key-0123456789"
	h, a, url := newAPITest(t, hostKey)
	cy := dialHub(t, url)
	cy.send(map[string]any{"type": "join", "name": "cy"})
	cy.until("you")

	post := func(remote, body string) *httptest.ResponseRecorder {
		return apiCall(a, "POST", "/api/chat", remote, body)
	}
	if rr := post("100.101.102.103:1", `{"text":"no key"}`); rr.Code != 403 {
		t.Errorf("tailnet without key: want 403, got %d", rr.Code)
	}
	if rr := post("100.101.102.103:1", `{"text":"stranger","key":"some-other-key-0123456"}`); rr.Code != 403 {
		t.Errorf("unknown key: want 403, got %d", rr.Code)
	}
	if rr := post("192.168.1.20:1", `{"text":"lan","key":"`+hostKey+`"}`); rr.Code != 403 {
		t.Errorf("LAN: want 403, got %d", rr.Code)
	}
	if rr := post("100.101.102.103:1", `{"text":"   ","key":"`+hostKey+`"}`); rr.Code != 400 {
		t.Errorf("empty: want 400, got %d", rr.Code)
	}
	if rr := post("100.101.102.103:1", `{"text":"hello\nfrom claude","key":"`+hostKey+`"}`); rr.Code != 200 {
		t.Fatalf("with key: %d %s", rr.Code, rr.Body)
	}
	m := cy.match("chat", nil)["msg"].(map[string]any)
	if m["name"] != "vaanya (agent)" || m["text"] != "hello from claude" || m["channel"] != "office" {
		t.Errorf("broadcast = %v", m)
	}
	if hist := h.ChatHistory(); len(hist) != 1 || hist[0].Name != "vaanya (agent)" {
		t.Errorf("history = %v", hist)
	}

	// rate limit: 5 per 10s per owner (one used above)
	for i := range 4 {
		if rr := post("127.0.0.1:1", `{"text":"burst","key":"`+hostKey+`"}`); rr.Code != 200 {
			t.Fatalf("burst %d: %d", i, rr.Code)
		}
	}
	if rr := post("127.0.0.1:1", `{"text":"one too many","key":"`+hostKey+`"}`); rr.Code != http.StatusTooManyRequests {
		t.Errorf("6th post: want 429, got %d", rr.Code)
	}
	a.mu.Lock()
	for i := range a.chatTimes[a.Office.Host.ID] {
		a.chatTimes[a.Office.Host.ID][i] = time.Now().Add(-11 * time.Second)
	}
	a.mu.Unlock()
	if rr := post("127.0.0.1:1", `{"text":"after the window","key":"`+hostKey+`"}`); rr.Code != 200 {
		t.Errorf("after window: %d", rr.Code)
	}

	// loopback is the host on a private office, but never in public mode
	if rr := post("127.0.0.1:1", `{"text":"local host"}`); rr.Code != 200 {
		t.Errorf("private loopback: %d %s", rr.Code, rr.Body)
	}
	a.Office.Public, a.AllowAny = true, true
	if rr := post("127.0.0.1:1", `{"text":"proxied"}`); rr.Code != 403 {
		t.Errorf("public loopback without key: want 403, got %d", rr.Code)
	}
	if rr := post("8.8.8.8:1", `{"text":"cloud","key":"`+hostKey+`"}`); rr.Code != 200 {
		t.Errorf("public with key: %d %s", rr.Code, rr.Body)
	}
	if rr := apiCall(a, "DELETE", "/api/chat", "127.0.0.1:1", ""); rr.Code != 405 {
		t.Errorf("DELETE: %d", rr.Code)
	}
}

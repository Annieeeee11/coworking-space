package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// API is the small HTTP surface the MCP server (and any script) uses:
// GET /api/people, GET /api/chat and POST /api/chat.
type API struct {
	Hub      *Hub
	Office   *Office
	AllowAny bool // accept chat posts from any address, as PromptHandler does

	mu        sync.Mutex
	chatTimes map[string][]time.Time // by owner id
}

const apiChatPerWindow = 5
const apiChatWindow = 10 * time.Second

// personView is what the API shows about someone in the office.
type personView struct {
	Name     string `json:"name"`
	Status   string `json:"status"`
	Room     string `json:"room"`
	RoomName string `json:"roomName,omitempty"`
}

// chatView is one chat line as the API shows it.
type chatView struct {
	Channel string `json:"channel"`
	Name    string `json:"name"`
	Text    string `json:"text"`
	TS      int64  `json:"ts"`
}

// People serves GET /api/people.
func (a *API) People(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "GET only", http.StatusMethodNotAllowed)
		return
	}
	out := []personView{}
	for _, p := range a.Hub.People() {
		out = append(out, personView{Name: p.Name, Status: p.Status, Room: p.Room, RoomName: roomName(p.Room)})
	}
	writeJSON(w, http.StatusOK, map[string]any{"people": out})
}

// Chat serves GET /api/chat (read office or room history) and POST /api/chat
// (post to the office chat as an owner's agent).
func (a *API) Chat(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		a.readChat(w, r)
	case http.MethodPost:
		a.postChat(w, r)
	default:
		http.Error(w, "GET or POST only", http.StatusMethodNotAllowed)
	}
}

func (a *API) readChat(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := 30
	if n, err := strconv.Atoi(q.Get("limit")); err == nil && n > 0 {
		limit = min(n, 100)
	}
	channel := strings.TrimSpace(q.Get("channel"))
	var msgs []ChatMessage
	switch {
	case channel == "" || channel == "office":
		channel, msgs = "office", a.Hub.ChatHistory()
	default:
		room := strings.TrimPrefix(channel, "room:")
		if roomName(room) == "" {
			// only office and known rooms; direct messages are never served
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "channel must be office or room:<id>"})
			return
		}
		// over the API, a room's chat is only for the office's own people
		// (the host or a teammate's tools, by key), and never while locked;
		// in the office, you read a room's chat by walking in
		if !a.Hub.knownKey(a.Hub.keyFor(r, r.Header.Get("X-Office-Key"))) || a.Hub.RoomLocked(room) {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "a room's chat is for the people in it (and the office's own tools, while it isn't locked)"})
			return
		}
		channel, msgs = "room:"+room, a.Hub.RoomHistory(room)
	}
	if len(msgs) > limit {
		msgs = msgs[len(msgs)-limit:]
	}
	out := make([]chatView, 0, len(msgs))
	for _, m := range msgs {
		if m.Channel != channel { // belt and braces: never leak another channel or a DM
			continue
		}
		out = append(out, chatView{Channel: m.Channel, Name: m.Name, Text: m.Text, TS: m.TS})
	}
	writeJSON(w, http.StatusOK, map[string]any{"channel": channel, "messages": out})
}

func (a *API) postChat(w http.ResponseWriter, r *http.Request) {
	ip := remoteIP(r)
	if !a.AllowAny && !Allowed(ip) {
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "chat posts only from this machine or the tailnet"})
		return
	}
	var req struct {
		Text string `json:"text"`
		Key  string `json:"key"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<10)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad json"})
		return
	}
	owner, ok := a.Office.Resolve(a.Office.CanonicalKey(strings.TrimSpace(req.Key), r.Host), ip)
	if !ok || owner.Name == "" {
		// a key nobody in the office owns (no reporter connected) is not enough
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "a valid owner key is required"})
		return
	}
	text := cleanChat(req.Text)
	if text == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "empty message"})
		return
	}
	a.mu.Lock()
	if a.chatTimes == nil {
		a.chatTimes = map[string][]time.Time{}
	}
	times := a.chatTimes[owner.ID]
	allowed := rateLimit(&times, apiChatPerWindow, apiChatWindow)
	a.chatTimes[owner.ID] = times
	a.mu.Unlock()
	if !allowed {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{"ok": false, "error": "slow down: at most 5 messages per 10 seconds"})
		return
	}
	from := Person{ID: "agent-" + owner.ID, Name: owner.Name + " (agent)", Look: "robot"}
	m := a.Hub.addChat(from, "office", text)
	a.Hub.Broadcast(map[string]any{"type": "chat", "msg": m})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "message": chatView{Channel: m.Channel, Name: m.Name, Text: m.Text, TS: m.TS}})
}

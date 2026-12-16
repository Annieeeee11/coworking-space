package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// Person is someone who has the office open in a browser.
type Person struct {
	ID   string  `json:"id"`
	Name string  `json:"name"`
	Look string  `json:"look"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Dir  string  `json:"dir"`
}

// ChatMessage is one line in the office chat. History lives in memory only.
type ChatMessage struct {
	ID   string `json:"id"`
	From string `json:"from"` // person id
	Name string `json:"name"`
	Look string `json:"look"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
}

const chatKeep = 100
const chatMaxRunes = 400

// cleanChat trims a chat line to one tidy message, or "" if there is nothing.
func cleanChat(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '\n' || r == '\t' {
			return ' '
		}
		if r < 32 || r == 0x7f {
			return -1
		}
		return r
	}, s)
	return clipRunes(strings.TrimSpace(s), chatMaxRunes)
}

var emotes = map[string]bool{"wave": true, "heart": true, "coffee": true, "party": true}
var dirs = map[string]bool{"up": true, "down": true, "left": true, "right": true}

// clampPos keeps a reported position on the 480x270 map.
func clampPos(x, y float64) (float64, float64) {
	if x != x || y != y { // NaN
		return 240, 108
	}
	return max(4, min(476, x)), max(34, min(266, y))
}

var looks = map[string]bool{"hoodie": true, "simple": true, "cat": true, "robot": true}

type client struct {
	send   chan []byte
	person Person
	joined bool
}

// Hub fans events out to every open browser and tracks who is present.
type Hub struct {
	mu      sync.Mutex
	clients map[*client]bool
	roster  func() []BotView
	Mode    string // "live" or "demo", shown in the HUD
	Policy  string
	owners  func() []Owner
	resolve func(key string, ip net.IP) (Owner, bool)
	repo    func() map[string]any
	chat    []ChatMessage
}

// addChat stores a message (keeping the last chatKeep) and returns it.
func (h *Hub) addChat(from Person, text string) ChatMessage {
	m := ChatMessage{ID: newID(), From: from.ID, Name: from.Name, Look: from.Look, Text: text, TS: time.Now().UnixMilli()}
	h.mu.Lock()
	h.chat = append(h.chat, m)
	if len(h.chat) > chatKeep {
		h.chat = append([]ChatMessage(nil), h.chat[len(h.chat)-chatKeep:]...)
	}
	h.mu.Unlock()
	return m
}

func (h *Hub) ChatHistory() []ChatMessage {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]ChatMessage{}, h.chat...)
}

func NewHub() *Hub {
	return &Hub{clients: map[*client]bool{}, roster: func() []BotView { return nil }, Mode: "live", Policy: "owner",
		owners: func() []Owner { return nil }, resolve: func(string, net.IP) (Owner, bool) { return Owner{}, false },
		repo: func() map[string]any { return nil }}
}

func (h *Hub) Broadcast(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		select {
		case c.send <- b:
		default: // slow client; drop rather than block everyone
		}
	}
}

func (h *Hub) People() []Person {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.peopleLocked()
}

func (h *Hub) peopleLocked() []Person {
	out := []Person{}
	for c := range h.clients {
		if c.joined {
			out = append(out, c.person)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// PersonName returns the joined name for a person id, or "".
func (h *Hub) PersonName(id string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.joined && c.person.ID == id {
			return c.person.Name
		}
	}
	return ""
}

var upgrader = websocket.Upgrader{ReadBufferSize: 1024, WriteBufferSize: 4096}

func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	c := &client{send: make(chan []byte, 128), person: Person{ID: newID()}}
	h.mu.Lock()
	h.clients[c] = true
	h.mu.Unlock()

	ip := remoteIP(r)
	hello, _ := json.Marshal(map[string]any{"type": "hello", "self": c.person.ID, "mode": h.Mode, "policy": h.Policy,
		"bots": h.roster(), "owners": h.owners(), "people": h.People(), "repo": h.repo(), "chat": h.ChatHistory()})
	c.send <- hello

	done := make(chan struct{})
	go func() { // writer
		ping := time.NewTicker(25 * time.Second)
		defer ping.Stop()
		for {
			select {
			case b := <-c.send:
				conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if conn.WriteMessage(websocket.TextMessage, b) != nil {
					conn.Close()
					return
				}
			case <-ping.C:
				conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if conn.WriteMessage(websocket.PingMessage, nil) != nil {
					conn.Close()
					return
				}
			case <-done:
				return
			}
		}
	}()

	conn.SetReadLimit(4096)
	var lastMove, lastEmote time.Time
	var chatTimes []time.Time // for a 5 messages / 5 seconds limit
	for {
		var msg struct {
			Type  string  `json:"type"`
			Name  string  `json:"name"`
			Look  string  `json:"look"`
			X     float64 `json:"x"`
			Y     float64 `json:"y"`
			Dir   string  `json:"dir"`
			Emote string  `json:"emote"`
			Key   string  `json:"key"`
			Text  string  `json:"text"`
		}
		if err := conn.ReadJSON(&msg); err != nil {
			break
		}
		switch msg.Type {
		case "move":
			if !c.joined || time.Since(lastMove) < 40*time.Millisecond {
				continue
			}
			lastMove = time.Now()
			x, y := clampPos(msg.X, msg.Y)
			dir := msg.Dir
			if !dirs[dir] {
				dir = "down"
			}
			h.mu.Lock()
			c.person.X, c.person.Y, c.person.Dir = x, y, dir
			h.mu.Unlock()
			h.Broadcast(map[string]any{"type": "pos", "id": c.person.ID, "x": x, "y": y, "dir": dir})
			continue
		case "chat":
			text := cleanChat(msg.Text)
			if !c.joined || text == "" {
				continue
			}
			now := time.Now()
			recent := chatTimes[:0]
			for _, t := range chatTimes {
				if now.Sub(t) < 5*time.Second {
					recent = append(recent, t)
				}
			}
			chatTimes = recent
			if len(chatTimes) >= 5 {
				continue // too fast; drop
			}
			chatTimes = append(chatTimes, now)
			h.mu.Lock()
			from := c.person
			h.mu.Unlock()
			h.Broadcast(map[string]any{"type": "chat", "msg": h.addChat(from, text)})
			continue
		case "emote":
			if !c.joined || !emotes[msg.Emote] || time.Since(lastEmote) < 500*time.Millisecond {
				continue
			}
			lastEmote = time.Now()
			h.Broadcast(map[string]any{"type": "emote", "id": c.person.ID, "emote": msg.Emote})
			continue
		}
		if msg.Type == "join" {
			name := clipRunes(strings.Join(strings.Fields(msg.Name), " "), 20)
			if name == "" {
				name = "guest"
			}
			look := msg.Look
			if !looks[look] {
				look = "simple"
			}
			x, y := clampPos(msg.X, msg.Y)
			if msg.X == 0 && msg.Y == 0 { // older clients send no position: start at the welcome rug
				x, y = 241, 108
			}
			h.mu.Lock()
			c.person.Name, c.person.Look, c.joined = name, look, true
			c.person.X, c.person.Y, c.person.Dir = x, y, "down"
			h.mu.Unlock()
			h.Broadcast(map[string]any{"type": "people", "people": h.People()})
			you := map[string]any{"type": "you"}
			if o, ok := h.resolve(strings.TrimSpace(msg.Key), ip); ok {
				you["owner"] = o
			}
			if b, err := json.Marshal(you); err == nil {
				select {
				case c.send <- b:
				default:
				}
			}
		}
	}
	close(done)
	conn.Close()
	h.mu.Lock()
	delete(h.clients, c)
	wasJoined := c.joined
	h.mu.Unlock()
	if wasJoined {
		h.Broadcast(map[string]any{"type": "people", "people": h.People()})
	}
}

func newID() string {
	b := make([]byte, 6)
	rand.Read(b)
	return hex.EncodeToString(b)
}

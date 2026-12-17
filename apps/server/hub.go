package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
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
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Look   string  `json:"look"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Dir    string  `json:"dir"`
	Status string  `json:"status"` // active, busy, focus, away
	Room   string  `json:"room"`   // room id, "" in the open office
	Desk   int     `json:"desk"`   // index into Desks, -1 if none free
	Mic    bool    `json:"mic"`
	Cam    bool    `json:"cam"`
	Screen bool    `json:"screen"`          // sharing their screen
	Login  string  `json:"login,omitempty"` // GitHub login, when signed in
	Admin  bool    `json:"admin,omitempty"`
	Muted  bool    `json:"muted,omitempty"` // by an admin: no chat, no mic
	Hand   int64   `json:"hand,omitempty"`  // when they raised their hand (ms), 0 if down
	Spot   bool    `json:"spot,omitempty"`  // spotlighted by an admin: the whole office hears them
}

// ChatMessage is one chat line. Office and room history live in memory only;
// direct messages are relayed and never stored.
type ChatMessage struct {
	ID      string `json:"id"`
	Channel string `json:"channel"` // "office", "room:<id>" or "dm"
	From    string `json:"from"`    // person id
	To      string `json:"to,omitempty"`
	Name    string `json:"name"`
	Look    string `json:"look"`
	Text    string `json:"text"`
	TS      int64  `json:"ts"`
	// Reactions maps an emoji to who reacted with it. Never change a map in
	// place; see toggleReaction.
	Reactions map[string][]string `json:"reactions,omitempty"`
}

const chatKeep = 100     // office history
const roomChatKeep = 50  // per room
const chatMaxRunes = 400 // per message

var emotes = map[string]bool{"wave": true, "heart": true, "coffee": true, "party": true, "clap": true, "thumbs": true, "laugh": true, "wow": true}
var dirs = map[string]bool{"up": true, "down": true, "left": true, "right": true}
var statuses = map[string]bool{"active": true, "busy": true, "focus": true, "away": true}

// clampPos keeps a reported position inside the building.
func clampPos(x, y float64) (float64, float64) {
	if x != x || y != y { // NaN
		return 240, 108
	}
	return max(4, min(World.BW-4, x)), max(34, min(World.BH-4, y))
}

type client struct {
	send       chan []byte
	person     Person
	joined     bool
	account    Profile       // set when the browser is signed in
	admin      bool          // decided at join, see isAdmin
	banKey     string        // what a removal applies to, see banKey
	walkAt     time.Time     // see walk: when the walking allowance was last topped up
	walkBudget float64       // px this browser may still move right now
	ipKey      string        // their address as a ban key, to catch them signed out
	keyOK      bool          // joined with the host's or a connected teammate's key
	req        *http.Request // the websocket request, to re-check members-only
	closeConn  func()
}

// deskKey is who a desk is kept for between visits: the account when signed
// in, else the name.
func (c *client) deskKey(name string) string {
	if c.account.ID != "" {
		return c.account.ID
	}
	return name
}

// Hub fans events out to every open browser and tracks who is present.
type Hub struct {
	mu       sync.Mutex
	clients  map[*client]bool
	roster   func() []BotView
	Mode     string // "live" or "demo", shown in the HUD
	Policy   string
	owners   func() []Owner
	resolve  func(key string, ip net.IP) (Owner, bool)
	repo     func() map[string]any
	chat     []ChatMessage
	roomChat map[string][]ChatMessage
	store    *ChatStore     // optional: saves chat across restarts
	deskOf   map[string]int // name -> desk, so people keep their desk across visits

	peopleMu      sync.Mutex
	peoplePending bool                          // a coalesced people broadcast is on its way
	ICE           []any                         // WebRTC ICE servers handed to browsers
	Relay         func() []any                  // optional: a hosted relay's current login (Cloudflare), see relay.go
	TURN          *TURN                         // optional: a TURN relay with short-lived logins, see turn.go
	CanonKey      func(key, host string) string // see Office.CanonicalKey
	profiles      *Profiles                     // signed-in people's saved name and look
	locks         map[string]map[string]bool    // locked room -> person ids allowed in
	Admins        map[string]bool               // GitHub logins (lowercase) who are admins
	HostID        string                        // the office host's owner id: an admin too
	bans          map[string]time.Time          // removed by an admin until
	mutes         map[string]time.Time          // muted by an admin: ban key or address -> until when
	timers        map[string]RoomTimer          // room id -> its countdown
	lastSeen      map[string]seenAt             // where people were when they left, for a reconnect
	accountsSeen  map[string]time.Time          // signed-in accounts -> when this run first saw them
	mapObjs       []MapObject                   // things placed with the map editor
	membersOnly   bool                          // see members.go
	invite        string                        // the current invite code
	members       map[string]bool               // GitHub logins (lowercase) who may come in
	removed       map[string]bool               // logins an admin removed: the invite link can't add them back
	passSigner    *Auth                         // signs passes when there's no Auth
	Auth          *Auth                         // optional: sign in with GitHub
}

// defaultICE is a public STUN server: enough for most home and office
// networks. Set ICE_SERVERS (JSON) to add a TURN server for strict NATs.
var defaultICE = []any{map[string]any{"urls": []string{"stun:stun.l.google.com:19302"}}}

// assignDesk gives name their previous desk if it is free, else the first
// free one, else -1. Call with h.mu held.
func (h *Hub) assignDesk(c *client, name string) int {
	taken := map[int]bool{}
	for x := range h.clients {
		if x != c && x.joined && x.person.Desk >= 0 {
			taken[x.person.Desk] = true
		}
	}
	if d, ok := h.deskOf[name]; ok && !taken[d] {
		return d
	}
	for i := range Desks {
		if !taken[i] {
			if _, mine := h.deskOf[name]; !mine && len(h.deskOf) < maxRememberedDesks {
				h.deskOf[name] = i
			}
			return i
		}
	}
	return -1
}

func NewHub() *Hub {
	return &Hub{clients: map[*client]bool{}, roster: func() []BotView { return nil }, Mode: "live", Policy: "owner",
		owners: func() []Owner { return nil }, resolve: func(string, net.IP) (Owner, bool) { return Owner{}, false },
		repo: func() map[string]any { return nil }, roomChat: map[string][]ChatMessage{}, deskOf: map[string]int{}, ICE: defaultICE, profiles: NewProfiles(), locks: map[string]map[string]bool{},
		Admins: map[string]bool{}, bans: map[string]time.Time{}, mutes: map[string]time.Time{}, lastSeen: map[string]seenAt{}, accountsSeen: map[string]time.Time{}, timers: map[string]RoomTimer{},
		invite: newInvite(), members: map[string]bool{}, removed: map[string]bool{}, passSigner: &Auth{key: []byte(newInvite())}}
}

// addChat stores an office or room message and returns it.
func (h *Hub) addChat(from Person, channel, text string) ChatMessage {
	m := ChatMessage{ID: newID(), Channel: channel, From: from.ID, Name: from.Name, Look: from.Look, Text: text, TS: time.Now().UnixMilli()}
	h.mu.Lock()
	defer h.mu.Unlock()
	if channel == "office" {
		h.chat = keepLast(append(h.chat, m), chatKeep)
	} else if _, locked := h.locks[strings.TrimPrefix(channel, "room:")]; locked {
		// a locked room's chat goes only to who's there: it isn't kept, so
		// whoever walks in after the lock clears doesn't read the meeting
		return m
	} else {
		h.roomChat[channel] = keepLast(append(h.roomChat[channel], m), roomChatKeep)
	}
	if h.store != nil {
		h.store.Enqueue(m)
	}
	return m
}

func keepLast(s []ChatMessage, n int) []ChatMessage {
	if len(s) > n {
		return append([]ChatMessage(nil), s[len(s)-n:]...)
	}
	return s
}

func (h *Hub) ChatHistory() []ChatMessage {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]ChatMessage{}, h.chat...)
}

// RoomLocked reports whether room is locked right now.
func (h *Hub) RoomLocked(room string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	_, locked := h.locks[room]
	return locked
}

func (h *Hub) RoomHistory(room string) []ChatMessage {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]ChatMessage{}, h.roomChat["room:"+room]...)
}

// Broadcast sends v to everyone who has joined (see hello in ServeWS).
func (h *Hub) Broadcast(v any) { h.sendWhere(func(c *client) bool { return c.joined }, v) }

// joinedState is what a browser gets once its first join is let in.
func (h *Hub) joinedState(c *client) map[string]any {
	return map[string]any{"type": "state", "people": h.People(), "chat": h.ChatHistory(),
		"bots": h.roster(), "owners": h.owners(), "ice": h.iceFor(c.person.ID)}
}

// sendWhere sends v to every client for which pick returns true.
func (h *Hub) sendWhere(pick func(*client) bool, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if pick(c) {
			select {
			case c.send <- b:
			default: // slow client; drop rather than block everyone
			}
		}
	}
}

func (h *Hub) sendTo(c *client, v any) { h.sendWhere(func(x *client) bool { return x == c }, v) }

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
	_, p, ok := h.findPerson(id)
	if !ok {
		return ""
	}
	return p.Name
}

// PromptSender is the name of the person a prompt says it is from, or "" if
// that person's office tab isn't on the same address as the request: a
// prompt can't be labelled with, or walk over, someone else's avatar.
func (h *Hub) PromptSender(personID string, r *http.Request) string {
	c, p, ok := h.findPerson(personID)
	if !ok || c.ipKey != banKey(Profile{}, r) {
		return ""
	}
	return p.Name
}

// findPerson returns the joined client with this person id.
func (h *Hub) findPerson(id string) (*client, Person, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.joined && c.person.ID == id {
			return c, c.person, true
		}
	}
	return nil, Person{}, false
}

var upgrader = websocket.Upgrader{ReadBufferSize: 1024, WriteBufferSize: 4096}

// rateLimit allows n events per window; it remembers recent times in *ts.
func rateLimit(ts *[]time.Time, n int, window time.Duration) bool {
	now := time.Now()
	recent := (*ts)[:0]
	for _, t := range *ts {
		if now.Sub(t) < window {
			recent = append(recent, t)
		}
	}
	*ts = recent
	if len(recent) >= n {
		return false
	}
	*ts = append(*ts, now)
	return true
}

// wsMsg is anything a browser sends over the websocket; Type says which
// fields matter.
type wsMsg struct {
	Type    string          `json:"type"`
	Name    string          `json:"name"`
	Look    string          `json:"look"`
	X       float64         `json:"x"`
	Y       float64         `json:"y"`
	Dir     string          `json:"dir"`
	Emote   string          `json:"emote"`
	Key     string          `json:"key"`
	Text    string          `json:"text"`
	Channel string          `json:"channel"`
	To      string          `json:"to"`
	Status  string          `json:"status"`
	Mic     bool            `json:"mic"`
	Cam     bool            `json:"cam"`
	Screen  bool            `json:"screen"`
	Desk    bool            `json:"desk"`  // join: start at my desk
	ID      string          `json:"id"`    // react: the message
	On      bool            `json:"on"`    // lock
	Room    string          `json:"room"`  // knock
	Emoji   string          `json:"emoji"` // react
	Data    json.RawMessage `json:"data"`
	Action  string          `json:"action"`  // mod
	Seconds int             `json:"seconds"` // timer
	Kind    string          `json:"kind"`    // map
	Op      string          `json:"op"`      // map
}

func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	c := &client{send: make(chan []byte, 128), person: Person{ID: newID(), Status: "active", Desk: -1}, req: r}
	if acct, ok := h.Auth.Account(r); ok {
		c.account = acct
	}
	if !h.canEnter(r, c.account) { // members only, and nothing here shows they are one
		conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
		conn.WriteJSON(h.gatedMsg())
		conn.Close()
		return
	}
	c.banKey = banKey(c.account, r)
	c.ipKey = banKey(Profile{}, r)
	var once sync.Once
	c.closeConn = func() { once.Do(func() { conn.Close() }) }
	h.mu.Lock()
	h.sawAccount(c.account.ID)
	same := 0
	for x := range h.clients {
		if x.ipKey == c.ipKey {
			same++
		}
	}
	if same >= maxConnsPerAddress { // one address opening sockets by the thousand
		h.mu.Unlock()
		conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
		conn.WriteJSON(map[string]any{"type": "error", "error": "too many connections from your network"})
		conn.Close()
		return
	}
	h.clients[c] = true
	h.mu.Unlock()

	ip := remoteIP(r)
	// Before joining, a browser only gets the office itself (the map and its
	// agents, the preview behind the welcome screen). Who is here, the chat
	// and call servers come with the join, once it has passed the kick check
	// (see joinedState), so a kicked person or a silent script can't watch.
	hello, _ := json.Marshal(map[string]any{"type": "hello", "self": c.person.ID, "mode": h.Mode, "policy": h.Policy,
		"bots": h.roster(), "owners": h.owners(), "repo": h.repo(), "rooms": Rooms,
		"world": World, "desks": Desks, "locks": h.Locks(), "map": h.MapObjects(), "membersOnly": h.isMembersOnly()})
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

	// enterRoom records which room the person stands in, and on a change
	// gives them that room's chat history and tells everyone.
	// A locked room you weren't let into counts as outside.
	enterRoom := func(x, y float64) {
		room := RoomAt(x, y)
		h.mu.Lock()
		if room != "" && !h.mayEnter(room, c.person.ID) {
			room = ""
		}
		old := c.person.Room
		changed := old != room
		c.person.Room = room
		if changed {
			c.person.Hand = 0 // a raised hand belongs to the meeting you left
		}
		locksChanged := changed && h.leftRoom(old, c.person.ID)
		h.mu.Unlock()
		if locksChanged {
			h.Broadcast(map[string]any{"type": "locks", "locks": h.Locks()})
		}
		if !changed {
			return
		}
		h.sendTo(c, map[string]any{"type": "room", "room": room, "chat": h.RoomHistory(room), "timer": h.timerFor(room)})
		h.peopleChanged()
	}

	conn.SetReadLimit(32 << 10) // WebRTC offers are a few KB
	// The writer pings every 25 s and browsers answer on their own; a socket
	// that goes quiet for longer than that (a dead peer, an idle script) is
	// closed instead of holding a slot.
	conn.SetReadDeadline(time.Now().Add(idleFor))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(idleFor)) })
	var lastMove, lastEmote time.Time
	var chatTimes, waveTimes, rtcTimes, reactTimes, knockTimes, summonTimes, timerTimes, joinTimes, lockTimes, admitTimes []time.Time
	for {
		var msg wsMsg
		err := conn.ReadJSON(&msg)
		conn.SetReadDeadline(time.Now().Add(idleFor))
		if err != nil {
			break
		}
		if msg.Type != "join" && !c.joined {
			continue
		}
		switch msg.Type {
		case "move":
			if time.Since(lastMove) < 40*time.Millisecond {
				continue
			}
			lastMove = time.Now()
			x, y := clampPos(msg.X, msg.Y)
			dir := msg.Dir
			if !dirs[dir] {
				dir = "down"
			}
			h.mu.Lock()
			x, y = c.walk(x, y)
			c.person.X, c.person.Y, c.person.Dir = x, y, dir
			h.mu.Unlock()
			h.Broadcast(map[string]any{"type": "pos", "id": c.person.ID, "x": x, "y": y, "dir": dir})
			enterRoom(x, y)

		case "chat":
			text := cleanChat(msg.Text)
			if text == "" || !rateLimit(&chatTimes, 5, 5*time.Second) {
				continue
			}
			h.mu.Lock()
			from := c.person
			h.mu.Unlock()
			if from.Muted {
				h.sendTo(c, map[string]any{"type": "chatError", "error": "an admin muted you"})
				continue
			}
			channel := msg.Channel
			if strings.HasPrefix(channel, "room:") {
				channel = "room" // always the room you're standing in
			}
			switch channel {
			case "dm":
				target, to, ok := h.findPerson(msg.To)
				if !ok || to.ID == from.ID {
					h.sendTo(c, map[string]any{"type": "chatError", "to": msg.To, "error": "they're not in the office"})
					continue
				}
				m := ChatMessage{ID: newID(), Channel: "dm", From: from.ID, To: to.ID, Name: from.Name, Look: from.Look, Text: text, TS: time.Now().UnixMilli()}
				h.sendWhere(func(x *client) bool { return x == c || x == target }, map[string]any{"type": "chat", "msg": m})
			case "room":
				if from.Room == "" {
					h.sendTo(c, map[string]any{"type": "chatError", "error": "walk into a room to use its chat"})
					continue
				}
				m := h.addChat(from, "room:"+from.Room, text)
				h.sendWhere(func(x *client) bool { return x.joined && x.person.Room == from.Room }, map[string]any{"type": "chat", "msg": m})
			case "office", "":
				h.Broadcast(map[string]any{"type": "chat", "msg": h.addChat(from, "office", text)})
			default:
				// never guess: an unknown channel must not leak into the office chat
				h.sendTo(c, map[string]any{"type": "chatError", "error": "unknown chat channel"})
			}

		case "react":
			if !reactionEmoji[msg.Emoji] || msg.ID == "" || !rateLimit(&reactTimes, 10, 5*time.Second) {
				continue
			}
			h.mu.Lock()
			from := c.person
			h.mu.Unlock()
			if from.Muted {
				continue
			}
			channel := "office"
			switch {
			case msg.Channel == "room" || strings.HasPrefix(msg.Channel, "room:"):
				if from.Room == "" {
					continue
				}
				channel = "room:" + from.Room // only the room you're standing in
			case msg.Channel != "office" && msg.Channel != "":
				continue
			}
			m, _, ok := h.toggleReaction(channel, msg.ID, msg.Emoji, from.Name)
			if !ok {
				continue
			}
			ev := map[string]any{"type": "reaction", "channel": channel, "id": m.ID, "reactions": m.Reactions}
			if channel == "office" {
				h.Broadcast(ev)
			} else {
				h.sendWhere(func(x *client) bool { return x.joined && x.person.Room == from.Room }, ev)
			}

		case "lock": // lock or unlock the room you're in
			if !rateLimit(&lockTimes, 4, 10*time.Second) {
				continue
			}
			h.mu.Lock()
			changed := h.lockRoom(c, msg.On)
			room, by := c.person.Room, c.person.Name
			h.mu.Unlock()
			if changed {
				h.Broadcast(map[string]any{"type": "locks", "locks": h.Locks()})
				h.sendWhere(func(x *client) bool { return x.joined && x.person.Room == room && x != c },
					map[string]any{"type": "lockedBy", "room": room, "on": msg.On, "name": by})
			}

		case "knock": // ask the people in a locked room to let you in
			if !rateLimit(&knockTimes, 1, 3*time.Second) {
				continue
			}
			h.mu.Lock()
			_, locked := h.locks[msg.Room]
			from := c.person
			h.mu.Unlock()
			if !locked || from.Room == msg.Room {
				continue
			}
			h.sendWhere(func(x *client) bool { return x.joined && x.person.Room == msg.Room },
				map[string]any{"type": "knock", "room": msg.Room, "from": from.ID, "name": from.Name})

		case "admit": // let someone into the locked room you're in
			target, to, ok := h.findPerson(msg.To)
			if !ok || !rateLimit(&admitTimes, 5, 5*time.Second) {
				continue
			}
			h.mu.Lock()
			room := c.person.Room
			allowed, locked := h.locks[room]
			already := locked && allowed[to.ID]
			if locked && room != "" {
				allowed[to.ID] = true
			}
			by := c.person.Name
			h.mu.Unlock()
			if !locked || room == "" || already {
				continue // nothing changed: don't resend everyone the locks
			}
			h.Broadcast(map[string]any{"type": "locks", "locks": h.Locks()})
			h.sendTo(target, map[string]any{"type": "admitted", "room": room, "name": by})

		case "status":
			if !statuses[msg.Status] {
				continue
			}
			h.mu.Lock()
			c.person.Status = msg.Status
			h.mu.Unlock()
			h.peopleChanged()

		case "wave":
			target, to, ok := h.findPerson(msg.To)
			if !ok || target == c || !rateLimit(&waveTimes, 1, 1500*time.Millisecond) {
				continue
			}
			h.mu.Lock()
			from := c.person
			h.mu.Unlock()
			h.sendTo(target, map[string]any{"type": "wave", "from": from.ID, "name": from.Name})
			h.Broadcast(map[string]any{"type": "emote", "id": from.ID, "emote": "wave", "to": to.ID})

		case "summon": // ask someone to come over; they choose whether to walk
			target, _, ok := h.findPerson(msg.To)
			if !ok || target == c || !rateLimit(&summonTimes, 1, 3*time.Second) {
				continue
			}
			h.mu.Lock()
			from := c.person
			h.mu.Unlock()
			h.sendTo(target, map[string]any{"type": "summon", "from": from.ID, "name": from.Name})

		case "media": // mic / camera / screen share on or off, shown to everyone
			h.mu.Lock()
			mic := msg.Mic && !c.person.Muted // a muted person's mic stays off
			changed := c.person.Mic != mic || c.person.Cam != msg.Cam || c.person.Screen != msg.Screen
			c.person.Mic, c.person.Cam, c.person.Screen = mic, msg.Cam, msg.Screen
			h.mu.Unlock()
			if changed {
				h.peopleChanged()
			}

		case "rtc": // WebRTC signaling: relayed to one person, never stored
			if len(msg.Data) == 0 || len(msg.Data) > 16<<10 || !rateLimit(&rtcTimes, 80, 5*time.Second) {
				continue
			}
			target, to, ok := h.findPerson(msg.To)
			if !ok || target == c {
				continue
			}
			h.mu.Lock()
			from := c.person
			h.mu.Unlock()
			if !mayCall(from, to) && !isHangUp(msg.Data) {
				continue // only people who could hear each other may set up a call
			}
			h.sendTo(target, map[string]any{"type": "rtc", "from": c.person.ID, "data": msg.Data})

		case "mod":
			h.moderate(c, &msg)

		case "access": // admins: members only, invite link, member list
			h.mu.Lock()
			admin := c.admin
			h.mu.Unlock()
			if admin {
				h.setAccess(c, &msg)
			}

		case "spotlight": // end your own spotlight
			if !msg.On {
				h.setSpot(c, c, false)
			}

		case "hand": // raise or lower your hand
			h.raiseHand(c, msg.On)

		case "timer": // start (seconds > 0) or stop the countdown in your room
			if !rateLimit(&timerTimes, 3, 10*time.Second) {
				continue
			}
			h.setTimer(c, msg.Seconds)

		case "map": // map editor, admins only
			h.editMap(c, &msg)

		case "emote":
			if !emotes[msg.Emote] || time.Since(lastEmote) < 500*time.Millisecond {
				continue
			}
			lastEmote = time.Now()
			h.Broadcast(map[string]any{"type": "emote", "id": c.person.ID, "emote": msg.Emote})

		case "join":
			// the first join, then a rename now and then (each one may save a
			// profile and hand out a desk)
			if !rateLimit(&joinTimes, 4, 10*time.Second) {
				continue
			}
			name := cleanName(msg.Name, 20)
			if name == "" {
				name = "guest"
			}
			look := msg.Look
			if !validLook(look) {
				look = "simple"
			}
			x, y := clampPos(msg.X, msg.Y)
			if msg.X == 0 && msg.Y == 0 { // older clients send no position: start at the welcome rug
				x, y = 241, 108
			}
			admin := h.isAdmin(c, msg.Key, ip)
			reserved := h.reservedNames(msg.Key, ip, admin)
			placed := false // put somewhere other than where it asked
			h.mu.Lock()
			asked := name // before any " 2": a reconnect asks for the name its old connection still holds
			name = h.freeName(c, name, reserved)
			// by account and by address, so signing in or out doesn't undo it
			if !admin && (h.banned(c.banKey) || h.addressHeld(c, h.bans, kickFor)) {
				h.mu.Unlock()
				h.sendTo(c, map[string]any{"type": "kicked", "minutes": int(kickFor.Minutes())})
				time.AfterFunc(300*time.Millisecond, c.closeConn) // after the writer sends "kicked"
				continue
			}
			c.admin, c.person.Admin = admin, admin
			c.keyOK = c.keyOK || h.knownKey(msg.Key)
			mutedNow := !admin && !c.person.Muted && (h.mutedKey(c.banKey) || h.addressHeld(c, h.mutes, muteFor))
			if mutedNow { // muted before: a reload or a new tab doesn't undo it
				c.person.Muted, c.person.Mic, c.person.Spot = true, false, false
			}
			first := !c.joined
			if first || c.person.Name != name {
				c.person.Desk = h.assignDesk(c, c.deskKey(name))
			}
			c.person.Login = c.account.Login
			if c.joined {
				x, y = c.walk(x, y) // a rename or status change: no jumping across the map
			} else if sx, sy, moved := h.startAt(c, asked, x, y); moved {
				x, y = sx, sy
				placed = true
			}
			if msg.Desk && first && c.person.Desk >= 0 { // first visit this session: start at your desk
				x, y = Desks[c.person.Desk].Seat()
				placed = false // the browser jumps to its desk by itself
			}
			c.person.Name, c.person.Look, c.joined = name, look, true
			c.person.X, c.person.Y, c.person.Dir = x, y, "down"
			if statuses[msg.Status] {
				c.person.Status = msg.Status
			}
			h.mu.Unlock()
			if c.account.ID != "" { // signed in: this is the name and look to come back as
				p := c.account
				p.Name, p.Look = name, look
				h.profiles.Put(p)
			}
			if first {
				h.sendTo(c, h.joinedState(c))
			}
			h.Broadcast(map[string]any{"type": "people", "people": h.People()})
			you := map[string]any{"type": "you", "admin": admin}
			if o, ok := h.resolve(strings.TrimSpace(msg.Key), ip); ok {
				you["owner"] = o
			}
			h.sendTo(c, you)
			if placed {
				h.sendTo(c, map[string]any{"type": "place", "x": x, "y": y})
			}
			if mutedNow {
				h.sendTo(c, map[string]any{"type": "muted", "on": true})
			}
			if admin {
				h.sendTo(c, h.accessMsg())
			}
			enterRoom(x, y)
		}
	}
	close(done)
	conn.Close()
	h.mu.Lock()
	delete(h.clients, c)
	wasJoined := c.joined
	if wasJoined {
		h.remember(c)
	}
	locksChanged := h.leftRoom(c.person.Room, c.person.ID)
	h.mu.Unlock()
	if locksChanged {
		h.Broadcast(map[string]any{"type": "locks", "locks": h.Locks()})
	}
	if wasJoined {
		h.Broadcast(map[string]any{"type": "people", "people": h.People()})
	}
}

func newID() string {
	b := make([]byte, 6)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// callRange is how far apart (px) two people in the open office may still
// set up a call. Browsers call within 64 px (88 to keep one going); this
// leaves room for positions that arrive a little late.
const callRange = 160

// mayCall reports whether a and b could hear each other, so a call between
// them is allowed: a spotlight reaches everyone; inside rooms, only people in
// the same room (a locked room counts you inside only once you're let in);
// in the open office, people close together.
func mayCall(a, b Person) bool {
	if a.Spot || b.Spot {
		return true
	}
	if a.Room != "" || b.Room != "" {
		return a.Room == b.Room
	}
	return math.Hypot(a.X-b.X, a.Y-b.Y) <= callRange
}

// isHangUp reports whether a signaling message only ends a call, which is
// always let through.
func isHangUp(data json.RawMessage) bool {
	var m struct {
		Bye bool `json:"bye"`
	}
	return json.Unmarshal(data, &m) == nil && m.Bye
}

// peopleEvery is how often, at most, a change of status, mic, camera, hand or
// room resends the people list to everyone: changes that come faster are
// folded into one broadcast, so one busy socket can't flood the office.
const peopleEvery = 50 * time.Millisecond

// peopleChanged schedules one people broadcast soon, unless one is already
// on its way (it will carry this change too, since it reads the list when it
// fires).
func (h *Hub) peopleChanged() {
	h.peopleMu.Lock()
	defer h.peopleMu.Unlock()
	if h.peoplePending {
		return
	}
	h.peoplePending = true
	time.AfterFunc(peopleEvery, func() {
		h.peopleMu.Lock()
		h.peoplePending = false
		h.peopleMu.Unlock()
		h.Broadcast(map[string]any{"type": "people", "people": h.People()})
	})
}

const (
	maxConnsPerAddress = 40 // open sockets from one address (a whole office behind one NAT fits)
	idleFor            = 70 * time.Second
	maxRememberedDesks = 2000 // names whose desk we remember; past that, new names still get a free desk
)

// reservedNames are names a visitor may not take because they belong to
// someone else: the office's owners (the host and teammates whose agents are
// here) and the admins listed by login. Your own owner name stays yours
// (your personal link proves it), and admins may use any of them.
func (h *Hub) reservedNames(key string, ip net.IP, admin bool) map[string]bool {
	out := map[string]bool{}
	if admin {
		return out
	}
	mine := ""
	if h.resolve != nil {
		if o, ok := h.resolve(strings.TrimSpace(key), ip); ok {
			mine = nameKey(o.Name)
		}
	}
	if h.owners != nil {
		for _, o := range h.owners() {
			if n := nameKey(o.Name); n != "" && n != mine {
				out[n] = true
			}
		}
	}
	for login := range h.Admins {
		if k := nameKey(login); k != mine {
			out[k] = true
		}
	}
	return out
}

// freeName is name, or "name 2", "name 3"… when it's reserved or someone else
// in the office already goes by it (any letter case), so nobody can pass as
// someone else, or take over their reactions and blocks. Runs with h.mu held.
func (h *Hub) freeName(c *client, name string, reserved map[string]bool) string {
	taken := func(n string) bool {
		l := nameKey(n) // look-alike letters and hidden characters don't make a new name
		if reserved[l] {
			return true
		}
		for x := range h.clients {
			if x != c && x.joined && nameKey(x.person.Name) == l {
				return true
			}
		}
		return false
	}
	if !taken(name) {
		return name
	}
	for i := 2; ; i++ {
		suffix := fmt.Sprintf(" %d", i)
		n := clipRunes(name, 20-len(suffix)) + suffix
		if !taken(n) {
			return n
		}
	}
}

// ---- walking ----

// Everyone walks at playerSpeed (the browser's PLAYER_SPEED). The office
// lets a browser move only about as far as walking allows, so a modified one
// can't jump onto someone to be heard (and answered) without walking there.
const (
	playerSpeed = 62.0              // px a second
	walkRate    = playerSpeed * 1.5 // allowance refill, with room for lag
	walkBurst   = 100.0             // allowance saved up while standing (a lag spike)
)

// walkLimits is on except in tests that drop people straight into rooms.
var walkLimits = true

// walk moves c toward (x, y) by no more than its walking allowance.
// Runs with h.mu held.
func (c *client) walk(x, y float64) (float64, float64) {
	if !walkLimits {
		return x, y
	}
	now := time.Now()
	if c.walkAt.IsZero() {
		c.walkBudget = walkBurst
	} else {
		c.walkBudget = min(walkBurst, c.walkBudget+walkRate*now.Sub(c.walkAt).Seconds())
	}
	c.walkAt = now
	dx, dy := x-c.person.X, y-c.person.Y
	d := math.Hypot(dx, dy)
	if d <= c.walkBudget {
		c.walkBudget -= d
		return x, y
	}
	k := c.walkBudget / d
	c.walkBudget = 0
	return c.person.X + dx*k, c.person.Y + dy*k
}

// seenAt is where someone stood when their connection closed.
type seenAt struct {
	X, Y float64
	At   time.Time
}

const (
	reconnectWithin = 3 * time.Minute
	maxLastSeen     = 2000
)

func seenKey(c *client, name string) string { return c.banKey + "|" + strings.ToLower(name) }

// remember keeps where c stood, so reconnecting puts them back there.
// Runs with h.mu held.
func (h *Hub) remember(c *client) {
	if len(h.lastSeen) >= maxLastSeen {
		for k, v := range h.lastSeen {
			if time.Since(v.At) > reconnectWithin || len(h.lastSeen) >= maxLastSeen {
				delete(h.lastSeen, k)
			}
		}
	}
	h.lastSeen[seenKey(c, c.person.Name)] = seenAt{c.person.X, c.person.Y, time.Now()}
}

// onRug reports whether (x, y) is on the welcome rug, where a page starts.
func onRug(x, y float64) bool { return x >= 215 && x <= 267 && y >= 86 && y <= 126 }

// startAt is where a new connection may start: the spot it asks for if
// that's the welcome rug or near where it was before reconnecting, else
// the rug. moved says it was put somewhere else. Runs with h.mu held.
func (h *Hub) startAt(c *client, name string, x, y float64) (float64, float64, bool) {
	if !walkLimits || onRug(x, y) {
		return x, y, false
	}
	if s, ok := h.lastSeen[seenKey(c, name)]; ok && time.Since(s.At) < reconnectWithin && math.Hypot(x-s.X, y-s.Y) <= walkBurst+playerSpeed*time.Since(s.At).Seconds() {
		return x, y, false
	}
	// a reconnect whose old connection hasn't closed yet (Wi-Fi changed,
	// the laptop slept): it may come back where that one stands
	for x2 := range h.clients {
		if x2 != c && x2.joined && x2.banKey == c.banKey && nameKey(x2.person.Name) == nameKey(name) &&
			math.Hypot(x-x2.person.X, y-x2.person.Y) <= walkBurst {
			return x, y, false
		}
	}
	return 241, 108, true
}

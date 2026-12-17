package main

import (
	"strings"
	"time"
)

// Meeting extras: raised hands and a countdown per room.

// RoomTimer is a countdown everyone in a room sees.
type RoomTimer struct {
	End  int64  `json:"end"`  // ms since epoch
	By   string `json:"by"`   // who started it
	ByID string `json:"byId"` // their person id: only they (or an admin) can stop it early
	who  string // see timerOwner: lets them stop it after a reload
}

const timerMax = 2 * 60 * 60 // seconds

func (h *Hub) raiseHand(c *client, up bool) {
	h.mu.Lock()
	was := c.person.Hand != 0
	if up && !was {
		c.person.Hand = time.Now().UnixMilli()
	} else if !up {
		c.person.Hand = 0
	}
	changed := was != up
	h.mu.Unlock()
	if changed {
		h.peopleChanged()
	}
}

// timerOwner names whoever starts a timer across reloads: their account,
// or for a guest their address and name (names are unique in the office, so
// someone else on the same network doesn't count). Runs with h.mu held.
func timerOwner(c *client) string {
	if c.account.ID != "" {
		return c.account.ID
	}
	return c.banKey + "|" + strings.ToLower(c.person.Name)
}

// setTimer starts or stops the countdown in the room c stands in. Only rooms
// have one: the open office has no meeting to time.
func (h *Hub) setTimer(c *client, seconds int) {
	h.mu.Lock()
	room, by := c.person.Room, c.person.Name
	if room == "" {
		h.mu.Unlock()
		return
	}
	// a running countdown belongs to whoever started it (and admins); once
	// it has run out, anyone in the room may clear it or start another
	if cur, ok := h.timers[room]; ok && time.Now().UnixMilli() < cur.End && cur.ByID != c.person.ID && cur.who != timerOwner(c) && !c.admin {
		h.mu.Unlock()
		return
	}
	var t *RoomTimer
	if seconds > 0 {
		v := RoomTimer{End: time.Now().Add(time.Duration(min(seconds, timerMax)) * time.Second).UnixMilli(), By: by, ByID: c.person.ID, who: timerOwner(c)}
		h.timers[room] = v
		t = &v
	} else {
		delete(h.timers, room)
	}
	h.mu.Unlock()
	h.sendWhere(func(x *client) bool { return x.joined && x.person.Room == room },
		map[string]any{"type": "timer", "room": room, "timer": t, "by": by})
}

// timerFor is a room's running countdown, or nil.
func (h *Hub) timerFor(room string) *RoomTimer {
	h.mu.Lock()
	defer h.mu.Unlock()
	t, ok := h.timers[room]
	if !ok {
		return nil
	}
	if time.Now().UnixMilli() > t.End {
		delete(h.timers, room)
		return nil
	}
	return &t
}

// spotMax is how many people can be spotlighted at once.
const spotMax = 3

// setSpot spotlights target for the whole office, or ends it. Admins do both;
// anyone can end their own.
func (h *Hub) setSpot(by, target *client, on bool) {
	h.mu.Lock()
	if !target.joined || (on && (!by.admin || target.person.Muted)) || (!on && !by.admin && by != target) || target.person.Spot == on {
		h.mu.Unlock()
		return
	}
	if on {
		n := 0
		for c := range h.clients {
			if c.joined && c.person.Spot {
				n++
			}
		}
		if n >= spotMax {
			h.mu.Unlock()
			h.sendTo(by, map[string]any{"type": "modNote", "text": "Up to 3 people can be spotlighted at once"})
			return
		}
	}
	target.person.Spot = on
	name := by.person.Name
	h.mu.Unlock()
	if by != target {
		h.sendTo(target, map[string]any{"type": "spotlit", "on": on, "by": name})
	}
	h.Broadcast(map[string]any{"type": "people", "people": h.People()})
}

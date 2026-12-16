package main

import "time"

// Meeting extras: raised hands and a countdown per room.

// RoomTimer is a countdown everyone in a room sees.
type RoomTimer struct {
	End int64  `json:"end"` // ms since epoch
	By  string `json:"by"`  // who started it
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
		h.Broadcast(map[string]any{"type": "people", "people": h.People()})
	}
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
	var t *RoomTimer
	if seconds > 0 {
		v := RoomTimer{End: time.Now().Add(time.Duration(min(seconds, timerMax)) * time.Second).UnixMilli(), By: by}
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

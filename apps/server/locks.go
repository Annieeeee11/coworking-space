package main

// Private rooms. People inside a lockable room can lock it; from then on only
// they, and anyone they let in, count as inside: the room's chat and calls
// are theirs. Others can knock. A room unlocks by itself once it is empty.
// Everything here runs with h.mu held unless it says otherwise.

// lockRoom locks or unlocks the room c stands in. It reports whether
// anything changed.
func (h *Hub) lockRoom(c *client, on bool) bool {
	room := c.person.Room
	if room == "" || !roomLockable(room) {
		return false
	}
	if !on {
		if _, locked := h.locks[room]; !locked {
			return false
		}
		delete(h.locks, room)
		return true
	}
	if _, locked := h.locks[room]; locked {
		return false
	}
	allowed := map[string]bool{}
	for x := range h.clients {
		if x.joined && x.person.Room == room {
			allowed[x.person.ID] = true
		}
	}
	h.locks[room] = allowed
	return true
}

// mayEnter reports whether person id may be inside room.
func (h *Hub) mayEnter(room, id string) bool {
	allowed, locked := h.locks[room]
	return !locked || allowed[id]
}

// leftRoom forgets that id was let into room, and unlocks the room if
// nobody is left inside. It reports whether the locks changed.
func (h *Hub) leftRoom(room, id string) bool {
	allowed, locked := h.locks[room]
	if room == "" || !locked {
		return false
	}
	delete(allowed, id) // coming back means knocking again
	for x := range h.clients {
		if x.joined && x.person.Room == room && x.person.ID != id {
			return true
		}
	}
	delete(h.locks, room)
	return true
}

// lockView is who may be in each locked room, for browsers to draw doors.
func (h *Hub) lockView() map[string][]string {
	out := map[string][]string{}
	for room, allowed := range h.locks {
		ids := []string{}
		for id := range allowed {
			ids = append(ids, id)
		}
		out[room] = ids
	}
	return out
}

// Locks is lockView for callers without the lock.
func (h *Hub) Locks() map[string][]string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.lockView()
}

func roomLockable(id string) bool {
	for _, r := range Rooms {
		if r.ID == id {
			return r.Lockable
		}
	}
	return false
}

package main

import (
	"net"
	"net/http"
	"slices"
	"strings"
	"time"
)

// Admins and moderation.
//
// Who is an admin: anyone signed in with a GitHub login listed in ADMINS, and
// the office's own host (its personal link, or this machine when it trusts
// loopback). Admins can remove someone for a while, mute them, delete chat
// messages, post an announcement, unlock any room, lower hands and edit the
// map. Admins can't act on other admins.

const kickFor = 10 * time.Minute

// muteFor is how long a mute by address lasts. A mute by account lasts until
// an admin lifts it; one by address is shorter, as it also catches anyone
// else on that network (a café, an office) who comes in later.
const muteFor = time.Hour

// banKey is who a removal applies to: the account when signed in, else the
// address the request came from.
func banKey(acct Profile, r *http.Request) string {
	if acct.ID != "" {
		return acct.ID
	}
	ip := clientIP(r)
	if ip != nil && ip.To4() == nil && len(ip) == net.IPv6len {
		// one IPv6 home or office network has a whole /64 to pick from
		return "ip:" + ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
	}
	return "ip:" + ip.String()
}

// noAddress reports whether an address key says nothing about who it is:
// everyone reaching the office through a tunnel or proxy on this machine
// that passes no X-Forwarded-For shares the loopback address.
func noAddress(key string) bool {
	if !loopbackShared {
		return false
	}
	return key == "ip:127.0.0.1" || key == "ip:::1/64" || key == "ip:<nil>"
}

// loopbackShared is on except in tests, where every browser is on 127.0.0.1.
var loopbackShared = true

// addressHeld reports whether c is held back by a kick or mute on its
// address (m is h.bans or h.mutes, lasting dur). It catches signed-out
// visitors, and accounts first seen after it began (a kicked guest
// signing in with a new account), but not people already signed in on that
// network: kicking one person must not shut out their whole office.
// Runs with h.mu held.
func (h *Hub) addressHeld(c *client, m map[string]time.Time, dur time.Duration) bool {
	if c.ipKey == c.banKey || noAddress(c.ipKey) {
		return false // signed out: the account key is the address key, checked already
	}
	until, ok := m[c.ipKey]
	if !ok || time.Now().After(until) {
		return false
	}
	seen, ok := h.accountsSeen[c.account.ID]
	return !ok || seen.After(until.Add(-dur))
}

// kickedRequest reports whether an HTTP request comes from someone kicked,
// so the API doesn't hand them the chat their connection no longer gets.
func (h *Hub) kickedRequest(r *http.Request, acct Profile) bool {
	c := &client{account: acct, banKey: banKey(acct, r), ipKey: banKey(Profile{}, r)}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.banned(c.banKey) || h.addressHeld(c, h.bans, kickFor)
}

// sawAccount notes when this run of the office first saw an account.
// Runs with h.mu held.
func (h *Hub) sawAccount(id string) {
	if id == "" {
		return
	}
	if _, ok := h.accountsSeen[id]; ok {
		return
	}
	if len(h.accountsSeen) >= maxAccountsSeen {
		for k := range h.accountsSeen { // full: forget any one
			delete(h.accountsSeen, k)
			break
		}
	}
	h.accountsSeen[id] = time.Now()
}

const maxAccountsSeen = 20000

// trustProxy is set when a proxy on a private address passes visitors along
// (a public office on Render, Fly…, or --trust-proxy). Otherwise anyone on
// the same network could make up an X-Forwarded-For address.
var trustProxy bool

// clientIP is the visitor's address. Behind a proxy on this machine, or on a
// private address when trustProxy is set, it's the last X-Forwarded-For
// entry: the one that proxy added, which the visitor can't forge.
func clientIP(r *http.Request) net.IP {
	ip := peerIP(r)
	if ip == nil || !(ip.IsLoopback() || (trustProxy && ip.IsPrivate())) {
		return ip
	}
	xff := r.Header.Values("X-Forwarded-For")
	if len(xff) == 0 {
		return ip
	}
	parts := strings.Split(xff[len(xff)-1], ",")
	if p := net.ParseIP(strings.TrimSpace(parts[len(parts)-1])); p != nil {
		return p
	}
	return ip
}

// isAdmin decides at join time; it holds for the rest of the connection.
func (h *Hub) isAdmin(c *client, key string, ip net.IP) bool {
	if c.account.Login != "" && h.Admins[strings.ToLower(c.account.Login)] {
		return true
	}
	if h.HostID == "" || h.resolve == nil {
		return false
	}
	o, ok := h.resolve(strings.TrimSpace(key), ip)
	return ok && o.ID == h.HostID
}

// banned reports whether key was removed and the removal hasn't run out.
// Runs with h.mu held.
func (h *Hub) banned(key string) bool {
	until, ok := h.bans[key]
	if ok && time.Now().After(until) {
		delete(h.bans, key)
		return false
	}
	return ok
}

// mutedKey reports whether key is muted and the mute hasn't run out.
// Runs with h.mu held.
func (h *Hub) mutedKey(key string) bool {
	until, ok := h.mutes[key]
	if ok && time.Now().After(until) {
		delete(h.mutes, key)
		return false
	}
	return ok
}

// moderate runs one admin action from c. It reports nothing back on refusal:
// the buttons only show for admins anyway.
func (h *Hub) moderate(c *client, m *wsMsg) {
	h.mu.Lock()
	admin, by := c.admin, c.person.Name
	h.mu.Unlock()
	if !admin {
		return
	}
	switch m.Action {
	case "spotlight", "unspotlight": // admins may spotlight anyone, themselves too
		target, _, ok := h.findPerson(m.To)
		if !ok {
			return
		}
		h.setSpot(c, target, m.Action == "spotlight")

	case "kick", "mute", "unmute", "lowerHand":
		target, to, ok := h.findPerson(m.To)
		if !ok || target == c {
			return
		}
		h.mu.Lock()
		if target.admin { // admins can't act on each other
			h.mu.Unlock()
			return
		}
		switch m.Action {
		case "kick":
			// by account and by address: signing out doesn't get them back
			// in (people signed in from that network are checked by account)
			until := time.Now().Add(kickFor)
			for _, k := range []string{target.banKey, target.ipKey} {
				if !noAddress(k) { // no real address: closing their connection is all a kick can do
					h.bans[k] = until
				}
			}
			target.joined = false // out of the people list now; anything else they send is ignored
		case "mute", "unmute":
			target.person.Muted = m.Action == "mute"
			for _, k := range []string{target.banKey, target.ipKey} {
				if !target.person.Muted {
					delete(h.mutes, k)
				} else if noAddress(k) {
					continue // shared by everyone behind a tunnel: the mute lasts this connection
				} else if strings.HasPrefix(k, "ip:") {
					h.mutes[k] = time.Now().Add(muteFor) // kept for when they reload or come back
				} else {
					h.mutes[k] = time.Now().Add(100 * 365 * 24 * time.Hour)
				}
			}
			if target.person.Muted {
				target.person.Mic, target.person.Spot = false, false
			}
		case "lowerHand":
			target.person.Hand = 0
		}
		h.mu.Unlock()
		switch m.Action {
		case "kick":
			h.sendTo(target, map[string]any{"type": "kicked", "by": by, "minutes": int(kickFor.Minutes())})
			time.AfterFunc(300*time.Millisecond, target.closeConn) // after the writer sends "kicked"
			h.sendAdmins(map[string]any{"type": "modNote", "text": by + " removed " + to.Name + " for " + kickFor.String()})
		case "mute", "unmute":
			h.sendTo(target, map[string]any{"type": "muted", "on": m.Action == "mute", "by": by})
		}
		h.Broadcast(map[string]any{"type": "people", "people": h.People()})

	case "delete": // a chat message in the office, or in the room the admin is in
		h.mu.Lock()
		room := c.person.Room
		h.mu.Unlock()
		channel := "office"
		if m.Channel == "room" || strings.HasPrefix(m.Channel, "room:") {
			if room == "" {
				return
			}
			channel = "room:" + room
		}
		if !h.deleteChat(channel, m.ID) {
			return
		}
		ev := map[string]any{"type": "chatDeleted", "channel": channel, "id": m.ID}
		if channel == "office" {
			h.Broadcast(ev)
		} else {
			h.sendWhere(func(x *client) bool { return x.joined && x.person.Room == room }, ev)
		}

	case "announce":
		text := clipRunes(cleanChat(m.Text), 200)
		if text == "" {
			return
		}
		h.Broadcast(map[string]any{"type": "announce", "text": text, "name": by, "ts": time.Now().UnixMilli()})

	case "unlock":
		h.mu.Lock()
		_, locked := h.locks[m.Room]
		delete(h.locks, m.Room)
		h.mu.Unlock()
		if locked {
			h.Broadcast(map[string]any{"type": "locks", "locks": h.Locks()})
		}
	}
}

// deleteChat removes one message from office or room history, and from the
// database. Copies, never edits in place: snapshots handed out stay as they were.
func (h *Hub) deleteChat(channel, id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	msgs := h.chat
	if channel != "office" {
		msgs = h.roomChat[channel]
	}
	if !slices.ContainsFunc(msgs, func(x ChatMessage) bool { return x.ID == id }) {
		return false
	}
	rest := slices.DeleteFunc(slices.Clone(msgs), func(x ChatMessage) bool { return x.ID == id })
	if channel == "office" {
		h.chat = rest
	} else {
		h.roomChat[channel] = rest
	}
	if h.store != nil {
		h.store.EnqueueDelete(id)
	}
	return true
}

func (h *Hub) sendAdmins(v any) {
	h.sendWhere(func(x *client) bool { return x.joined && x.admin }, v)
}

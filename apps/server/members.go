package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Members-only office.
//
// Open (the default): anyone with the link walks in. Members only: the
// websocket, /api/bots, /api/people, /api/chat and /api/prompt answer only
//   - admins (GitHub logins in ADMINS, the host's personal link, or this
//     machine when it trusts loopback),
//   - members: GitHub logins on the member list,
//   - teammates whose reporter is connected (their personal link's key),
//   - browsers holding a pass, which /api/enter hands out for the current
//     invite link (or a teammate's key).
//
// A pass is a cookie signed for the current invite code, so making a new
// invite link turns every old pass off at once. Someone signed in who comes in
// with the invite link is added to the member list, so a new link doesn't
// lock them out.

const (
	passCookie = "cw_pass"
	passMaxAge = 180 * 24 * 3600
	memberMax  = 500
)

var loginRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,38})$`)

func newInvite() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// passFor is the cookie value that admits a browser while invite is current.
func (h *Hub) passFor(invite string) string {
	a := h.Auth
	if a == nil { // no sign-in set up at all: sign with a key of this run
		a = h.passSigner
	}
	return a.sign("pass|" + invite)
}

// knownKey reports whether key is the host's or a connected teammate's
// personal link key. Any key "resolves" (its reporter may connect later), so
// only a named owner counts.
func (h *Hub) knownKey(key string) bool {
	key = strings.TrimSpace(key)
	if key == "" {
		return false
	}
	o, ok := h.resolve(key, nil)
	return ok && (o.ID == h.HostID || o.Name != "")
}

// keyFor is key as the office knows it: a tool's per-office key for the host
// becomes the host key (see Office.CanonicalKey).
func (h *Hub) keyFor(r *http.Request, key string) string {
	if h.CanonKey == nil {
		return key
	}
	return h.CanonKey(strings.TrimSpace(key), r.Host)
}

// trustedHost is this machine when the office trusts loopback.
func (h *Hub) trustedHost(r *http.Request) bool {
	o, ok := h.resolve("", remoteIP(r))
	return ok && o.ID == h.HostID
}

// canEnter decides whether a request may see the office.
func (h *Hub) canEnter(r *http.Request, acct Profile) bool {
	h.mu.Lock()
	only, invite := h.membersOnly, h.invite
	login := strings.ToLower(acct.Login)
	member := login != "" && (h.Admins[login] || h.members[login])
	removed := login != "" && !member && h.removed[login]
	h.mu.Unlock()
	if !only || member || h.trustedHost(r) || h.knownKey(h.keyFor(r, r.Header.Get("X-Office-Key"))) {
		return true
	}
	if removed {
		return false // a guest pass from before doesn't outlast being removed
	}
	c, err := r.Cookie(passCookie)
	return err == nil && hmac.Equal([]byte(c.Value), []byte(h.passFor(invite)))
}

// Gate wraps an HTTP handler so it only answers people who may enter.
func (h *Hub) Gate(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		acct, _ := h.Auth.Account(r)
		if h.kickedRequest(r, acct) {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "an admin removed you from the office for a while"})
			return
		}
		if !h.canEnter(r, acct) {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "this office is members only"})
			return
		}
		next(w, r)
	}
}

// Enter serves POST /api/enter {invite, key}: checks an invite code or a
// teammate's key and hands out a pass.
func (h *Hub) Enter(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "POST only", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		Invite string `json:"invite"`
		Key    string `json:"key"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad json"})
		return
	}
	acct, _ := h.Auth.Account(r)
	h.mu.Lock()
	only, invite := h.membersOnly, h.invite
	h.mu.Unlock()
	if !only {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	byInvite := req.Invite != "" && subtle.ConstantTimeCompare([]byte(strings.TrimSpace(req.Invite)), []byte(invite)) == 1
	req.Key = h.keyFor(r, strings.TrimSpace(req.Key))
	if byInvite && h.wasRemoved(acct.Login) && !h.knownKey(req.Key) {
		// the link they saved can't undo an admin removing them
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "an admin removed you from this office: ask them to add you back"})
		return
	}
	if !byInvite && !h.knownKey(req.Key) && !h.canEnter(r, acct) {
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "that invite link is old or wrong: ask an admin for a new one"})
		return
	}
	if byInvite && acct.Login != "" && !h.wasRemoved(acct.Login) { // signed in: keep them as a member (a key gets a removed one in, never back on the list)
		h.addMember(acct.Login, "invite link")
	}
	// A member gets in by their login, so no pass: removing them then shuts
	// the door at once. Only guests (and teammates by key) carry a pass.
	if !h.isMember(acct.Login) {
		(&Auth{}).setCookie(w, r, passCookie, h.passFor(invite), "/", passMaxAge)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// maxRemoved caps the removed list (it's saved as one setting).
const maxRemoved = 1000

// wasRemoved reports whether an admin removed login (and hasn't added it back).
func (h *Hub) wasRemoved(login string) bool {
	login = strings.ToLower(login)
	h.mu.Lock()
	defer h.mu.Unlock()
	return login != "" && h.removed[login]
}

// saveRemoved stores the removed list; call it after changing h.removed.
func (h *Hub) saveRemoved(store *ChatStore) {
	if store == nil {
		return
	}
	h.mu.Lock()
	list := make([]string, 0, len(h.removed))
	for l := range h.removed {
		list = append(list, l)
	}
	h.mu.Unlock()
	slices.Sort(list)
	v := strings.Join(list, ",")
	store.push(func() error { return store.SaveSetting("removed", v) }, "setting")
}

// isMember reports whether login is an admin or on the member list.
func (h *Hub) isMember(login string) bool {
	login = strings.ToLower(login)
	if login == "" {
		return false
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.Admins[login] || h.members[login]
}

// clientMayStay re-checks a connected visitor after the rules change.
func (h *Hub) clientMayStay(c *client) bool {
	h.mu.Lock()
	ok := c.admin || c.keyOK || c.req == nil
	h.mu.Unlock()
	return ok || h.canEnter(c.req, c.account)
}

// dropOutsiders closes the connections of everyone the rules now keep out.
func (h *Hub) dropOutsiders() {
	h.mu.Lock()
	var all []*client
	for c := range h.clients {
		all = append(all, c)
	}
	h.mu.Unlock()
	for _, c := range all {
		if h.clientMayStay(c) {
			continue
		}
		h.mu.Lock()
		c.joined = false
		h.mu.Unlock()
		h.sendTo(c, h.gatedMsg())
		time.AfterFunc(300*time.Millisecond, c.closeConn)
	}
	h.Broadcast(map[string]any{"type": "people", "people": h.People()})
}

func (h *Hub) isMembersOnly() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.membersOnly
}

func (h *Hub) gatedMsg() map[string]any {
	return map[string]any{"type": "gated", "signIn": h.Auth.Enabled()}
}

// accessMsg is what admins see in Settings: the mode, the invite code and members.
func (h *Hub) accessMsg() map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	members := make([]string, 0, len(h.members))
	for l := range h.members {
		members = append(members, l)
	}
	slices.Sort(members)
	return map[string]any{"type": "access", "membersOnly": h.membersOnly, "invite": h.invite, "members": members, "signIn": h.Auth.Enabled()}
}

func (h *Hub) addMember(login, by string) bool {
	login = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(login), "@"))
	if !loginRe.MatchString(login) {
		return false
	}
	h.mu.Lock()
	if h.members[login] || len(h.members) >= memberMax {
		h.mu.Unlock()
		return h.members[login]
	}
	h.members[login] = true
	store := h.store
	h.mu.Unlock()
	if store != nil {
		store.push(func() error { return store.SaveMember(login, by) }, "member")
	}
	h.sendAdmins(h.accessMsg())
	return true
}

// setAccess handles an admin's change to who may come in.
func (h *Hub) setAccess(c *client, m *wsMsg) {
	by := c.person.Name
	h.mu.Lock()
	store := h.store
	h.mu.Unlock()
	switch m.Action {
	case "membersOnly":
		h.mu.Lock()
		h.membersOnly = m.On
		h.mu.Unlock()
		if store != nil {
			v := map[bool]string{true: "1", false: "0"}[m.On]
			store.push(func() error { return store.SaveSetting("members_only", v) }, "setting")
		}
		if m.On {
			h.mu.Lock()
			c.keyOK = true // whoever turned it on stays
			h.mu.Unlock()
		}
		h.Broadcast(map[string]any{"type": "membersOnly", "on": m.On}) // so invite boxes say the right thing
	case "newInvite":
		code := newInvite()
		h.mu.Lock()
		h.invite = code
		h.mu.Unlock()
		if store != nil {
			store.push(func() error { return store.SaveSetting("invite", code) }, "setting")
		}
	case "addMember":
		if !h.addMember(m.Text, by) {
			h.sendTo(c, map[string]any{"type": "modNote", "text": "That doesn't look like a GitHub login"})
			return
		}
		login := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(m.Text), "@"))
		h.mu.Lock()
		was := h.removed[login]
		delete(h.removed, login) // an admin adding them back undoes the removal
		h.mu.Unlock()
		if was {
			h.saveRemoved(store)
		}
	case "removeMember":
		login := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(m.Text), "@"))
		if !loginRe.MatchString(login) {
			h.sendTo(c, map[string]any{"type": "modNote", "text": "That doesn't look like a GitHub login"})
			return
		}
		h.mu.Lock()
		delete(h.members, login)
		for l := range h.removed { // full: forget someone removed long ago to make room
			if len(h.removed) < maxRemoved {
				break
			}
			delete(h.removed, l)
		}
		h.removed[login] = true // so their saved invite link can't add them back
		h.mu.Unlock()
		if store != nil {
			store.push(func() error { return store.DeleteMember(login) }, "member")
		}
		h.saveRemoved(store)
		// signed in, they're out for good; signed out they'd be any guest
		// with the link, so New link is still the way to shut that door
		h.sendTo(c, map[string]any{"type": "modNote", "text": "Removed " + login + ". The invite link can't add them back. If they might use it signed out, press New link too."})
	default:
		return
	}
	h.sendAdmins(h.accessMsg())
	h.dropOutsiders()
}

// ---- storage ----

const settingsSchema = `CREATE TABLE IF NOT EXISTS office_settings (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
)`

const membersSchema = `CREATE TABLE IF NOT EXISTS office_members (
	login    TEXT PRIMARY KEY,
	added_by TEXT NOT NULL,
	at       BIGINT NOT NULL
)`

func (s *ChatStore) SaveSetting(key, value string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, s.q(`INSERT INTO office_settings (key, value) VALUES (?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`), key, value)
	return err
}

func (s *ChatStore) Settings() (map[string]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `SELECT key, value FROM office_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		out[k] = v
	}
	return out, rows.Err()
}

func (s *ChatStore) SaveMember(login, by string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, s.q(`INSERT INTO office_members (login, added_by, at) VALUES (?, ?, ?)
		ON CONFLICT (login) DO NOTHING`), login, by, time.Now().UnixMilli())
	return err
}

func (s *ChatStore) DeleteMember(login string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, s.q(`DELETE FROM office_members WHERE login = ?`), login)
	return err
}

func (s *ChatStore) Members() ([]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `SELECT login FROM office_members`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var l string
		if err := rows.Scan(&l); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// loadAccess restores the mode, invite code and members, making and saving an
// invite code the first time.
func (h *Hub) loadAccess(s *ChatStore) {
	settings, err := s.Settings()
	if err != nil {
		log.Printf("settings: %v", err)
		return
	}
	members, err := s.Members()
	if err != nil {
		log.Printf("members: %v", err)
		return
	}
	h.mu.Lock()
	h.membersOnly = settings["members_only"] == "1"
	if settings["invite"] != "" {
		h.invite = settings["invite"]
	}
	for _, l := range members {
		h.members[l] = true
	}
	for _, l := range strings.Split(settings["removed"], ",") {
		if l != "" && !h.members[l] {
			h.removed[l] = true
		}
	}
	invite := h.invite
	h.mu.Unlock()
	if settings["invite"] == "" {
		s.push(func() error { return s.SaveSetting("invite", invite) }, "setting")
	}
	if h.membersOnly {
		log.Printf("members only: on (%d members)", len(members))
	}
}

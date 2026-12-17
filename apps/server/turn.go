package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"strconv"
	"strings"
	"time"
)

// TURN is a relay for calls on strict networks, using the "TURN REST"
// scheme coturn supports (static-auth-secret): each visitor gets its own
// login that runs out, made from a secret only the office and the relay
// know. A static password in ICE_SERVERS would instead be handed to every
// visitor, letting anyone use the relay's bandwidth for good.
type TURN struct {
	URLs   []string // e.g. turn:turn.example.com:3478, turns:turn.example.com:5349
	Secret string   // the relay's static-auth-secret; never sent anywhere
}

const turnTTL = 12 * time.Hour

// login is a username and password for who, valid for turnTTL.
func (t *TURN) login(who string, now time.Time) (string, string) {
	user := strconv.FormatInt(now.Add(turnTTL).Unix(), 10) + ":" + who
	m := hmac.New(sha1.New, []byte(t.Secret))
	m.Write([]byte(user))
	return user, base64.StdEncoding.EncodeToString(m.Sum(nil))
}

// iceFor is the ICE server list for one visitor: the configured servers
// plus, with a relay set up, a TURN login of their own.
func (h *Hub) iceFor(who string) []any {
	ice := h.ICE
	if h.Relay != nil {
		if r := h.Relay(); len(r) > 0 {
			ice = append(append([]any{}, h.ICE...), r...)
		}
	}
	if h.TURN == nil || len(h.TURN.URLs) == 0 {
		return ice
	}
	urls := make([]string, 0, len(h.TURN.URLs))
	for _, u := range h.TURN.URLs {
		if u = strings.TrimSpace(u); u != "" {
			urls = append(urls, u)
		}
	}
	user, pass := h.TURN.login(who, time.Now())
	return append(append([]any{}, ice...), map[string]any{"urls": urls, "username": user, "credential": pass})
}

package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Auth is "Sign in with GitHub". It is optional: without a GitHub OAuth app
// (GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET) everyone is a guest, as before.
//
// Signing in only reads your public GitHub profile (id, login, name, avatar).
// The GitHub token is used once and thrown away; the session is a signed
// cookie holding just your account id.
type Auth struct {
	ClientID, Secret string
	key              []byte // signs session cookies
	WeakSecret       bool   // SESSION_SECRET was too short and a random key is used instead
	profiles         *Profiles

	revokedMu sync.Mutex
	revoked   map[string]int64 // signed-out session cookies -> when they'd have run out
	swept     int64            // when revoked was last cleared of run-out entries
	client    *http.Client
	// GitHub endpoints, swapped out in tests
	authorizeURL, tokenURL, userURL string
}

const (
	sessionCookie = "cw_session"
	stateCookie   = "cw_oauth_state"
	sessionTTL    = 30 * 24 * time.Hour
)

// minSecret is the shortest SESSION_SECRET used as is. A shorter one could be
// guessed from any session cookie, and then anyone's cookie forged.
const minSecret = 32

// NewAuth sets up sign-in. sessionSecret signs cookies; if it is empty or too
// short a random one is made, so sessions last only until the server restarts.
func NewAuth(clientID, secret, sessionSecret string, profiles *Profiles) *Auth {
	key := []byte(sessionSecret)
	weak := len(key) > 0 && len(key) < minSecret
	if len(key) < minSecret {
		key = make([]byte, 32)
		rand.Read(key)
	}
	return &Auth{ClientID: clientID, Secret: secret, key: key, WeakSecret: weak, profiles: profiles, revoked: map[string]int64{},
		client:       &http.Client{Timeout: 10 * time.Second},
		authorizeURL: "https://github.com/login/oauth/authorize",
		tokenURL:     "https://github.com/login/oauth/access_token",
		userURL:      "https://api.github.com/user"}
}

func (a *Auth) Enabled() bool { return a != nil && a.ClientID != "" && a.Secret != "" }

// ---- sessions ----

func (a *Auth) sign(payload string) string {
	m := hmac.New(sha256.New, a.key)
	m.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (a *Auth) sessionValue(id string, exp time.Time) string {
	// a random part makes every sign-in a cookie of its own, so signing out
	// (which revokes that cookie) never catches a later sign-in
	nonce := make([]byte, 8)
	rand.Read(nonce)
	payload := base64.RawURLEncoding.EncodeToString([]byte(id + "|" + strconv.FormatInt(exp.Unix(), 10) + "|" + hex.EncodeToString(nonce)))
	return payload + "." + a.sign(payload)
}

// accountID returns the signed-in account id from the request's cookie.
func (a *Auth) accountID(r *http.Request) (string, bool) {
	if a == nil {
		return "", false
	}
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		return "", false
	}
	payload, sig, ok := strings.Cut(c.Value, ".")
	if !ok || !hmac.Equal([]byte(sig), []byte(a.sign(payload))) {
		return "", false
	}
	raw, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return "", false
	}
	parts := strings.Split(string(raw), "|") // id|exp, or id|exp|nonce
	if len(parts) != 2 && len(parts) != 3 {
		return "", false
	}
	id := parts[0]
	exp, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || time.Now().Unix() > exp || id == "" {
		return "", false
	}
	a.revokedMu.Lock()
	_, out := a.revoked[c.Value]
	a.revokedMu.Unlock()
	if out {
		return "", false // signed out: a copy of the cookie no longer works
	}
	return id, true
}

// Account returns the signed-in person's profile, if any.
func (a *Auth) Account(r *http.Request) (Profile, bool) {
	id, ok := a.accountID(r)
	if !ok {
		return Profile{}, false
	}
	return a.profiles.Get(id)
}

func secureRequest(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}

func baseURL(r *http.Request) string {
	scheme := "http"
	if secureRequest(r) {
		scheme = "https"
	}
	return scheme + "://" + r.Host
}

func (a *Auth) setCookie(w http.ResponseWriter, r *http.Request, name, value, path string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: path, MaxAge: maxAge, HttpOnly: true,
		Secure: secureRequest(r), SameSite: http.SameSiteLaxMode})
}

// ---- routes ----

// Routes registers /auth/github, /auth/github/callback, /auth/logout and /api/me.
func (a *Auth) Routes(mux *http.ServeMux) {
	mux.HandleFunc("/auth/github", a.start)
	mux.HandleFunc("/auth/github/callback", a.callback)
	mux.HandleFunc("/auth/logout", a.logout)
	mux.HandleFunc("/api/me", a.me)
}

func (a *Auth) start(w http.ResponseWriter, r *http.Request) {
	if !a.Enabled() {
		http.Error(w, "sign-in isn't set up on this office", http.StatusNotFound)
		return
	}
	b := make([]byte, 16)
	rand.Read(b)
	state := hex.EncodeToString(b)
	a.setCookie(w, r, stateCookie, state, "/auth", 600)
	q := url.Values{"client_id": {a.ClientID}, "redirect_uri": {baseURL(r) + "/auth/github/callback"}, "state": {state}, "allow_signup": {"true"}}
	http.Redirect(w, r, a.authorizeURL+"?"+q.Encode(), http.StatusFound)
}

func (a *Auth) callback(w http.ResponseWriter, r *http.Request) {
	if !a.Enabled() {
		http.Error(w, "sign-in isn't set up on this office", http.StatusNotFound)
		return
	}
	c, err := r.Cookie(stateCookie)
	state := r.URL.Query().Get("state")
	a.setCookie(w, r, stateCookie, "", "/auth", -1)
	if err != nil || state == "" || subtle.ConstantTimeCompare([]byte(c.Value), []byte(state)) != 1 {
		http.Error(w, "sign-in expired or came from somewhere else; try again from the office", http.StatusBadRequest)
		return
	}
	code := r.URL.Query().Get("code")
	if code == "" { // they said no on GitHub
		http.Redirect(w, r, "/", http.StatusFound)
		return
	}
	user, err := a.githubUser(r.Context(), code, baseURL(r)+"/auth/github/callback")
	if err != nil {
		http.Error(w, "couldn't sign in with GitHub, try again", http.StatusBadGateway)
		return
	}
	id := "gh:" + strconv.FormatInt(user.ID, 10)
	p, ok := a.profiles.Get(id)
	if !ok { // first visit: start from their GitHub name
		name := user.Name
		if name == "" {
			name = user.Login
		}
		p = Profile{ID: id, Name: clipRunes(strings.Join(strings.Fields(name), " "), 20)}
	}
	p.Login, p.Avatar = user.Login, user.AvatarURL
	a.profiles.Put(p)
	a.setCookie(w, r, sessionCookie, a.sessionValue(id, time.Now().Add(sessionTTL)), "/", int(sessionTTL.Seconds()))
	http.Redirect(w, r, "/", http.StatusFound)
}

type githubUser struct {
	ID        int64  `json:"id"`
	Login     string `json:"login"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

// githubUser trades the one-time code for a token, reads the public profile,
// and forgets the token.
func (a *Auth) githubUser(ctx context.Context, code, redirect string) (githubUser, error) {
	form := url.Values{"client_id": {a.ClientID}, "client_secret": {a.Secret}, "code": {code}, "redirect_uri": {redirect}}
	req, _ := http.NewRequestWithContext(ctx, "POST", a.tokenURL, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := a.client.Do(req)
	if err != nil {
		return githubUser{}, err
	}
	var tok struct {
		AccessToken string `json:"access_token"`
		Error       string `json:"error"`
	}
	err = json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&tok)
	res.Body.Close()
	if err != nil || tok.AccessToken == "" {
		return githubUser{}, fmt.Errorf("token exchange failed: %s", tok.Error) // never include the token
	}
	req, _ = http.NewRequestWithContext(ctx, "GET", a.userURL, nil)
	req.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	req.Header.Set("Accept", "application/vnd.github+json")
	res, err = a.client.Do(req)
	if err != nil {
		return githubUser{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return githubUser{}, fmt.Errorf("github user: HTTP %d", res.StatusCode)
	}
	var u githubUser
	if err := json.NewDecoder(io.LimitReader(res.Body, 256<<10)).Decode(&u); err != nil || u.ID == 0 || u.Login == "" {
		return githubUser{}, fmt.Errorf("github user: bad reply")
	}
	return u, nil
}

func (a *Auth) logout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost || !checkOrigin(r) {
		http.Error(w, "use POST from the office", http.StatusMethodNotAllowed)
		return
	}
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		if _, ok := a.accountID(r); ok {
			a.revoke(c.Value)
		}
	}
	a.setCookie(w, r, sessionCookie, "", "/", -1)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// me says whether sign-in is available and who is signed in.
func (a *Auth) me(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	out := map[string]any{"enabled": a.Enabled(), "account": nil}
	if p, ok := a.Account(r); ok {
		out["account"] = map[string]any{"id": p.ID, "login": p.Login, "avatar": p.Avatar, "name": p.Name, "look": p.Look}
	}
	writeJSON(w, 200, out)
}

// maxRevoked caps the signed-out list, so signing in and out in a loop can't
// fill memory or slow every request down.
const maxRevoked = 20000

// revoke turns a session cookie off for good (until the server restarts),
// so a copy taken before signing out stops working. Entries go once the
// cookie would have run out anyway.
func (a *Auth) revoke(value string) {
	exp := time.Now().Add(sessionTTL).Unix()
	if payload, _, ok := strings.Cut(value, "."); ok {
		if raw, err := base64.RawURLEncoding.DecodeString(payload); err == nil {
			if parts := strings.Split(string(raw), "|"); len(parts) >= 2 {
				if n, err := strconv.ParseInt(parts[1], 10, 64); err == nil {
					exp = n
				}
			}
		}
	}
	now := time.Now().Unix()
	a.revokedMu.Lock()
	defer a.revokedMu.Unlock()
	if now-a.swept > 60 || len(a.revoked) >= maxRevoked { // at most once a minute, unless full
		a.swept = now
		for v, until := range a.revoked {
			if until < now {
				delete(a.revoked, v)
			}
		}
	}
	for v := range a.revoked { // still full (a script signing in and out): forget any one
		if len(a.revoked) < maxRevoked {
			break
		}
		delete(a.revoked, v)
	}
	a.revoked[value] = exp
}

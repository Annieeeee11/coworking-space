package main

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// fakeGitHub answers the two GitHub calls sign-in makes.
func fakeGitHub(t *testing.T, user githubUser) *httptest.Server {
	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		if r.Form.Get("code") != "good-code" || r.Form.Get("client_secret") != "sec" {
			json.NewEncoder(w).Encode(map[string]string{"error": "bad_verification_code"})
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"access_token": "tok-123"})
	})
	mux.HandleFunc("/user", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok-123" {
			w.WriteHeader(401)
			return
		}
		json.NewEncoder(w).Encode(user)
	})
	s := httptest.NewServer(mux)
	t.Cleanup(s.Close)
	return s
}

func newAuthOffice(t *testing.T) (*Hub, *httptest.Server) {
	gh := fakeGitHub(t, githubUser{ID: 42, Login: "annie", Name: "Annie  Lee", AvatarURL: "https://avatars.example/42"})
	h := NewHub()
	h.Auth = NewAuth("cid", "sec", "session-secret", h.profiles)
	h.Auth.authorizeURL, h.Auth.tokenURL, h.Auth.userURL = gh.URL+"/authorize", gh.URL+"/token", gh.URL+"/user"
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", h.ServeWS)
	h.Auth.Routes(mux)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return h, srv
}

// signIn walks the OAuth dance like a browser and returns the session cookie.
func signIn(t *testing.T, srv *httptest.Server) *http.Cookie {
	t.Helper()
	noFollow := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := noFollow.Get(srv.URL + "/auth/github")
	if err != nil || res.StatusCode != http.StatusFound {
		t.Fatalf("start: %v %v", err, res)
	}
	loc, _ := url.Parse(res.Header.Get("Location"))
	state := loc.Query().Get("state")
	if loc.Query().Get("client_id") != "cid" || loc.Query().Get("redirect_uri") != srv.URL+"/auth/github/callback" || state == "" {
		t.Fatalf("authorize redirect = %s", loc)
	}
	var stateC *http.Cookie
	for _, c := range res.Cookies() {
		if c.Name == stateCookie {
			stateC = c
		}
	}
	req, _ := http.NewRequest("GET", srv.URL+"/auth/github/callback?code=good-code&state="+state, nil)
	req.AddCookie(stateC)
	res, err = noFollow.Do(req)
	if err != nil || res.StatusCode != http.StatusFound {
		t.Fatalf("callback: %v %v", err, res.Status)
	}
	for _, c := range res.Cookies() {
		if c.Name == sessionCookie && c.Value != "" {
			if !c.HttpOnly || c.SameSite != http.SameSiteLaxMode {
				t.Fatalf("session cookie flags: %+v", c)
			}
			return c
		}
	}
	t.Fatal("no session cookie")
	return nil
}

func getMe(t *testing.T, srv *httptest.Server, c *http.Cookie) map[string]any {
	t.Helper()
	req, _ := http.NewRequest("GET", srv.URL+"/api/me", nil)
	if c != nil {
		req.AddCookie(c)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	json.NewDecoder(res.Body).Decode(&out)
	return out
}

func TestSignInSavesProfile(t *testing.T) {
	h, srv := newAuthOffice(t)
	if me := getMe(t, srv, nil); me["enabled"] != true || me["account"] != nil {
		t.Fatalf("signed out /api/me = %v", me)
	}
	session := signIn(t, srv)
	acct, _ := getMe(t, srv, session)["account"].(map[string]any)
	if acct["login"] != "annie" || acct["name"] != "Annie Lee" || acct["id"] != "gh:42" || acct["avatar"] != "https://avatars.example/42" {
		t.Fatalf("account = %v", acct)
	}

	// joining while signed in carries the login and saves name and look
	hdr := http.Header{}
	hdr.Add("Cookie", session.Name+"="+session.Value)
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/ws", hdr)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.WriteJSON(map[string]any{"type": "join", "name": "Annie", "look": "c1-1-2-3-1-4-0", "desk": true})
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		ppl := h.People()
		if len(ppl) == 1 && ppl[0].Login == "annie" && ppl[0].Look == "c1-1-2-3-1-4-0" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if p, _ := h.profiles.Get("gh:42"); p.Name != "Annie" || p.Look != "c1-1-2-3-1-4-0" || p.Login != "annie" {
		t.Fatalf("saved profile = %+v", p)
	}
	if d, ok := h.deskOf["gh:42"]; !ok || d != 0 {
		t.Fatalf("desk should be kept for the account, got %v %v", d, ok)
	}
}

func TestSignInRefusesForgeries(t *testing.T) {
	_, srv := newAuthOffice(t)
	noFollow := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

	// a callback without the matching state cookie (someone else's link)
	res, _ := noFollow.Get(srv.URL + "/auth/github/callback?code=good-code&state=abc")
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("callback without state cookie: %s", res.Status)
	}
	// a tampered session cookie
	good := signIn(t, srv)
	for _, v := range []string{good.Value + "x", "Z2g6OTl8OTk5OTk5OTk5OQ." + strings.SplitN(good.Value, ".", 2)[1], "", "nonsense"} {
		if me := getMe(t, srv, &http.Cookie{Name: sessionCookie, Value: v}); me["account"] != nil {
			t.Fatalf("forged cookie %q was accepted", v)
		}
	}
	// logout must be a same-origin POST
	req, _ := http.NewRequest("POST", srv.URL+"/auth/logout", nil)
	req.Header.Set("Origin", "http://evil.example")
	if res, _ := http.DefaultClient.Do(req); res.StatusCode == 200 {
		t.Fatal("cross-site logout went through")
	}
}

func TestExpiredSession(t *testing.T) {
	a := NewAuth("cid", "sec", "k", NewProfiles())
	a.profiles.Put(Profile{ID: "gh:1", Login: "x"})
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: a.sessionValue("gh:1", time.Now().Add(-time.Minute))})
	if _, ok := a.Account(req); ok {
		t.Fatal("an expired session was accepted")
	}
	req = httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: a.sessionValue("gh:1", time.Now().Add(time.Hour))})
	if p, ok := a.Account(req); !ok || p.Login != "x" {
		t.Fatal("a fresh session was refused")
	}
	var off *Auth
	if off.Enabled() {
		t.Fatal("nil auth must be off")
	}
	if _, ok := off.Account(req); ok {
		t.Fatal("nil auth must have no accounts")
	}
}

func TestProfilesSurviveRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "chat.db")
	st, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHub()
	h.UseStore(st)
	h.profiles.Put(Profile{ID: "gh:7", Login: "ben", Name: "Ben", Look: "cat"})
	h.profiles.Put(Profile{ID: "gh:7", Login: "ben", Name: "Benji", Look: "c1-2-0-0-0-3-1"}) // a later save wins
	st.Close()

	st2, err := OpenChatStore("", path)
	if err != nil {
		t.Fatal(err)
	}
	defer st2.Close()
	h2 := NewHub()
	h2.UseStore(st2)
	if p, ok := h2.profiles.Get("gh:7"); !ok || p.Name != "Benji" || p.Look != "c1-2-0-0-0-3-1" {
		t.Fatalf("after restart: %+v %v", p, ok)
	}
	if _, ok := h2.profiles.Get("gh:nobody"); ok {
		t.Fatal("unknown profile found")
	}
}

// Signing out turns the cookie off on the server, so a copy stops working.
func TestSignOutRevokes(t *testing.T) {
	_, srv := newAuthOffice(t)
	c := signIn(t, srv)
	if getMe(t, srv, c)["account"] == nil {
		t.Fatal("not signed in")
	}
	req, _ := http.NewRequest("POST", srv.URL+"/auth/logout", nil)
	req.Header.Set("Origin", srv.URL)
	req.AddCookie(c)
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("logout: %v %v", err, res)
	}
	if getMe(t, srv, c)["account"] != nil {
		t.Fatal("a copy of the cookie still works after signing out")
	}
	if c2 := signIn(t, srv); getMe(t, srv, c2)["account"] == nil {
		t.Fatal("signing in again should work")
	}
}

// A short SESSION_SECRET isn't used: it could be guessed from a cookie.
func TestShortSessionSecret(t *testing.T) {
	a, b := NewAuth("cid", "sec", "short", NewProfiles()), NewAuth("cid", "sec", "short", NewProfiles())
	if !a.WeakSecret || a.sign("x") == b.sign("x") {
		t.Error("a short secret was used as the signing key")
	}
	long := strings.Repeat("s", minSecret)
	c, d := NewAuth("cid", "sec", long, NewProfiles()), NewAuth("cid", "sec", long, NewProfiles())
	if c.WeakSecret || c.sign("x") != d.sign("x") {
		t.Error("a long secret should be used as is, so sessions survive restarts")
	}
}

// Cookies made before sessions had a random part still sign people in.
func TestOldSessionCookie(t *testing.T) {
	a := NewAuth("cid", "sec", strings.Repeat("k", minSecret), NewProfiles())
	a.profiles.Put(Profile{ID: "gh:1", Login: "x"})
	payload := base64.RawURLEncoding.EncodeToString([]byte("gh:1|" + strconv.FormatInt(time.Now().Add(time.Hour).Unix(), 10)))
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: payload + "." + a.sign(payload)})
	if p, ok := a.Account(req); !ok || p.Login != "x" {
		t.Fatal("an existing session cookie was refused")
	}
}

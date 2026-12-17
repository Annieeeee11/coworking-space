package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// testDB builds a database with the slice of AO's schema we read.
type testDB struct {
	t    *testing.T
	path string
	db   *sql.DB
}

func newTestDB(t *testing.T) *testDB {
	t.Helper()
	path := filepath.Join(t.TempDir(), "ao.db")
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(demoSchema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &testDB{t, path, db}
}

func (d *testDB) exec(q string, args ...any) {
	d.t.Helper()
	if _, err := d.db.Exec(q, args...); err != nil {
		d.t.Fatalf("%s: %v", q, err)
	}
}

func (d *testDB) session(id, kind, name string) {
	now := aoTime(time.Now())
	d.exec(`INSERT INTO sessions (id, project_id, kind, harness, display_name, activity_last_at, created_at) VALUES (?, 'p1', ?, 'claude-code', ?, ?, ?)`, id, kind, name, now, now)
	d.exec(`INSERT INTO conversations (id, session_id) VALUES (?, ?)`, "c-"+id, id)
}

// add appends a message ("msg") or activity ("act") row and bumps latest_sequence.
func (d *testDB) add(id, src, kind, text string) {
	var seq int64
	d.db.QueryRow(`SELECT latest_sequence FROM conversations WHERE session_id=?`, id).Scan(&seq)
	seq++
	if src == "msg" {
		d.exec(`INSERT INTO conversation_messages (conversation_id, sequence, role, text) VALUES (?,?,?,?)`, "c-"+id, seq, kind, text)
	} else {
		d.exec(`INSERT INTO conversation_activities (conversation_id, sequence, kind, summary) VALUES (?,?,?,?)`, "c-"+id, seq, kind, text)
	}
	d.exec(`UPDATE conversations SET latest_sequence=? WHERE session_id=?`, seq, id)
}

func (d *testDB) store() *Store {
	s, err := OpenStore(d.path, true)
	if err != nil {
		d.t.Fatal(err)
	}
	d.t.Cleanup(func() { s.Close() })
	return s
}

type sink struct {
	mu  sync.Mutex
	evs []any
}

func (s *sink) emit(v any) { s.mu.Lock(); s.evs = append(s.evs, v); s.mu.Unlock() }
func (s *sink) activities() []Activity {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []Activity
	for _, e := range s.evs {
		if a, ok := e.(Activity); ok {
			out = append(out, a)
		}
	}
	return out
}
func (s *sink) types() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []string
	for _, e := range s.evs {
		switch v := e.(type) {
		case Activity:
			out = append(out, "activity")
		case map[string]any:
			out = append(out, v["type"].(string))
		}
	}
	return out
}

func TestRosterNamesAndFilters(t *testing.T) {
	d := newTestDB(t)
	d.exec(`INSERT INTO projects VALUES ('p1', 'agent-orchestrator')`)
	d.session("w1", "worker", "  Fix   flaky\nCI  ")
	d.session("o1", "orchestrator", "")
	d.session("sub", "subagent", "helper")
	d.session("dead", "worker", "gone")
	d.exec(`UPDATE sessions SET is_terminated=1 WHERE id='dead'`)

	bots, err := d.store().Roster(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]Bot{}
	for _, b := range bots {
		got[b.ID] = b
	}
	if len(got) != 2 || got["sub"].ID != "" || got["dead"].ID != "" {
		t.Fatalf("want w1+o1 only, got %v", got)
	}
	if got["w1"].Task != "Fix flaky CI" {
		t.Errorf("task = %q", got["w1"].Task)
	}
	if got["o1"].Task != "orchestrating agent-orchestrator" {
		t.Errorf("orchestrator task = %q", got["o1"].Task)
	}
	if got["w1"].Name == "" || got["w1"].Name == got["o1"].Name {
		t.Errorf("nicknames should be set and distinct: %q %q", got["w1"].Name, got["o1"].Name)
	}
	if got["w1"].Title != "worker · claude-code · agent-orchestrator" {
		t.Errorf("title = %q", got["w1"].Title)
	}
	if time.Since(got["w1"].LastAt) > time.Minute {
		t.Errorf("lastAt not parsed: %v", got["w1"].LastAt)
	}
}

func TestSinceOrderAndUnknownSkip(t *testing.T) {
	d := newTestDB(t)
	d.session("a", "worker", "A")
	d.add("a", "msg", "user", "hello")
	d.add("a", "act", "usage", "tokens")     // unknown: skipped
	d.add("a", "act", "command", "go test")  // tool
	d.add("a", "act", "system", "compacted") // unknown: skipped
	d.add("a", "msg", "assistant", "done")

	rows, last, err := d.store().Since(context.Background(), "c-a", 0)
	if err != nil {
		t.Fatal(err)
	}
	if last != 5 {
		t.Errorf("last = %d, want 5 (skipped rows still advance the cursor)", last)
	}
	var roles []string
	for _, r := range rows {
		roles = append(roles, r.Role)
	}
	if strings.Join(roles, ",") != "user,tool,assistant" {
		t.Errorf("roles = %v", roles)
	}
	rows, _, _ = d.store().Since(context.Background(), "c-a", 3)
	if len(rows) != 1 || rows[0].Role != "assistant" {
		t.Errorf("after 3: %v", rows)
	}
}

func TestWatcherTailsFromEndThenFollows(t *testing.T) {
	d := newTestDB(t)
	d.session("a", "worker", "A")
	d.add("a", "msg", "user", "old history")
	d.add("a", "msg", "assistant", "old reply")
	s := &sink{}
	w := NewWatcher(d.store(), s.emit, 20*time.Millisecond)
	ctx := context.Background()

	if err := w.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	time.Sleep(60 * time.Millisecond)
	if n := len(s.activities()); n != 0 {
		t.Fatalf("history replayed: %d activities", n)
	}

	d.add("a", "act", "command", "ls")
	d.add("a", "msg", "assistant", "new")
	w.Tick(ctx)
	time.Sleep(60 * time.Millisecond)
	acts := s.activities()
	if len(acts) != 1 || acts[0].Count != 2 || acts[0].Role != "assistant" {
		t.Fatalf("want one coalesced activity of 2, got %+v", acts)
	}

	// A rewound conversation (truncation) resets the cursor without replaying.
	d.exec(`DELETE FROM conversation_messages`)
	d.exec(`DELETE FROM conversation_activities`)
	d.exec(`UPDATE conversations SET latest_sequence=1`)
	w.Tick(ctx)
	d.add("a", "msg", "user", "fresh start")
	w.Tick(ctx)
	time.Sleep(60 * time.Millisecond)
	acts = s.activities()
	if len(acts) != 2 || acts[1].Role != "user" || acts[1].Count != 1 {
		t.Fatalf("after reset: %+v", acts)
	}
}

func TestWatcherSpawnAndGone(t *testing.T) {
	d := newTestDB(t)
	d.session("a", "worker", "A")
	s := &sink{}
	w := NewWatcher(d.store(), s.emit, 20*time.Millisecond)
	ctx := context.Background()
	w.Tick(ctx)
	if strings.Join(s.types(), ",") != "roster" {
		t.Fatalf("first tick: %v", s.types())
	}
	d.session("b", "worker", "B")
	d.add("b", "msg", "user", "first prompt") // a newcomer's history is shown
	w.Tick(ctx)
	d.exec(`UPDATE sessions SET is_terminated=1 WHERE id='a'`)
	w.Tick(ctx)
	time.Sleep(60 * time.Millisecond)
	got := strings.Join(s.types(), ",")
	if got != "roster,spawn,roster,gone,roster,activity" {
		t.Fatalf("events = %s", got)
	}
	if _, ok := w.Lookup("a"); ok {
		t.Error("a should be gone")
	}
	if v := w.Views(); len(v) != 1 || v[0].ID != "b" {
		t.Errorf("views = %+v", v)
	}
}

func TestNicknames(t *testing.T) {
	used := map[string]bool{}
	a := Nickname(Bot{ID: "standalone-11"}, used)
	if again := Nickname(Bot{ID: "standalone-11"}, map[string]bool{}); again != a {
		t.Errorf("not stable: %q vs %q", a, again)
	}
	// Same id twice in one roster must not reuse the name.
	if b := Nickname(Bot{ID: "standalone-11"}, used); b == a {
		t.Errorf("duplicate nickname %q", b)
	}
	if n := Nickname(Bot{ID: "x", Kind: "bot", Name: "Bot 1"}, used); n != "Bot 1" {
		t.Errorf("AO bots keep their own name, got %q", n)
	}
	seen := map[string]bool{}
	u := map[string]bool{}
	for i := 0; i < len(nicknames); i++ {
		n := Nickname(Bot{ID: "s-" + itoa(i)}, u)
		if seen[n] {
			t.Fatalf("duplicate %q at %d", n, i)
		}
		seen[n] = true
	}
}

func TestDiffRoster(t *testing.T) {
	old := map[string]Bot{"a": {ID: "a", State: "idle"}, "b": {ID: "b"}}
	sp, gone, ch := DiffRoster(old, []Bot{{ID: "a", State: "active"}, {ID: "c"}})
	if len(sp) != 1 || sp[0].ID != "c" || len(gone) != 1 || gone[0].ID != "b" || len(ch) != 1 || ch[0].ID != "a" {
		t.Fatalf("spawned=%v gone=%v changed=%v", sp, gone, ch)
	}
}

func TestCoalescerBursts(t *testing.T) {
	var mu sync.Mutex
	var got []Activity
	c := NewCoalescer(40*time.Millisecond, func(a Activity) { mu.Lock(); got = append(got, a); mu.Unlock() })
	c.Add("x", "X", Row{Role: "user", Snippet: "hi"})
	c.Add("x", "X", Row{Role: "tool"})
	c.Add("x", "X", Row{Role: "assistant", Snippet: "done"})
	c.Add("x", "X", Row{Role: "tool"})
	c.Add("y", "Y", Row{Role: "assistant"})
	time.Sleep(100 * time.Millisecond)
	c.Add("x", "X", Row{Role: "assistant"})
	time.Sleep(100 * time.Millisecond)
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 3 {
		t.Fatalf("want 3 events, got %d: %+v", len(got), got)
	}
	var x Activity
	for _, a := range got[:2] {
		if a.BotID == "x" {
			x = a
		}
	}
	if x.Count != 4 || x.Role != "tool" || strings.Join(x.Roles, ",") != "user,tool,assistant" || x.Snippet != "done" || x.Type != "activity" || x.TS == 0 {
		t.Errorf("burst = %+v", x)
	}
	if got[2].BotID != "x" || got[2].Count != 1 {
		t.Errorf("second burst = %+v", got[2])
	}
}

func TestSnippetShapes(t *testing.T) {
	cases := map[string]string{
		"":                            "",
		"   \n\n  ":                   "",
		"hello":                       "hello",
		"\n\n  Two   spaces\tand tab": "Two spaces and tab",
		"## Heading\nbody":            "Heading",
		"- item one\n- item two":      "item one",
		"Keep CASE":                   "Keep CASE",
		strings.Repeat("a", 100):      strings.Repeat("a", 79) + "…",
		strings.Repeat("é", 81):       strings.Repeat("é", 79) + "…",
	}
	for in, want := range cases {
		if got := Snippet(in); got != want {
			t.Errorf("Snippet(%q) = %q, want %q", in, got, want)
		}
	}
	if got := Clip("please draft the 0.9 release notes\nmore"); got != "please draft the 0.9…" {
		t.Errorf("Clip = %q", got)
	}
}

func TestAvatarDeterministic(t *testing.T) {
	a, b, c := CritterPNG("standalone-11"), CritterPNG("standalone-11"), CritterPNG("standalone-12")
	if !bytes.Equal(a, b) {
		t.Error("same id gave different avatars")
	}
	if bytes.Equal(a, c) {
		t.Error("different ids gave the same avatar")
	}
	if !bytes.HasPrefix(a, []byte("\x89PNG")) {
		t.Error("not a PNG")
	}
	h := &AvatarHandler{}
	for path, code := range map[string]int{"/avatars/ok-id": 200, "/avatars/../etc": 404, "/avatars/a%2Fb": 404} {
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/", nil)
		req.URL.Path = strings.ReplaceAll(path, "%2F", "/")
		h.ServeHTTP(rr, req)
		if rr.Code != code {
			t.Errorf("%s: %d, want %d", path, rr.Code, code)
		}
	}
}

func TestAOSenderPostsToDaemon(t *testing.T) {
	var gotPath string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.Method + " " + r.URL.EscapedPath()
		json.NewDecoder(r.Body).Decode(&gotBody)
		if strings.Contains(r.URL.Path, "nope") {
			http.Error(w, "session not found", 404)
			return
		}
		w.WriteHeader(202)
	}))
	defer srv.Close()

	// Port comes from running.json, like the real daemon handshake.
	rf := filepath.Join(t.TempDir(), "running.json")
	port := srv.Listener.Addr().(*net.TCPAddr).Port
	os.WriteFile(rf, []byte(`{"pid":1,"port":`+itoa(port)+`}`), 0o600)
	s := &AOSender{RunFile: rf}
	if err := s.Send(context.Background(), "standalone-11", "hi there"); err != nil {
		t.Fatal(err)
	}
	if gotPath != "POST /api/v1/sessions/standalone-11/send" || gotBody["message"] != "hi there" || gotBody["userAuthored"] != true {
		t.Errorf("path=%s body=%v", gotPath, gotBody)
	}
	if err := s.Send(context.Background(), "nope", "x"); err == nil || !strings.Contains(err.Error(), "404") {
		t.Errorf("want 404 error, got %v", err)
	}
	if err := (&AOSender{RunFile: filepath.Join(t.TempDir(), "missing.json")}).Send(context.Background(), "a", "b"); err == nil {
		t.Error("want error without running.json")
	}
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

type fakeSender struct {
	mu   sync.Mutex
	sent []string
	err  error
}

func (f *fakeSender) Send(_ context.Context, id, msg string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, id+": "+msg)
	return f.err
}

type fakeLocal struct{ bots map[string]Bot }

func (f fakeLocal) Views() []BotView {
	var out []BotView
	for _, b := range f.bots {
		out = append(out, b.View())
	}
	return out
}
func (f fakeLocal) Lookup(id string) (Bot, bool) { b, ok := f.bots[id]; return b, ok }

func TestPromptHandler(t *testing.T) {
	fs := &fakeSender{}
	wake := filepath.Join(t.TempDir(), "wakes.jsonl")
	hostKey := "host-key-0123456789"
	office := NewOffice(Owner{ID: OwnerID(hostKey), Name: "vaanya"}, "owner", NewHub(), fakeLocal{map[string]Bot{"a": {ID: "a", Name: "Juno"}}}, fs)
	office.SetHostKey(hostKey)
	h := &PromptHandler{Office: office, Hub: NewHub(), WakeLog: wake}
	post := func(remote, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/prompt", strings.NewReader(body))
		req.RemoteAddr = remote
		req.Host = "localhost:8040" // a browser on this machine names localhost
		rr := httptest.NewRecorder()
		h.ServeHTTP(rr, req)
		return rr
	}
	if rr := post("127.0.0.1:5000", `{"id":"a","prompt":"  do the thing  "}`); rr.Code != 200 {
		t.Fatalf("loopback host: %d %s", rr.Code, rr.Body)
	}
	if rr := post("100.101.102.103:5000", `{"id":"a","prompt":"no key"}`); rr.Code != 403 {
		t.Errorf("tailnet without the owner key should be refused, got %d", rr.Code)
	}
	if rr := post("100.101.102.103:5000", `{"id":"a","prompt":"with key","key":"`+hostKey+`"}`); rr.Code != 200 {
		t.Errorf("tailnet with owner key: %d %s", rr.Code, rr.Body)
	}
	if rr := post("192.168.1.20:5000", `{"id":"a","prompt":"lan","key":"`+hostKey+`"}`); rr.Code != 403 {
		t.Errorf("LAN should be refused, got %d", rr.Code)
	}
	if rr := post("127.0.0.1:5000", `{"id":"zzz","prompt":"x"}`); rr.Code != 404 {
		t.Errorf("unknown session: %d", rr.Code)
	}
	if rr := post("127.0.0.1:5000", `{"id":"a","prompt":"   "}`); rr.Code != 400 {
		t.Errorf("empty prompt: %d", rr.Code)
	}
	fs.err = io.ErrUnexpectedEOF
	if rr := post("127.0.0.1:5000", `{"id":"a","prompt":"fails"}`); rr.Code != 502 {
		t.Errorf("send failure: %d", rr.Code)
	}
	if len(fs.sent) != 3 || fs.sent[0] != "a: do the thing" {
		t.Errorf("sent = %v", fs.sent)
	}
	b, _ := os.ReadFile(wake)
	if n := strings.Count(string(b), "\n"); n != 3 {
		t.Errorf("wakes.jsonl lines = %d", n)
	}
	if fi, _ := os.Stat(wake); fi.Mode().Perm() != 0o600 {
		t.Errorf("wakes.jsonl mode = %v", fi.Mode().Perm())
	}
	office.Policy = "anyone"
	fs.err = nil
	if rr := post("100.101.102.103:5000", `{"id":"a","prompt":"anyone policy"}`); rr.Code != 200 {
		t.Errorf("anyone policy: %d", rr.Code)
	}
}

func TestAllowed(t *testing.T) {
	for ip, want := range map[string]bool{"127.0.0.1": true, "::1": true, "100.64.0.1": true, "100.127.255.254": true, "fd7a:115c:a1e0::1": true, "100.128.0.1": false, "10.0.0.5": false, "8.8.8.8": false} {
		if got := Allowed(net.ParseIP(ip)); got != want {
			t.Errorf("Allowed(%s) = %v", ip, got)
		}
	}
}

package main

import (
	"context"
	"database/sql"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// demoSchema is the slice of AO's schema this app reads.
const demoSchema = `
CREATE TABLE projects (id TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT '');
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, project_id TEXT, kind TEXT NOT NULL DEFAULT 'worker',
  harness TEXT NOT NULL DEFAULT '', display_name TEXT NOT NULL DEFAULT '',
  activity_state TEXT NOT NULL DEFAULT 'idle', activity_last_at TIMESTAMP NOT NULL,
  is_terminated BOOLEAN NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL);
CREATE TABLE conversations (id TEXT PRIMARY KEY, session_id TEXT, latest_sequence INTEGER NOT NULL DEFAULT 0);
CREATE TABLE conversation_messages (id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL,
  sequence INTEGER NOT NULL, role TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'provider', text TEXT NOT NULL DEFAULT '');
CREATE TABLE conversation_activities (id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL,
  sequence INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'completed', summary TEXT NOT NULL DEFAULT '');
`

// aoTime formats like AO stores timestamps.
func aoTime(t time.Time) string { return t.UTC().Format("2006-01-02 15:04:05.999999 -0700 MST") }

// Demo runs a fake AO database with agents that keep working.
type Demo struct {
	DBPath string
	db     *sql.DB
	mu     sync.Mutex
	rnd    *rand.Rand
	next   int
	sleepy map[string]bool
}

type demoAgent struct{ name, kind, harness string }

var demoAgents = []demoAgent{
	{"", "orchestrator", "claude-code"},
	{"Fix flaky CI on macOS", "worker", "claude-code"},
	{"Docs: ao send --wait", "worker", "codex"},
	{"Review PR 9145", "worker", "claude-code"},
	{"Kanban drag polish", "worker", "opencode"},
	{"Codex account switch", "worker", "codex"},
	{"Mobile push notifs", "worker", "gemini"},
	{"Worktree cleanup", "worker", "aider"},
	{"Terminal theme sync", "worker", "claude-code"},
	{"Release notes draft", "worker", "codex"},
	{"Daemon crash triage", "worker", "claude-code"},
	{"Bot 1", "bot", "claude-code"},
}

var demoLater = []string{"Usage dashboard", "Search index rebuild", "PR stack UI", "Grok harness", "Onboarding copy", "Windows installer"}

var demoUser = []string{"can you take a look at the failing test?", "ship it when green", "also update the docs", "what's blocking this?", "nice, now add a test"}
var demoAssistant = []string{"Looking at the test output now.", "Found it: the timeout was too short.", "Pushed a fix, waiting on CI.", "Here is the plan:\n1. reproduce\n2. fix", "Done. PR is up."}
var demoTools = []struct{ kind, summary string }{
	{"command", "go test ./..."}, {"command", "pnpm lint"}, {"file_change", "edit backend/internal/cli/send.go"},
	{"mcp_tool", "github.get_pull_request"}, {"ao_action", "open PR"}, {"usage", "tokens"}, {"system", "compacted"},
}

func StartDemo(ctx context.Context) (*Demo, error) {
	dir, err := os.MkdirTemp("", "coworking-demo-*")
	if err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "ao.db")
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(3000)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(demoSchema); err != nil {
		return nil, err
	}
	d := &Demo{DBPath: path, db: db, rnd: rand.New(rand.NewSource(time.Now().UnixNano())), sleepy: map[string]bool{}}
	db.Exec(`INSERT INTO projects VALUES ('agent-orchestrator','agent-orchestrator')`)
	now := time.Now()
	for i, a := range demoAgents {
		id := d.addSession(a, now.Add(time.Duration(i)*time.Second))
		if i == 7 || i == 9 { // long quiet: these show the sleep tell
			d.sleepy[id] = true
			db.Exec(`UPDATE sessions SET activity_last_at=? WHERE id=?`, aoTime(now.Add(-2*time.Hour)), id)
		}
	}
	go d.loop(ctx)
	return d, nil
}

func (d *Demo) addSession(a demoAgent, created time.Time) string {
	d.next++
	id := fmt.Sprintf("demo-%d", d.next)
	if a.kind == "orchestrator" {
		id = "agent-orchestrator-orch"
	}
	d.db.Exec(`INSERT INTO sessions (id, project_id, kind, harness, display_name, activity_state, activity_last_at, created_at)
		VALUES (?, 'agent-orchestrator', ?, ?, ?, 'idle', ?, ?)`, id, a.kind, a.harness, a.name, aoTime(created), aoTime(created))
	d.db.Exec(`INSERT INTO conversations (id, session_id) VALUES (?, ?)`, "conv-"+id, id)
	return id
}

// append writes one row the way AO does: next sequence, bump latest, mark active.
func (d *Demo) append(id, src, kind, text string) {
	tx, err := d.db.Begin()
	if err != nil {
		return
	}
	defer tx.Rollback()
	var seq int64
	tx.QueryRow(`SELECT latest_sequence FROM conversations WHERE session_id=?`, id).Scan(&seq)
	seq++
	conv := "conv-" + id
	if src == "msg" {
		origin := "provider"
		if kind == "user" {
			origin = "human"
		}
		tx.Exec(`INSERT INTO conversation_messages (conversation_id, sequence, role, origin, text) VALUES (?,?,?,?,?)`, conv, seq, kind, origin, text)
	} else {
		tx.Exec(`INSERT INTO conversation_activities (conversation_id, sequence, kind, summary) VALUES (?,?,?,?)`, conv, seq, kind, text)
	}
	tx.Exec(`UPDATE conversations SET latest_sequence=? WHERE session_id=?`, seq, id)
	tx.Exec(`UPDATE sessions SET activity_state='active', activity_last_at=? WHERE id=?`, aoTime(time.Now()), id)
	tx.Commit()
}

func (d *Demo) live() []string {
	rows, err := d.db.Query(`SELECT id FROM sessions WHERE is_terminated=0`)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		rows.Scan(&id)
		ids = append(ids, id)
	}
	return ids
}

func (d *Demo) loop(ctx context.Context) {
	lastChurn := time.Now()
	lastWait := time.Now()
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Duration(500+d.rnd.Intn(1300)) * time.Millisecond):
		}
		d.mu.Lock()
		ids := d.live()
		var awake []string
		for _, id := range ids {
			if !d.sleepy[id] {
				awake = append(awake, id)
			}
		}
		if len(awake) > 0 {
			id := awake[d.rnd.Intn(len(awake))]
			for n := 1 + d.rnd.Intn(4); n > 0; n-- {
				switch r := d.rnd.Intn(10); {
				case r == 0:
					d.append(id, "msg", "user", demoUser[d.rnd.Intn(len(demoUser))])
				case r < 4:
					d.append(id, "msg", "assistant", demoAssistant[d.rnd.Intn(len(demoAssistant))])
				default:
					t := demoTools[d.rnd.Intn(len(demoTools))]
					d.append(id, "act", t.kind, t.summary)
				}
			}
		}
		// Quiet sessions go idle after a while.
		d.db.Exec(`UPDATE sessions SET activity_state='idle' WHERE activity_state='active' AND activity_last_at < ?`, aoTime(time.Now().Add(-12*time.Second)))
		if time.Since(lastWait) > 45*time.Second && len(awake) > 0 {
			lastWait = time.Now()
			d.db.Exec(`UPDATE sessions SET activity_state='waiting_input' WHERE id=?`, awake[d.rnd.Intn(len(awake))])
		}
		// Now and then someone leaves and someone new joins.
		if time.Since(lastChurn) > 75*time.Second && len(awake) > 3 {
			lastChurn = time.Now()
			gone := awake[1+d.rnd.Intn(len(awake)-1)]
			d.db.Exec(`UPDATE sessions SET is_terminated=1, activity_state='exited' WHERE id=?`, gone)
			name := demoLater[d.rnd.Intn(len(demoLater))]
			d.addSession(demoAgent{name, "worker", "claude-code"}, time.Now())
		}
		d.mu.Unlock()
	}
}

// Send implements Sender for the demo: the prompt lands as a real user row,
// and the agent answers a moment later.
func (d *Demo) Send(ctx context.Context, id, message string) error {
	d.mu.Lock()
	delete(d.sleepy, id)
	d.append(id, "msg", "user", message)
	d.mu.Unlock()
	go func() {
		time.Sleep(1500 * time.Millisecond)
		d.mu.Lock()
		d.append(id, "act", "command", "rg TODO")
		d.append(id, "msg", "assistant", "On it.")
		d.mu.Unlock()
	}()
	return nil
}

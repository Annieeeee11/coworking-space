package main

import (
	"context"
	"database/sql"
	"fmt"
	"hash/fnv"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// Bot is one live AO session, as the office sees it.
type Bot struct {
	ID      string
	Name    string // friendly nickname (AO sessions have no person name)
	Task    string // the session's display_name, e.g. "Review PR 9145"
	Title   string
	Kind    string
	Harness string
	State   string // active | idle | waiting_input | blocked | exited
	Project string
	LastAt  time.Time
	Conv    string // conversation id, "" until the session has one
	Latest  int64  // conversation latest_sequence
}

// BotView is what the browser gets.
type BotView struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Task    string `json:"task"`
	Title   string `json:"title"`
	Kind    string `json:"kind"`
	Harness string `json:"harness"`
	State   string `json:"state"`
	Project string `json:"project"`
	LastAt  int64  `json:"lastAt"`
	Owner   string `json:"owner,omitempty"`
	OwnerID string `json:"ownerId,omitempty"`
}

func (b Bot) View() BotView {
	return BotView{ID: b.ID, Name: b.Name, Task: b.Task, Title: b.Title, Kind: b.Kind, Harness: b.Harness, State: b.State, Project: b.Project, LastAt: b.LastAt.UnixMilli()}
}

// Row is one new conversation item (message or activity) after classification.
type Row struct {
	Seq     int64
	Role    string // user | assistant | tool
	Snippet string
}

// Store reads AO's SQLite database. It never writes.
type Store struct{ db *sql.DB }

func OpenStore(path string, readOnly bool) (*Store, error) {
	dsn := "file:" + path + "?_pragma=busy_timeout(3000)"
	if readOnly {
		dsn += "&mode=ro"
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(2)
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

const rosterSQL = `
SELECT s.id, s.display_name, s.kind, s.harness, s.activity_state,
       CAST(s.activity_last_at AS TEXT), COALESCE(s.project_id, ''),
       COALESCE(p.display_name, ''), COALESCE(c.id, ''), COALESCE(c.latest_sequence, 0)
FROM sessions s
LEFT JOIN projects p ON p.id = s.project_id
LEFT JOIN conversations c ON c.session_id = s.id
WHERE s.is_terminated = 0 AND s.kind <> 'subagent'
ORDER BY s.created_at, s.id`

// Roster lists live (non-terminated) sessions.
func (s *Store) Roster(ctx context.Context) ([]Bot, error) {
	rows, err := s.db.QueryContext(ctx, rosterSQL)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Bot
	used := map[string]bool{}
	for rows.Next() {
		var b Bot
		var last, projID, projName string
		if err := rows.Scan(&b.ID, &b.Name, &b.Kind, &b.Harness, &b.State, &last, &projID, &projName, &b.Conv, &b.Latest); err != nil {
			return nil, err
		}
		b.LastAt = parseTime(last)
		b.Project = projName
		if b.Project == "" {
			b.Project = projID
		}
		b.Task = botTask(b)
		b.Name = Nickname(b, used)
		b.Title = botTitle(b)
		out = append(out, b)
	}
	return out, rows.Err()
}

func botTask(b Bot) string {
	n := strings.Join(strings.Fields(b.Name), " ")
	if n == "" {
		if b.Kind == "orchestrator" && b.Project != "" {
			n = "orchestrating " + b.Project
		} else {
			n = b.ID
		}
	}
	return clipRunes(n, 48)
}

var nicknames = []string{"Juno", "Pixel", "Milo", "Nova", "Ada", "Rex", "Kiwi", "Echo", "Byte", "Ziggy", "Luna", "Orbit",
	"Tango", "Pip", "Sprocket", "Bolt", "Mochi", "Clover", "Indy", "Quill", "Rumi", "Sol", "Taro", "Vega", "Wren",
	"Yuzu", "Basil", "Cosmo", "Dot", "Fizz", "Gizmo", "Hex", "Iris", "Jinx", "Koda", "Lumen", "Nimbus", "Olive", "Pico", "Ruby"}

// Nickname gives each session a stable, friendly name derived from its id.
// AO "bot" sessions keep their own name (e.g. "Bot 1"). `used` avoids
// duplicates within one roster.
func Nickname(b Bot, used map[string]bool) string {
	if b.Kind == "bot" {
		if n := strings.TrimSpace(b.Name); n != "" && !used[n] {
			used[n] = true
			return clipRunes(n, 14)
		}
	}
	h := fnv.New32a()
	h.Write([]byte(b.ID))
	start := int(h.Sum32() % uint32(len(nicknames)))
	for i := 0; i < len(nicknames); i++ {
		n := nicknames[(start+i)%len(nicknames)]
		if !used[n] {
			used[n] = true
			return n
		}
	}
	return clipRunes(b.ID, 14)
}

func botTitle(b Bot) string {
	parts := []string{b.Kind}
	if b.Harness != "" {
		parts = append(parts, b.Harness)
	}
	if b.Project != "" {
		parts = append(parts, b.Project)
	}
	return strings.Join(parts, " · ")
}

const sinceSQL = `
SELECT sequence, 'msg', role, origin, substr(text, 1, 400) FROM conversation_messages
 WHERE conversation_id = ? AND sequence > ?
UNION ALL
SELECT sequence, 'act', kind, status, substr(summary, 1, 400) FROM conversation_activities
 WHERE conversation_id = ? AND sequence > ?
ORDER BY 1 LIMIT 500`

// Since returns classified rows after seq `after`, plus the highest sequence
// seen (including rows that were skipped as unknown).
func (s *Store) Since(ctx context.Context, conv string, after int64) ([]Row, int64, error) {
	rows, err := s.db.QueryContext(ctx, sinceSQL, conv, after, conv, after)
	if err != nil {
		return nil, after, err
	}
	defer rows.Close()
	var out []Row
	last := after
	for rows.Next() {
		var seq int64
		var src, a, b, text string
		if err := rows.Scan(&seq, &src, &a, &b, &text); err != nil {
			return nil, last, err
		}
		if seq > last {
			last = seq
		}
		role, ok := classify(src, a)
		if !ok {
			continue
		}
		out = append(out, Row{Seq: seq, Role: role, Snippet: Snippet(text)})
	}
	return out, last, rows.Err()
}

// classify maps an AO message role or activity kind onto user/assistant/tool.
// Anything else (usage, system, error, approvals, …) is skipped.
func classify(src, kind string) (string, bool) {
	switch src {
	case "msg":
		switch kind {
		case "user", "assistant":
			return kind, true
		}
	case "act":
		switch kind {
		case "command", "file_change", "mcp_tool", "ao_action", "plan":
			return "tool", true
		case "reasoning":
			return "assistant", true
		}
	}
	return "", false
}

var timeLayouts = []string{
	"2006-01-02 15:04:05.999999999 -0700 MST",
	time.RFC3339Nano,
	"2006-01-02 15:04:05.999999999-07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02T15:04:05.999999999",
}

func parseTime(s string) time.Time {
	s = strings.TrimSpace(s)
	for _, l := range timeLayouts {
		if t, err := time.Parse(l, s); err == nil {
			return t
		}
	}
	return time.Time{}
}

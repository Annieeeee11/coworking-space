package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"net"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // Postgres (Supabase) via DATABASE_URL
)

// ChatStore keeps office and room chat across restarts. Direct messages are
// never stored. It works with a local SQLite file or any Postgres database,
// such as Supabase.
type ChatStore struct {
	db      *sql.DB
	pg      bool
	saves   atomic.Int64
	lastOrd int64
	queue   chan func() error // writes, run one at a time in order
	drained chan struct{}
	Driver  string // "sqlite" or "postgres", for the startup log
}

const chatSchema = `CREATE TABLE IF NOT EXISTS chat_messages (
	id      TEXT PRIMARY KEY,
	channel TEXT NOT NULL,
	sender  TEXT NOT NULL,
	name    TEXT NOT NULL,
	look    TEXT NOT NULL,
	body    TEXT NOT NULL,
	ts      BIGINT NOT NULL,
	ord     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_channel_ord ON chat_messages (channel, ord);
CREATE TABLE IF NOT EXISTS chat_reactions (
	msg_id TEXT NOT NULL,
	emoji  TEXT NOT NULL,
	name   TEXT NOT NULL,
	ord    BIGINT NOT NULL,
	PRIMARY KEY (msg_id, emoji, name)
)`

// OpenChatStore opens Postgres when databaseURL is set, otherwise the SQLite
// file at path. It creates the table if needed.
func OpenChatStore(databaseURL, path string) (*ChatStore, error) {
	s := &ChatStore{}
	var err error
	if databaseURL != "" {
		s.pg, s.Driver = true, "postgres"
		s.db, err = sql.Open("pgx", withTLS(databaseURL))
	} else {
		s.Driver = "sqlite"
		s.db, err = sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(3000)&_pragma=journal_mode(WAL)")
		if err == nil {
			s.db.SetMaxOpenConns(1)
		}
	}
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for _, stmt := range append(strings.Split(chatSchema, ";\n"), profileSchema, mapSchema, settingsSchema, membersSchema) {
		if _, err := s.db.ExecContext(ctx, stmt); err != nil {
			s.db.Close()
			return nil, fmt.Errorf("chat store (%s): %w", s.Driver, err)
		}
	}
	s.queue, s.drained = make(chan func() error, 256), make(chan struct{})
	go func() {
		defer close(s.drained) // one writer, so writes happen in the order they were made
		for write := range s.queue {
			if err := write(); err != nil {
				log.Printf("chat store: %v", err)
			}
		}
	}()
	return s, nil
}

// Enqueue saves a message in the background, keeping send order. If the
// database is too slow and the queue is full, the message stays in memory only.
func (s *ChatStore) Enqueue(m ChatMessage) {
	s.push(func() error { return s.Save(m) }, "message")
}

// EnqueueReaction saves a reaction being added (on) or removed, in order with
// the messages it belongs to.
func (s *ChatStore) EnqueueReaction(msgID, emoji, name string, on bool) {
	s.push(func() error { return s.SaveReaction(msgID, emoji, name, on) }, "reaction")
}

func (s *ChatStore) push(write func() error, what string) {
	select {
	case s.queue <- write:
	default:
		log.Printf("chat store: queue full, not saving one %s", what)
	}
}

// q rewrites ? placeholders to $1, $2… for Postgres.
func (s *ChatStore) q(query string) string {
	if !s.pg {
		return query
	}
	var b strings.Builder
	n := 0
	for _, r := range query {
		if r == '?' {
			n++
			fmt.Fprintf(&b, "$%d", n)
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

// Close saves whatever is still queued, then closes the database.
func (s *ChatStore) Close() error {
	if s.queue != nil {
		close(s.queue)
		<-s.drained
		s.queue = nil
	}
	return s.db.Close()
}

// Recent returns the newest limit messages of a channel, oldest first.
func (s *ChatStore) Recent(channel string, limit int) ([]ChatMessage, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, s.q(`SELECT id, channel, sender, name, look, body, ts FROM chat_messages
		WHERE channel = ? ORDER BY ord DESC LIMIT ?`), channel, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ChatMessage
	for rows.Next() {
		var m ChatMessage
		if err := rows.Scan(&m.ID, &m.Channel, &m.From, &m.Name, &m.Look, &m.Text, &m.TS); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, s.loadReactions(ctx, out)
}

// loadReactions fills in the reactions of msgs.
func (s *ChatStore) loadReactions(ctx context.Context, msgs []ChatMessage) error {
	if len(msgs) == 0 {
		return nil
	}
	at := make(map[string]int, len(msgs))
	args := make([]any, len(msgs))
	for i, m := range msgs {
		at[m.ID], args[i] = i, m.ID
	}
	marks := strings.TrimSuffix(strings.Repeat("?, ", len(msgs)), ", ")
	rows, err := s.db.QueryContext(ctx, s.q(`SELECT msg_id, emoji, name FROM chat_reactions WHERE msg_id IN (`+marks+`) ORDER BY ord`), args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, emoji, name string
		if err := rows.Scan(&id, &emoji, &name); err != nil {
			return err
		}
		m := &msgs[at[id]]
		if m.Reactions == nil {
			m.Reactions = map[string][]string{}
		}
		m.Reactions[emoji] = append(m.Reactions[emoji], name)
	}
	return rows.Err()
}

// SaveReaction stores one reaction being added (on) or removed.
func (s *ChatStore) SaveReaction(msgID, emoji, name string, on bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var err error
	if on {
		_, err = s.db.ExecContext(ctx, s.q(`INSERT INTO chat_reactions (msg_id, emoji, name, ord) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`),
			msgID, emoji, name, time.Now().UnixNano())
	} else {
		_, err = s.db.ExecContext(ctx, s.q(`DELETE FROM chat_reactions WHERE msg_id = ? AND emoji = ? AND name = ?`), msgID, emoji, name)
	}
	return err
}

// Save stores one message now, and now and then trims old ones. Call it from
// one goroutine at a time (Enqueue does).
func (s *ChatStore) Save(m ChatMessage) error {
	if m.Channel == "dm" {
		return nil // never stored
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ord := max(time.Now().UnixNano(), s.lastOrd+1)
	s.lastOrd = ord
	if _, err := s.db.ExecContext(ctx, s.q(`INSERT INTO chat_messages (id, channel, sender, name, look, body, ts, ord) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
		m.ID, m.Channel, m.From, m.Name, m.Look, m.Text, m.TS, ord); err != nil {
		return err
	}
	if s.saves.Add(1)%100 == 0 {
		s.Trim(m.Channel, keepFor(m.Channel))
	}
	return nil
}

// Trim deletes all but the newest keep messages of a channel.
func (s *ChatStore) Trim(channel string, keep int) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := s.db.ExecContext(ctx, s.q(`DELETE FROM chat_messages WHERE channel = ? AND id NOT IN
		(SELECT id FROM chat_messages WHERE channel = ? ORDER BY ord DESC LIMIT ?)`), channel, channel, keep); err != nil {
		return err
	}
	// reactions on messages that are gone
	_, err := s.db.ExecContext(ctx, `DELETE FROM chat_reactions WHERE msg_id NOT IN (SELECT id FROM chat_messages)`)
	return err
}

func keepFor(channel string) int {
	if channel == "office" {
		return chatKeep
	}
	return roomChatKeep
}

// UseStore loads saved history into the hub and saves new messages from now on.
func (h *Hub) UseStore(s *ChatStore) error {
	office, err := s.Recent("office", chatKeep)
	if err != nil {
		return err
	}
	rooms := map[string][]ChatMessage{}
	for _, r := range Rooms {
		ch := "room:" + r.ID
		if rooms[ch], err = s.Recent(ch, roomChatKeep); err != nil {
			return err
		}
		s.Trim(ch, roomChatKeep)
	}
	s.Trim("office", chatKeep)
	h.mu.Lock()
	h.chat, h.roomChat, h.store = office, rooms, s
	h.mu.Unlock()
	h.profiles.useBacking(s)
	h.loadMap(s)
	h.loadAccess(s)
	n := len(office)
	for _, m := range rooms {
		n += len(m)
	}
	log.Printf("chat history: %d messages loaded from %s", n, s.Driver)
	return nil
}

// withTLS makes a Postgres URL that names no sslmode require encryption.
// Left alone, the driver would quietly fall back to an unencrypted
// connection if TLS failed, sending chat and the password in the clear.
func withTLS(databaseURL string) string {
	u, err := url.Parse(databaseURL)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return databaseURL // a key=value string: the person chose its settings
	}
	q := u.Query()
	if q.Get("sslmode") != "" {
		return databaseURL
	}
	h := u.Hostname()
	if ip := net.ParseIP(h); h == "localhost" || !strings.Contains(h, ".") || (ip != nil && (ip.IsLoopback() || ip.IsPrivate())) {
		// this machine, a Docker service name or a private network: often
		// without TLS, and not the open internet
		return databaseURL
	}
	q.Set("sslmode", "require")
	u.RawQuery = q.Encode()
	return u.String()
}

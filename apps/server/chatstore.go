package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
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
	queue   chan ChatMessage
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
CREATE INDEX IF NOT EXISTS chat_messages_channel_ord ON chat_messages (channel, ord)`

// OpenChatStore opens Postgres when databaseURL is set, otherwise the SQLite
// file at path. It creates the table if needed.
func OpenChatStore(databaseURL, path string) (*ChatStore, error) {
	s := &ChatStore{}
	var err error
	if databaseURL != "" {
		s.pg, s.Driver = true, "postgres"
		s.db, err = sql.Open("pgx", databaseURL)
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
	for _, stmt := range strings.Split(chatSchema, ";\n") {
		if _, err := s.db.ExecContext(ctx, stmt); err != nil {
			s.db.Close()
			return nil, fmt.Errorf("chat store (%s): %w", s.Driver, err)
		}
	}
	s.queue, s.drained = make(chan ChatMessage, 256), make(chan struct{})
	go func() {
		defer close(s.drained) // one writer, so messages are saved in the order they were sent
		for m := range s.queue {
			if err := s.Save(m); err != nil {
				log.Printf("chat store: %v", err)
			}
		}
	}()
	return s, nil
}

// Enqueue saves a message in the background, keeping send order. If the
// database is too slow and the queue is full, the message stays in memory only.
func (s *ChatStore) Enqueue(m ChatMessage) {
	select {
	case s.queue <- m:
	default:
		log.Printf("chat store: queue full, not saving one message")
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
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, rows.Err()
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
	_, err := s.db.ExecContext(ctx, s.q(`DELETE FROM chat_messages WHERE channel = ? AND id NOT IN
		(SELECT id FROM chat_messages WHERE channel = ? ORDER BY ord DESC LIMIT ?)`), channel, channel, keep)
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
	n := len(office)
	for _, m := range rooms {
		n += len(m)
	}
	log.Printf("chat history: %d messages loaded from %s", n, s.Driver)
	return nil
}

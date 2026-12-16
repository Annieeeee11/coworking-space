package main

import (
	"context"
	"database/sql"
	"errors"
	"sync"
	"time"
)

// Profile is what a signed-in person keeps between visits: the name and look
// they last used. ID is "gh:<github user id>"; Login is their GitHub login.
type Profile struct {
	ID      string `json:"id"`
	Login   string `json:"login"`
	Name    string `json:"name"`
	Look    string `json:"look"`
	Avatar  string `json:"avatar"` // GitHub avatar URL
	Updated int64  `json:"updated"`
}

// profileBacking is where profiles are saved: the chat database, if any.
type profileBacking interface {
	LoadProfile(id string) (Profile, bool, error)
	EnqueueProfile(p Profile)
}

// Profiles keeps profiles in memory and, with a database, saves them there
// too, in the background and in order with chat writes.
type Profiles struct {
	mu      sync.Mutex
	cache   map[string]Profile
	backing profileBacking
}

func NewProfiles() *Profiles { return &Profiles{cache: map[string]Profile{}} }

// Get returns a profile, loading it from the database the first time.
func (p *Profiles) Get(id string) (Profile, bool) {
	p.mu.Lock()
	pr, ok := p.cache[id]
	b := p.backing
	p.mu.Unlock()
	if ok || b == nil {
		return pr, ok
	}
	pr, ok, err := b.LoadProfile(id)
	if err != nil || !ok {
		return Profile{}, false
	}
	p.mu.Lock()
	if cur, seen := p.cache[id]; seen { // saved while we were loading: that one is newer
		pr = cur
	} else {
		p.cache[id] = pr
	}
	p.mu.Unlock()
	return pr, true
}

// Put saves a profile.
func (p *Profiles) Put(pr Profile) {
	pr.Updated = time.Now().UnixMilli()
	p.mu.Lock()
	p.cache[pr.ID] = pr
	b := p.backing
	p.mu.Unlock()
	if b != nil {
		b.EnqueueProfile(pr)
	}
}

func (p *Profiles) useBacking(b profileBacking) {
	p.mu.Lock()
	p.backing = b
	p.mu.Unlock()
}

// ---- database side, on the chat store ----

const profileSchema = `CREATE TABLE IF NOT EXISTS profiles (
	id      TEXT PRIMARY KEY,
	login   TEXT NOT NULL,
	name    TEXT NOT NULL,
	look    TEXT NOT NULL,
	avatar  TEXT NOT NULL,
	updated BIGINT NOT NULL
)`

func (s *ChatStore) LoadProfile(id string) (Profile, bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var p Profile
	err := s.db.QueryRowContext(ctx, s.q(`SELECT id, login, name, look, avatar, updated FROM profiles WHERE id = ?`), id).
		Scan(&p.ID, &p.Login, &p.Name, &p.Look, &p.Avatar, &p.Updated)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Profile{}, false, nil
		}
		return Profile{}, false, err
	}
	return p, true, nil
}

func (s *ChatStore) EnqueueProfile(p Profile) {
	s.push(func() error { return s.SaveProfile(p) }, "profile")
}

func (s *ChatStore) SaveProfile(p Profile) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, s.q(`INSERT INTO profiles (id, login, name, look, avatar, updated) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET login = excluded.login, name = excluded.name, look = excluded.look,
		avatar = excluded.avatar, updated = excluded.updated`),
		p.ID, p.Login, p.Name, p.Look, p.Avatar, p.Updated)
	return err
}

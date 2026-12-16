package main

import (
	"sync"
	"time"
)

// Activity is one coalesced burst of conversation rows for a bot.
type Activity struct {
	Type    string   `json:"type"`
	BotID   string   `json:"botId"`
	Name    string   `json:"name"`
	Role    string   `json:"role"`  // last role in the burst
	Roles   []string `json:"roles"` // distinct roles, first-seen order
	Snippet string   `json:"snippet"`
	Count   int      `json:"count"`
	TS      int64    `json:"ts"`
	Owner   string   `json:"owner,omitempty"`
}

// Coalescer groups rows per bot that arrive within `window` into one event.
type Coalescer struct {
	window  time.Duration
	emit    func(Activity)
	mu      sync.Mutex
	pending map[string]*Activity
}

func NewCoalescer(window time.Duration, emit func(Activity)) *Coalescer {
	return &Coalescer{window: window, emit: emit, pending: map[string]*Activity{}}
}

func (c *Coalescer) Add(botID, name string, r Row) {
	c.mu.Lock()
	defer c.mu.Unlock()
	a := c.pending[botID]
	if a == nil {
		a = &Activity{Type: "activity", BotID: botID}
		c.pending[botID] = a
		time.AfterFunc(c.window, func() { c.flush(botID) })
	}
	a.Name = name
	a.Role = r.Role
	seen := false
	for _, x := range a.Roles {
		if x == r.Role {
			seen = true
			break
		}
	}
	if !seen {
		a.Roles = append(a.Roles, r.Role)
	}
	if r.Snippet != "" {
		a.Snippet = r.Snippet
	}
	a.Count++
}

func (c *Coalescer) flush(botID string) {
	c.mu.Lock()
	a := c.pending[botID]
	delete(c.pending, botID)
	c.mu.Unlock()
	if a != nil {
		a.TS = time.Now().UnixMilli()
		c.emit(*a)
	}
}

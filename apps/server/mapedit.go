package main

import (
	"context"
	"log"
	"slices"
	"strings"
	"time"
)

// Map editor: admins place, move and remove furniture and signs. The built-in
// walls and rooms stay as they are; objects sit on top. The browser knows how
// each kind looks and how big its footprint is (web/src/engine/objects.js).

// MapObject is one placed thing. X, Y is its bottom centre, like a person's feet.
type MapObject struct {
	ID   string  `json:"id"`
	Kind string  `json:"kind"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Text string  `json:"text,omitempty"` // signs only
}

// mapKinds must match the kinds in web/src/engine/objects.js.
var mapKinds = map[string]bool{
	"plant": true, "tree": true, "flowers": true, "couch": true, "table": true, "chair": true,
	"rug": true, "lamp": true, "bookshelf": true, "whiteboard": true, "sign": true,
	"beanbag": true, "crate": true, "vending": true,
}

const mapMax = 400      // objects
const signMaxRunes = 24 // sign text

func (h *Hub) MapObjects() []MapObject {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.Clone(h.mapObjs)
}

// editMap applies one change from an admin and sends everyone the new map.
// Ops: add (kind, x, y, text), move (id, x, y), text (id, text), del (id), clear.
func (h *Hub) editMap(c *client, m *wsMsg) {
	x, y := clampPos(m.X, m.Y)
	text := clipRunes(cleanChat(m.Text), signMaxRunes)
	h.mu.Lock()
	if !c.admin {
		h.mu.Unlock()
		return
	}
	objs := slices.Clone(h.mapObjs) // copy: MapObjects() snapshots stay as they were
	i := slices.IndexFunc(objs, func(o MapObject) bool { return o.ID == m.ID })
	var save *MapObject
	var del []string
	switch m.Op {
	case "add":
		if !mapKinds[m.Kind] || len(objs) >= mapMax {
			h.mu.Unlock()
			return
		}
		o := MapObject{ID: newID(), Kind: m.Kind, X: x, Y: y}
		if o.Kind == "sign" {
			o.Text = text
			if o.Text == "" {
				o.Text = "hello"
			}
		}
		objs = append(objs, o)
		save = &o
	case "move", "text":
		if i < 0 {
			h.mu.Unlock()
			return
		}
		if m.Op == "move" {
			objs[i].X, objs[i].Y = x, y
		} else if objs[i].Kind == "sign" && text != "" {
			objs[i].Text = text
		}
		save = &objs[i]
	case "del":
		if i < 0 {
			h.mu.Unlock()
			return
		}
		del = []string{objs[i].ID}
		objs = slices.Delete(objs, i, i+1)
	case "clear":
		for _, o := range objs {
			del = append(del, o.ID)
		}
		objs = nil
	default:
		h.mu.Unlock()
		return
	}
	h.mapObjs = objs
	store := h.store
	h.mu.Unlock()
	if store != nil {
		if save != nil {
			o := *save
			store.push(func() error { return store.SaveMapObject(o) }, "map object")
		}
		if len(del) > 0 {
			store.push(func() error { return store.DeleteMapObjects(del) }, "map delete")
		}
	}
	h.Broadcast(map[string]any{"type": "map", "objects": h.MapObjects()})
}

// ---- database side, on the chat store ----

const mapSchema = `CREATE TABLE IF NOT EXISTS map_objects (
	id   TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	x    DOUBLE PRECISION NOT NULL,
	y    DOUBLE PRECISION NOT NULL,
	text TEXT NOT NULL
)`

func (s *ChatStore) LoadMap() ([]MapObject, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `SELECT id, kind, x, y, text FROM map_objects`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []MapObject
	for rows.Next() {
		var o MapObject
		if err := rows.Scan(&o.ID, &o.Kind, &o.X, &o.Y, &o.Text); err != nil {
			return nil, err
		}
		if mapKinds[o.Kind] && len(out) < mapMax { // a kind this version doesn't know is skipped, not shown broken
			out = append(out, o)
		}
	}
	return out, rows.Err()
}

func (s *ChatStore) SaveMapObject(o MapObject) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, s.q(`INSERT INTO map_objects (id, kind, x, y, text) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, x = excluded.x, y = excluded.y, text = excluded.text`),
		o.ID, o.Kind, o.X, o.Y, o.Text)
	return err
}

func (s *ChatStore) DeleteMapObjects(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	_, err := s.db.ExecContext(ctx, s.q(`DELETE FROM map_objects WHERE id IN (?`+strings.Repeat(", ?", len(ids)-1)+`)`), args...)
	return err
}

// EnqueueDelete removes a chat message (and its reactions) in order with other writes.
func (s *ChatStore) EnqueueDelete(id string) {
	s.push(func() error { return s.DeleteMessage(id) }, "delete")
}

func (s *ChatStore) DeleteMessage(id string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := s.db.ExecContext(ctx, s.q(`DELETE FROM chat_reactions WHERE msg_id = ?`), id); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, s.q(`DELETE FROM chat_messages WHERE id = ?`), id)
	return err
}

func (h *Hub) loadMap(s *ChatStore) {
	objs, err := s.LoadMap()
	if err != nil {
		log.Printf("map: %v", err)
		return
	}
	h.mu.Lock()
	h.mapObjs = objs
	h.mu.Unlock()
}

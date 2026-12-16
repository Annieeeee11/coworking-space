package main

import (
	"context"
	"log"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

// Watcher polls the AO database for roster changes and new conversation rows.
type Watcher struct {
	store   *Store
	emit    func(any)
	coal    *Coalescer
	mu      sync.RWMutex
	bots    map[string]Bot
	cursors map[string]int64 // bot id -> last conversation sequence seen
	started bool
}

func NewWatcher(store *Store, emit func(any), window time.Duration) *Watcher {
	w := &Watcher{store: store, emit: emit, bots: map[string]Bot{}, cursors: map[string]int64{}}
	w.coal = NewCoalescer(window, func(a Activity) { emit(a) })
	return w
}

// Views returns the current roster for the browser.
func (w *Watcher) Views() []BotView {
	w.mu.RLock()
	defer w.mu.RUnlock()
	out := make([]BotView, 0, len(w.bots))
	for _, b := range w.bots {
		out = append(out, b.View())
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

func (w *Watcher) Lookup(id string) (Bot, bool) {
	w.mu.RLock()
	defer w.mu.RUnlock()
	b, ok := w.bots[id]
	return b, ok
}

// DiffRoster compares the previous roster with a new list.
func DiffRoster(old map[string]Bot, list []Bot) (spawned, gone, changed []Bot) {
	next := make(map[string]bool, len(list))
	for _, b := range list {
		next[b.ID] = true
		prev, ok := old[b.ID]
		switch {
		case !ok:
			spawned = append(spawned, b)
		case prev.Name != b.Name || prev.Task != b.Task || prev.State != b.State || prev.Title != b.Title || !prev.LastAt.Equal(b.LastAt):
			changed = append(changed, b)
		}
	}
	for id, b := range old {
		if !next[id] {
			gone = append(gone, b)
		}
	}
	sort.Slice(gone, func(i, j int) bool { return gone[i].ID < gone[j].ID })
	return
}

// Tick runs one poll.
func (w *Watcher) Tick(ctx context.Context) error {
	list, err := w.store.Roster(ctx)
	if err != nil {
		return err
	}
	w.mu.Lock()
	spawned, gone, changed := DiffRoster(w.bots, list)
	first := !w.started
	w.started = true
	w.bots = make(map[string]Bot, len(list))
	for _, b := range list {
		w.bots[b.ID] = b
	}
	for _, b := range gone {
		delete(w.cursors, b.ID)
	}
	w.mu.Unlock()

	if !first {
		for _, b := range spawned {
			w.emit(map[string]any{"type": "spawn", "bot": b.View()})
		}
		for _, b := range gone {
			w.emit(map[string]any{"type": "gone", "botId": b.ID})
		}
	}
	if len(spawned)+len(gone)+len(changed) > 0 {
		w.emit(map[string]any{"type": "roster", "bots": w.Views()})
	}

	for _, b := range list {
		if b.Conv == "" {
			continue
		}
		cur, ok := w.cursors[b.ID]
		if !ok {
			// Tail from the end for everything present at startup; a session
			// that appears later starts from its beginning.
			if first || !isSpawned(spawned, b.ID) {
				w.cursors[b.ID] = b.Latest
				continue
			}
			cur = 0
		}
		if b.Latest < cur { // conversation reset or rewound
			w.cursors[b.ID] = b.Latest
			continue
		}
		if b.Latest == cur {
			w.cursors[b.ID] = cur
			continue
		}
		rows, last, err := w.store.Since(ctx, b.Conv, cur)
		if err != nil {
			return err
		}
		w.cursors[b.ID] = last
		for _, r := range rows {
			w.coal.Add(b.ID, b.Name, r)
		}
	}
	return nil
}

func isSpawned(list []Bot, id string) bool {
	for _, b := range list {
		if b.ID == id {
			return true
		}
	}
	return false
}

// Run polls every second, and sooner when the DB files change.
func (w *Watcher) Run(ctx context.Context, dbPath string) {
	poke := make(chan struct{}, 1)
	if fw, err := fsnotify.NewWatcher(); err == nil {
		defer fw.Close()
		if err := fw.Add(filepath.Dir(dbPath)); err == nil {
			base := filepath.Base(dbPath)
			go func() {
				for ev := range fw.Events {
					n := filepath.Base(ev.Name)
					if n == base || n == base+"-wal" {
						select {
						case poke <- struct{}{}:
						default:
						}
					}
				}
			}()
		}
	}
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	var lastErr string
	for {
		if err := w.Tick(ctx); err != nil {
			if err.Error() != lastErr {
				log.Printf("watch: %v", err)
				lastErr = err.Error()
			}
		} else {
			lastErr = ""
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-poke:
			time.Sleep(100 * time.Millisecond) // let a write burst settle
		}
	}
}

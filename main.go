// Coworking space: a tiny live pixel office for agent-orchestrator sessions.
package main

import (
	"context"
	"embed"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"time"
)

//go:embed static
var staticFS embed.FS

func defaultData() string {
	for _, k := range []string{"AO_DATA", "AGENT_DATA"} {
		if v := os.Getenv(k); v != "" {
			return v
		}
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".ao", "data")
}

func main() {
	listen := flag.String("listen", "0.0.0.0:8040", "address to listen on")
	data := flag.String("data", defaultData(), "AO data dir (the folder holding ao.db)")
	demo := flag.Bool("demo", false, "run with fake agents instead of AO")
	aoURL := flag.String("ao-url", "", "AO daemon URL (default: port from ~/.ao/running.json)")
	allowAny := flag.Bool("allow-any-prompt", false, "accept prompts from any address (default: this machine + tailnet only)")
	flag.Parse()
	if strings.HasPrefix(*listen, ":") {
		*listen = "0.0.0.0" + *listen
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	hub := NewHub()
	if *demo {
		hub.Mode = "demo"
	}
	dbPath := filepath.Join(*data, "ao.db")
	var sender Sender
	if *demo {
		d, err := StartDemo(ctx)
		if err != nil {
			log.Fatalf("demo: %v", err)
		}
		dbPath = d.DBPath
		sender = d
		defer os.RemoveAll(filepath.Dir(d.DBPath))
		log.Printf("demo data in %s", filepath.Dir(d.DBPath))
	} else {
		ao := &AOSender{BaseURL: *aoURL, RunFile: filepath.Join(filepath.Dir(*data), "running.json")}
		pctx, cancel := context.WithTimeout(ctx, 3*time.Second)
		if err := ao.Probe(pctx); err != nil {
			log.Printf("AO daemon probe failed (prompts will fail until it is up): %v", err)
		} else {
			log.Printf("AO daemon probe ok")
		}
		cancel()
		sender = ao
	}

	store, err := OpenStore(dbPath, !*demo)
	if err != nil {
		log.Fatalf("store: %v", err)
	}
	defer store.Close()
	w := NewWatcher(store, hub.Broadcast, 250*time.Millisecond)
	hub.roster = w.Views
	go w.Run(ctx, dbPath)

	sub, _ := fs.Sub(staticFS, "static")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(sub)))
	mux.HandleFunc("/ws", hub.ServeWS)
	mux.HandleFunc("/api/bots", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, 200, map[string]any{"bots": w.Views(), "people": hub.People()})
	})
	mux.Handle("/avatars/", &AvatarHandler{Dir: filepath.Join(*data, "avatars")})
	mux.Handle("/api/prompt", &PromptHandler{Sender: sender, Hub: hub, Lookup: w.Lookup, AllowAny: *allowAny, WakeLog: "wakes.jsonl"})

	srv := &http.Server{Addr: *listen, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		srv.Shutdown(sctx)
	}()
	log.Printf("Coworking space on http://%s (open http://localhost%s)", *listen, (*listen)[strings.LastIndex(*listen, ":"):])
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

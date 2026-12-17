// Coworking space: a tiny live pixel office for agent-orchestrator sessions.
//
// Hub (default): serves the office with this machine's agents, any teammates'
// agents streamed in by reporters, and a repo-activity corner.
// Reporter (--join): streams this machine's agents into someone else's office.
package main

import (
	"context"
	"embed"
	"encoding/json"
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

// web/dist is the Next.js static export (pnpm build copies it here).
//
//go:embed all:web
var webFS embed.FS

// frontend serves the built Next.js app, or a placeholder if it isn't built.
func frontend() http.Handler {
	dist, err := fs.Sub(webFS, "web/dist")
	if err == nil {
		if _, err = fs.Stat(dist, "index.html"); err == nil {
			return noListings(dist, http.FileServer(http.FS(dist)))
		}
	}
	page, _ := webFS.ReadFile("web/placeholder.html")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(page)
	})
}

// noListings answers 404 for a folder with no index.html instead of the
// file server's listing of everything in it.
func noListings(dist fs.FS, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if p := strings.Trim(r.URL.Path, "/"); p != "" {
			if fi, err := fs.Stat(dist, p); err == nil && fi.IsDir() {
				if _, err := fs.Stat(dist, p+"/index.html"); err != nil {
					http.NotFound(w, r)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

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
	if len(os.Args) > 1 && os.Args[1] == "mcp" {
		os.Exit(runMCP(os.Args[2:], os.Stdin, os.Stdout, os.Stderr))
	}
	listen := flag.String("listen", "0.0.0.0:8040", "address to listen on (hub)")
	data := flag.String("data", defaultData(), "AO data dir (the folder holding ao.db)")
	demo := flag.Bool("demo", false, "use fake agents instead of AO")
	aoURL := flag.String("ao-url", "", "AO daemon URL (default: port from ~/.ao/running.json)")
	allowAny := flag.Bool("allow-any-prompt", false, "accept prompts from any address (default: this machine + tailnet only)")
	name := flag.String("name", "host", "your name, shown on your agents' tags")
	join := flag.String("join", "", "reporter mode: stream your agents into the office at this URL, e.g. http://hub:8040")
	keyFile := flag.String("key-file", defaultKeyFile(), "where your owner key lives (created on first run, mode 600)")
	repo := flag.String("repo", "OrchestratorInc/agent-orchestrator", "GitHub repo for the repo-activity corner (\"\" to turn off)")
	prompts := flag.String("prompts", "owner", "who may message an agent: owner (only whoever runs it) or anyone")
	public := flag.Bool("public", os.Getenv("PUBLIC") == "1", "the office is reachable from the internet: trust only personal links, require a join token for reporters (env PUBLIC=1)")
	joinToken := flag.String("join-token", os.Getenv("JOIN_TOKEN"), "shared secret reporters must present (env JOIN_TOKEN); required with --public")
	noLocal := flag.Bool("no-local", os.Getenv("NO_LOCAL") == "1", "hub only: no AO on this machine, agents come from reporters (env NO_LOCAL=1)")
	noPrompts := flag.Bool("no-prompts", os.Getenv("NO_PROMPTS") == "1", "reporter mode: show your agents but take no prompts from the office (env NO_PROMPTS=1)")
	showTasks := flag.Bool("show-tasks", os.Getenv("SHOW_TASKS") == "1", "reporter mode: show the office your sessions' titles and project names; AO titles a session with the start of its first prompt (env SHOW_TASKS=1)")
	hostNames := flag.String("host-names", os.Getenv("HOST_NAMES"), "extra host names (comma-separated) a private office answers to, e.g. office.example.internal (env HOST_NAMES)")
	trustProxyFlag := flag.Bool("trust-proxy", os.Getenv("TRUST_PROXY") == "1", "a proxy on a private address passes visitors along: take their address from X-Forwarded-For (on with --public; env TRUST_PROXY=1)")
	devOrigin := flag.String("dev-origin", os.Getenv("DEV_ORIGIN"), "extra browser origin allowed to use the API and websocket, e.g. http://localhost:3000 for the Next dev server")
	chatDB := flag.String("chat-db", "chat.db", "SQLite file that keeps chat history (\"\" to keep it in memory only); DATABASE_URL (Postgres, e.g. Supabase) wins if set")
	flag.Parse()
	listenSet := false
	flag.Visit(func(f *flag.Flag) { listenSet = listenSet || f.Name == "listen" })
	if p := os.Getenv("PORT"); p != "" && !listenSet { // Render, Fly, Railway… tell us the port
		*listen = "0.0.0.0:" + p
	}
	if *public && *joinToken != "" && len(*joinToken) < 16 {
		log.Fatalf("--join-token must be at least 16 characters")
	}
	if strings.HasPrefix(*listen, ":") {
		*listen = "0.0.0.0" + *listen
	}
	if *prompts != "owner" && *prompts != "anyone" {
		log.Fatalf("--prompts must be owner or anyone")
	}
	if *public && *prompts == "anyone" {
		log.Fatalf("--prompts anyone can't be used with --public: anyone on the internet could run prompts on every agent")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	key, err := LoadOrCreateKey(*keyFile)
	if err != nil {
		log.Fatalf("owner key: %v", err)
	}

	// Local agents: AO, the demo, or none (--no-local).
	dbPath := filepath.Join(*data, "ao.db")
	var sender Sender
	if *noLocal && *join != "" {
		log.Fatalf("--no-local and --join don't mix: a reporter streams local agents")
	}
	if *noLocal {
		// nothing to read; agents arrive from reporters
	} else if *demo {
		d, err := StartDemo(ctx)
		if err != nil {
			log.Fatalf("demo: %v", err)
		}
		dbPath, sender = d.DBPath, d
		defer os.RemoveAll(filepath.Dir(d.DBPath))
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
	var store *Store
	if !*noLocal {
		if store, err = OpenStore(dbPath, !*demo); err != nil {
			log.Fatalf("store: %v", err)
		}
		defer store.Close()
	}

	if *join != "" {
		if err := CheckJoinURL(*join); err != nil {
			log.Fatal(err)
		}
		// each office gets its own key, so no office can reuse it elsewhere
		rep := &Reporter{HubURL: *join, Name: *name, Key: OfficeKey(key, *join), Token: *joinToken, Sender: sender, NoPrompts: *noPrompts, ShowTasks: *showTasks}
		if *noPrompts {
			log.Printf("--no-prompts: your agents show in the office, but nobody there can message them")
		}
		if *showTasks {
			log.Printf("--show-tasks: the office shows your sessions' titles and project names (AO titles a session with the start of its first prompt)")
		} else {
			log.Printf("the office sees only what kind each agent is; your session titles and projects stay here (--show-tasks to share them)")
		}
		w := NewWatcher(store, rep.Emit, 250*time.Millisecond)
		rep.views = w.Views
		go w.Run(ctx, dbPath)
		log.Printf("reporting your agents to %s as %q", *join, *name)
		rep.Run(ctx)
		return
	}

	hub := NewHub()
	if raw := os.Getenv("ICE_SERVERS"); raw != "" { // e.g. a TURN server for strict networks
		var ice []any
		if err := json.Unmarshal([]byte(raw), &ice); err != nil {
			log.Fatalf("ICE_SERVERS is not a JSON list: %v", err)
		}
		hub.ICE = ice
		if strings.Contains(raw, "credential") {
			log.Printf("ICE_SERVERS has a TURN password: every visitor is handed it. Use TURN_URLS and TURN_SECRET for logins that run out")
		}
	}
	if urls, secret := os.Getenv("TURN_URLS"), os.Getenv("TURN_SECRET"); urls != "" && secret != "" {
		hub.TURN = &TURN{URLs: strings.Split(urls, ","), Secret: secret}
		log.Printf("TURN relay: on, with logins that run out after %s", turnTTL)
	}
	if id, token := os.Getenv("CLOUDFLARE_TURN_KEY_ID"), os.Getenv("CLOUDFLARE_TURN_TOKEN"); id != "" && token != "" {
		cf := &CloudflareTURN{KeyID: id, Token: token}
		hub.Relay = cf.Servers
		go cf.Run(ctx)
		log.Printf("TURN relay: Cloudflare, with logins that run out after %s", relayTTL)
	}
	if *demo {
		hub.Mode = "demo"
	}
	hub.Policy = *prompts
	var office *Office
	var w *Watcher
	var local localRoster = emptyRoster{}
	if store != nil {
		w = NewWatcher(store, func(v any) { office.FromLocal(v) }, 250*time.Millisecond)
		local = w
	}
	office = NewOffice(Owner{ID: OwnerID(key), Name: clipRunes(*name, 16)}, *prompts, hub, local, sender)
	office.SetHostKey(key)
	office.Public, office.JoinToken = *public, *joinToken
	hub.roster, hub.owners, hub.resolve = office.Views, office.Owners, office.Resolve
	hub.CanonKey = office.CanonicalKey
	hub.HostID = office.Host.ID
	for _, l := range strings.Split(os.Getenv("ADMINS"), ",") { // GitHub logins
		if l = strings.ToLower(strings.TrimSpace(l)); l != "" {
			hub.Admins[l] = true
		}
	}

	if dbURL := os.Getenv("DATABASE_URL"); dbURL != "" || *chatDB != "" {
		cs, err := OpenChatStore(dbURL, *chatDB)
		if err != nil {
			log.Fatalf("chat history: %v", err)
		}
		if err := hub.UseStore(cs); err != nil {
			log.Fatalf("chat history: %v", err)
		}
		defer cs.Close()
	}

	var feed *RepoFeed
	if *repo != "" {
		feed = &RepoFeed{Repo: *repo, Token: os.Getenv("GITHUB_TOKEN")}
		hub.repo = func() map[string]any { return map[string]any{"name": feed.Repo, "actors": feed.Actors()} }
		go feed.Run(ctx, 3*time.Minute, func() {
			hub.Broadcast(map[string]any{"type": "repo", "repo": hub.repo()})
		})
	}
	if w != nil {
		go w.Run(ctx, dbPath)
	}

	// sign in with GitHub, when a GitHub OAuth app is configured
	hub.Auth = NewAuth(os.Getenv("GITHUB_CLIENT_ID"), os.Getenv("GITHUB_CLIENT_SECRET"), os.Getenv("SESSION_SECRET"), hub.profiles)
	if hub.Auth.Enabled() {
		log.Printf("sign in with GitHub: on")
		if os.Getenv("SESSION_SECRET") == "" {
			log.Printf("SESSION_SECRET is not set: people will be signed out whenever the server restarts")
		} else if hub.Auth.WeakSecret {
			log.Printf("SESSION_SECRET is shorter than %d characters, so it isn't used (it could be guessed): set a long random one, or people will be signed out whenever the server restarts", minSecret)
		}
	}
	allowOrigin(*devOrigin)
	mux := http.NewServeMux()
	mux.Handle("/", frontend())
	mux.HandleFunc("/ws", hub.ServeWS)
	mux.HandleFunc("/reporter", office.ServeReporter)
	mux.HandleFunc("/api/bots", hub.Gate(func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, 200, map[string]any{"bots": office.Views(), "owners": office.Owners(), "people": hub.People()})
	}))
	mux.Handle("/avatars/", &AvatarHandler{Dir: filepath.Join(*data, "avatars")})
	mux.Handle("/api/prompt", writesFromOffice(hub.Gate((&PromptHandler{Office: office, Hub: hub, AllowAny: *allowAny || *public, WakeLog: "wakes.jsonl"}).ServeHTTP)))
	api := &API{Hub: hub, Office: office, AllowAny: *allowAny || *public}
	mux.HandleFunc("/api/people", hub.Gate(api.People))
	mux.HandleFunc("/api/chat", writesFromOffice(hub.Gate(api.Chat)))
	mux.HandleFunc("/api/enter", writesFromOffice(hub.Enter))
	hub.Auth.Routes(mux)
	mux.HandleFunc("/healthz", func(rw http.ResponseWriter, r *http.Request) { rw.Write([]byte("ok")) })

	trustProxy = *trustProxyFlag || *public
	var handler http.Handler = withSecurityHeaders(withCORS(mux), *public)
	if !*public {
		addKnownHosts(*hostNames)
		handler = withHostCheck(handler)
	}
	srv := &http.Server{Addr: *listen, Handler: handler, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		srv.Shutdown(sctx)
	}()
	port := (*listen)[strings.LastIndex(*listen, ":"):]
	log.Printf("Coworking space on http://%s (open http://localhost%s)", *listen, port)
	if *public {
		log.Printf("public mode: ownership only via personal links; reporters need the join token")
		if w != nil {
			log.Printf("to message your own agents, open your personal link: <office url>/?key=<contents of %s>", *keyFile)
		}
		log.Printf("teammates join with: coworking-space --join <office url> --join-token <token> --name <their name>")
	} else {
		log.Printf("teammates join with: coworking-space --join http://<this-machine>%s --name <their name>", port)
	}
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

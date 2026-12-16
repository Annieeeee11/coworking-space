# Coworking space

A tiny live pixel office for [agent-orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) (AO).

- **Agents** are your live AO sessions, drawn as little helmet-bots colored by harness
  (Claude Code orange, Codex blue, OpenCode green, Gemini purple…) with a purple
  nametag. Orchestrators and AO bots wear a gold band. AO sessions have no person name,
  so each one gets a stable nickname (Juno, Pixel…) from its id; the card shows the real
  task ("Review PR 9145").
- **Humans** are the people who open the link. Each picks a name and a look (hoodie,
  simple, cat, robot) and gets a green nametag. Walk with WASD or the arrow keys, or
  click the floor. Keys 1–4 send emotes (wave, heart, coffee, party). Everyone sees
  everyone move.
- The badge at the top says **LIVE · your AO** or **DEMO · fake agents**.

- **Working** (session active or new messages): walks to their desk and types. Tool calls
  (commands, file edits, MCP tools) show a wrench and sparks.
- **Someone messaged them**: a `!` and an envelope pop up, plus a speech bubble.
- **Waiting for input**: stands at the desk with a `?`. **Blocked**: a red `!`.
- **Idle**: coffee, the couches, ping pong, the bookshelf, the boardroom.
- **Quiet for 15+ minutes**: asleep at their desk with a Zzz (never hidden away).
- New sessions walk in the door, and terminated ones walk out.

Click an agent for a slim card: avatar, name, title, what they're doing and the last
role (`user`, `assistant` or `tool`). Day and night follow your clock; preview a time with
`?hour=22`. `M` mutes. Sound starts on your first click, and every sound is synthesized
in the browser.

## Run

Needs Go 1.26+.

**Demo** (12 fake agents in a temp database that keep working):

```bash
go run . --demo
```

Then open http://localhost:8040.

**Live** (reads your AO data at `~/.ao/data/ao.db`, read-only):

```bash
go run .
```

Flags: `--listen 0.0.0.0:8040` (the default, so tailnet peers can reach it), `--data
<dir>` (or `AO_DATA` / `AGENT_DATA`) for a different AO data dir, and `--ao-url
http://127.0.0.1:3001` to skip reading the daemon port from `~/.ao/running.json`.

## How it reads AO

AO keeps sessions in SQLite, not JSONL transcripts, so the server follows the database:

| What | Where in `ao.db` |
|---|---|
| Roster | `sessions` where `is_terminated = 0` (subagents left out); `display_name`, `kind`, `harness`, `activity_state`, `activity_last_at`, joined to `projects` |
| New activity | `conversation_messages` (user/assistant) and `conversation_activities` (command, file_change, mcp_tool, ao_action and plan count as `tool`; reasoning counts as `assistant`; usage, system and the like are skipped) |
| Cursor | `conversations.latest_sequence`, one per session |

At startup it tails from the end, so history is never replayed. A session that appears
later starts from its first message. If a conversation's sequence goes backwards, the
cursor resets. It polls every second and wakes early on fsnotify changes to `ao.db` or
`ao.db-wal`. Bursts are coalesced (250ms) into one event:
`{type:"activity", botId, name, role, roles, snippet, count, ts}`.

HTTP: `/` (the page), `/ws` (events, positions, emotes), `/api/bots` (roster and people),
`/avatars/<id>` (a deterministic critter face, or `<data>/avatars/<id>/avatar.png` if
present), and `POST /api/prompt`.

## Prompting

1. Pick a name and a look when you join: **hoodie** (with headphones), **simple**,
   **cat** or **robot**. Change it later with "change look".
2. Click an agent. The bar under the map turns into "message <name>…".
3. Press Enter. Your avatar walks over right away (waking them if they're asleep), says a
   short clip of your message and the agent reacts. Everyone else in the office sees the
   walk-over too. Steering with the keys cancels the walk, but the message still goes out.
4. Meanwhile the browser POSTs `/api/prompt {id, name, prompt, personId}`, and the **Go
   server** forwards it to the AO daemon at `POST /api/v1/sessions/{id}/send` with
   `{"message": …, "userAuthored": true}`. That request has an 8s timeout and gets one try.
   The status shows `said it · delivered` or the error. A failure never undoes the walk.

Messages from other machines are prefixed `[<name> via Coworking space]` so the agent
knows who is talking. Each send is appended to `wakes.jsonl` (mode 600, gitignored).

**Who can send:** only this machine (loopback) and Tailscale addresses (`100.64.0.0/10`,
`fd7a:115c:a1e0::/48`). Other LAN addresses can watch but get a 403 on send. Use
`--allow-any-prompt` to lift that.

## Tailscale

The server binds `0.0.0.0:8040`, so any device on your tailnet can open it:

```bash
tailscale status
```

```bash
tailscale ip -4
```

Then open `http://<hostname>.<tailnet>.ts.net:8040` or `http://<100.x.y.z>:8040`. Plain
HTTP; the tailnet already encrypts the traffic. If Tailscale isn't installed yet, install
it, then run `tailscale up --hostname=botvillage --accept-dns=false --ssh=false` and
approve the login link. Reuse an existing node rather than creating a second one.

## Tests

```bash
go test ./...
```

The tests cover tailing from the end, cursor reset after truncation, skipping unknown
rows, burst coalescing, roster spawn and gone, snippet shapes, avatar determinism, daemon
delivery (path, body, errors, `running.json` port) and the prompt access rules.

## Layout

```
main.go      flags, routes
store.go     read-only queries on ao.db
watcher.go   poll + fsnotify, cursors, roster diff
coalesce.go  250ms burst coalescing
hub.go       websocket fan-out + shared presence
prompt.go    /api/prompt → AO daemon, access rules, wakes.jsonl
avatar.go    deterministic critter faces
demo.go      fake AO database for --demo
static/      index.html, style.css, app.js (480×270 canvas, all art drawn in code)
```

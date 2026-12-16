# Coworking space

A tiny live pixel office for [agent-orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) (AO).

A pnpm monorepo:

- **`apps/web`**: the front end. Next.js (static export), React, TypeScript, Tailwind
  CSS and Zustand. The pixel office itself is a canvas engine (`src/engine/game.js`)
  that React mounts; every panel, card, dock and dialog around it is a React component.
- **`apps/server`**: the Go backend. It reads AO, runs the websocket hub, keeps chat
  history and delivers messages to agents. `pnpm build` embeds the built front end, so
  production is still a single binary.

- **Agents** are your live AO sessions, drawn as little helmet-bots colored by harness
  (Claude Code orange, Codex blue, OpenCode green, Gemini purple…) with a purple
  nametag. Orchestrators and AO bots wear a gold band. AO sessions have no person name,
  so each one gets a stable nickname (Juno, Pixel…) from its id; the card shows the real
  task ("Review PR 9145").
- **Humans** are the people who open the link. Each picks a name and a look (hoodie,
  simple, cat, robot, or **Make your own**: body, skin or fur, hair and style, top and
  bottom colours) and gets a green nametag. Signed in with GitHub, your name, look and
  desk are saved and you walk straight in next time. Walk with WASD or the arrow keys,
  click the floor, or on a phone use the thumb stick in the corner. Keys 1–4 send emotes (wave, heart, coffee, party). Everyone sees
  everyone move.
- **Teammates' agents** can join too: anyone on your tailnet runs a small reporter and
  their AO sessions walk into your office. Agent tags are colored by owner, with a
  legend at the top.
- **Repo corner:** the boardroom shows the latest people active on the GitHub repo
  (default `OrchestratorInc/agent-orchestrator`) as visitors at the table, each with
  their last action ("merged PR #9722"). Click one for the details and a link.
- **A big office you walk around in.** The camera follows you, `+`/`−` zoom, and a
  minimap in the corner shows everyone (click it to walk there). Past the agent floor
  there's a team floor where **everyone gets their own desk** with their name on it (you
  start there, and get the same desk back next visit), a Media room, three focus booths,
  a Town hall, a Library, central couches, a café, and a garden with a pond, with trees
  outside. A chip at the top says where you are ("Your desk", "Café", "Media room").
- **Voice and video by proximity.** Turn on your mic or camera in the bottom bar (each
  has a device picker). People within a few steps of you in the open office, or in the
  same room, hear and see you: their video tiles appear at the top, a green ring shows
  who's talking, and walking away ends it. Audio and video go straight between browsers
  over WebRTC; the server only relays the handshake. Browsers allow the mic and camera
  only on `https://` or `localhost`.
- **Gather-style layout.** A left icon rail (find, map, chat, people, agents, activity,
  help, settings) opens one panel at a time. **People**: room cards and everyone's
  status and place. **Chat**: office, room and direct messages. **Agents**: needs
  attention / working / idle. **Activity**: waves and messages you got. `⌘K` finds any
  person, agent, room or area and walks you there, or runs a command. Settings has
  light and dark mode, devices and sound. The bottom bar has you, mic, camera,
  reactions, sound and Leave.
- **MCP server:** `coworking-space mcp` lets Claude Code or any MCP client see who's in
  the office, read and post chat, and message your agents. See
  [apps/server/MCP.md](apps/server/MCP.md).
- **Meeting rooms:** Huddle A, Huddle B, Repo corner, Lounge, Game room, Media room, the
  focus booths, Town hall, Library and Garden are walled rooms with doors. Walk in (or click a room in the panel) and you get that room's own
  chat and call. Only people inside see it or hear you, and anyone walking in later sees
  its recent chat history.
  The rest of the office fades back while you're inside.
  Huddles, the lounge, game room, media room and booths can be **locked** from inside
  (the pill above the bottom bar). Others then see 🔒 and knock; anyone inside can let
  them in. A locked room unlocks itself once everyone has left.
- **Chat tabs:** 🏢 Office (everyone), 🚪 the room you're in, and 💬 direct messages.
  `T` jumps to the chat. Office and room messages also pop up as speech bubbles over the
  speaker. Office keeps the last 100 messages and each room the last 50, saved in
  `chat.db` (SQLite) or in Postgres when `DATABASE_URL` is set. Direct messages are
  relayed and never saved.
- **Status:** Active, Busy, Focus time or Away, shown as the dot on your nametag and in
  the panel. Focus time mutes chat and wave sounds. You go Away automatically after 5
  minutes in another tab, and back to Active when you return.
- **Wave and find:** hover a person in the panel for 👋 wave (they get a "Walk over /
  Wave back" pop-up), 💬 message, 📍 walk to them, 👣 follow them around (move yourself
  to stop), or 🔔 ask them to come over (they get a "Walk over" button). Clicking a person on the map finds
  them in the panel.
- **Meetings:** raise your hand (`H` or ✋ in the bar; everyone sees the order hands went
  up, on tiles and in People), react with 1–8 (the emoji also pops up on your video
  tile), and start a 5–45 minute timer from the room pill that everyone in the room sees.
- **Block:** anyone's ⋯ menu in People has Block. You stop seeing their messages and
  bubbles and stop hearing them. It's kept in your browser only; undo in Settings.
- **Admins** (the office host, and GitHub logins in `ADMINS` once sign-in is on): from a
  person's ⋯ menu, mute them (no mic, no chat, others stop hearing them) or remove them
  for 10 minutes (by account when signed in, else by address); hover a message to remove
  it for everyone; post an announcement from Settings (a banner for everyone); unlock any
  room; lower hands.
- **Spotlight** (admins): from a person's ⋯ menu (or Settings → Spotlight me), make
  someone heard by the whole office, in every room, at full volume, Focus or not. A
  banner says who. They don't hear everyone back. Up to 3 at once; they can end it.
- **Members only** (admins, Settings → Who can come in): turn it on and only admins,
  members (GitHub logins), teammates whose agents are connected, and people who open the
  invite link get in. Everyone else sees a locked door; the websocket and `/api/*`
  answer nothing. "New link" turns every old invite off. Someone signed in who uses the
  invite becomes a member for good. Saved in `office_settings` and `office_members`.
- **Bringing agents in:** the welcome screen and the Agents panel (G) show "Bring your
  AI agents": the exact `--join` command for this office, with a copy button.
- **Map editor** (admins): the pencil in the left rail. Pick a plant, couch, table, rug,
  lamp, bookshelf, whiteboard, sign and more, click the floor to place it, drag to move,
  arrow keys nudge, Delete removes, signs take a short text. Everyone sees changes live;
  they're saved with the chat history (`map_objects` table). Red areas block walking.
- The panel header says **Live** or **Demo · sample agents**.

- **Working** (session active or new messages): walks to their desk and types. Tool calls
  (commands, file edits, MCP tools) show a wrench and sparks.
- **Someone messaged them**: a `!` and an envelope pop up, plus a speech bubble.
- **Waiting for input**: stands at the desk with a `?`. **Blocked**: a red `!`.
- **Idle**: coffee, the couches, ping pong, the arcade, the bookshelf.
- **Quiet for 15+ minutes**: asleep at their desk with a Zzz (never hidden away).
- New sessions walk in the door, and terminated ones walk out.

Click an agent (on the map or in the Agents tab) for its card: avatar, owner, harness,
the task, what it's doing right now and the last role (`user`, `assistant` or `tool`).
If it's yours, type in the card's box and press Enter: you walk over and the message is
delivered to its session. Day and night follow your clock; preview a time with
`?hour=22`. `M` mutes. Sound starts on your first click, and every sound is synthesized
in the browser.

## Run

Needs Go 1.26+, Node 20.9+ and pnpm.

```bash
pnpm install
```

**Build and run** (one binary with the front end embedded):

```bash
pnpm build
```

```bash
./coworking-space
```

Then open http://localhost:8040. That's live mode: it reads your AO data at
`~/.ao/data/ao.db`, read-only. Add `--demo` for 12 fake agents in a temp database
that keep working.

**Develop** (hot reload): `pnpm dev` runs the Go server on :8040 and the Next dev server
on :3000, which talks to it (`--dev-origin` allows that one origin). Open
http://localhost:3000. `pnpm dev:demo` does the same with fake agents. Stop any other
copy on port 8040 first.

| Flag | Default | What |
|---|---|---|
| `--name` | `host` | your name on your agents' tags and in the legend |
| `--listen` | `0.0.0.0:8040` | where the office is served (all interfaces, so tailnet peers can reach it) |
| `--data` | `~/.ao/data` (or `AO_DATA` / `AGENT_DATA`) | the AO data dir |
| `--ao-url` | from `~/.ao/running.json` | the AO daemon URL |
| `--repo` | `OrchestratorInc/agent-orchestrator` | repo for the repo corner; `""` turns it off |
| `--prompts` | `owner` | `owner`: only whoever runs an agent can message it; `anyone` |
| `--join` | | reporter mode (see below) |
| `--key-file` | `~/Library/Application Support/coworking-space/owner.key` | your owner key (created on first run, mode 600) |
| `--allow-any-prompt` | off | accept prompts from outside loopback and the tailnet |
| `--public` / `PUBLIC=1` | off | reachable from the internet: trust only personal links, require the join token |
| `--join-token` / `JOIN_TOKEN` | | shared secret for reporters (16+ characters); needed in public mode |
| `--no-local` / `NO_LOCAL=1` | off | run the office without AO on this machine (cloud hosting) |
| `--chat-db` | `chat.db` | SQLite file for chat history; `DATABASE_URL` (Postgres) wins if set |
| `--dev-origin` | (none) | one extra browser origin allowed to use the API and websocket, for the Next dev server (`DEV_ORIGIN`) |
| `PORT` | | cloud hosts set this; the office listens on it |
| `ICE_SERVERS` | Google STUN | JSON list of WebRTC ICE servers, e.g. add a TURN server so calls work on strict networks |

Run `coworking-space mcp` for the MCP server (see [apps/server/MCP.md](apps/server/MCP.md)).

## Shared office for several people

One person runs the office (the **hub**), as above. Everyone else runs a **reporter** on
their own machine, pointed at the hub:

```bash
./coworking-space --join http://<hub-host>:8040 --name alice
```

The reporter reads that person's own AO exactly like the hub does and streams their
agents (roster plus activity roles, never message text) over a websocket to the hub's
`/reporter`. Their agents walk in with alice's color; when the reporter stops, they walk
out. It reconnects on its own.

**Who can message which agent.** Each person has an owner key in their key file. The
reporter prints a personal link like `http://<hub-host>:8040/?key=…`; opening it marks
that browser as alice's, so she can message her agents from the office. The hub's own
browser on the hub machine is the host automatically. Everyone else sees "only alice can
message Cosmo". When she sends, the hub passes the message back down her reporter, and her
reporter hands it to her own AO daemon. Treat your personal link like a password.

Joining someone's office means trusting that hub with your agents' names, task titles
and states. The hub only reaches your agents through your own owner key.

## Repo corner

The hub polls `GET /repos/<repo>/events` every 3 minutes. It sends ETags, so an unchanged
feed doesn't count against GitHub's rate limit, and works without a token (set
`GITHUB_TOKEN` for higher limits). Each person's latest push, PR (opened, merged or
closed), review, issue, comment, release, star or fork becomes one visitor, up to 10,
seated at the boardroom table. The screen there scrolls their activity, and new activity
walks a new visitor in.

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
4. Meanwhile the browser POSTs `/api/prompt {id, name, prompt, personId, key}`, and the **Go
   server** forwards it (to a teammate's agents, via their reporter) to the AO daemon at `POST /api/v1/sessions/{id}/send` with
   `{"message": …, "userAuthored": true}`. That request has an 8s timeout and gets one try.
   The status shows `said it · delivered` or the error. A failure never undoes the walk.

Messages from other machines are prefixed `[<name> via Coworking space]` so the agent
knows who is talking. Each send is appended to `wakes.jsonl` (mode 600, gitignored).

**Who can send:** only the agent's owner (see above, unless `--prompts anyone`), and only
from this machine (loopback) or Tailscale addresses (`100.64.0.0/10`,
`fd7a:115c:a1e0::/48`). Other LAN addresses can watch but get a 403 on send. Use
`--allow-any-prompt` to lift that.

## Share it with others

There are two ways. Pick one.

### A. Deploy the office to the cloud (no install on your Mac)

The office runs on a free cloud host with a public URL. Your Mac (and each teammate's)
runs a small **reporter** that streams its AO agents up to it. Chat history lives in
Supabase so it survives restarts.

```
browser ──https──▶ office on Render ◀──wss── reporter on your Mac ──▶ your AO
                         │
                         └──▶ Supabase Postgres (chat history)
```

**1. Supabase (chat history)**

1. Sign in at https://supabase.com and click **New project**. Pick a name, a strong
   database password (save it in your password manager) and a region near you.
2. When it's ready, click **Connect** at the top of the project.
3. Under **Session pooler**, copy the URI. It looks like
   `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`.
   Put your password in place of `[YOUR-PASSWORD]`. Use the session pooler (port 5432),
   not the direct connection, which needs IPv6, or the transaction pooler.
4. Keep this URL private. It goes only into the host's environment settings, never into
   git or a chat. The office creates its `chat_messages` table on first start.

**2. Render (the office)**

1. Sign in at https://render.com with GitHub.
2. **New → Blueprint**, pick this repository. Render reads `render.yaml` and builds the
   `Dockerfile`.
3. When it asks for `DATABASE_URL`, paste the Supabase URL. Leave `GITHUB_TOKEN` empty
   unless you want a higher GitHub rate limit.
4. Deploy. Your office is at `https://coworking-space-xxxx.onrender.com`.
5. Open the service's **Environment** tab and copy `JOIN_TOKEN` (Render generated it).

**3. Your Mac (your agents)**

Download the app (one file, no Git, Go or Node needed). Pick yours: `darwin-arm64`
(Apple chip), `darwin-amd64` (Intel Mac), `linux-amd64`, `linux-arm64`, or
`windows-amd64.exe`:

```bash
curl -fLo coworking-space https://github.com/Annieeeee11/coworking-space/releases/latest/download/coworking-space-darwin-arm64
chmod +x coworking-space
```

Or build it yourself: `pnpm install && pnpm build`. The office's welcome screen and
Agents panel (G) show these steps too, with your office's address already filled in.

```bash
./coworking-space --join https://coworking-space-xxxx.onrender.com --join-token <JOIN_TOKEN> --name vaanya
```

It prints your personal link (`…/?key=…`). Open it once in your browser: that's what
lets you message your own agents. Treat it like a password. Teammates run the same
command with their own `--name`; give them the join token privately.

**Publishing the downloads.** Push a version tag and GitHub Actions
(`.github/workflows/release.yml`) tests, builds all five binaries and attaches them to a
release; you can also run it by hand from the Actions tab.

```bash
git tag v0.1.0 && git push origin v0.1.0
```

Download with `curl` as above: a binary saved from a browser is unsigned, so macOS
blocks it until you run `xattr -d com.apple.quarantine coworking-space`.

Notes: Render's free plan sleeps after about 15 minutes without visitors, and the first
visit after that takes up to a minute. The office runs in **public mode** there
(`PUBLIC=1`): being on the same machine proves nothing behind a proxy, so the only way to
message an agent is its owner's personal link, and reporters must present the join token.
Any Docker host works the same way (Fly.io, Railway…): set `PUBLIC=1`, `NO_LOCAL=1`,
`JOIN_TOKEN` and `DATABASE_URL`.

**4. Sign in with GitHub (optional)**

Without this everyone joins as a guest, as before. With it, people can sign in so their
name, look and desk follow them to any device, and their GitHub activity shows over their
own character instead of as a separate visitor in the repo corner.

1. On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.
   Homepage URL: `https://coworking-space-xxxx.onrender.com`.
   Authorization callback URL: `https://coworking-space-xxxx.onrender.com/auth/github/callback`.
2. Copy the **Client ID**, then **Generate a new client secret**.
3. In Render's **Environment** tab, set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` and
   save. Keep the secret out of git and chats. `SESSION_SECRET` is generated for you.
4. To moderate and edit the map on the live office, set `ADMINS` to your GitHub login
   (several: comma-separated), then sign in.

Signing in only reads the public profile (id, login, name, avatar). The GitHub token is
used once and thrown away; the office keeps a signed cookie with the account id. Profiles
are saved in the same database as chat (`profiles` table).

### B. Tailscale (private, for a small team)

The server binds `0.0.0.0:8040`, so any device on your tailnet can open
`http://<hostname>.<tailnet>.ts.net:8040` or `http://<100.x.y.z>:8040`. Plain HTTP; the
tailnet already encrypts the traffic. Install Tailscale, run
`tailscale up --hostname=botvillage --accept-dns=false --ssh=false` and approve the login
link. Reuse an existing node rather than creating a second one.

## Chat history

| Setting | Where chat is kept |
|---|---|
| default | `chat.db` (SQLite) next to the binary, gitignored |
| `DATABASE_URL=postgres://…` | that Postgres database, e.g. Supabase |
| `--chat-db ""` | memory only, gone on restart |

Signed-in profiles (name, look, GitHub login and avatar URL) are kept in the same place,
in a `profiles` table.

Office keeps the newest 100 messages and each room the newest 50; older ones are
trimmed. Direct messages are relayed between the two people and never saved anywhere.

## Tests

```bash
pnpm test
```

That runs `go vet` and `go test` for the server, then ESLint and the TypeScript check
for the web app.

The tests cover tailing from the end, cursor reset after truncation, skipping unknown
rows, burst coalescing, roster spawn and gone, snippet shapes, avatar determinism, daemon
delivery (path, body, errors, `running.json` port), the prompt access and owner rules, a
full reporter round trip (join, rename on name clash, owner-only prompts delivered to the
right machine, leaving), owner keys, and GitHub event summaries with ETag polling.

## Layout

```
package.json, pnpm-workspace.yaml   monorepo scripts (dev, build, test)
Dockerfile, render.yaml             cloud deploy (builds web, then server)
scripts/copy-web.mjs                copies the Next export into apps/server/web/dist

apps/web/src/
  engine/game.js   the pixel office: a 960×620 world drawn in code, camera, zoom,
                   minimap, A* pathing, sound, websocket, who's near you
  lib/store.ts     Zustand store: people, agents, chat tabs, toasts, panels, theme, media
  lib/rtc.ts       proximity voice and video (WebRTC mesh, devices, speaking levels)
  lib/types.ts     shared types for the engine and the UI
  components/      Office, Stage (canvas), Rail, Sidebar + People/Chat/Agents/Activity
                   panes, MapHud (place, zoom, minimap), VideoTiles, MediaDock,
                   CommandPalette (⌘K), SettingsDialog, AgentCard, Toasts, dialogs

apps/server/
main.go      flags, routes, serves the embedded front end
cors.go      --dev-origin for the Next dev server
store.go     read-only queries on ao.db
watcher.go   poll + fsnotify, cursors, roster diff
coalesce.go  250ms burst coalescing
hub.go       websocket fan-out: presence, chat (office, rooms, DMs), status, waves,
             desks, mic/camera state, WebRTC signaling relay
rooms.go     world size, rooms and desks (the browser builds walls from it)
api.go       /api/people and /api/chat for the MCP server
mcp.go       `coworking-space mcp`: stdio MCP server
office.go    merges teammates' agents, owner keys, prompt routing, /reporter
reporter.go  --join mode: stream your agents to someone else's office
github.go    repo corner: GitHub events → visitors
chatstore.go chat history in SQLite or Postgres (Supabase)
prompt.go    /api/prompt → AO daemon, access rules, wakes.jsonl
avatar.go    deterministic critter faces
demo.go      fake AO database for --demo
```

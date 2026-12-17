# Coworking space

A small, live pixel office where your AI agents and your team share one room.

Each live [agent-orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) (AO)
session walks around as a little helmet-bot. It types at its desk while it works, waves a
`?` when it needs you, and naps when it's been quiet. People open a link, pick a name and a
look, and walk in beside them. You can chat, call by walking up to someone, meet in rooms,
and message your own agents straight from the map.

- **One file to run.** A Go server with the web app built in. No database to set up.
- **Live from AO.** It reads AO's own database read-only, so nothing in AO changes.
- **For a team.** Teammates' agents join from their own machines. Host it on Render
  with Supabase for chat history, or keep it private on a Tailscale network.

```
browser ──▶ office (Go: websocket hub, chat, AO reader) ◀── reporters on teammates' machines
                 │                                             │
                 ├─▶ your AO (~/.ao/data/ao.db, read-only)      └─▶ their AO
                 └─▶ chat history (SQLite, or Postgres / Supabase)
```

**Contents:** [Quick start](#quick-start) · [What's in the office](#whats-in-the-office) ·
[Look and feel](#look-and-feel) · [Your agents](#your-agents) ·
[Configuration](#configuration) · [Share it with others](#share-it-with-others) ·
[Security](#security) · [How it works](#how-it-works) · [Development](#development) ·
[Project layout](#project-layout) · [Credits](#credits)

---

## Quick start

You need Go 1.26+, Node 20.9+ and pnpm.

```bash
pnpm install
```

```bash
pnpm build
```

```bash
./coworking-space --demo
```

Open http://localhost:8040. `--demo` fills the office with 12 sample agents that keep
working, so you can look around without AO. Drop `--demo` to see your real AO sessions:
the office reads `~/.ao/data/ao.db`, read-only.

No Go or Node? Download a ready-made binary from the
[latest release](https://github.com/Annieeeee11/coworking-space/releases/latest) (see
[Your machine](#3-your-machine-your-agents)).

---

## What's in the office

### Walking around

- **A big office.** Past the agent floor there's a team floor where **everyone gets
  their own desk** with their name on it, plus:
  - a Media room and three focus booths;
  - a Town hall, a Library and central couches;
  - a café, and a garden with a pond.
- **Moving.** WASD or the arrow keys, click the floor, or use the thumb stick on a phone.
- **Camera and map.** The camera follows you. Pinch or `+`/`−` zoom, and two-finger
  drag pans. A minimap shows everyone; click it to walk there. A chip at the top says
  where you are ("Your desk", "Café").
- **Emotes.** Keys 1–4 send a wave, heart, coffee or party. Everyone sees everyone move.
- **Day and night** follow your clock. Preview a time with `?hour=22`.

### Joining

- **First visit:** a two-step welcome.
  1. Sign in with GitHub or carry on as a guest, and pick your name.
  2. Pick a look: a preset (hoodie, simple, cat, robot), or **Make your own** (body, skin
     or fur, hair and style, top and bottom colours).
- **Coming back:** you walk straight in, whether signed in or a guest who has been here
  in this browser before. You land at your own desk and get a short "Welcome back".
- **Changing your name or look** later: **Settings → Your look**. Edit your name, change
  your look, then Save. Everyone sees the change right away.
- **Signed in with GitHub,** your name, look and desk follow you to any device.

### Talking

- **Voice and video by proximity.** Turn on your mic or camera in the bottom dock (each
  has a device picker). People within a few steps of you, or in the same room, hear and
  see you. Their video tiles appear at the top, a ring shows who's talking, and walking
  away ends it.
  - Audio and video go straight between browsers over WebRTC; the server only relays the
    handshake.
  - Browsers allow the mic and camera only on `https://` or `localhost`.
  - Between different networks (mobile data, office Wi-Fi, some ISPs) browsers often
    can't reach each other directly, and a call needs a TURN relay. Without one, the
    tile says **Can't connect**. The easiest relay is Cloudflare's (free for a generous
    amount each month): in the Cloudflare dashboard open **Realtime → TURN Server**,
    create a key, then set `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_TOKEN` on the
    server and restart it.
- **Chat.** The Chat pane (`T`) has tabs: **# Office** (everyone), the **room** you're
  in, and **direct messages**.
  - Messages show as bubbles grouped by day ("Today", "Yesterday"), yours on the right.
  - Type `@` (or use the @ button) to mention someone. A message that mentions you is
    ringed in amber.
  - Office and room messages also pop up as speech bubbles over the speaker. You can
    react with emoji.
  - Office keeps the last 100 messages and each room the last 50. Direct messages are
    relayed and never saved.
- **Status:** Active, Busy, Focus time or Away, shown as a dot on your nametag. Focus time
  mutes chat and wave sounds. You go Away after 5 minutes in another tab.
- **Wave and find.** In People, hover a person to:
  - 👋 wave (they get "Walk over / Wave back");
  - 💬 message them;
  - 📍 walk to them;
  - 👣 follow them (move yourself to stop);
  - 🔔 ask them to come over.

  Clicking someone on the map finds them in the list.

### Rooms and meetings

- **Rooms.** Huddle A and B, Repo corner, Lounge, Game room, Media room, the focus booths,
  Town hall, Library and Garden are walled rooms with doors.
  - Walk in, or click a room card in **People → Rooms**, to get that room's own chat and
    call. Only people inside see or hear it.
  - Anyone who walks in later sees its recent chat.
  - The rest of the office fades back while you're inside.
- **Locking.** Huddles, the lounge, game room, media room and booths can be locked from
  inside. Others see 🔒 and knock; anyone inside can let them in. An empty room unlocks
  itself.
- **Meeting tools.**
  - Raise your hand with `H` or ✋. Everyone sees the order hands went up.
  - React with keys 1–8.
  - Start a 5–45 minute timer that everyone in the room sees.

### Panes and shortcuts

The left rail opens one pane at a time:

| Pane | What's in it |
|---|---|
| **People** (`P`) | Two tabs. **People**: everyone, their status and where they are, plus an invite link. **Rooms**: a card per room with who's inside. |
| **Chat** (`T`) | Office, room and direct messages. |
| **Agents** (`G`) | Agents that need you, are working, or are idle, and **Bring your AI agents** with the exact join command. |
| **Activity** | Waves and messages you got. |

- `⌘K` finds any person, agent, room or area and walks you there, or runs a command.
- `?` lists every shortcut. `M` mutes.
- Sound starts on your first click, and every sound is made in the browser.

### Settings

Settings has two panes: a list of pages on the left, the page on the right.

| Page | What's in it |
|---|---|
| **General** | Your account (with Edit and GitHub sign-in or sign-out), theme (System, Light, Dark), **Pane art**, sound effects and the minimap. |
| **Your look** | Your name and look, with Save and Undo. |
| **Audio and video** | Microphone and camera pickers. |
| **Notifications** | Desktop notifications for direct messages, @mentions and waves while the office is in another tab. |
| **Blocked people** | Anyone you blocked, with Unblock. |
| **Admin** (admins) | Announcements, the map editor, Spotlight me, unlocking rooms. |
| **Who can come in** (admins) | Members only, the invite link with a **New link** button, and the member list. |

### For admins

The office host is an admin, and so are the GitHub logins in `ADMINS` once sign-in is on.

- **Moderation.** From a person's ⋯ menu:
  - mute them: no mic, no chat, and others stop hearing them;
  - remove them for 10 minutes: by account when signed in, otherwise by address.

  Hover a message to remove it for everyone.
- **Announcements:** a banner everyone sees.
- **Spotlight:** make someone heard by the whole office, in every room. Up to 3 at once.
- **Members only:** only admins, members (GitHub logins), teammates whose agents are
  connected, and people with the invite link get in. Everyone else sees a locked door,
  and the websocket and `/api/*` answer nothing. **New link** turns every old invite off.
  Someone signed in who uses the invite becomes a member for good.
- **Map editor** (the pencil in the rail):
  - Pick a plant, couch, table, rug, lamp, bookshelf, whiteboard, sign and more, then
    click the floor to place it.
  - Drag to move, arrow keys nudge, Delete removes. Signs take a short text.
  - Everyone sees changes live. Red areas block walking.
- **Block** is for everyone, not only admins. Anyone's ⋯ menu has it, and it stays in your
  browser only.

---

## Look and feel

The interface wraps the pixel office in soft, tactile pieces.

- **Plush felt controls.** Buttons, switches, tabs, dropdowns, menus, the bottom dock,
  the map bars, the map editor and the left rail are made of felt. It puffs up under
  the pointer, squashes when pressed and springs back. Labels and icons look
  embroidered on.
  - The felt comes from the [Gross UI](https://gross-ui-library.vercel.app) plush
    library. The switch (`PlushSwitch`), button (`PlushButton`) and theme picker
    (`PlushSegmented`) are used as shipped; only their import paths changed.
  - Surfaces without a ready-made plush part use the library's fur layer
    (`PlushFur`): short, flat felt in the panel colour, so text stays easy to read.
- **Crayon pane headers.** Each side pane opens with a band coloured in crayon, with its
  name chalked across it. The bands are drawn on a canvas from a seed, so they look the
  same every time, and they don't animate.
- **Pane colours.** Each pane has its own colour: **Chat** violet, **People** meadow
  green, **Agents** ocean blue, **Activity** sunset orange. Its tabs, day dividers,
  buttons and room cards are felt in that colour.
- **Pane art setting.** Settings → General → Pane art:

  | Choice | What you get |
  |---|---|
  | **Colourful** (default) | Each pane its own colour. |
  | **Violet**, **Ocean**, **Sunset**, **Meadow** | Every pane in that colour. |
  | **Plain** | No art: simple headers and chips. |

- **Light and dark.** Light is the default. Dark, or following your system, is in
  Settings. Every colour comes from theme variables, so the felt follows the theme.
- **Feels like an app.** Labels and buttons don't select when you drag over them. What
  you type, chat messages, and links or commands you'd copy still do.
- **Layout.** On a narrow map, the minimap and zoom bar rise above the dock instead of
  covering it.

---

## Your agents

**What they do on the map**

- **Working** (session active or new messages): walks to its desk and types. Tool calls
  (commands, file edits, MCP tools) show a wrench and sparks.
- **Someone messaged it:** a `!` and an envelope pop up, with a speech bubble.
- **Waiting for input:** stands at the desk with a `?`.
- **Blocked:** a red `!`.
- **Idle:** coffee, the couches, ping pong, the arcade, the bookshelf.
- **Quiet for 15+ minutes:** asleep at its desk with a Zzz.
- New sessions walk in the door, and ended ones walk out.

**How they look.** Agents are colored by harness (Claude Code orange, Codex blue,
OpenCode green, Gemini purple…) with a purple nametag. Orchestrators and AO bots wear a
gold band. AO sessions have no person's name, so each gets a stable nickname (Juno,
Pixel…) from its id. Its card shows the real task ("Review PR 9145").

**Messaging an agent**

1. Click an agent, on the map or in the Agents pane, to open its card: owner, harness,
   task, what it's doing now and its last role (`user`, `assistant` or `tool`).
2. If it's yours, type in the card and press Enter. Your character walks over (waking
   it if it's asleep), says a short clip of your message, and the agent reacts.
   Everyone sees the walk-over.
3. The server delivers the message to the agent's AO session. The card shows
   `delivered` or the error. A failure never undoes the walk.

**Repo corner.** The boardroom shows the people most recently active on a GitHub repo
(default `OrchestratorInc/agent-orchestrator`) as visitors at the table, each with their
last action ("merged PR #9722"). Click one for details and a link. Signed-in people show
their GitHub activity over their own character instead.

**MCP server.** `coworking-space mcp` lets Claude Code or any MCP client see who's in the
office, read and post chat, and message your agents. See
[apps/server/MCP.md](apps/server/MCP.md).

---

## Configuration

| Flag | Default | What |
|---|---|---|
| `--name` | `host` | your name on your agents' tags and in the legend |
| `--listen` | `0.0.0.0:8040` | where the office is served (all interfaces, so tailnet peers can reach it) |
| `--demo` | off | 12 sample agents in a temporary database |
| `--data` | `~/.ao/data` (or `AO_DATA` / `AGENT_DATA`) | the AO data folder |
| `--ao-url` | from `~/.ao/running.json` | the AO daemon URL |
| `--repo` | `OrchestratorInc/agent-orchestrator` | repo for the repo corner; `""` turns it off |
| `--prompts` | `owner` | `owner`: only whoever runs an agent can message it; `anyone` |
| `--join` | | reporter mode (see [Shared office](#shared-office-for-several-people)) |
| `--key-file` | `~/Library/Application Support/coworking-space/owner.key` | your owner key (made on first run, mode 600) |
| `--allow-any-prompt` | off | accept prompts from outside loopback and the tailnet |
| `--public` / `PUBLIC=1` | off | reachable from the internet: trust only personal links, require the join token |
| `--join-token` / `JOIN_TOKEN` | | shared secret for reporters (16+ characters); needed in public mode |
| `--no-local` / `NO_LOCAL=1` | off | run the office without AO on this machine (cloud hosting) |
| `--chat-db` | `chat.db` | SQLite file for chat history; `DATABASE_URL` (Postgres) wins if set; `""` keeps it in memory |
| `--dev-origin` / `DEV_ORIGIN` | | one extra browser origin allowed to use the API and websocket (the Next dev server) |

| Environment variable | What |
|---|---|
| `PORT` | cloud hosts set this; the office listens on it |
| `DATABASE_URL` | Postgres for chat, profiles, members and the map (e.g. Supabase) |
| `GITHUB_TOKEN` | higher GitHub rate limit for the repo corner (optional) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | turn on Sign in with GitHub |
| `SESSION_SECRET` | signs the sign-in cookie |
| `ADMINS` | GitHub logins with admin rights, comma-separated |
| `ICE_SERVERS` | JSON list of WebRTC ICE servers (default: Google STUN). Don't put a TURN password here: every visitor gets it |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_TOKEN` | use Cloudflare's TURN relay for calls between networks. The office gets a login that runs out after 12 hours and renews it; the token stays on the server |
| `TURN_URLS`, `TURN_SECRET` | a TURN relay for strict networks (coturn `static-auth-secret`): each visitor gets a login of their own that runs out after 12 hours |

**Where data is kept**

| Setting | Where |
|---|---|
| default | `chat.db` (SQLite) next to the binary, gitignored |
| `DATABASE_URL=postgres://…` | that Postgres database |
| `--chat-db ""` | memory only, gone on restart |

The same database holds:
- chat (`chat_messages`);
- signed-in profiles (`profiles`);
- the members list and settings (`office_members`, `office_settings`);
- map editor objects (`map_objects`).

Your browser keeps your theme, pane art, blocked people and guest name and look.

---

## Share it with others

There are two ways. Pick one.

### A. Host it in the cloud

The office runs on a free cloud host with a public URL. Each person's machine runs a
small **reporter** that streams their AO agents up to it. Chat lives in Supabase, so it
survives restarts.

```
browser ──https──▶ office on Render ◀──wss── reporter on your Mac ──▶ your AO
                         │
                         └──▶ Supabase Postgres (chat history)
```

#### 1. Supabase (chat history)

1. Sign in at https://supabase.com and click **New project**. Pick a name, a strong
   database password (save it in your password manager) and a region near you.
2. When it's ready, click **Connect** at the top of the project.
3. Under **Session pooler**, copy the URI. It looks like
   `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`.
   Put your password in place of `[YOUR-PASSWORD]`. Use the session pooler (port 5432),
   not the direct connection, which needs IPv6, or the transaction pooler.
4. Keep this URL private. It goes only into the host's environment settings, never into
   git or a chat. The office creates its tables on first start.

#### 2. Render (the office)

1. Sign in at https://render.com with GitHub.
2. **New → Blueprint**, then pick this repository. Render reads `render.yaml` and builds
   the `Dockerfile`.
3. When it asks for `DATABASE_URL`, paste the Supabase URL. Leave `GITHUB_TOKEN` empty
   unless you want a higher GitHub rate limit.
4. Deploy. Your office is at `https://coworking-space-xxxx.onrender.com`.
5. Open the service's **Environment** tab and copy `JOIN_TOKEN` (Render made it).

Auto-deploy is off in this setup, so after you push changes, open the service and choose
**Manual Deploy → Deploy latest commit**.

#### 3. Your machine (your agents)

Download the app: one file, no Git, Go or Node needed. Pick yours: `darwin-arm64` (Apple
chip), `darwin-amd64` (Intel Mac), `linux-amd64`, `linux-arm64` or `windows-amd64.exe`.

```bash
curl -fLo coworking-space https://github.com/Annieeeee11/coworking-space/releases/latest/download/coworking-space-darwin-arm64
```

```bash
chmod +x coworking-space
```

To check the file was built by this repo's release workflow and not changed since (needs
the [GitHub CLI](https://cli.github.com)):

```bash
gh attestation verify coworking-space -R Annieeeee11/coworking-space
```

Then join your office:

```bash
./coworking-space --join https://coworking-space-xxxx.onrender.com --join-token <JOIN_TOKEN> --name alice
```

- **Your personal link.** It prints a personal link (`…/?key=…`). Open it once in your
  browser: that is what lets you message your own agents. Treat it like a password. The
  key in it is made for that one office, so each office you join gets its own link.
- **Teammates** run the same command with their own `--name`. Give them the join token
  privately.
- **Prompts from the office.** Whoever runs the office can message your agents. Your
  reporter labels every prompt with the office's address, caps its size and rate, and
  `--no-prompts` turns them off entirely (your agents still show).
- **What leaves your machine.** Each agent's state and kind (worker, orchestrator…).
  Session titles and project names stay on your machine, because AO titles a session with
  the start of its first prompt. `--show-tasks` (or `SHOW_TASKS=1`) shares them, so
  teammates see what each agent is working on. What you and your agents say never
  leaves, and neither does why a prompt failed.
- **Keep the token out of your shell history** by setting `JOIN_TOKEN` instead of passing
  `--join-token`.
- **In the office,** the welcome screen and the Agents pane (`G`) show these steps with
  your office's address filled in.
- **A binary saved from a browser** isn't signed by Apple, so macOS blocks it. Verify it
  as above, then run `xattr -d com.apple.quarantine coworking-space`. Downloading with
  `curl` avoids this.

#### 4. Sign in with GitHub (optional)

Without this, everyone joins as a guest. With it, people's name, look and desk follow them
to any device, and their GitHub activity shows over their own character.

1. On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.
   - Homepage URL: `https://coworking-space-xxxx.onrender.com`
   - Authorization callback URL: `https://coworking-space-xxxx.onrender.com/auth/github/callback`
2. Copy the **Client ID**, then **Generate a new client secret**.
3. In Render's **Environment** tab, set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, then
   save. Keep the secret out of git and chats. `SESSION_SECRET` is made for you.
4. To moderate and edit the map, set `ADMINS` to your GitHub login (several:
   comma-separated), then sign in.

Signing in reads only the public profile (id, login, name, avatar). The GitHub token is
used once and thrown away; the office keeps a signed cookie with the account id.

**Notes**
- Render's free plan sleeps after about 15 minutes without visitors, and the first visit
  after that takes up to a minute.
- The office runs in **public mode** there (`PUBLIC=1`), so only an owner's personal link
  can message an agent, and reporters must present the join token.
- Any Docker host works the same way (Fly.io, Railway…): set `PUBLIC=1`, `NO_LOCAL=1`,
  `JOIN_TOKEN` and `DATABASE_URL`.

### B. Tailscale (private, for a small team)

The server listens on `0.0.0.0:8040`, so any device on your tailnet can open
`http://<hostname>.<tailnet>.ts.net:8040` or `http://<100.x.y.z>:8040`. Plain HTTP is fine
here, because the tailnet already encrypts the traffic.

1. Install Tailscale.
2. Run `tailscale up --hostname=botvillage --accept-dns=false --ssh=false` and approve the
   login link. Reuse an existing node rather than making a second one.

### Shared office for several people

One person runs the office (the **hub**). Everyone else runs a **reporter** pointed at it:

```bash
./coworking-space --join http://<hub-host>:8040 --name alice
```

- **What it sends.** The reporter reads that person's own AO, just like the hub does. It
  streams their agents over a websocket to the hub's `/reporter`: the roster and activity
  roles, never message text.
- **Coming and going.** Their agents walk in with the person's colour and walk out when
  the reporter stops. It reconnects on its own.
- **Who can message which agent.** Each person has an owner key. Opening their personal
  link marks that browser as theirs, so they can message their own agents. Everyone else
  sees "only alice can message Cosmo". When alice sends, the hub passes the message down
  her reporter to her own AO.

Joining someone's office means trusting that hub with your agents' names, task titles
and states. The hub only reaches your agents through your own owner key.

---

## Security

- **Owner-only prompts.** Only an agent's owner can message it, unless you pass
  `--prompts anyone`.
- **Where sends may come from.** Prompts are accepted only from this machine (loopback)
  or Tailscale addresses (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`). Other LAN addresses can
  watch but get a 403. `--allow-any-prompt` lifts this.
- **Public mode** trusts only personal links and requires the join token for reporters.
- **Secrets stay on the server.** The owner key file and `wakes.jsonl` (a log of each
  send) are mode 600 and gitignored, and so is `chat.db`. Keys and tokens are never
  printed or logged.
- **Untrusted text.** Messages from other machines reach the agent prefixed
  `[<name> via Coworking space]`, so the agent knows who is talking.
- **Reporters never send message text,** only the roster and activity roles.
- **Keys are checked in full.** Each owner key's full fingerprint stays on the office
  server, so the short owner id browsers see proves nothing.
- **One key per office.** A reporter derives a separate key for each office it joins, so
  no office can use it anywhere else, and it only runs prompts for agents it listed. It
  refuses to send its key over plain `http://` to an internet address.
- **Calls need closeness.** Browsers answer a call only from someone near them, in their
  room or spotlit, and the office relays call setup only between such people.
- **Writes come from the office's page.** Sending a prompt, posting chat and entering
  with an invite must come from the office's own page (or a tool like the MCP server), as
  JSON. A request from this machine counts as the host only when it's addressed to
  `localhost`.
- **Limits.** Status, mic, hand and room changes are batched; joins, locks, reporter
  rosters and activity are rate-limited; and one address can hold at most 40 connections.
- **Moderation sticks.** A mute survives a reload. A kick applies to the account and the
  address, so signing out doesn't get around it. Removed members carry no invite pass.
  Mutes and kicks live in memory, so a restart clears them.
- `--prompts anyone` can't be combined with `--public`.
- **Names are protected.** Nobody can take a name someone in the office already uses, or
  the name of the host, a connected teammate or an admin; a clash becomes "name 2".
- **Teammates' prompt text isn't logged.** `wakes.jsonl` records only the length of a
  prompt sent to a teammate's agent; prompts to the host's own agents are logged in full,
  on the host's machine.
- **Sign-in.** A `SESSION_SECRET` shorter than 32 characters isn't used (a random one is,
  with a warning). Signing out turns that session off on the server, so a copied cookie
  stops working.
- **Room timers.** Only whoever started a running timer, or an admin, can stop it early.
- **Removing a member sticks.** The invite link can't add them back, and neither can a
  guest pass from before; an admin adding them back undoes it.
- **Kicks and mutes** apply by account and by address, so signing in or out doesn't undo
  them. A mute by address runs out after an hour; a muted person is silent in calls.
- **Host names.** A private office (no `--public`) only answers to addresses, `localhost`,
  one-word names, `.ts.net`/`.local`/`.lan`/`.internal` names and this machine's name, so a
  web page can't re-point its own domain at your office (DNS rebinding). Add other names
  with `HOST_NAMES=office.example.com`.
- **Forwarded addresses** (`X-Forwarded-For`) count only with `--public` or
  `--trust-proxy`.
- **Browser headers.** Every page has a Content-Security-Policy, can't be framed by other
  sites, and sends no referrer.
- **Personal links** ask before replacing a key the browser already has.
- **Before joining,** a browser only gets the map and the agents. Who is here, the chat
  and call servers come once its join passes the kick check, and only people who joined
  get live updates. Kicked people are also refused by the read-only API.
- **Room chat.** A locked room's chat isn't kept, so nobody reads the meeting after the
  lock clears. Over the API, a room's chat is only for the office's own tools, by key,
  and never while locked.
- **What visitors see.** The office sends no text from the host's agents and no prompt
  text in the walk-over bubble. Agent names, tasks and projects are shown to everyone in
  the office by design.
- **Names** are compared without hidden characters, letter case or look-alike letters
  (Cyrillic "А" for "A"); chat and signs drop direction overrides.
- **MCP** never sends your key file's key: only the per-office key, which your own office
  also recognises.
- **Database.** A Postgres URL with no `sslmode` is made to require TLS.
- **Walking.** The office moves a browser only about as fast as walking, and a new
  connection starts on the welcome rug, at its desk or where it just was, so nobody can
  jump next to someone to be heard.
- **Calls** go peer to peer, so people in a call see each other's IP addresses, and the
  default STUN server is Google's. Set `ICE_SERVERS` to use your own.
- **Releases** are built with pinned actions, published files are never replaced, and each
  binary has a signed build attestation (`gh attestation verify`). The Docker image's
  bases are pinned by digest; Dependabot proposes updates weekly.

---

## How it works

### Reading AO

AO keeps sessions in SQLite, not in JSONL transcripts, so the server follows the database:

| What | Where in `ao.db` |
|---|---|
| Roster | `sessions` where `is_terminated = 0` (subagents left out); `display_name`, `kind`, `harness`, `activity_state`, `activity_last_at`, joined to `projects` |
| New activity | `conversation_messages` (user/assistant) and `conversation_activities` (command, file_change, mcp_tool, ao_action and plan count as `tool`; reasoning counts as `assistant`) |
| Cursor | `conversations.latest_sequence`, one per session |

- **Startup.** It reads from the end, so old history is never replayed. A session that
  appears later starts from its first message. If a conversation's sequence goes
  backwards, the cursor resets.
- **Polling.** It checks every second and wakes early when `ao.db` or `ao.db-wal`
  changes.
- **Bursts** within 250ms are combined into one event:
  `{type:"activity", botId, name, role, roles, snippet, count, ts}`.

### Delivering a message

The browser POSTs `/api/prompt {id, name, prompt, personId, key}`. The server checks the
rules above. For a teammate's agent, it sends the message down their reporter. Then it
calls the AO daemon at `POST /api/v1/sessions/{id}/send` with
`{"message": …, "userAuthored": true}`, with an 8 second timeout and one try. Each send is
appended to `wakes.jsonl`.

### Endpoints

`/` (the page), `/ws` (events, positions, chat, calls), `/reporter` (teammates'
reporters), `/api/bots`, `/api/people`, `/api/chat`, `/api/enter`, `POST /api/prompt`,
`/avatars/<id>` (a deterministic critter face, or `<data>/avatars/<id>/avatar.png` if
there is one), `/auth/github` and `/auth/github/callback` (sign-in), `/auth/logout` and
`/healthz`.

### Repo corner

The hub polls `GET /repos/<repo>/events` every 3 minutes with ETags, so an unchanged feed
doesn't count against GitHub's rate limit. Each person's latest push, PR, review, issue,
comment, release, star or fork becomes one visitor, up to 10.

---

## Development

**Hot reload:**

```bash
pnpm dev
```

This runs the Go server on :8040 and the Next dev server on :3000, which talks to it.
Open http://localhost:3000. `pnpm dev:demo` does the same with sample agents. Stop any
other copy on port 8040 first.

**Tests:**

```bash
pnpm test
```

This runs:
- `go vet` and `go test` for the server;
- ESLint and the TypeScript check for the web app;
- the engine's unit tests (hearing range, looks, map objects) with `node --test`.

The server tests cover:
- reading from the end, cursor resets and skipping unknown rows;
- burst coalescing, roster arrivals and departures, snippets and avatars;
- delivery to the daemon and the prompt access rules;
- a full reporter round trip and owner keys;
- GitHub events, sign-in and members;
- moderation, room locks, reactions, looks and the MCP server.

**Releases:** push a version tag and GitHub Actions (`.github/workflows/release.yml`)
tests, builds all five binaries and attaches them to a release. You can also run it by
hand from the Actions tab.

```bash
git tag v0.2.0 && git push origin v0.2.0
```

**Stack:**
- **Server:** Go with an embedded static front end, websocket hub, SQLite or Postgres.
- **Web app:** Next.js (static export), React 19, TypeScript, Tailwind CSS v4, Zustand,
  Radix primitives, lucide icons.
- **Map:** a canvas engine in plain JavaScript.

---

## Project layout

```
package.json, pnpm-workspace.yaml   monorepo scripts (dev, build, test)
Dockerfile, render.yaml             cloud deploy (builds web, then server)
scripts/copy-web.mjs                copies the Next export into apps/server/web/dist
.github/workflows/release.yml       tagged releases with binaries for 5 platforms

apps/web/src/
  engine/
    game.js        the pixel office: world drawn in code, camera, zoom, minimap,
                   A* pathing, sound, websocket, who's near you
    looks.js       character presets and Make your own palettes
    hearing.js     who can hear whom (distance and rooms)
    objects.js     map editor furniture
  lib/
    store.ts       Zustand store: people, agents, chat, panes, toasts, theme, pane art
    rtc.ts         proximity voice and video (WebRTC mesh, devices, speaking levels)
    chat.ts, notify.ts, types.ts, utils.ts (cn helper)
  hooks/           use-controllable-state (used by the plush segmented control)
  components/
    plush/         Gross UI plush library: plush.tsx (fur, stitching), plush-switch,
                   plush-button, plush-segmented
    felt.tsx       felt surface for menus, lists and floating bars
    Crayon.tsx     pane palettes, crayon header bands, felt chips and tabs
    Office, Stage (canvas), Rail, Sidebar
    PeoplePane, ChatPane, AgentsPane, ActivityPane
    MapHud, MediaDock, VideoTiles, MeetingView, MapEditor
    JoinDialog (two-step welcome), LookPicker, AvatarMaker, Welcome
    SettingsDialog, Select (dropdown), CommandPalette (⌘K), HelpDialog
    AgentCard, BringAgents, AgentsIntro, PeoplePicker, PersonMenu, StatusMenu
    Toasts, Announcement, VoiceHint, Joystick, Gate, ui (Button, Avatar, …)

apps/server/
  main.go        flags, routes, serves the embedded front end
  hub.go         websocket fan-out: presence, chat, status, waves, desks,
                 mic and camera state, WebRTC signaling relay
  rooms.go       world size, rooms and desks
  locks.go       lockable rooms and knocking
  meeting.go     raised hands and room timers
  reactions.go   emoji reactions on chat
  moderation.go  admins: mute, remove, announcements, spotlight
  members.go     members only, invite links
  mapedit.go     map editor objects
  auth.go        Sign in with GitHub
  profiles.go    saved name and look for signed-in people
  looks.go       look presets and custom look limits
  store.go       read-only queries on ao.db
  watcher.go     polling and file events, cursors, roster changes
  coalesce.go    250ms burst coalescing
  office.go      teammates' agents, owner keys, prompt routing, /reporter
  reporter.go    --join mode: stream your agents to someone else's office
  prompt.go      /api/prompt → AO daemon, access rules, wakes.jsonl
  github.go      repo corner: GitHub events → visitors
  chatstore.go   chat history in SQLite or Postgres
  api.go, mcp.go /api/people, /api/chat and the `coworking-space mcp` server
  avatar.go, snippet.go, cors.go, demo.go
```

---

## Credits

- **Plush controls:** the [Gross UI](https://gross-ui-library.vercel.app) plush library
  (`PlushSwitch`, `PlushButton`, `PlushSegmented`, `PlushFur`, `PlushStitch`), used as
  shipped.
- **Built on:** [agent-orchestrator](https://github.com/OrchestratorInc/agent-orchestrator)
  for agent sessions, [Radix](https://www.radix-ui.com) primitives and
  [lucide](https://lucide.dev) icons.
- **Original art:** all office art, characters and sounds are drawn or made in code, in
  the browser.

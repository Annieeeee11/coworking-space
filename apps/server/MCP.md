# Coworking space MCP server

`coworking-space mcp` is an [MCP](https://modelcontextprotocol.io) server. It lets AI agents such as Claude Code use the office: see which coding agents and people are around, read and post chat, and message your own agents.

It runs over stdio. Your MCP client starts it as a subprocess. It sends nothing to the office except calls to the office's HTTP API (`/api/bots`, `/api/people`, `/api/chat` and `/api/prompt`). It writes logs to stderr only, and it never prints or logs your owner key.

```
coworking-space mcp [--office http://localhost:8040] [--key-file <path>]
```

| Flag | Default | Meaning |
|---|---|---|
| `--office` | `$COWORKING_URL`, else `http://localhost:8040` | The office to talk to |
| `--key-file` | Same file the server uses (`<user config dir>/coworking-space/owner.key`) | Your owner key, which proves who you are |

The key file is read, never created. Without it, the read-only tools still work, but `post_chat` and `message_agent` fail.

## Tools

| Tool | Arguments | What it does |
|---|---|---|
| `office_status` | none | Lists every agent (name, id, owner, state and task) and everyone online |
| `list_agents` | none | Lists the agents only |
| `list_people` | none | Lists the people who have the office open, with their status and room |
| `read_chat` | `channel?`: `"office"` (default) or a room id (`huddle-a`, `huddle-b`, `repo`, `lounge`, `game`); `limit?`: 1 to 100, default 30 | Reads recent chat. Direct messages are never available |
| `post_chat` | `text` | Posts to the office chat as `<your name> (agent)`, so people know it came through MCP. At most 5 messages per 10 seconds |
| `message_agent` | `agent` (name or id), `text` | Sends a prompt to one of **your own** agents. Only an agent's owner may message it |

## Add it to Claude Code

Build the binary first (`go build` in `apps/server`). Then register it with an absolute path:

```sh
claude mcp add coworking -- /absolute/path/coworking-space mcp --office http://localhost:8040
```

Run `claude mcp list` to check that it is connected. Then ask, for example, "who's in the office?" or "tell Juno to run the tests".

## Other MCP clients

Most clients (Claude Desktop, Cursor, and others) take a JSON config like this:

```json
{
  "mcpServers": {
    "coworking": {
      "command": "/absolute/path/coworking-space",
      "args": ["mcp", "--office", "http://localhost:8040"]
    }
  }
}
```

You can set `"env": {"COWORKING_URL": "http://localhost:8040"}` instead of passing `--office`.

## A cloud office

For an office deployed with `--public`, for example on Render, point `--office` at it:

```sh
claude mcp add coworking -- /absolute/path/coworking-space mcp --office https://<app>.onrender.com
```

The key is your own key file: the one your reporter uses when you run `coworking-space --join https://<app>.onrender.com ...`. It is the default `--key-file`, so you usually don't need to pass it. The tool never sends your key file's key itself, only the per-office key made from it and the office's address (the same one your reporter uses there), so give `--office` the same address you give `--join`. Your own office recognises its host's per-office key at any address you reach it by. In public mode the office trusts no address, only the key. So:

- `post_chat` works once your reporter is connected, because the office needs to know your name.
- `message_agent` works for the agents your reporter streams in.

## Notes

- **Auth.** `POST /api/chat` and `/api/prompt` follow the same rules. A valid owner key is required. On a private office, a request from this machine counts as the host. On a public office, loopback is not trusted, because proxied visitors look local.
- **Who can call.** As with prompts, a private office accepts chat posts only from this machine or the tailnet.
- **HTTP API.** `GET /api/people` and `GET /api/chat?channel=office|room:<id>&limit=N` are open to anyone, because the office websocket shows the same information. `POST /api/chat` takes `{"text": "...", "key": "..."}`.

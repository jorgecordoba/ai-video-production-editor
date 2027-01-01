# Local agents (Claude Code, Codex)

Claude Code and Codex can drive the editor as agents, signed in with their **own CLI
login**. The app never reads or copies an OAuth token — that is what the CLIs' terms
forbid and what gets accounts banned. Instead each CLI is started through its
[ACP](https://agentclientprotocol.com) adapter and authenticates itself, exactly as it
would in a terminal.

## Pieces

| Where | What |
|---|---|
| `server/services/local-agents.js` | Detects `claude` / `codex` on PATH (+ `~/.local/bin` etc.), spawns the ACP adapter (`@agentclientprotocol/claude-agent-acp`, `@agentclientprotocol/codex-acp`) with the Node of the server, speaks ACP (ndjson JSON-RPC) — `initialize`, `session/new`, `session/prompt`, `session/cancel`; answers `session/request_permission` (forwarded to the UI) and `fs/*`. |
| `server/services/studio-mcp-server.js` | MCP server (Streamable HTTP, JSON responses) at `/mcp` of the local server (port 4310) with a bearer token; also serves external agents (see [agent-connect.md](agent-connect.md)). `tools/list` returns the editor's tools, `tools/call` forwards to the open page. Passed to every session as `mcpServers: [{ name: 'studio', type: 'http', url, headers: [Authorization] }]`. |
| `src/services/localAgentsService.ts` | Renderer wrapper; `registerStudioTools` converts the Gemini `FunctionDeclaration`s to JSON Schema and serves calls with the same executor the Gemini assistant uses (App registers them once, whether or not the assistant panel is open). |
| `src/components/AIAssistant.tsx` | Agent switch in the header (Gemini · Claude Code · Codex), streamed replies, tool-call lines (`▸` running, `✓` done, `✗` failed), inline permission prompts, Stop. |
| `src/components/ApiKeyModal.tsx` | Settings → Inside this app: detection, version, login hint, "Sign in in Terminal", Stop. |

## Session lifecycle

One adapter process and one ACP session per agent, kept alive across prompts so the
agent remembers the conversation. `cwd` is the user's home (the project folder is
reachable through the tools). Stopping the app disposes all sessions and the MCP server.

## Permissions

The editor's own tools carry no ACP permission prompt — they are the safe surface. When
the agent wants something else (write a file, run a command), the adapter sends
`session/request_permission`; the assistant shows the whole request (command, folder, files, changes) with the
agent's options (Allow once / Always / Reject) and answers. Requests wait in a queue, also those of an agent that is not the
one chosen in the panel. Unanswered requests time out after ten minutes as `cancelled`.

Codex chats run in its `read-only` mode: Codex asks you before it changes a file or uses the network. Its usual mode lets a
model approve instead. In that mode its commands can still read files of this computer.

The writers (script, prompts) that run on Claude Code or Codex have no tools, and work in an empty folder of the app's data
(`writers`): files that a project brings with instructions are not read.

**Internet addresses.** Before a tool of the editor runs with an address that the project does not use yet, the page shows it
whole and asks, as an address can carry text out. You can allow a site until the app closes. Without an open page or without
an answer, the tool does not run.

**Folders.** A folder you pick for output or for the Library, and the folder of an open project, are open to agents until the
app closes; the picker says so. A folder picked only as the place for a new project is not.

## Environment

An agent does not inherit everything the app was started with: it gets the system variables it needs to run
plus its own settings (`ANTHROPIC_*`, `CLAUDE_*`, `OPENAI_*`, `CODEX_*`, `GEMINI_*`, `GOOGLE_*`), so a token
exported for another tool does not reach it (`server/services/agent-env.js`). To pass more, for example a key named by
`env_key` in Codex's config or a token one of your MCP servers reads, list the names before starting the app:
`AVS_AGENT_ENV="MY_KEY,GITHUB_TOKEN"`. Claude Code on Bedrock, Vertex or Foundry gets the `AWS_*`, `GOOGLE_*` or
`AZURE_*` variables when `CLAUDE_CODE_USE_BEDROCK` (or its Vertex or Foundry name) is set in the same environment; if you set it
in `~/.claude/settings.json` instead, list the names here too.

## Verified

`initialize` against `@agentclientprotocol/claude-agent-acp` 0.93.0 and
`@agentclientprotocol/codex-acp` 2.2.2: protocol 1 for both. (The earlier
`@zed-industries/*` adapters are deprecated; codex-acp 0.16 bundled a Codex that did
not know newer models and warned "Model metadata for `gpt-6.1-sol` not found".)

Codex runs as `codex app-server` behind the adapter. The app passes `CODEX_PATH` with
the user's Codex CLI when it is at least as new as the Codex bundled with the adapter
(0.160.1); otherwise the bundled one runs. Either way it reads `~/.codex/auth.json` and
`~/.codex/config.toml`.

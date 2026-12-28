# The local server

`AI Video Studio` in the browser, on this computer only. It serves the page, the files of the projects and the media, with
its services (`services/studio-services.js`) and the contract of `docs/openapi/studio-backend.yaml`.

    npm start -- --root ~/Films        # --help for the rest

It builds the app first when there is no build, or an old one (`npm run server` never does). In a container: [docs/DOCKER.md](../docs/DOCKER.md).

It opens the browser with an address that works once and gives that browser its session. Projects can only be in the folders
of `--root` (your home folder without any), and nothing in the page can change that. A link of a project to a folder outside them is not used: add that folder with another `--root`.

- `main.ts`: the program: its options, the start address and the browser.
- `studioServer.ts`: the HTTP server: every request passes `guards.ts` first.
- `guards.ts`: `Host`, `Origin`, `Sec-Fetch-Site` and the session.
- `operations.ts`: which operations there are, and the service each one is.
- `roots.ts`: the approved folders, and what the folder picker shows.
- `pages.ts`: the open pages, their events and the questions to the user.
- `keys.ts`: the API keys, in a file that only the user can read (`provider-keys.json` in `--data`), or given at the start: `STUDIO_FAL_API_KEY`, or `STUDIO_FAL_API_KEY_FILE` for a mounted secret. The names are those of `src/backend/providerKeys.ts`, in capitals and after `STUDIO_`. No operation returns one.
- `relay.ts`: the requests of the page to the providers and to local AI programs: which may leave, the key, and the files of the project they name. `outside.ts` sends them: never to this computer or its network, and a key never after a redirect. A program of this computer is asked about once per start, unless it is where ComfyUI, Ollama, LM Studio, Draw Things or the asset library usually are. An answer that nobody waits for any more is stopped.
- `media.ts`: files for the player, by parts.
- `pdf.ts`: the storyboard PDF, printed by a browser of this computer.
- `services/`: projects, film export, files for Resolve, local AI and agents. `studio-services.js` gives each operation its service.
- `desktopSettings.ts`: preferences, presets and keys of the old desktop app, only when the user asks for them in Settings → Startup. `desktopStorage.ts` reads them from its files, which it never writes. The keys go from there to `keys.ts`, and the page only learns which there are.

Tests: `studioServer.test.ts` (the contract over HTTP, and what is refused), `relay.test.ts`, `providers.test.ts` (each provider, from its service to what would be sent) and `npm run test:e2e`.

The page itself reaches no other address (its `connect-src` is this server only): its `fetch` goes through
`src/backend/providerTransport.ts`.

## Agents of this computer

Claude Code, Codex and Antigravity work here: they write (AI Writer), they chat in the assistant, and
they use the editor's tools at `/mcp` and `/api/tools` of this server, with a token of their own and never with the browser's
session ([docs/agent-connect.md](../docs/agent-connect.md)). They run as you, with your own terminal logins.

- They work in one tab at a time: the last one opened, or the one chosen with **Use this tab** (Settings → Claude & Codex). With no tab open the tools answer so and do nothing.
- Each chat starts in an empty folder of its own (in `agents` of `--data`), which goes with it, and takes only your own settings of Claude Code: those of a folder could run commands.
- A file outside the project is asked about in that tab.
- `--no-agents` or `STUDIO_AGENTS=off` turns all of it off. In a container it is off unless `STUDIO_AGENTS=on`: the agents of your computer are not in there.

`agents.test.ts` tests them with programs that only speak as an agent does (`tests/support/fake-agent.mjs`).

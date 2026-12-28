# The local server

`AI Video Studio` in the browser, on this computer only. It serves the page, the files of the projects and the media, with
the same services as the desktop app (`electron/studio-services.js`) and the contract of `docs/openapi/studio-backend.yaml`.

    npm run build
    npm run server -- --root ~/Films        # --help for the rest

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

Tests: `studioServer.test.ts` (the contract over HTTP, and what is refused), `relay.test.ts`, `providers.test.ts` (each provider, from its service to what would be sent) and `npm run test:e2e:browser`.

The page itself reaches no other address (its `connect-src` is this server only): its `fetch` goes through
`src/backend/providerTransport.ts`.

It is not finished: local agents come with #120.

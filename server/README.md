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
- `media.ts`: files for the player, by parts.
- `pdf.ts`: the storyboard PDF, printed by a browser of this computer.

Tests: `studioServer.test.ts` (the contract over HTTP, and what is refused) and `npm run test:e2e:browser`.

It is not finished: API keys and providers come with #119, local agents with #120. Until then the page cannot reach any
provider from the browser (its `connect-src` is this server only).

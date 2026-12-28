# Build guide

AI Video Studio is a page (React) and a local server (Node) that gives it the project files, FFmpeg, the providers and the
local agents. Both run on your computer. Until 2026-12 there was also a desktop app (Electron); its last commit is tagged
`electron-last`.

## 1. What you need

- Node.js 22.18 or newer, npm 10.
- Chrome or Chromium for the storyboard PDF, or `STUDIO_BROWSER` with the path of one.
- Python 3 only for the handoff tests. No keys to build; to use a provider, its key goes in Settings.
- Or Docker, with nothing else: [DOCKER.md](DOCKER.md).

## 2. Commands

| Command | What it does |
| --- | --- |
| `npm install` | The dependencies, FFmpeg included. |
| `npm start` | Builds what changed and starts the app on this computer. Options after `--`, such as `npm start -- --root D:\Films` ([server/README.md](../server/README.md)). |
| `npm run build` | Type check, the page to `dist/` and the server to `dist-server/`. |
| `npm run build:web` | Type check and the page only. |
| `npm run server` | Starts what is built, without looking for changes. |
| `npm run dev` | Only the page, from Vite, for work on its look: without the server it opens no project. |
| `npm test` | Unit tests, without network. |
| `npm run test:e2e` | The built app in Chrome. `npm run test:perf` measures its speed. |

## 3. How it is made

- **Page (`src/`):** everything it needs from outside goes through `backend()` (`src/backend/client.ts`). `httpAdapter.ts` puts it
  there before the app starts; in a page that the server did not give there is none.
- **Contract (`docs/openapi/studio-backend.yaml`):** each operation and event. `src/backend/backendContract.ts` tests the server against it.
- **Server (`server/`):** who may ask, the keys, the requests to providers, the files that are played. TypeScript, bundled by `scripts/build-server.js`.
- **Services (`server/services/`):** projects, film export, files for Resolve, local AI, agents. A new operation goes there, in
  `src/backend/httpOperations.ts`, in the client and in the contract.

## 4. Releases

`.github/workflows/fork-release.yml`, run by hand from the Actions tab with a version. It needs
`docs/release-notes/ai-video-studio-<version>.md`, runs the checks, and creates the tag and the GitHub release with those notes. There are no
installers: people run it from the source with `npm start` or `docker compose up`.

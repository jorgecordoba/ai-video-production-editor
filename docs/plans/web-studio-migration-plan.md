# Web Studio Migration Plan (Prune, Basic NLE, Modularize & Client-Server Web)

> **Purpose:** Persistent architectural roadmap and hard-gate reference for every agent and human implementing Epics **#92, #97, #102, #109, #115, #121** (core migration, **#93–#128**) and follow-up Epics **#129, #133, #137, #142** (**#130–#144**, high-value enhancements distilled from Opsis).  
> **Baseline:** `main` at `46644b6` / `0808355` (2,371 tests passing, `tsc` clean).  
> **Origin:** Consensuated by a 3-architect planning committee (GPT-6.2 Sol, Claude Opus 5.6 + Ultracode, Gemini Carbon) and approved by the user on 2026-12-27.

---

## 1. Strategic Direction & Confirmed Decisions

1. **Detach from `upstream/main`:** Stop periodic upstream merges (keep full Git history, GPL-3.0 licence, `NOTICE`, and upstream attribution). Port desired future AI models by hand.
2. **Focus the product as a lean, single-user AI Film Production Studio:**
   - **Keep:**
     - **Project Hub:** Script, Worldbuilding, Director, Concept (Cast, Outfits, Creature Workshop, **2D multi-angle locations**, Voices), Storyboard + `SceneWall`, Filming (Advanced + Review), Marketing, Deliver/Review.
     - **Production workspaces:** `ImageGenerationWorkspace`, `VideoGenerationWorkspace`, `VoiceWorkspace`, `AssetLibraryWorkspace` (unified media import + **Save Frame**), `MoodboardWorkspace`, `LocalAiWorkspace`, `UpscaleWorkspace` (with `src/fx` post-grain stripped, keeping #74).
     - **Basic NLE (user decision):** A trimmed, lightweight timeline limited to **3 video tracks + 3 audio tracks** (cuts, in/out trims, basic clip/track volume, `+ Timeline` / `Replace on timeline`, **Save Frame**, **no FX/Color/OFX/Compositing/speed-ramps**), with:
       - **One-click single concatenated MP4 export** via FFmpeg (preserving frame-accurate cuts with zero black frames).
       - **DaVinci Resolve handoff** (FCPXML 1.10 + OpenTimelineIO `.otio`) when advanced editing/color/audio is needed.
   - **Prune (~150k+ LOC removed):**
     - Heavy VFX / Post: Compositing / Fusion / AE / Nuke / EXR / CorridorKey / SurfaceMaps, Color / Grading / OFX (`native/ofx-host`) / `src/fx`, Photo, Design, Sound DAW + Python mastering.
     - 3D & World Labs: Set Design, Scene Map, 3D Previs, World Generation (`worldLabsService`, `WorldGenerationWorkspace`), VR/360°, and `three` *(future 3D scene/camera generation can be added cleanly as an optional headless Blender/MCP backend service without shipping 3D in the browser)*.
     - Secondary workspaces: `Nodes` (`reactflow`), `Avatar`, `Microdrama` (9:16 format stays inside Project → Script), `Analysis`, `NotebookLM`, `Plugins`.
     - Midjourney `BrowserWindow` DOM hack (`electron/midjourney-agent.js`).
     - Multi-user live collaboration (`Team` / Yjs / Supabase) and hosted SaaS / Stripe / Portal / Landing / Embed SDK / dead root v1 folders. Cloud sync (Dropbox/Drive) is postponed until after the web migration.
3. **Pure Web Client-Server Architecture (drop Electron):**
   - **Backend:** **Node 22 + TypeScript** (Fastify/Hono) behind a versioned **OpenAPI 3.1 + SSE** contract (`docs/openapi/studio-backend.yaml`), reusing audited `electron/` security modules and native npm ACP adapters (`claude-agent-acp`, `codex-acp`) while keeping a future swap to ASP.NET Core clean.
   - **Deployment:** Local-only (`127.0.0.1`) in v1, **host mode first** (direct Resolve disk access + optional local CLI agents & `/mcp`), **Docker Compose second** (with `STUDIO_HOST_PROJECTS_ROOT` host-path translation for Resolve).

---

## 2. Verified Codebase Landmines & Hard Execution Gates

**Every implementing agent MUST respect these gates:**

1. **Gate 1 — No pruning before #95 and #96 (`project.json` safety):**
   - `src/services/projectService.ts` currently rebuilds `project.json` from a fixed 26-field list and drops unknown keys on save. Autosave rotates the single `project.backup.json` after two saves, and `version` is written but never enforced.
   - `#95` (preserve unknown/retired fields + raw shot-number scan + sanitize damaged `changeRequests` #90) and `#96` (immutable `project.pre-v3.backup.json` + strict `version` check + visible backup notice #84) MUST land before any workspace or state is removed in Epic #102.
2. **Gate 2 — Fix FCPXML & OTIO before trimming Edit/Export (#99–#101 before #108):**
   - `src/utils/fcpxmlExport.ts` currently piles tracks into one `<spine>`, rounds 23.976/29.97 fps, writes deprecated `asset src` instead of `<media-rep>` (Apple 1.10 DTD), and prefers `sourceUrl` (breaks moved folders).
   - `src/utils/openTimelineIOExport.ts` writes `Clip.2` with legacy `media_reference` instead of `media_references` + `active_media_reference_key` (rejected by the official OTIO reader).
3. **Gate 3 — Media identity `(projectId, relativePath)` before any HTTP save (#111 before Epic #115 saves):**
   - `shotTakes.ts` / `projectRelativePath` only treat `file://` URLs as already in the project; serving takes over `http://127.0.0.1` would duplicate every 15–20 MB `.mp4` take as `v2` on save. Separate persistent identity `(projectId, relativePath)` from ephemeral playback URLs first.
4. **Gate 4 — Durable non-repeating paid jobs before moving providers to server (#118 before #119):**
   - Server restarts or closed tabs must never double-submit paid API requests or retry ambiguous submissions automatically.
5. **Security constraints for the local HTTP server (Epic #115):**
   - `127.0.0.1` binding + `Host`, `Origin`, and session-token CSRF/DNS-rebinding checks.
   - `media-browse.js` must be confined to an approved roots list (host) or single root (Docker) with symlink checks before HTTP exposure.
   - BYOK keys live on the server only (OS credential store / user-only ACL on Windows/macOS/Linux — never `0600`-only on Windows — or mounted secret in Docker); browser never receives raw keys.
   - Consent prompts cannot be auto-approved by agents; CLI OAuth tokens are never read or copied; text turns remain text-only in temp cwd.

---

## 3. Roadmap: Epics & Child Issues

| Epic | Issues (execution order) | Hard Gates / Notes |
|---|---|---|
| **#92 · Epic 1: Protect Existing Projects, Detach Fork & Baselines** | #93 (1.1 Detach & baselines) · #94 (1.2 Network blocker, fixtures, E2E smoke) · **#95 (1.3 Preserve unknown fields + raw shot numbers)** · **#96 (1.4 Immutable backup & version gate)** · #124 (1.5 `mock-first` mode with `.env` ceiling & failure tags) | #95 & #96 block Epic #102. Absorbs #84 and #90. |
| **#97 · Epic 2: Reliable DaVinci Resolve Handoff & Automated QA** | #98 (2.1 Unified 3V+3A & ShotPrompt sequence model) · **#99 (2.2 Fix FCPXML 1.10)** · **#100 (2.3 Fix OTIO `Clip.2`)** · **#101 (2.4 Automated DTD 1.10 + `opentimelineio` + `ffprobe` QA suite)** · #125 (2.5 `same-film` parity fixture) | #99–#101 block #108. |
| **#102 · Epic 3: Prune Bloat & Trim to Basic NLE (3V+3A)** | #103 (3.1 Dead root v1, single SPA, SaaS/Stripe/Team) · #104 (3.2 Strip Upscale grain + remove OFX/`src/fx`/Color/Plugins) · #105 (3.3 Compositing/Fusion/AE/Nuke/EXR) · #106 (3.4 3D/Set Design/Previs/World Labs/VR/`three`, keep 2D multi-angle) · #107 (3.5 Photo/Design/DAW/Midjourney/secondary workspaces) · #108 (3.6 Trim Edit/Export to Basic NLE 3V+3A + single-MP4 concat + Resolve handoff + CI import boundary) | Each PR deletes UI, state, MCP tools, tests, and deps together. |
| **#109 · Epic 4: Platform Boundaries & God-Component Decomposition** | #110 (4.1 `StudioBackendClient` + OpenAPI 3.1 + Electron adapter) · **#111 (4.2 Media identity `(projectId, relativePath)`)** · #112 (4.3 Behavior tests + `ProjectSessionStore` + headless MCP + slim `App.tsx`) · #113 (4.4 Unified Image/Video Dispatch + singleton `ReviewGate`) · #114 (4.5 Split `ProjectHubWorkspace.tsx` by phase, 1 PR/phase) · #126 (4.6 Single typed spec per model for fal/Gemini/Replicate/LTX) | #111 blocks HTTP saves. #114 can overlap with Epic #115 after #110–#113. |
| **#115 · Epic 5: Local Web Client-Server Architecture (Node 22/TS)** | #116 (5.1 Secure HTTP server, Project FS, Range media, confined folder browser) · #117 (5.2 Basic NLE FFmpeg concat & Resolve handoff endpoints) · **#118 (5.3 Durable non-repeating paid jobs)** · #119 (5.4 Streaming Provider Proxy + server secret vault + Local AI, 1 PR/provider) · #120 (5.5 Optional Local CLI Agents & `/mcp` over SSE/WS) · #127 (5.6 Explicit `unknown` state & human resolution for ambiguous submits) · #128 (5.7 Read-only CI schema drift check) | #118 blocks #119. Absorbs #83 and #87. |
| **#121 · Epic 6: Docker Packaging & Electron Retirement** | #122 (6.1 Desktop settings migration + Docker Compose with `STUDIO_HOST_PROJECTS_ROOT`) · #123 (6.2 Parity sign-off, tag final Electron build, remove Electron & update CI/docs) | Depends on Epics #109 and #115. Coordinates with #12. |
| **#129 · Epic 7: Shot Direction & Per-Model Prompt Compiler** | #130 (7.1 Direction vocabulary: moves, optics, 2-light console, palette, emotions) · #131 (7.2 Pure dialect compiler + priority shedding + warnings) · #132 (7.3 Filming Direction panel + review preview) | Starts after #113; UI with/after #114. Never overwrites `shot.motionPrompt`. |
| **#133 · Epic 8: Pre-Filming Animatic, Shot Chaining & Finish Drafts** | #134 (8.1 Free Storyboard Player animatic with captions & live duration edit) · #135 (8.2 Explicit "Continue from this take" + guided lead-in) · #136 (8.3 Generalized 480p drafts & batch Finish Drafts, absorbs #63) | #134 can start right after #98 & #108 (no Remotion). #135–#136 follow #113 & #118. |
| **#137 · Epic 9: Spending Controls, Live Balances & Notifications** | #138 (9.1 Daily/monthly caps with reservations — **warns & asks confirmation on override**) · #139 (9.2 Read-only live provider balances) · #140 (9.3 Estimate vs actual ledger reconciliation, Runway first) · #141 (9.4 Opt-in browser / privacy-safe `ntfy` notifications) | Starts after #118 & #119. |
| **#142 · Epic 10: Reusable Cast (`@char:look` & Portable ZIP Bundles)** | #143 (10.1 `@char:look` & `@crew` mentions as untickable review refs + collage guard) · #144 (10.2 Hardened portable Character `.zip` export/import + writer speech profile) | Starts after #114 & #119. ComfyUI importer intentionally excluded. |

---

## 4. Regression Test Plan

Baselines and performance budgets (#93): [performance-baseline.md](performance-baseline.md).

| Layer | What is verified | Cadence |
|---|---|---|
| **Types & boundaries** | `npx tsc -p tsconfig.build.json --noEmit` + `strict` on new folders + CI import-boundary check (#108). | Every PR |
| **Unit tests** | `npm test` (compare failing names per platform; every removed test must be justified in PR as *feature removed* or *replaced*). | Every PR |
| **AI provider contracts** | `src/services/runwayContract.test.ts` against vendored OpenAPI + request payload snapshots for Gemini, fal, Replicate, ElevenLabs (approved body === sent body). | Every PR |
| **Project & media integrity** | Legacy, moved-folder, and pending-task fixtures: `open -> edit -> save x2 -> reopen`. Retired fields preserved, immutable backup untouched, SHA-256 hashes identical, **0 duplicated media files** (`file://` and `http://`). | Every PR from #95 |
| **Automated Resolve & MP4 QA** | Apple FCPXML 1.10 DTD validation + official `opentimelineio` deserialization (23.976/24/25/29.97/30 fps, 3V+3A, gaps, accents, Linux/Windows/Docker paths) + `ffmpeg`/`ffprobe` on Basic NLE single-MP4 concat (exact duration, audio sync, **0 black frames**). | Automated in CI & QA from #101 |
| **Playwright E2E** | Full flow with fake providers: Script → Cast/Voice → Director → Storyboard → Review/Discard → Filming → Library → Save Frame → Basic NLE (3V+3A) → Export MP4 + Resolve → Reopen (Electron CDP until Epic #109; browser from #116). | Every PR from #94 |
| **Web server security** | Invalid `Origin`/`Host`, CSRF, path traversal, symlink escape, SSRF allowlist, double-tab ownership, and agent consent-bypass refusal. | From #116 |
| **Performance** | Typing latency, phase-switch time, and re-render count on 60-scene / 300-shot fixture against #93 baseline. | #93, #112, #114, #123 |
| **Zero-paid-API guarantee** | 3 barriers: global non-loopback network block in tests (#94), fake providers with no keys in E2E, and `STUDIO_TEST_MODE=1` server switch. Fake `CODEX_HOME` for CLI probes. | Always |

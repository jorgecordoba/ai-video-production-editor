# AI session journal

This file is the history of the work in this repository: what changed, why, and how it was tested. New entries go at the end. The current state, the next steps and the user's rules are in [handover.md](handover.md) (since 2026-12-13). Sections below titled "Current request" or "Next steps" describe the situation at the time they were written.

## Repository context

AI Video Production Editor is a React/TypeScript application built with Vite and packaged with Electron. The video generation UI is `src/workspaces/VideoGenerationWorkspace.tsx`. Runway API calls live in `src/services/runwayService.ts`. The integrated script editor and AI Writer are in the Project phase of `src/workspaces/ProjectHubWorkspace.tsx`; `src/workspaces/ScriptWorkspace.tsx` is only a placeholder pointing users to Project.

## Work completed in this session

1. Reviewed the existing Runway integration. It originally provided Ruby SDR-to-HDR conversion only; Runway image generation through Replicate is separate.
2. Added direct Runway Gen-4.5 text-to-video and image-to-video generation. The video workspace now offers Gen-4.5, submits a Runway task, polls it, and adds the output to project media. The user reported that this generation worked.
3. Added `api/runway/proxy.js` for browser calls to the Runway API. The Electron client calls Runway directly. This replaces the previous public CORS proxy path in the Runway service.
4. Added Runway Seedance 2.5 text-to-video and start-frame image-to-video. The UI offers 480p, 720p, 1080p and 4K; 4–30-second duration options; and Draft mode. Draft always renders a 480p preview. A completed draft shows an action to enhance it to 1080p using `draftTaskId`. Runway bills preview and enhancement separately; draft enhancement cannot produce 4K.
5. Added resolution-dependent Seedance cost estimates and Runway pricing entries, and updated the Runway key description in Settings. Runway output is copied into the current desktop project folder when one exists; otherwise the UI creates a local blob URL for the active session so it does not retain Runway's expiring result URL.

`npm run build:web` and `git diff --check` passed after the Seedance changes. No live Seedance generation or draft enhancement was run. The Runway implementation is committed locally as `ef1fe52` on branch `feat/runway-gen45-seedance` and pushed to the user's fork (remote `fork` = `jorgecordoba/ai-video-production-editor`; the branch tracks `fork`). `origin` remains `LudwigKienle/ai-video-production-editor`, the upstream repo; push work to `fork`. The handoff files (AGENTS.md, AI.md, CLAUDE.md, ai_journal.md) were kept uncommitted until 2026-12-08, when the user asked to commit them; they are now tracked in the fork. `gh` CLI is not installed.

Runway documentation used: <https://docs.dev.runwayml.com/guides/models/>, <https://docs.dev.runwayml.com/assets/inputs/>, <https://docs.dev.runwayml.com/guides/pricing/>. Seedance 2.5 uses pixel dimensions in `ratio` to select resolution. Draft accepts a target ratio but outputs 480p; enhancement via `POST /v1/text_to_video` with only `model` and `draftTaskId` produces 1080p within seven days of the draft.

## AI Writer terminal-agent providers (implemented 2026-12-07)

Branch `feat/ai-writer-providers` (off `feat/runway-gen45-seedance`), committed as `1e750e7` and pushed to `fork`.

The Project AI Writer now has a provider picker: Gemini (unchanged path), Claude Code, Codex and Antigravity. Terminal agents use the user's own CLI login, desktop app only.

- `src/services/scriptWriter.ts`: one shared screenplay brief (`buildScreenplayPrompt`, also used by `geminiService.generateScriptWithMode`; `getScriptLengthInstruction` moved here), an agent wrapper prompt (text only, no preamble/fences, Fast/Quality as instructions), `cleanAgentScript`, and `writeScriptWithProvider` routing with injected deps.
- `electron/local-agents.js`: `writeText`/`cancelWrite` run one short-lived, text-only ACP session per request in an empty temp folder, separate from the chat session and its event stream. No MCP tools, fs capabilities off, every permission request rejected, and the session is switched to the agent's restricted mode (`pickRestrictedMode`). 15-minute timeout. Antigravity added as `agy acp` (native ACP, `writerOnly`, so the chat assistant still lists only Claude Code and Codex). New IPC: `localAgents:listWriters`, `localAgents:writeText`, `localAgents:cancelWrite`. `openLogin` now opens a `cmd` window on Windows.
- `electron/agent-utils.js`: pure helpers (Windows PATHEXT binary lookup, chunk text, reject outcome, auth error mapping, restricted mode choice). **Fixes a pre-existing bug**: `findBinary` never found `claude.exe`/`codex.exe` on Windows, so local agents were undetected there before.
- UI in `ProjectHubWorkspace.tsx`: provider select (persisted as `script_writer_provider_v1`), CLI status/version line, error box next to the writer with "Open login" for sign-in errors, Cancel button during an agent turn. The script panel is only replaced after the full reply arrives.

Security finding: Codex's ACP adapter starts in "Auto review" mode (`agent`) and wrote a file without any permission request; rejecting permissions alone was not enough. The writer now switches Codex to `read-only` (Claude Code stays in `default`/Manual; never `plan`). If an agent offers modes but none is restricted, the writer refuses to run. **The AI Assistant chat session still uses Codex's default Auto review mode**; consider whether that is intended.

Verification: `npm run build` passed; `git diff --check` clean. 16 new tests pass (`electron/agent-utils.test.js`, `src/services/scriptWriter.test.ts`). `npm test`: 1325 tests, 81 failures, identical set before and after these changes (pre-existing Windows/native-probe failures: OFX sidecar, Fake Diagnostic/Film Emulation C++ parity, etc.). Live main-process smoke test on Windows outside Electron: Claude Code 2.1.337 and Codex 0.174.0 returned text (~2–5 s), cancel works, and both refused to create a file when asked. Antigravity is **not installed** on this machine, so `agy acp` is untested live. The renderer UI has not been exercised in the running Electron app yet.

## Setup reappearing / Runway key "not saved" (fixed 2026-12-07, commit `c255be6`, same branch, pushed)

Cause: several instances of the installed app (`%LOCALAPPDATA%\Programs\ai-video-production-editor`) were running at once on the same profile (`%APPDATA%\ai-video-production-editor`); two of them had no visible window. Only the first process can open the Local Storage LevelDB, so every later instance started with empty in-memory storage: onboarding again, keys missing, and anything saved there lost. The stored profile did contain `runway_api_key` and `studio_onboarding_completed_v1=true` (file:// origin), written by the first instance.

Fix in `electron/main.js`: `app.requestSingleInstanceLock()` (a second launch focuses the existing window and exits) and quit when the last studio window closes, even if hidden helper windows (Midjourney session, PDF export) still exist. Verified with real Electron on a throwaway profile: second launch exits with code 0; closing the window ends the process. Also added `runway_api_key` to `hasAnyLocalApiKey()` in `src/App.tsx`, so a Runway-only setup counts as configured. The installed app must be rebuilt (`npm run electron:build`) and reinstalled to get the fix.

## Agents as text provider + smaller upstream diff (branch `feat/agent-text-provider`, 2026-12-07, pushed to `fork` 2026-12-08; fast-forwarded into fork `main` at `dc4abbd` on 2026-12-08)

Remotes: `upstream` = LudwigKienle (added; sync with `git merge upstream/main`, no rebase/force-push), `fork` = jorgecordoba, `origin` = LudwigKienle too. `main` = upstream + ef1fe52, 1e750e7, c255be6 (pushed to `fork/main`). The user reviews before any push or PR.

Commits on the branch:
- `39c515c` Goal 1: `src/services/agentLlmService.ts` (`withAgentLlm` wraps `withLocalLlm` in the three `getAiClient()`s: geminiService, autoCutService, editorAgentService). Local AI `textProvider` now also accepts `claude-code|codex|antigravity` (radios via `components/AgentTextProviderOptions.tsx`). Text-only requests → one agent turn; JSON schema in the prompt, extract/validate, one retry. Media or tools → local/Gemini, else a "needs Gemini" / "function calling" message. `agentTurnQueue.ts`: max 2 concurrent agent turns, shared with the writer. The writer's select uses the same setting (adds Local AI).
- `8aaee2a` Goal 2: `electron/agent-writer.js` (writer turns + IPC, registered in one line in main.js), `src/services/agentWriterClient.ts`, `hooks/useScriptWriter.ts` + `components/ScriptWriterControls.tsx`, `services/runwayVideoModels.ts` + `hooks/useRunwayVideo.ts` + `components/RunwayVideoControls.tsx`. Hot-file diff vs upstream: ProjectHubWorkspace 121→11 lines, VideoGenerationWorkspace 138→49, localAgentsService 45→4, local-agents.js 183→102 (generic fixes, antigravity, textOnly/emit only).
- `dc4abbd` Goal 3: `scripts/vite-runway-dev-proxy.mjs` (Vite serves api/runway/proxy.js in dev; 2 lines in vite.config.ts), comment in `runwayFetch`, "unverified 2026-12-07" notes on Runway Gen-4.5/Seedance prices.

Verification: build OK; `npm test` 1344 tests, 81 failures = same pre-existing set; 24 new tests pass. Real Electron (dev server, throwaway profile, no Gemini key, Claude Code selected), driven over CDP: AI Writer generate through the UI (21 s, Cancel visible), Analyze Script button (86 s, references + scene wall), Director "Auto-Direct Scenes" button (148 s, 34 shots), image step refused with the "needs Gemini" message, queue held 2 running / 1 waiting, Codex served a JSON step. Runway Seedance controls render with the same estimates. World/Lore panel has no AI calls (manual editor), so nothing to route.

Still needs Gemini (or a local model): anything with image/video/audio input or output (image/video generation, Images → Script, moodboard auto-link, Director audio transcription and Live Talk, video review), function-calling requests (editor agent tools), and the Replicate path when `google_model_provider_v1=replicate` (bypasses `getAiClient`). Some buttons check `apiKeyReady` (any provider key) before calling, mostly media steps.

## Next steps

- Done: `feat/agent-text-provider` fast-forwarded into fork `main` (`c255be6..dc4abbd`) and pushed. Local `main` tracks `fork/main`. Upstream `main` is still `9df254f` (fork is 0 behind, 6 ahead).
- Install Antigravity (`irm https://antigravity.google/cli/install.ps1 | iex`, binary in `%LOCALAPPDATA%\agy\bin`), sign in with `agy`, and test; confirm its ACP session modes work with `pickRestrictedMode`.
- Later, separate small branches off `upstream/main` for upstream PRs: Windows `findBinary` (PATHEXT/.cmd), `proc.on('error')` crash fix, single-instance lock, removing corsproxy.io for Runway.

## Known limits to revisit

- The new Runway Seedance UI currently exposes 16:9 and 9:16 only, although the API supports more aspect ratios.
- Seedance image input uses a base64 data URI with a 5 MB check. The browser proxy's deployment body limit may be lower; validate a real image-to-video request in the deployed environment. Consider ephemeral Runway uploads for larger files.
- Runway models currently use a locally entered personal key, not the team's BYOK vault or hosted billing. Do not present their costs as hosted credits.
- Runway outputs and draft enhancements need end-to-end testing with a funded key. Result URLs expire, so retain the project's copy. A browser blob URL survives only the current session until a project save persists it.

## Investigation: character "Generate Angles" adds style and description (2026-12-08)

- `buildCharacterAnglePrompt` (`src/workspaces/ProjectHubWorkspace.tsx` ~10451) starts every angle prompt with `stylePrompt` (Visual style + director persona, ~4793) and `composeReferencePrompt(character)` (~1570: `prompt || description || name`, plus background, perspective, locks, notes). This is sent to `editAngleImages` together with the base image.
- `buildOutfitAnglePrompt` (~10475) and the prop/environment path `generateAnglesForReference` (~9749) do the same thing.
- Committed on main as `f31c9f6` and pushed to `fork` (2026-12-08): new `src/utils/anglePrompt.ts` (`buildAngleEditPrompt`) + test. Character, outfit and prop angle prompts now carry only camera hint, framing, consistency locks (user asked to keep them) and a preserve-the-input-image rule; `stylePrompt` and `composeReferencePrompt` removed from them. Tests: anglePrompt 2/2 pass; `tsc -p tsconfig.build.json` clean. Not yet tried in the app.

## Filming step and Runway (reviewed 2026-12-08, no code changed)

- Filming renders one shot at a time with `handleGenerateShotVideo` (`src/workspaces/ProjectHubWorkspace.tsx` ~12850). The model comes from `FILMING_VIDEO_MODEL_OPTIONS` (~1002) and the `FilmingVideoModel` type (~508). `renderVideoAttempt` (~13041) has one `if (activeVideoModel === ...)` branch per model: Veo, Seedance, Kling, Wan, LTX, FAL catalog, MAGI-2 and others. `auto` picks a model through `pickVideoModel`.
- Runway is not wired in here. `runway-gen45` and `runway-seedance25` exist only in the Video workspace (`src/services/runwayVideoModels.ts`).
- The Runway API model IDs below come from a doc lookup on 2026-12-08 (docs.dev.runwayml.com models and pricing pages). The request field schemas were read only as a summary: verify them before coding.
  - `kling_4`: Kling 4.0. Image and text to video, 3–30 s, refs ≤10, audio always on. 15.7 credits/s at 720p, 23.5 at 1080p. `kling_4_flash` also exists.
  - `hailuo3`: MiniMax H3. Image and text to video, 5–15 s, 768p/2k. First and last frame or up to 9 refs. 10 credits/s (15 at 2K), plus 2 per ref. `h3_max` also exists.
  - `wan3`: WAN 3.0. Image and text to video, 2–30 s, 480/720/1080p, native audio. 5/10/20 credits/s.
  - `wan3_prime`: WAN 3.0 Prime. Same inputs as `wan3`. 6.8/14/28 credits/s.
  - `happywan` and `happywan_prime` were released 2026-12-07 as the successors to WAN 3.0.

### Tasks: Runway in Filming, plus new Runway models

1. Make `runwayService` generic. It takes a Runway `model` string and an endpoint (image_to_video or text_to_video), and builds the per-model body: promptImage or first/last frame, references, duration, ratio or resolution. Keep the server-side Runway proxy; do not use corsproxy.
2. Add the models to `runwayVideoModels.ts`: Kling 4.0 (`kling_4`), MiniMax H3 (`hailuo3`), Wan (`wan3`) and Wan Prime (`wan3_prime`), each with durations, ratios, pricing marked "verify" and key readiness. The Video workspace gets them through the existing entries.
3. Put Runway in Filming with a small diff:
   - Add the Runway IDs to `FilmingVideoModel`, `FILMING_VIDEO_MODELS` and `FILMING_VIDEO_MODEL_OPTIONS`, spread from `runwayVideoModels.ts`.
   - Add one dispatch branch in `renderVideoAttempt` that calls a helper in a new file.
   - Add duration config in `getVideoDurationConfig`, aspect ratio, a key check, and `keepRunwayVideo` (Runway URLs expire).
4. Decide whether `auto` may pick Runway models (only when a Runway key is set).
5. Tests for request bodies and per-model limits; manual test with a real key on one shot per model.

### Task 1 done (commit `49a6ab8`, pushed to fork main 2026-12-08): generic Runway video service

- New file `src/services/runwayVideoRequest.ts`. It is pure and holds:
  - `RUNWAY_VIDEO_SPECS`, one entry per model: limits, resolutions, end frame, references, audio, draft, HDR.
  - `buildRunwayVideoRequest`, which returns the endpoint and body and throws readable errors.
  - `toRunwayImageUri` and `runwayUsageModelKey`.
- Models: `gen4.5`, `seedance2_5`, `kling_4`, `hailuo3`, `wan3`, `wan3_prime`. Field names and enums come from Runway's `openapi.json`, downloaded 2026-12-08.
- Routing: a start frame goes to image_to_video; a single frame is sent as a string, start plus end as `[{uri,position:'first'},{uri,position:'last'}]`. Reference images without a start frame go to text_to_video `references`. Only Kling 4.0 takes a start frame and references together (10 maximum, frames included). Ratio rules:
  - Kling and WAN image_to_video: `auto_<res>`.
  - MiniMax H3: a separate `resolution` field, and `adaptive` ratio when images are given.
- `runwayService.generateVideoWithRunway` now takes `model`, `startImage`/`endImage`/`referenceImages`, `resolution`, `audio`, `draft` and `hdr`. `image` is kept as an alias. Gen-4.5 and Seedance requests, ids, labels and usage keys are unchanged; Seedance's prompt is now optional when a start frame is given, as the spec allows. The old `SEEDANCE_RATIO` table moved into the builder.
- Tests: `runwayVideoRequest.test.ts` 7/7; Runway-related tests 31/31; `tsc -p tsconfig.build.json` clean. 67 built bodies (every model × aspect × frames/refs × resolution) passed Ajv validation against Runway's own schemas, and 3 deliberately bad bodies were rejected. The script and spec are in the session scratchpad and not committed.
- Not done yet: no real API call with a key; tasks 2–5 (model entries and pricing, Filming wiring, auto, manual test).

### Task 2 done (commit `84e1a08`, pushed to fork main 2026-12-08): the four models in the Video workspace

- New pure file `src/services/runwayVideoPricing.ts`, with tests:
  - Credits/s per model and resolution, checked against Runway's pricing page on 2026-12-08.
  - The Seedance 80-credit minimum and the MiniMax H3 charge of +2 credits per image.
  - Charges rounded up per generation.
  - `estimateRunwayVideoCost`, `runwayVideoCostDetail` and `runwayVideoCostRates(withMargin)`. The last one now builds the App.tsx rate rows; existing row ids are kept.
- Prices:
  - Gen-4.5: 12.
  - Seedance: 20/30/68/110. The 480p draft rate of 20 is still an assumption.
  - Kling 4.0: 15.7 (720p) and 23.5 (1080p). 4K and HDR have no listed price, so they are not offered.
  - MiniMax H3: 10 (768p) and 15 (2K).
  - WAN 3.0: 5/10/20.
  - WAN Prime: 6.8/14/28.
- `runwayVideoModels.ts`:
  - New app ids `runway-kling4`, `runway-hailuo3`, `runway-wan3` and `runway-wan3-prime`, mapped to API models through `RUNWAY_API_MODEL`.
  - Aspect ratios 16:9 and 9:16, durations per model, and `RunwayVideoSettings` {resolution, draft, audio}.
  - `effectiveRunwayResolution` falls back to the model's default.
- `useRunwayVideo` and `RunwayVideoControls`: one generic options panel (`RunwayModelOptions`) with resolution (only priced resolutions), "Generate audio" for WAN and Seedance, and draft for Seedance. Every Runway model now gets an exact cost estimate.
- `VideoGenerationWorkspace.tsx`: 4 new `case` labels, the options component renamed, and `generatedBy` kept for every Runway model.
- `App.tsx`: the 5 hard-coded Runway rate rows were replaced by `...runwayVideoCostRates(withMargin)` plus one import.
- Verified:
  - Tests 13/13 (request + pricing); `tsc -p tsconfig.build.json` clean.
  - In Electron (throwaway profile, Vite dev): all 6 Runway models are listed, each shows the right resolutions, toggles, durations and cost.
  - Generate was run with `fetch` stubbed in the page for Kling 4.0 1080p, MiniMax H3 2K and WAN Prime 480p with audio off. It sent the expected bodies to `/v1/text_to_video` and finished the flow.
- Not done: a real call with a key.

### Keyframes or references for Runway models (commit `2cd5f4f`, pushed to fork main 2026-12-08)

- Rule from Runway's docs: Seedance 2.5, MiniMax H3 and WAN 3.0/Prime take keyframes (first/last) OR unpositioned reference images, never both in one request. MiniMax H3 reference audio also works only with references. Only Kling 4.0 takes keyframes and references together (10 images total). Gen-4.5 takes a start frame only.
- `runwayVideoRequest.ts` adds `runwayImageModes` ('start-only' | 'choose' | 'both'), `runwayUsesEndFrame`, `runwayUsesReferences` and `pickRunwayImages`. In reference mode the start frame becomes the first reference; the start frame is never sent twice.
- `useRunwayImageMode` (in `useRunwayVideo.ts`) holds the mode. `RunwayModelOptions` shows a "Keyframes / References" choice for 'choose' models and a note for Kling 4.0.
- `VideoGenerationWorkspace.tsx`:
  - The existing "Storyboard References" panel and End Frame readiness row are reused, gated by the mode.
  - Runway generate gets `endImage` and `referenceImages`.
  - The end-frame prompt hint is skipped when a Runway model sends no end frame.
- Verified:
  - Tests 39/39 (Runway related) and `tsc` clean.
  - In Electron with Runway stubbed: WAN and H3 keyframe mode sent first+last on image_to_video with no references. WAN and Seedance reference mode sent the start frame plus library images as `references` on text_to_video, with no end frame or end hint. Kling 4.0 sent first+last plus references. Gen-4.5 sent the start frame only.
- Not done: reference audio/video passthrough; Filming (task 3), which the user says needs more design.

## Filming → Advanced window and Runway in Filming (2026-12-08, commit `8a18872`, pushed to fork main)

Request: keep the shot card, add an "Advanced" icon below "Film Shot" that opens a floating window with everything prefilled (labelled character/outfit/location/prop references you can change by upload or library, model parameters, Prompt, Motion Prompt, camera preset) and a read-only, live "Final prompt". User choices: per-shot override; every Filming model.

- New `src/utils/filmingShotSettings.ts`: `FilmingModelSettings` (model, duration, LTX, P-Video, Kling, Veo and Runway options), `mergeFilmingSettings`/`pruneFilmingOverride` (a shot stores only differences), `filmingModelFlags` (reference limits, end/start frame use, Runway image mode), `filmingSettingControls` (the options shown per model).
- New `src/utils/filmingShotReferences.ts`: labelled references (`ShotFilmingReference`: role, purpose, source, enabled), `buildAutoShotReferences` (Concept cast sheet/base image, selected outfit, location view for the camera yaw, props, then Context and Burst references), `selectFilmingReferenceImages`, `buildReferenceImagesLine` ("REFERENCE IMAGES: Image 1 = start frame (…); Image 2 = Mara (…)").
- `types.ts`: `ShotPrompt.filmingOverride` and `ShotPrompt.filmingReferences`.
- New `src/components/filming/ShotAdvancedWindow.tsx`: draggable floating window (Esc closes): model (or "Project model"), duration, model options, prompt, motion prompt + Generate, camera preset, start/end frame (upload, library, clear; the storyboard frame is never cleared from here), motion/reference video, reference list (send toggle, label, role, purpose, replace by upload or library, add, remove, "sent as Image N" / "over the limit", reset to automatic), voiceover, read-only Final prompt with Copy, Film/Re-Film.
- `ProjectHubWorkspace.tsx`:
  - Runway models added to the Filming model type, list and options; Runway durations in `getVideoDurationConfig`; Runway toolbar defaults (720p, keyframes, audio on, 16:9) live in state (no toolbar UI yet; the Advanced window sets them per shot).
  - `globalFilmingSettings` + `resolveShotFilmingSettings(shot)`; aspect, prompt-context, Kling binding and Veo element helpers take the settings.
  - `handleGenerateShotVideo` uses the shot's settings. Prompt composition moved to `composeShotFilmingPrompt` and `decorateShotPromptForModel`, shared with `previewShotFilmingPrompt` (the Final prompt). The end-frame sentence is added only when the model really sends the end frame (`shotSendsEndFrame`).
  - Behaviour change: Seedance Omni, MiniMax H3 and PixVerse now receive the shot's labelled Concept references (before: only start frame + Context/Burst/Gemini references), and Seedance Omni also gets the REFERENCE IMAGES line (H3 already had one).
  - Runway dispatch via `generateRunwayVideo` (keyframes/references per mode; Kling 4.0 frames + references ≤ 10).
  - Shot card uses the shot's model for readiness and shows a model badge when overridden; Advanced button below Film Shot and next to Re-Film. `mediaItems` prop added (App passes it) for the library picker (Concept, Storyboard frames, media library images).
- `runwayService.ts`: missing-key message no longer says "Runway Ruby".
- Verified:
  - `node --test` on filmingShot + Runway + angle tests: 23/23. `tsc -p tsconfig.build.json` clean. `npm test`: 81 failures, the same pre-existing native/Windows set.
  - Electron (Vite dev, throwaway profile, state seeded through the React props, Runway `fetch` stubbed): window opens prefilled (Mara sheet, Mara · Rain coat, Harbor, Lantern); Veo preview shows element hints. WAN 3.0 references mode: Final prompt equals the sent `promptText`, 4 references sent (start frame + 3, outfit unticked), `/v1/text_to_video`, card badge "Runway WAN 3.0". Kling 4.0 with an end frame from the library: `/v1/image_to_video`, first+last + 3 references. Back to project model clears the override and badge. Kling v3 FAL shows its options. Bug found and fixed: Seedance Omni preview claimed an end frame (Higgsfield hosts that id, so the catalog rule fired); explicit model branches now win.
- Not done / open: real Runway call; Runway reference audio/video; how Kling 4.0 wants references named in the prompt (we send "Image 1 = Mara …" for its references only); magi-2 with a motion video still says an end frame is used.

### Seedance draft → 1080p upscale in Filming (2026-12-08, commit `8a18872`, pushed to fork main)

User: the Advanced window had no draft option for Seedance; the workflow should be "draft a shot, then upscale to 1080p". Only Runway Seedance 2.5 has a draft (480p preview + `draftTaskId` enhancement to 1080p within 7 days); the FAL Seedance models have none.

- `filmingShotSettings.ts`: `runwayDraft` setting, shown as a toggle for `runway-seedance25` only.
- `runwayVideoModels.ts`: `runwayDraftTaskId(item)`, `RUNWAY_DRAFT_TTL_MS`, `enhanceRunwayDraftTask(taskId, duration, projectPath, onStatus)` (`enhanceRunwayDraft` now uses it).
- `types.ts`: `ShotPrompt.runwayDrafts` (take URL, task id, duration, createdAt, upscaledUrl) and `isUpscalingDraft`.
- `ProjectHubWorkspace.tsx`: Filming sends `draft: filming.runwayDraft`; draft takes are recorded on the shot; `shotDraftTake` / `handleUpscaleShotDraft` upscale the shown draft take and add the 1080p result as the newest, selected take. Shot card shows "DRAFT 480p" and "Upscale to 1080p" (or Upscaling…, Upscaled, Draft expired). New Runway panel in the Filming toolbar (aspect, resolution, images mode, audio, Draft) built from `filmingSettingControls`, which closes the "no toolbar UI for Runway defaults" item.
- `ShotAdvancedWindow.tsx`: Film button reads "Film draft (480p)" when drafting; "Upscale draft to 1080p" button in the footer when the shown take is a draft.
- Verified: `tsc` clean; filmingShot + Runway tests 21/21. Electron with Runway stubbed: Seedance draft sent `/v1/image_to_video` with `draft: true`; card showed DRAFT 480p + Upscale; upscale sent `/v1/text_to_video` `{model: seedance2_5, draftTaskId}` with the draft's task id; the 1080p take became v2; going back to v1 shows "Upscaled". Toolbar panel: Seedance shows Images/audio/Draft, Kling 4.0 aspect + resolution; the project Draft default drives the window's Film label.
- Open: draft prices are still unverified (20 credits/s assumed); the Continuity auto-refine (if on) reviews the 480p draft; no "upscale all drafts" batch action yet.

## Current request: character voices from ElevenLabs or Runway (planning only, 2026-12-08)

User wants: a provider choice (ElevenLabs or Runway) for a character's voice, in a new modal that lists voices with each provider's key, plays them, and assigns provider + id. Filming must then use the right provider. Later, a separate task in Create for creating voices (prompt, reference audio). The user asked for a plan only, so no code has changed.

Findings:
- The character card (`ProjectHubWorkspace.tsx` ~17460) has "ElevenLabs Voice List" + Fetch Voices, a name dropdown and free-text voice id / model id / output format inputs. These are stored as `Reference.elevenLabsVoiceId/ModelId/OutputFormat` (`types.ts` 1428). It cannot play voices.
- Filming uses the voice only in `handleGenerateShotVoiceover` (~7105), which calls `generateSpeechWithElevenLabs`. The result is `shot.voiceoverUrl`, which goes to the audio-driven video models. No video model takes a voice id, and Runway's video endpoints have no voice parameter. Kling "Voice IDs" are separate and Kling-native.
- Other ElevenLabs TTS callers: AvatarWorkspace, SoundBrowser, MusicAssistantPanel, the App.tsx TTS effect and the MCP avatar/edit tools.
- Runway (openapi.json, 2026-12-08):
  - `GET /v1/voices` lists the org's custom voices (status, previewUrl), paged.
  - There are 49 presets (enum in the TTS schema). No endpoint lists them and they have no preview.
  - `POST /v1/text_to_speech` returns a task. eleven_v4, v4_turbo, v3 and multilingual_v2 take `{type:'runway-preset',presetId}` or `{type:'custom',id}`. seed_audio takes a reference audio.
  - `POST /v1/voices` creates a voice from a text prompt (eleven_ttv_v3) or an audio sample (10 s–5 min). `/v1/voices/preview` auditions a prompt. PATCH and DELETE also exist.
  - Prices: eleven_v4 2.2 credits per 1k characters (5 after 2026-10-12); v3 and multilingual 1 credit per 50 characters. Voice creation is not priced.
  - ElevenLabs voice ids do not work on Runway, so a voice is (provider, id).
- The browser Runway proxy (`api/runway/proxy.js`) allows only the video paths, so it would need the voices and TTS paths.

### Phase 1 done (commit `66ba70d`, pushed to fork main): voice provider choice in Project Hub

User decisions:
1. Keep writing the old ElevenLabs fields.
2. Runway preset samples are generated on demand, after the warning "This will spend one Runway credit to generate a sample of X. Are you sure?" with Yes/No.
3. Add a project default voice (provider + voice).
4. Project Hub only; the other ElevenLabs pickers come later (Avatar, Sound, Music, the TTS effect, MCP tools). This is noted in memory.

- New `src/utils/characterVoice.ts` (pure, with tests):
  - `CharacterVoice` {provider, id, kind preset|custom, name, modelId, outputFormat, settings}.
  - `RUNWAY_PRESET_VOICES` (49) and `RUNWAY_TTS_MODELS` (eleven_v4, v4_turbo, v3, multilingual_v2, with limits and credits).
  - `resolveCharacterVoice` (the new field, else the old elevenLabs* fields).
  - `characterVoicePatch` (an ElevenLabs voice also writes the old fields; other voices clear them).
  - `describeVoice`, `buildRunwaySpeechBody` (preset/custom voice, clamped settings, per-model text limits) and `estimateRunwaySpeechCredits`.
  - `normalizeElevenLabsVoices`, `normalizeRunwayVoices` (custom voices with status, then presets).
- `runwayService.ts`: `listRunwayVoices` (GET /voices, paged) and `generateSpeechWithRunway` (POST /text_to_speech, task polling, usage).
- New `src/services/characterVoiceService.ts`: `hasVoiceProviderKey`, `listVoices`, `speakWithVoice` (Runway output copied into the project via `keepRunwayVideo`; no voice = ElevenLabs default), and preset sample caching (`cachedPresetSample`/`generatePresetSample`/`forgetPresetSample`). Samples are kept for the session; file URLs saved in a project folder are also stored in localStorage `runway_preset_voice_samples`.
- `api/runway/proxy.js` (browser build) now allows `/text_to_speech` (POST) and `/voices?…` (GET).
- New `src/components/voices/VoicePickerModal.tsx`:
  - ElevenLabs | Runway tabs, with a key-missing notice.
  - Search, Refresh, ▶ play/stop. Runway lists "Your Runway voices" (processing or failed ones cannot be selected) and "Runway presets".
  - The credit confirmation for preset samples.
  - Manual id entry. ElevenLabs model and output format. Runway model plus stability/similarity/style/speed/language.
  - "Try a line" with a cost hint.
  - Assign, Cancel and Clear.
- `types.ts`: `ReferenceItem.voice`, `StoryBible.defaultVoice`.
- `ProjectHubWorkspace.tsx`:
  - The character card's ElevenLabs list and inputs are replaced by a "Voice" row with "Choose voice…".
  - "Project voice: …" button next to the Characters heading.
  - Voiceovers use `speakWithVoice(resolveShotVoiceoverVoice(shot))`: the character's voice, else the project voice, else the ElevenLabs default.
  - The Storyboard voiceover heading and the Filming Advanced window show the voice.
  - Behaviour change: Voice Changer left unset now counts as on, matching the checkbox (before, generation treated it as off).
- Verified:
  - `tsc` clean. New tests 6/6 (29/29 with the filming, Runway and avatar tests).
  - `npm test` 1291/1373: the same 81 native/Windows failures.
  - Electron with both APIs stubbed:
    - The old elevenLabsVoiceId shows as "legacy-voice-1 · ElevenLabs".
    - Runway tab: GET /v1/voices?limit=100, then custom voices (processing not selectable) and presets.
    - Preset ▶ asks; No sends nothing; Yes sends eleven_v4 with runway-preset Maya. A second ▶ replays without a request.
    - The project voice was set to Maya. Mara → ElevenLabs Anna, then → Runway custom Narrator with eleven_v3 and speed 1.1; the test line sent exactly that.
    - Storyboard voiceovers: Mara used the custom voice (eleven_v3, speed 1.1) and Tom the project preset Maya. Tom with ElevenLabs Anna went to /v1/text-to-speech/el-anna with eleven_v3.
- Open:
  - No real Runway or ElevenLabs call yet.
  - In dev, React StrictMode fetches the ElevenLabs list twice when the window opens.
  - Runway custom-voice preview URLs are signed and expire; they are only shown in the list, never stored.
  - Phase 2 (Make Voice workspace) and the other ElevenLabs pickers are still to do.

### Phase 2 done (committed with the modal fix, pushed to fork main): Make Voice workspace

The user said "Task 2"; I took it to mean Phase 2 of the voice plan (creating voices).

- API facts:
  - ElevenLabs (docs read 2026-12-08):
    - `POST /v1/text-to-voice/design` takes voice_description, model_id (eleven_multilingual_ttv_v2 | eleven_ttv_v3) and optional text (100–1000) or auto_generate_text. It returns previews[{audio_base_64, generated_voice_id, media_type, duration_secs, language}] plus text.
    - `POST /v1/text-to-voice` takes {voice_name, voice_description, generated_voice_id} and returns {voice_id}.
    - `POST /v1/voices/add` is multipart (name, files[], description, remove_background_noise) and returns {voice_id, requires_verification}.
    - `POST /v1/voices/{id}/edit` is multipart and needs the name every time.
    - `DELETE /v1/voices/{id}`.
  - Runway (from openapi.json):
    - `POST /v1/voices` creates a voice from text or audio and returns {id}; the voice starts PROCESSING.
    - `GET`/`PATCH` (name, description) and `DELETE` (204) on `/v1/voices/{id}`.
    - `POST /v1/voices/preview` takes {prompt, model} and returns {url (24 h), durationSecs}.
    - Neither Runway's docs nor its pricing page list a price for previews or new voices. The Runway voices guide URL returns 404.
- New `src/utils/voiceCreation.ts` (+ test, 3 tests):
  - `VOICE_DESIGN_MODELS` and `VOICE_LIMITS`.
  - `voiceDesignProblem` and `voiceCloneProblem`. Runway: one sample, 10 s–5 min, ≤ 5 MB inline. Both providers require consent.
  - `buildRunwayVoiceFromText`/`FromAudio`, `buildElevenLabsDesignBody`, `isOwnElevenLabsVoice` (cloned, generated, professional).
- `runwayService.ts`:
  - `runwayFetch` now accepts empty bodies (204).
  - New: `getRunwayVoice`, `previewRunwayVoice`, `createRunwayVoice`, `waitForRunwayVoice` (polls every 3 s, up to 120 checks), `updateRunwayVoice`, `deleteRunwayVoice`.
- `elevenLabsService.ts`: `designElevenLabsVoice` (previews become data URLs), `createElevenLabsVoiceFromPreview`, `cloneElevenLabsVoice` (FormData), `renameElevenLabsVoice`, `deleteElevenLabsVoice`. All need the user's own key; there is no BYOK proxy path.
- `api/runway/proxy.js`: the allowlist is now explicit method + path pairs, adding the voices endpoints (GET, POST, PATCH, DELETE). It was checked against allowed and refused cases.
- New `src/workspaces/VoiceWorkspace.tsx`. Workspace `VOICE`: "Make Voice" in Simple mode, "Voices" in the Create nav, after Avatar in Standard and Pro. Registered in `types.ts`, `uiModes.ts`, `workspaceNav.ts`, `appHistoryDomain.ts` and `App.tsx` (props: references, setReferences, storyBible, setStoryBible, mediaItems).
  - Runway/ElevenLabs switch.
  - **Create from a description:** name, prompt (20–1000), model and, for ElevenLabs, preview text. Preview gives a single player for Runway; for ElevenLabs it lists several previews to pick from. Then Create; Runway is polled until READY.
  - **Create from a recording:** upload or pick from the media library, samples listed with duration and size, ElevenLabs noise removal, and a consent tick that resets when samples or provider change.
  - "New voice" box with "Assign to…" (project voice or a character).
  - "Your voices": own voices only, play, rename (also updates names stored on characters and the project voice), delete with a confirmation naming who falls back to what (characters → project voice, project voice → ElevenLabs default). On delete, those references are cleared.
- Verified:
  - `tsc` clean. 30/30 targeted tests. `npm test` 1294/1376 with the same 81 known failures.
  - Electron with both APIs stubbed:
    - Runway design: preview, create, PROCESSING→READY, assign to Mara.
    - Runway clone: a 6 s sample is refused; the 12 s library sample is accepted; the body is `from:{type:'audio', audio:'data:audio/wav;base64,…'}`.
    - Rename sends PATCH. Delete sends DELETE, and Mara's voice and the project voice are cleared.
    - The delete warning text is correct and **No** keeps the voice.
    - ElevenLabs: the list shows only the cloned voice (premade hidden). Design sent auto_generate_text, gave 2 previews, the second was picked, and Create sent generated_voice_id gen-2. Clone sent name, remove_background_noise and two files.
  - Test note: an Electron window in the background throttles timers, so the driver now calls `Page.bringToFront` and focus emulation. A page-side script keeps running after its driver is killed.
- Open:
  - No real calls yet.
  - Runway samples over 5 MB would need Runway's upload API (not done).
  - Voice creation is not available in the browser build through the ElevenLabs BYOK proxy.
  - The other ElevenLabs pickers (Avatar, Sound, Music, the TTS effect, MCP) are still to do.
- Fix (user report: "the modal is translucent"): the character voice window (`VoicePickerModal`) rendered at rgba(179,187,199,0.08). The cause is `index.css`: `.project-hub .bg-gray-900.border-gray-700` maps to `--edit-control-bg` (a translucent card style), and the window is rendered inside `.project-hub`. The panel now sets `backgroundColor: var(--app-panel)` inline; it measured rgb(23,26,32) and the screenshot is opaque. No other new panel combines those two classes (inputs are themed on purpose). Watch for this rule in any new Project Hub overlay.

## CI and faster releases (2026-12-08, not committed yet)

Request: "start automating the build and tests in github to generate releases faster".

Findings:
- Upstream's `desktop-release.yml` (tag `v*`) failed at "Release checks" for v3.1.0, v3.3.0 and v3.3.1. Its `repository-guard.yml` fails on every push upstream because `check-public-release` flags the `/Users/x/...` fixtures in `src/mcp/modules/fusionTools.test.ts` and `photoAiTools.test.ts`. `npm audit` reports a critical and a high advisory in production deps.
- The fork had 0 Actions runs. No WSL or Docker here, so the Linux test result is unknown until the first CI run. Windows has 81 known native failures.

Added two fork-only workflows. They are new files, so `git merge upstream/main` stays clean:
- `.github/workflows/ci.yml`: runs on push to main, on PRs and manually. Ubuntu, Node 22: `npm ci`, `tsc --noEmit`, `npm test`, `check:icons`, `build:web`. `npm audit --omit=dev` is report-only.
- `.github/workflows/fork-release.yml`: started manually with a version input, plus optional pre-release and macOS toggles.
  - Checks: semver format, the tag must not exist, type check, tests, icons.
  - Builds in parallel: Windows NSIS exe, Linux AppImage, macOS universal DMG. All unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`, `SKIP_NOTARIZE=true`). The version is stamped with `npm version --no-git-tag-version`, so nothing is committed.
  - Then it creates the tag `v<version>` and the GitHub release with generated notes.
- Upstream's `Desktop Release` and `Repository Guard` should be disabled in the fork's Actions tab (UI only, no file change).

Verified locally: both YAML files parse, and `tsc`, `check:icons` pass. Nothing has run on GitHub yet.

### CI test failures (2026-12-08)
- First CI run (Node 22): 1 test failed and 2 were skipped. The failing test's name was not visible; GitHub logs need sign-in and `gh` is not installed here.
- Added `.github/scripts/gh-annotations.mjs`, a `node --test` reporter. It prints failures as error annotations (readable at `/repos/<repo>/check-runs/<job>/annotations` without auth), grouped by file and error. Both workflows call `node --test` directly with the spec reporter plus this one. `actions/checkout` and `setup-node` moved to v5.
- A Node 24 run (`d7567cd`) gave 75 failures. The fx parity tests (deband, fakeDiagnostic, filmEmulation, lensPhysics, opticsLab, photorealizer) use `new Float32Array(readFileSync(f).buffer.slice(0))`. From Node 24 the Buffer's ArrayBuffer can be larger than the file, so 16384 floats are compared with 3840. This also explains most of the "81 known Windows failures" locally (Node 26). The only truly Windows-specific ones are `electron/ofx/ofxHostClient.test.js` (6) and `electron/sound/mixdown.test.js` (1).
- CI is back on Node 22, like upstream, so those upstream test files stay untouched. The real fix would be `buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)` in the six files; it could go upstream as a PR.
- **Optional pending task (user decision 2026-12-08: not now):** fix the Node 24+ Float32Array fixture reads in the six fx parity tests (see above), then move CI back to Node 24. Best sent upstream as a PR to avoid merge conflicts.
- CI on Node 22 (`22e3797`): only `src/services/burstCuts.test.ts` > "cut detection on a real H.264 burst video made with ffmpeg" fails, with 124 frames instead of 120. Probably the Linux ffmpeg-static duplicates frames for constant frame rate in MP4. Added `-fps_mode passthrough` to the test's encode and decode (upstream file, 2 lines). It passes locally (ffmpeg 6.1.1); not yet confirmed on CI.
- First Fork Release run (48142487205): the checks, Linux AppImage and Windows exe built fine. macOS was cancelled with "The configuration 'macos-14-arm64-us-default' is not supported" (runner image retired), so publish was skipped and no tag was created. Fix: `macos-15`, upload/download-artifact v5, and the matrix is built with `fromJSON` so the macOS job only exists when the input is ticked.
- Confirmed: CI is green on `e50800f` (type check, tests, icons, web build). The audit step still reports advisories, but only as an annotation. Next: try a first Fork Release (not run yet).

## Read-only scene script panel in Storyboard (branch `feat/scene-script-panel`, 2026-12-08, committed, not pushed)
- New `src/components/storyboard/SceneScriptPanel.tsx`: "Scene n of total", the slugline as a monospace heading, and the scene text in a `<pre>` (plain text, never markup). It has Copy, and "Show all / Collapse" only for long scenes (over 18 lines or 1600 chars, otherwise no 40vh cap). The expanded state resets when the scene changes.
- Hidden in the whole-script view and when the script has no real headings (the "SCENE 1" fallback). A scene number without a heading (e.g. Scene Wall mapping) shows "This scene number has no matching heading in the script."
- Pure helpers with a test in `sceneScriptText.ts`: `sceneBodyWithoutSlugline` (drops a first line repeating the slugline) and `blockHasHeading`.
- `ProjectHubWorkspace.tsx`: +3 lines (the import and `<SceneScriptPanel sceneNumber={effectiveSceneNumber} blocks={scriptSceneBlocks} />` right before the "Insert after" panel). Props differ from the brief (`blocks` instead of slugline/text/total), so the lookup lives in the component and the hub diff stays smaller.
- E2E (Electron, seeded 3-scene script and shots in scenes 1, 2 and 7):
  - The panel sits above "Insert after"; the indentation is kept and the slugline is not repeated.
  - `<b>` is shown as literal text.
  - The long scene is clipped, and Show all expands it.
  - Sc 7 shows the note; All hides the panel.
  - Script edits update the panel live.
  - Copy puts the slugline and text on the clipboard.
- Checks: tsc OK, new tests 3/3; full suite 1297 pass / 81 known failures (Node 26 fixture reads and Windows-only). There is no lint script in package.json.

## Library video → shot take (branch `feat/library-video-to-shot`, 2026-12-08, committed, not pushed)
- `withVideoVersion` moved from `projectAgentTools.ts` to `src/utils/shotTakes.ts` (exported; the agent tool imports it). Also in that file:
  - `libraryVideoDurability(url, hasFolder)`: keep (file:// or a path) / copy (blob:, data:, http(s): with a folder) / warn (no folder);
  - `aspectRatioValue` and `aspectMismatchWarning` (over 3 % off);
  - `attachLibraryTake`: withVideoVersion plus an `analysisNotes` provenance note, "Take vN attached from the Library: "name"". There is no new schema field.
- New `src/components/filming/LibraryVideoPicker.tsx`: an opaque modal (inline background, see the theme pitfall). It lists the Library videos with muted metadata previews that play on hover, the name, duration, size and generatedBy/source. It has a filter and the empty state.
- New `src/components/filming/AttachLibraryVideo.tsx`: the "Use video from Library…" button, in two variants (overlay on the player, or under Film Shot when the shot has no take). It copies blob:, data: and remote URLs with `collectMediaIntoProject` before attaching; with no folder it attaches as is and warns. It also warns about aspect-ratio mismatch and a missing frame (never blocking). The notice lives in a module-level store, so it survives the empty→overlay button swap.
- `ProjectHubWorkspace.tsx`: +15 lines (imports, a `renderLibraryVideoButton(shot, variant)` helper next to `resolveShotStartFrameUrl`, and two render calls in the Filming shot card). The Advanced window does not show takes, so no button there.
- E2E (Electron, with a real project folder opened via `onOpenRecentProject`; Library seeded with blob videos served from `node_modules/.e2e/`):
  - The picker lists only the videos (the image is excluded), and the filter works.
  - The wide clip on 1.1 is copied to `media/videos/…_2.mp4`, selected and playable, and the notice shows.
  - The tall clip via the overlay: take v2 with the aspect warning. The prev arrow goes back to v1.
  - 1.2 with no frame: the "no frame" warning.
  - After saving and reloading the project, all takes load and play, and the notes are kept.
  - "Export to Timeline" (rough cut) opens Edit with both shots on their selected takes.
- Checks: tsc OK, new tests 4/4; full suite 1301 pass / 81 known failures. There is no lint script.
- Follow-ups: drag-and-drop from the Library onto a shot. Attaching the same Library item twice copies the file twice; it could reuse an earlier copy. After reload, `videoUrl` points to `storyboards/shot_NN_video.*` (the existing save behaviour for every take) rather than to the matching `videoVersions` entry.

## Upstream sync (2026-12-08)
- `git merge upstream/main` brought 3 commits: timeline track move, multi-clip selection, one undo step per gesture (`d18345d`). No conflicts. tsc OK; tests 1307 pass / 81 known failures.

## Runway offline contract tests (branch `test/runway-contract`, 2026-12-08, committed, not pushed)
- Spec vendored in `src/services/__fixtures__/runway-openapi.json`. Refresh with `node scripts/update-runway-spec.mjs`, which prints added or removed variants and changed fields; `--check` compares without writing.
- Build/send split, with no behaviour change:
  - New `src/services/runwayVideoOptions.ts`: model ids, aspect, duration and resolution tables, draft/audio helpers, `buildRunwayGenerateInput` (the UI settings → request input mapping that was inline in `generateRunwayVideo`), and the draft-id helpers. `runwayVideoModels.ts` re-exports it, so no importer changed.
  - `runwayService.ts`: new pure `buildRunwayVideoRequestFromInput`, `buildRunwayRubyRequest`, `buildRunwayDraftEnhanceRequest` and `buildRunwayVoicePreviewBody`, used by the senders. Imports now use `.ts` and `import type`, and `usageTracker.ts` uses `import type`, so Node can load them.
- devDependencies: `ajv@^8.20.0` and `ajv-formats@^3.0.1` (already installed transitively; package.json gets 2 lines, upstream order kept).
- `src/services/runwayContract.test.ts`: the matrix comes from the editor's tables (models × aspects × durations × priced resolutions × draft × audio × image mode × start/end × refs 0/1/cap × prompt text/empty/max). Every built body is validated with Ajv 2020 against the model's variant.
  - Bodies validated per model: gen4.5 72, seedance2_5 6912, kling_4 660, hailuo3 288, wan3 2016, wan3_prime 2016. Plus TTS 800, Ruby 12, voices and preview, and the draft enhance.
  - Result: **0 invalid**. A sanity test proves the validator rejects bad bodies.
  - Builder refusals: an empty prompt where the model needs one (gen4.5, hailuo3, wan3*, and Seedance in references mode).
  - Info only: schema durations the UI does not offer (e.g. Seedance 11, 13…; Kling 7, 9…).
- Cross-field rules R1–R10 are encoded and quoted at the top of the test.
- `src/services/runwayTaskFlow.test.ts`: one fake fetch with mocked timers covers PENDING→RUNNING→SUCCEEDED, the draft id and enhance body, THROTTLED, FAILED, HTTP 400, timeout (240 polls), no key, invalid input, and the browser proxy path.
  - Two real bugs are marked `todo`: `waitForRunwayTask` says "Runway Ruby failed …" for every model, and the timeout says "the HDR conversion".
  - ProjectHub's inline take/runwayDrafts write-back is not unit-tested; the test covers `runwayDraftTaskId` and `withVideoVersion`.
- `scripts/runway-smoke.mjs`: dry run by default. Spending needs `--confirm-spend --max-credits N` and aborts before sending if over the cap; it refuses under CI and reads `GET /v1/organization` before and after. The current plan is about 227 credits for all families plus TTS.
- Checks: tsc OK; full suite 1324 pass / 81 known failures / 2 todo. There is no lint script.

## Runway task messages say what was running (branch `fix/runway-task-errors`, 2026-12-08)
- `waitForRunwayTask` takes a `label` naming the exact operation. Its status lines and errors start with that label. The hard-coded "Runway Ruby" and "HDR conversion" text and the callers' `.replace('Runway Ruby', …)` hacks are gone.
- Labels:
  - Video: `runwayVideoTaskLabel`, e.g. "Runway Seedance 2.5 image-to-video (720p, 5 s)" or "… text-to-video (draft 480p, 5 s)".
  - Ruby: `runwayRubyTaskLabel`, e.g. "Runway Ruby HDR conversion (HDR10) of clip.mp4".
  - Enhance: "Runway Seedance 2.5 draft enhancement to 1080p (5 s, draft task …)".
  - Speech: "<caller label> (Runway text-to-speech, <model>, N characters)".
- Messages:
  - FAILED: `<label> failed on Runway: <failure> [<failureCode>] (task <id>).`
  - CANCELLED: `<label> was cancelled on Runway (task <id>).`
  - Timeout: `<label> did not finish within 20 min (last status: running, task <id>). It may still finish on Runway: check the dashboard before retrying, so you don't pay twice.`
  - A failed poll: `<label>: could not check task <id> …`.
  - Submit errors: `<label> was not started. Runway API error: …`. The new `submitRunwayTask` helper is used by every sender.
  - Statuses: queued / waiting for a free Runway slot / running N%.
  - "Finished without output" errors also name the label and the task id.
- Tests: the 2 `todo` tests in `runwayTaskFlow.test.ts` are now real assertions (exact FAILED text with the code, timeout without HDR/Ruby). Added tests for status lines (PENDING/THROTTLED on a draft), CANCELLED, a failed enhancement, and the submit-error prefix.
- Checks:
  - Runway tests: 20/20 pass.
  - `tsc -p tsconfig.build.json`: 0 errors.
  - Full suite: 1327 pass / 81 known failures (none Runway) / 1 skipped / 0 todo.

## Storyboard shot actions below the frame (branch `fix/storyboard-shot-actions`, 2026-12-08)
- Problem: hovering a shot frame showed a stack of 8 buttons on top of the image. With an image they overflowed the frame, and the top one (Generate / Regenerate) was cut off.
- Removed the hover overlay. New `src/components/storyboard/ShotFrameActions.tsx` is an always-visible bar under the frame:
  - Buttons: Generate shot / Regenerate (only when `canGenerateStoryboard`), Upload frame, Library.
  - A "⋯" menu (aria menu, closes on outside click, Escape or selection; opaque inline background because of the `.project-hub` theme) holds Sketch layout / Edit sketch, Full view, Download (a link), Inpaint shot and Relight. Full view, Download, Inpaint and Relight are disabled when there is no frame.
  - The bar is disabled while the shot is generating, and hidden while sketching (the sketch canvas has its own Done).
- The badges on the frame (Angle, Compare, versions, End Frame) are unchanged.
- E2E (Electron + CDP, project `avpe-e2e-project`, shot with a frame): no hover overlay left, the bar shows "Regenerate | Upload frame | Library | ⋯", the menu lists the 5 items, Escape and outside click close it, and Full view opens. Screenshots are in the session scratchpad.
- Checks: `tsc -p tsconfig.build.json` 0 errors; full suite 1327 pass / 81 known failures / 1 skipped.

## Shot editing: stable numbers, delete, move (branch `feat/shot-editing`, 2026-12-08)
- Findings from exploring the code (before this change):
  - Director replaces every shot of the scenes it covers, dropping their frames, versions and takes. It asks for confirmation only when a replaced shot has `imageUrl`/`videoUrl`.
  - "Fill scene with Burst Frame" only fills frames or appends shots, and keeps old frames in versions.
  - Burst Frame writes a prompt onto one shot.
  - Generate All Shots does not change the list.
  - The UI had no delete, move or reorder. Only the agent tools `project_delete_shots`, `project_upsert_shots` and `project_renumber_shots` could do that.
  - "Insert after" renumbered every shot 1..N.
- Rule now: the internal number `shot.shot` is a stable id and is never renumbered by the UI. Saved frame paths, review notes, Scene Wall links and Kling slots point at it. The visible label "scene.position" (`sceneShotNumber`/`shotLabel`) is recomputed for every scene an edit touches.
- New `src/utils/shotEditing.ts` (+ 10 tests):
  - `relabelScenes`, `deleteShots` (also empties Kling `multiFrameShotNumbers` slots that pointed at the deleted shot), `moveShotToScene` (appends at the end), `moveShotWithinScene` (swaps with the neighbour), `scenePosition`, `insertShotAfter` (next free number, half-step position, then relabel).
- Storyboard "⋯" menu (`ShotFrameActions` gained submenus, separators and a danger style):
  - Move earlier in scene / Move later in scene.
  - Move to scene… (submenu of the project's scenes; the current scene is disabled).
  - Delete shot, with a confirm that counts frames and takes.
  - All four are disabled while the shot renders (`isGenerating`, `isFilming`, `isAngleGenerating`).
  - On delete, focus, inpaint, angle and the insert-after anchor move to a neighbour.
- "Insert after" now uses `insertShotAfter`. Its neighbours come from screen order, the dropdown lists screen order, and the new shot gets focus.
- Screen order everywhere it matters: the Storyboard/Filming grid (`filteredPersonaShots`), the PDF export, Export to Timeline (clip names now use the label) and the Kling multi-frame source list.
  - Needed because the collaborative snapshot round-trip (`toProjectSnapshot`) sorts `shotPrompts` by number.
- **Pre-existing bug found, not fixed:** Undo never works for shot edits in a project that has a path or name.
  - Cause: `projectRealtimeId` is always set, so the local collaborative doc session runs. Every local change comes back through `onSnapshotChange`, which calls `resetShotPrompts` and wipes the shot history.
  - Verified in E2E: after any `setShotPrompts` the history has past=0 and the Undo button stays disabled.
  - The delete confirm therefore says "This cannot be undone".
- E2E (Electron + CDP, 6 shots in 3 scenes):
  - Move earlier, earlier disabled on the first shot, and move later: OK.
  - Move to scene 3: lands as 3.2 and keeps focus.
  - Delete 2.1: the remaining shots keep their numbers, scene 2 is relabelled, and focus moves to the neighbour.
  - The insert-after dropdown is in screen order.
  - Screenshot: scratchpad `shot-edit-submenu.png`.
- Checks: `tsc -p tsconfig.build.json` 0 errors; full suite 1337 pass / 81 known failures / 1 skipped.

## Undo for shot edits (branch `fix/shot-undo`, 2026-12-08)
- Cause: `createCollaborativeProjectSession` emitted a snapshot on every Yjs `update`, including our own `syncLocalSnapshot`/`seed` writes. The app got its own edit back, sorted by shot number and normalised. The JSON differed from local state, so `onSnapshotChange` ran `resetShotPrompts` (and `resetTimelineClips`), and the history was wiped after every change.
  - This hit every project with a path or name, because `projectRealtimeId` is always set and the local doc session always runs.
- Fix (`collaborativeProjectService.ts`): `handleDocChange` ignores transactions whose origin is in `LOCAL_ORIGINS` ('seed', 'replace'). Remote changes still arrive with the provider as origin and are still applied (they still reset history, on purpose: undo must not revert a collaborator's edit).
- Also likely fixes the same wipe of timeline clip undo history. Only shots were verified.
- New `collaborativeProjectService.test.ts`: our own writes are not echoed (this test fails without the fix), and a peer's Yjs update is reported.
- The delete-shot confirm says "Undo (Ctrl+Z) brings it back" again.
- E2E (Electron + CDP): delete 2.1 enables Undo, which stays enabled after 2 s; Ctrl+Z restores the shot; move to scene then the Undo button restores; Ctrl+Shift+Z redoes.
- Checks: `tsc -p tsconfig.build.json` 0 errors; full suite 1339 pass / 81 known failures / 1 skipped.
- Next (user's request): merge several selected shots into one (multi-select), not "merge with next".

## Merge several shots (branch `feat/shot-merge`, 2026-12-08)
- Storyboard grid multi-selection: Ctrl/⌘ + click toggles (starting a selection includes the focused shot); Shift + click selects the visible range from the anchor; a plain click clears it and focuses. Selected tiles get an amber ring and a ✓ (`.shot-tile--selected`, `.shot-tile__check` in `index.css`).
- A bar above the grid shows a tip, or "N shots selected · labels · Merge N shots… · Clear". Merge needs 2+ shots and is disabled while any of them renders. The selection drops shots that no longer exist.
- `MergeShotsDialog.tsx` (opaque inline background):
  - Lists the shots with frame/take counts and explains what happens.
  - When the shots span several scenes, it shows an amber warning with a scene picker (scenes of the selection; default: the first shot's scene) and says whether the merged shot keeps its place or moves to the end of the chosen scene.
- `shotEditing.ts`: `planShotMerge` (the first in screen order survives, whatever the click order) and `mergeShots(shots, numbers, targetScene?)`:
  - Description, prompt, voiceover and motion prompt are joined in order with blank lines.
  - Characters, products and visual triggers are unioned. `contextReferences` are deduplicated by id.
  - Every frame version and video take becomes a version. The surviving shot keeps its selection; if it had none, the first available is used.
  - Runway drafts and video reviews are concatenated. The note "Merged from shots …" is added.
  - The other shots are removed without renumbering. Kling slots pointing at them now point at the merged shot.
  - Touched scenes are relabelled.
- Tests: 5 new merge tests (15 in `shotEditing.test.ts`).
- E2E (Electron + CDP, 6 shots in 3 scenes):
  - Ctrl + click → 2 selected; Shift + click → range 1.2–2.2.
  - The dialog lists 4 shots and warns about 2 scenes; choosing Scene 2 says "moves to the end of Scene 2".
  - Merge → 1.1:A 2.1:B 3.1:F. The merged shot has 4 frames and a joined description; Ctrl+Z restores all 6.
  - Screenshot: scratchpad `merge-dialog.png`.
  - Note: one run hung while awaiting `onOpenRecentProject` in the setup script; running the setup steps separately worked. Not related to this change.
- Checks: `tsc -p tsconfig.build.json` 0 errors; full suite 1344 pass / 81 known failures / 1 skipped.

## Shot numbers never reused; every take saved as the shot's own file (branch `feat/shot-merge`, 2026-12-08)
- Why: files are named by shot number (`shot_NN_image_vK`, `shot_NN_video`), and producers gave new shots "max + 1". After deleting or merging the highest shot, the next new shot reused its number. A save could then overwrite files still used by a merged shot or needed by Undo, and stale reviews, Scene Wall links or Kling slots would attach to the wrong shot.
  - The user chose this over renumbering and renaming files on merge (which breaks Undo and references).
- 1) Counter:
  - `reissueRetiredShotNumbers(prev, next, highest)` in `shotEditing.ts` (+4 tests): a shot whose number is not in `prev` but ≤ the highest ever used, or a duplicate, gets highest + 1, …
  - App wraps the history setter (`setShotPromptsInHistory` → `setShotPromptsWithHistory`), so every edit path is covered: UI, agent tools, Scene Map, Director, Burst, Insert after. Undo and resets do not go through it, so a restored shot keeps its number.
  - `highestShotNumberRef` follows every list. It is saved as `projectHub.lastShotNumber`, loaded on open and reset on a new project.
  - Consequence: a Director run from scratch after deleting everything starts after the old highest number. Visible labels stay "scene.position".
- 2) Takes on disk (`projectService.ts`):
  - When a shot has `videoVersions`, each take is saved as `media/videos/storyboards/shot_NN_video_vK` (`videoVersionPaths`). `videoPath` is the selected one, and on load `videoVersions` is rebuilt from the paths.
  - Before this, only the selected take was saved; the others stayed as raw (often blob:) URLs and were lost on reopen.
  - A take whose file:// URL already is its slot is neither read nor written again.
  - A shot with only a `videoUrl` keeps the old `shot_NN_video` path.
  - Saved `imagePath`, `imageVersionPaths`, `videoPath` and `videoVersionPaths` carried in a loaded shot are dropped before recomputing, so frames or takes removed since the last load do not come back.
- E2E (Electron + CDP, project `avpe-e2e-project`):
  - Merged a shot with 1 take into one with 2 → 3 takes.
  - Deleted the highest shot, then a "max + 1" producer → it got a fresh number (7, because this project had used 6 before).
  - Save → `shot_01_video_v1..v3.mp4` on disk and `lastShotNumber` 7.
  - Reopen → the 3 takes are restored as file URLs and are playable; a shot added as 5 became 8.
  - Second save → the `shot_01_video_v*` modification times are unchanged (not rewritten).
- Checks: `tsc -p tsconfig.build.json` 0 errors; full suite 1348 pass / 81 known failures / 1 skipped.

## Merge of `fix/take-files` into main (2026-12-09, local, not pushed)
- One conflict, in `src/types.ts` `ShotPrompt`: main had added `runwayPendingTasks` and the branch added `lastTakeFileNumber`. Kept both.
- Checks: `tsc -p tsconfig.build.json` 0 errors; `npm test` 1469 tests, 1387 pass, 81 known failures, 1 skipped. None of the failures are in the save, take or shot-editing tests.
- The user tests locally before the push.

## Filming Advanced window above the phase bar; Library can import media (main, 2026-12-10, local, not pushed)
- Advanced window under the bar:
  - The Filming → Advanced window (`ShotAdvancedWindow`, `fixed z-[200]`) was rendered inside the shot card. Its stacking context sat below the sticky Principal Photography `.phase-bar` (z-index 20), so the bar covered the window.
  - It is now rendered on `document.body` with `createPortal`.
  - E2E (sticky bar overlapping the window): all 9 sampled points over the overlap hit the window, and its parent is `<body>`.
- Library import:
  - The Library (`AssetLibraryWorkspace`) had no way to import files; "Import pack" only takes pack manifests (JSON).
  - New "Import media" button in the toolbar, plus drag and drop onto the grid (with a highlight, `.lib-content--drop`). Both go through App `handleAddMedia`, the same import as the Edit media bin: project media, desktop proxy for heavy video, duration and waveform.
  - Prop `onImportFiles`. The empty-state text mentions it.
  - E2E: imported `my-clip.mp4` through the file input → the count went from 9 to 10, shown as Video / upload.
- The S/M/L size control is hidden in narrow windows. That was already the case and is not part of this change.
- E2E harness note: `onOpenRecentProject` takes a path string. Passing the recent-project object raised a blocking `alert`, which froze every CDP call (this was the earlier "hang").
- Checks: tsc 0 errors; npm test 1387 pass / 81 known failures / 1 skipped.

## Filming in three bands; Project uses the full window width (main, 2026-12-10, local, not pushed)
- Filming layout:
  - The shot panel was a 28rem side column next to the shot grid, and CSS forced the shot card (storyboard | details | take) into a single column. Once a shot had a video, the take ended up squeezed into a narrow strip.
  - Filming (`shot-page--filming`) is now three bands:
    - Principal Photography;
    - a full-width "Shots" box (`data-testid=filming-shots`) whose grid is at most 4 rows tall and scrolls inside;
    - the shot panel at full width.
  - New `src/components/filming/RowLimitedGrid.tsx` measures the first tile with a ResizeObserver, so the 4-row limit follows the tile size. It also scrolls the focused shot into view.
  - With fewer than 4 rows the box is only as tall as its shots (max-height, not a fixed height), so no empty space.
  - The shot card is full width:
    - ≥1700px: storyboard 30% | controls | take, in three columns;
    - 768–1699px: storyboard and take side by side, controls below at full width (CSS grid with `display: contents` on the middle wrapper, no JSX change);
    - videos use `object-fit: contain`.
  - Storyboard keeps its old layout, because every rule is scoped to `--filming`.
- Project width: `.project-hub__inner` had `max-width: 96rem` and centred itself. The cap is removed, so Project fills the window like Timeline.
- E2E checked at 2560, 1440 and 1100px (shot with a take, shot without one; max-height 555px = 4 × 129px tile + gaps). tsc 0 errors; npm test 1387 pass / 81 known failures / 1 skipped.

## Fix: ResizeObserver loop on opening a project (main, 2026-12-10, local, not pushed)
- User report: opening their project (39 shots), the app flickered and then showed "Renderer error: ResizeObserver loop completed with undelivered notifications".
- Cause:
  - `RowLimitedGrid` observed the grid itself and wrote the grid's `maxHeight` inside the observer callback. That resized the observed element in the same frame. In addition, the inner scrollbar appearing changed the tile width, then the tile height, then the max-height, in a loop.
  - The old code also measured badly: in a 40-shot copy, max-height came out as 1892px instead of about 540px.
- Fix:
  - Observe only the first tile. Write `maxHeight` in the next `requestAnimationFrame`, and only when the value changes.
  - `scrollbar-gutter: stable` on the Filming grid, so the scrollbar no longer changes tile width.
- Hardening (`src/index.tsx`): the global `error` handler replaced the whole app with the fatal overlay for any window error. The ResizeObserver loop warning is benign (the browser delivers the notifications next frame), so it is now logged with `console.warn` and no longer kills the app. Real errors (with `event.error`) still show the overlay.
- E2E:
  - Copy of the E2E project with 40 shots (`$TEMP/avpe-e2e-many`): grid 547px tall, 4 rows, scrolls inside.
  - Width sweep from 900 to 2400px in 37px steps: no window errors and no ResizeObserver messages.
  - A synthetic ResizeObserver `ErrorEvent` no longer shows the overlay; the app stays alive.
- Checks: tsc 0 errors; npm test 1387 pass / 81 known failures / 1 skipped.

## Decision: Library takes keep their own file (2026-12-10)
- The user attached two Library videos to shot 39. Both takes were saved as their existing `media/videos/<original name>` files, which the Library items also use, and not as `storyboards/shot_39_video_vK`. This is the `fix/take-files` rule: a take that is already a project file stays where it is.
- The user decided to keep this. Videos must not be duplicated on disk just to give them per-shot names.
- Only new take data (remote, blob: or data: URLs) gets a `shot_NN_video_vK` file.
- Saving never deletes, so files from earlier attempts stay in the folder; for example `cassandra_natalia_mp4_library_collect_….mp4`, which nothing references.

## Storyboard "Add Extra Shot" positions; Filming 3 rows, one shot-panel layout (main, 2026-12-10, local, not pushed)
- User feedback:
  - The "Insert after" combo should always be usable, with only "Add Extra Shot" needing a description.
  - A scene tab should offer only that scene's shots.
  - There was no way to insert a shot first.
- The combo is now "Insert" (`data-testid=extra-shot-position`):
  - Positions come from `insertPositionGroups` (`shotEditing.ts`): "At the start of Scene N" plus "After shot N.M" for each shot. Under "All" they are grouped per scene (`<optgroup>`); in a scene tab only that scene is listed, even when it is empty. Shots without a scene get only "after" options.
  - Values are `start:<scene>` or `after:<shot>`.
  - New `insertShotAt` puts a start insert at position 0.5 and then relabels.
  - The state is `extraShotPosition`. A stale or empty value falls back to "after the focused shot", otherwise the last option.
  - Delete and merge keep the place (after the previous shot in the scene, or the scene start).
  - The generation context for a start insert is the shot before in screen order plus the first shot of the scene.
  - Button (`data-testid=add-extra-shot`): disabled with the title "Describe the extra shot first".
- The user's "combo unusable until a description is typed" could not be reproduced: in E2E the old select opened and changed with mouse and keys. Found and removed a related bug: an effect clamped the select value to `shotPrompts.length`, which was wrong since shot numbers became stable ids.
- Filming:
  - The Shots box is limited to 3 rows.
  - The shot panel always uses storyboard | take on top with the controls below at full width (from 768px); the 3-column layout for wide screens is removed.
- Tests: 4 new tests in `shotEditing.test.ts` (groups for All, a scene tab and an empty scene; round-trip; start insert; after delegates). tsc 0 errors; npm test 1391 pass / 81 known failures / 1 skipped.
- E2E:
  - All shows 2 groups with start options; Sc2 lists only its own options.
  - The value changes with an empty description (real mouse and arrow keys); the button stays disabled with its title.
  - Filming at 2560px: storyboard and take side by side, grid max-height 455px = 3 rows.
- Harness notes:
  - The E2E profile reopens its last project on start. If that folder is gone, an `alert` blocks every CDP call. Recreate it, or stub `alert` before opening.
  - An earlier `sed` on `rows={4}` also hit a persona textarea; it was restored, and only the RowLimitedGrid prop changed.

## Text fields dead after a native confirm (Windows + Electron) (main, 2026-12-10, local, not pushed)
- User report: in Storyboard, after the shot tests, they could neither type in the extra-shot textarea nor open the position combo.
- Not reproduced in dev:
  - With a temporary copy of the user's project (39 shots, deleted afterwards), real CDP mouse and keyboard input typed into the textarea and changed the combo.
  - CDP input bypasses OS focus, so it cannot show this bug.
- Likely cause: the known Electron bug on Windows. After a native `alert`/`confirm`/`prompt`, the page still looks focused, but inputs no longer take the caret or keys until the window is blurred and focused again. Step 4 of the test plan starts with "Delete shot" → `confirm`.
- Fix:
  - `ipcMain.on('window:refocus')` in `electron/main.js` does `win.blur(); win.focus(); webContents.focus()`.
  - Preload exposes `window.electron.window.refocus`.
  - `src/index.tsx` wraps `window.alert`, `confirm` and `prompt` so every one refocuses when it closes; this covers all 24 call sites.
  - E2E: the bridge exists, the three functions are wrapped, and calling it raises no error.
- Pending: the user to confirm on their build. Diagnostic: Alt+Tab away and back; if the fields work again, it was this bug.
- Checks: tsc 0 errors; npm test 1391 pass / 81 known failures / 1 skipped.
- Confirmed by the user (2026-12-11): on the old build, Alt+Tab brought the fields back. The dialog that triggered it was the one shown on opening the project. With the new build it no longer happens.

## Current request and investigation: external code review backlog (2026-12-11)

The user pasted an independent review of `main` at `8c99c7f`. We will go through the items one at a time, with the user, in the order below.
- **Status of every item: NOT verified by us yet.** The reviewer says each is "verified" (10 reproduction tests, or a code trace). Its repro file (`review-repros.test.ts`) is on the reviewer's Linux machine and is not in this repo.
- **For each item:** reproduce it here, ideally as a failing test, then fix it, then mark it done in this list with the commit.
- **Line numbers** are the reviewer's, at `8c99c7f`.

Reviewer's environment and side notes:
- On Linux: tsc 0 errors, `npm test` 1471 pass / 0 fail / 2 skipped, `build:web` OK. Our 81 failures are Windows/Node 26-specific.
- `fork/fix/take-files` is already merged (`4bf1129`); the stale remote branch can be deleted.

### High
1. [x] **Merge drops paid Runway tasks.** **DONE 2026-12-11, see "Review #1" below.** `mergeShots` (`src/utils/shotEditing.ts` ~213-238) spreads the base shot. It never merges `runwayPendingTasks` (or `filmingReferences`) from the shots it removes, so a pending paid task becomes uncollectable. Fix:
   - concatenate the tasks, deduplicated by `taskId`;
   - union `filmingReferences` by URL;
   - make `handleDeleteShot` warn or block when the shot has pending Runway tasks.
2. [x] **Filming continuity auto-refine loses a paid attempt.** **DONE 2026-12-11, see "Review #2" below.** `ProjectHubWorkspace.tsx` ~13666-13836: `runTrackedRunwayTask` calls `forget()` as soon as attempt 1 finishes and keeps the video only in the local `attemptResults`. If attempt 2 throws, the catch discards `attemptResults`. Fix: attach each finished attempt to the shot (and drop its pending entry in the same update) before the next pass, or keep the results in catch/finally.
3. [x] **Save races and Save As** (`App.tsx` ~3399-3572): **DONE 2026-12-11, see "Review #3" below.**
   - A. Manual save and autosave can run at the same time. They pick the same `shot_NN_video_vK` names and race on `project.json` and its `.tmp`.
   - B. "Save as" calls `setProjectPath` before the save succeeds. A failed or cancelled save leaves the path pointing at the new empty folder, and autosave then writes there.
   - C. While `TakeSaveFailuresDialog` is open, a Runway completion updates the shots, but confirming writes the stale snapshot.
   - Fix: one ref-backed save lock or queue; set the path only after success; rebuild or check the snapshot after the dialog.
4. [x] **Re-film or draft upscale drops the shown take of upstream-saved projects.** **DONE 2026-12-11, see "Review #4" below.** `ProjectHubWorkspace.tsx` ~13747-13752 and ~13881-13889 copy `[...entry.videoVersions]` instead of using `takesOf(entry)` / `withVideoVersion`. A `videoUrl` that is not in `videoVersions` is lost.
5. [x] **A naming template without `{type}` lets `motionReferenceUrl` overwrite a kept take.** **DONE 2026-12-11, see "Review #5" below.** `projectService.ts` ~1062-1068, ~1197-1203, ~1260-1274: `reservedTakePaths` are never added to `usedPaths`. Fix: seed `usedPaths` with them.
6. [x] **A project folder with `#` (or `?`) breaks `file://` URLs.** **DONE 2026-12-12, see "Review #6" below.** `toFileUrl` (`projectService.ts` ~495-501, ~256-263) uses `encodeURI`, which does not encode `#`, so `new URL` cuts the path there. Main uses `pathToFileURL` (`%23`), so main and renderer disagree. Fix: encode each segment with `encodeURIComponent`; handle UNC paths. **This also applies to the user's real folders**: check whether any path has `#`.

### Medium
7. [x] **The Video workspace does not track pending Runway tasks.** **DONE 2026-12-12, see "Review #7" below.** `useRunwayVideo.ts` ~76-91 and `runwayVideoModels.ts` ~85-86: no `onTaskStarted` and no stored `taskId`. The timeout message says "collect it later from the shot", but there is no shot there. Fix: persist the pending tasks and show a Collect/Forget banner.
8. [x] **Storyboard `imageVersions` overwrite older versions on disk after Undo.** **DONE 2026-12-12 (overwrite fixed; abort-on-unreadable only partly), see "Review #8" below.** `projectService.ts` ~1112-1136: after `[v1,v2]` → undo v2 → v3, the file `shot_01_image_v2` becomes v3. Fix: the same keep-in-place rule and per-shot counter as takes. Also, one unreadable image, reference or frame aborts the whole save (takes are tolerant).
9. [x] **`filmingReferences` are not saved as project files.** **DONE 2026-12-12, see "Review #9" below.** Uploads stay as base64 `data:` inside `project.json`. Library picks keep absolute `file:///old-folder` or `blob:` URLs, which break on move or Save As. Fix: save them as files and resolve on load, like `contextReferences`.
10. [x] **A trailing slash in `folderPath` disables take deduplication.** **DONE 2026-12-12 (fixed by #6's `trimFolderPath`), see "Review #10" below.** `toFileUrl(folder, '')` keeps the `/`, so `projectRelativePath` returns null and every save duplicates the takes as `_v2`, `_v3`… (`projectService.ts` ~495-501, ~1058; `shotTakes.ts` ~175-183). Fix: strip trailing slashes.
11. [x] **Collect without a Runway key spins for 20 min.** **DONE 2026-12-12, see "Review #11" below.** `runwayService.ts` ~110-144, ~244-260: `isTransientRunwayError` treats every non-HTTP error as transient. Fix: check `hasRunwayApiKey()` first and throw `RunwayTaskStillRunningError`, so the task is kept; narrow "transient" to network errors and retryable HTTP statuses.
12. [x] **Credits charged on FAILED/CANCELLED tasks are not recorded.** **DONE 2026-12-12, see "Review #12" below.** `runwayService.ts` ~261-266 throws before `recordRunwayTaskUsage`. Fix: record usage when `cost.credits > 0`, then throw.
13. [x] **Undo/redo interferes with `runwayPendingTasks`.** **DONE 2026-12-12, see "Review #13" below.** `ProjectHubWorkspace.tsx` ~13823-13830: Undo during a run erases the pending task, and Undo after completion brings back a banner for a task already collected. Fix: update pending tasks outside the undo history.
14. [x] **Three shot-creation paths ignore the highest-ever number, and `highestShotNumberRef` lags a render.** **DONE 2026-12-12, see "Review #14" below.** The paths:
   - MCP `storyboard_burst_apply_stills` (`src/mcp/modules/storyboardBurstTools.ts` ~299);
   - Scene Map "Alle ins Storyboard" (`src/shotdesigner/ui/ScenePlanPanels.tsx` ~364-366);
   - Microdrama (`MicrodramaWorkspace.tsx` ~297-309).

   They report or link the retired number before App reissues it (a dangling Scene Map link). The ref (`App.tsx` ~1045-1059) is updated in an effect. Fix: pass the highest number to these callers, and update the ref synchronously inside `setShotPromptsWithHistory`.
15. [x] **Local agent writer** **DONE 2026-12-12 (Codex config isolation left open), see "Review #15" below.** (`electron/agent-writer.js` ~53-96, `electron/local-agents.js` ~183-185, ~314-318):
   - (a) There is no `initialize` timeout, so a hung `agy acp` holds 15 min and one of the two queue slots.
   - (b) `stop()` only sends SIGTERM. It needs SIGKILL, or `taskkill /T /F` on Windows for `.cmd` grandchildren, and it never rejects `pending`, so `cancelWrite` does not unblock.
   - (c) `rmSync(cwd)` right after SIGTERM fails with EBUSY on Windows and leaks `avpe-writer-*` temp folders; `dispose()` does not clean them either.
   - Text-only hardening, which matches the standing rule:
     - Claude Code adapter: also pass `persistSession: false` (otherwise every turn writes a session JSONL into `~/.claude/projects/`).
     - Codex adapter: read-only sandbox, but it still merges `~/.codex/config.toml`, so user MCP servers can run, and it can read files outside cwd.
   - Proposed fixes: a 15–30 s init timeout; `stop()` rejects pending, escalates the kill, and removes cwd on `close`; cleanup in `dispose()`.

### Low
16. [x] **DONE 2026-12-12 (see "Review #16")** `pendingTakeCount` is not refreshed on project load or switch (`App.tsx` ~3110-3223).
17. [x] **DONE 2026-12-12 (see "Review #17")** The Video workspace estimates MiniMax H3 too low: `estimateRunwayCost` is called without `imageCount` (`useRunwayVideo.ts` ~71).
18. [x] **DONE 2026-12-12 (see "Review #18")** Scoped storyboard regeneration passes only that scene's shots to the Scene Wall (`ProjectHubWorkspace.tsx` ~11177-11184).
19. [x] **DONE 2026-12-12 (see "Review #19")** Small leaks and polish:
   - `VoiceWorkspace.tsx` ~414: unrevoked `createObjectURL` on each play.
   - `characterVoiceService.ts` ~68: caches expiring Runway URLs when the copy fails, and stores UI sample MP3s in the project's `media/audio/`.
   - `window:refocus` (`electron/main.js` ~262-268) runs on every platform; gate it to `win32`.
   - `waitForRunwayVoice` (`runwayService.ts` ~539-549) has no transient retry.
   - `App.tsx` ~729 adds `runwayCreditCostRates` to loaded projects but not `runwayVideoCostRates`.

### Test gaps the reviewer noted (to grow as items are fixed)
- `projectServiceTakes.test.ts`: only POSIX paths. Add Windows drive paths, UNC, `#`, trailing slashes, naming templates, imageVersions, filmingReferences and concurrent saves.
- `runwayTaskFlow.test.ts`: covers the service in isolation and misses the workspace flows (auto-refine, merge, Video workspace, missing key, FAILED with credits).
- No tests for `electron/agent-writer.js` / `local-agents.js`, nor for App save/autosave/Save As, `TakeSaveFailuresDialog`, the voice UI, `ShotAdvancedWindow`, `AttachLibraryVideo` or `api/runway/proxy.js`.
- `runwayContract.test.ts` line ~123 hardcodes Filming's `10 - frames` cap instead of testing how the Video workspace builds its payload.

### Upstream PR candidates (reviewer's view; decide later, not part of the fixes)
- Ready-ish:
  - the collaborative undo fix (`8352624`);
  - the single-instance lock (`c255be6`) plus the dialog refocus (`81a94bb`, after gating it to win32);
  - stable shot numbers and shot editing (after #1 and #14);
  - non-overwriting take files (after #3, #5, #6 and #10);
  - Runway models, contract tests and task tracking;
  - the RowLimitedGrid fix;
  - the `burstCuts.test.ts` ffmpeg fix (`e50800f`).
- Fork-only: CI and release workflows, the handoff files, the Vercel `api/runway/proxy.js`, `agy acp`, and the layout tweaks (Filming bands, full-width Project) unless discussed upstream first.

### Review #1: merge kept paid Runway tasks (2026-12-11, main, local, not pushed)
- **Verified first** with failing tests in `shotEditing.test.ts`:
  - pending tasks `['a']` on shot 1 and `['b','a']` on shot 2 → after the merge, only `['a']` was left;
  - `filmingReferences` of the removed shot were also lost.
- **Real-world case:** a task the app stopped waiting for (20-min timeout, app closed). That shot is not busy, so it could be merged or deleted. A shot that is still filming cannot be merged or deleted (`isShotBusy`), so live generations were never at risk.
- **Fix in `mergeShots`:**
  - `runwayPendingTasks` of all parts are concatenated, deduplicated by `taskId`, and moved to the surviving shot. Its Filming banner (Collect/Forget) works there, because `handleCollectRunwayTask` uses the merged shot's number.
  - `filmingReferences` are unioned by URL. These are the explicit lists; a shot without a list uses automatic Concept references.
- **Delete:** when the shot has uncollected Runway tasks, the confirmation now adds a WARNING (already paid; collect first or merge instead). It warns rather than blocks.
- **Tests (3 new):**
  - merge keeps pending tasks;
  - merge keeps filming references;
  - in `runwayPendingTasks.test.ts`, merge then `applyCollectedRunwayTask`: the collected video becomes the shown take, the earlier take stays, nothing is left pending.
- **Checks:** tsc 0 errors; npm test 1394 pass / 81 known failures / 1 skipped. The delete warning text was not exercised in E2E (native confirm).

### Review #2: auto-refine keeps passes already rendered (2026-12-11, main, local, not pushed)
- **Verified by code trace** (the loop was inline in the 20k-line component and could not be tested as it was):
  - `renderVideoAttempt` → `runTrackedRunwayTask` calls `forget()` once a Runway task finishes; the video then lived only in the local `attemptResults`.
  - When pass 2 threw (moderation, timeout, network), the outer `catch` only cleared `isFilming`, so pass 1's video was lost.
  - This was not Runway-only: the paid pass 1 video was lost the same way with every provider (Veo, Kling, fal…).
- **Fix:**
  - The loop moved to `src/utils/filmingAttempts.ts` (`runFilmingAttempts`), with the same behaviour: prepare prompt → render → review → keep best (later wins ties) → refine (stops when aligned, at the last pass, when the refine says no retry or repeats the prompt, or on a refine error).
  - New rule: once one pass has a video, a failing render no longer throws. It returns the passes so far plus `failure` and `failedPass`. If pass 1 fails, it still throws as before.
  - `filmShot` commits the kept passes to the shot as usual (best one shown), then shows "continuity pass N failed (…). The K takes already rendered were kept on the shot."
  - If the failure is `RunwayTaskStillRunningError`, that pass's task stays pending to be collected (unchanged).
- **Tests:** 4 in `filmingAttempts.test.ts`:
  - pass 2 fails → take 1 kept, with `failedPass` 2;
  - pass 1 fails → throws;
  - 3 passes refine the prompt, best wins and ties go to the later one;
  - aligned or refine error → stops early.
- **Not changed here:** the take list still uses `[...entry.videoVersions]`. That is review #4.
- **Checks:** tsc 0 errors; npm test 1398 pass / 81 known failures / 1 skipped. No live generation was run.

### Review #3: one save at a time; Save As switches folder only on success (2026-12-11, main, local, not pushed)
- **Verified by code trace:**
  - `saveProjectAt` never checked `isAutoSaving`.
  - The autosave timer runs the `runAutoSave` from the render that scheduled it, so its `isProjectSaving` check read a stale `false` when a manual save started during the debounce.
  - Both write through the single fixed `project.json.tmp` and pick new take names from the same `lastTakeFileNumber`, so the two could collide.
  - Save As / first save called `setProjectPath(newFolder)` before writing: a failed or cancelled save (take dialog → Cancel) left the app on the new, half-written folder and autosaving there.
  - An autosave inside `minIntervalMs` returned without rescheduling, and changes made while a save ran (`scheduleAutoSave` skips while flags are up) were never autosaved.
- **Fix:**
  - New `src/utils/saveCoordinator.ts`:
    - `createSerialRunner` (a promise queue; a failure does not block the next; `isBusy`);
    - `changedSinceSnapshot` (identity diff).
  - App:
    - Every save (manual, Save As, autosave, agents through `saveProjectAtRef`) runs through `saveRunnerRef`. The folder picker runs before queueing.
    - Saves read `latestSaveStateRef` when their turn comes, not their render's closure. One shared `saveState` and `toSaveSnapshot` replace the two duplicated 25-field literals.
    - `setProjectPath` runs only after `saveProjectToFolder` succeeds.
    - The autosave is skipped while the runner is busy, and retried after `minIntervalMs` instead of being dropped.
    - After any save, if the state changed since it started, `resaveRequest` is bumped, and an effect schedules an autosave once the flags are down.
- **Tests:**
  - `saveCoordinator.test.ts`, 4 tests: order with 3 saves; a failure does not block and reaches its caller; `isBusy`; the diff.
  - tsc 0 errors; npm test 1402 pass / 81 known failures / 1 skipped.
- **E2E (partial):**
  - Logpoints on `saveProjectToFolder` in the E2E app; two `onSaveProject()` calls at once: start/write/done of the first, then the second (serial).
  - The same run on the old `App.tsx` did not complete (the harness lost the project after reload), so no live before/after comparison.
  - Save As failure was not tested live.
- **Harness note:** the profile's last-opened project was `$TEMP/avpe-user-copy` (deleted earlier); it was recreated as a copy of avpe-e2e-project so the app starts without the blocking alert.

### Review #4: re-film, upscale and take arrows keep the upstream shown take (2026-12-11, main, local, not pushed)
- **Verified by code trace.** Upstream projects keep the shown take in `videoUrl` only. Two places built the list from `[...entry.videoVersions]` and then replaced `videoUrl`, so the old take vanished from the shot and from the next save:
  - the filming commit (`filmShot`);
  - `handleUpscaleShotDraft`.
- **Also found:** the ‹ v › take arrows on the shot card walked only `videoVersions`, so one click dropped that take the same way.
- **Fix** (in `shotTakes.ts`):
  - `withVideoVersions(shot, urls, selected)`, built on `takesOf`, used by `filmShot`;
  - `handleUpscaleShotDraft` now uses `withVideoVersion`;
  - `shownTakeIndex` and `stepTake` drive the arrows (visible when `takesOf` has more than 1 take, label and disabled state from the shown index).
- **Left as is:**
  - `selectShotTake` and the comparison's "select best" set only `videoUrl`, and the index only when the URL is found. They lose nothing.
  - `projectService` save already merges `videoUrl`.
- **Tests:** 3 new in `shotTakes.test.ts` (16/16). tsc 0 errors; npm test 1405 pass / 81 known failures / 1 skipped. No live check (needs an upstream-saved project plus a generation).

### Review #5: kept take files are reserved before any other file is named (2026-12-11, main, local, not pushed)
- **Reproduced in a test:** template `{name}_v{version}`; save a take (`storyboards/shot_5_v1.mp4`), then add a motion reference and save. The motion ref rendered the same name and overwrote the take's bytes (the test read 9 instead of 1).
- **Cause:** `reservedTakePaths` were never in `usedPaths`, so `ensureUniquePath` handed the kept take's path to other files.
- **Fix** (`projectService.ts`):
  - The kept-take reservation now runs before anything is named.
  - `ensureUniquePath` treats reserved take paths as taken (`isPathTaken`).
  - `applyNamingTemplate` is split into `renderTemplatePath` + `ensureUniquePath`. New takes use the rendered path and move on to the next take number when it is taken, instead of getting a `_2` suffix.
- **Still possible:** a non-take file can still overwrite an unreferenced take file kept on disk for undo, as before. Non-take files rewrite their own path every save, so checking the disk would rename them each time.
- **Tests:** 1 new in `projectServiceTakes.test.ts` (10/10, plus Runway tasks 1/1). tsc 0 errors; npm test 1406 pass / 81 known failures / 1 skipped.

### Review #6: file:// URLs encode '#' and '?' like Electron main (2026-12-12, main, local, not pushed)
- **Reproduced in a test:** save, load, then save a project in `/Ep #1?draft`. Old code: the loaded take URL was cut at '#', so the take could not be read or recognised (the test fails).
- **Fix:**
  - New `src/utils/fileUrl.ts`:
    - `filePathToUrl` handles Windows drives, UNC and POSIX paths and encodes each segment exactly like Node's `pathToFileURL` (a test compares both on tricky names: # ? % [ ] ^ | ~ * spaces, accents, UNC);
    - `trimFolderPath`.
  - `projectService`:
    - `toFileUrl` uses them;
    - `fileUrlToPath` keeps the UNC host (it dropped `//server`).
  - `shotTakes.projectRelativePath` decodes each segment with `decodeURIComponent` (`decodeURI` leaves %23/%3F).
- **Left as is (follow-up):** other renderer builders still use `encodeURI`: `mediaBrowserModel.ts`, `setdesign/builderCommands.ts`, `mcp/modules/photoTools.ts`, `photoAiTools.ts`, `soundMediaTools.ts` / `mcp/mediaInput.ts` (raw paths). They are not the project save path.
- **#10 note:** `toFileUrl` now trims trailing slashes. A same-session test with `/pT/` passed even on old code, because the in-session take registry hides the problem; #10 needs a cross-session check.
- **Tests:** 4 in `fileUrl.test.ts`, plus 1 save/load test in `projectServiceTakes.test.ts` (fails on old code). tsc 0 errors; npm test 1411 pass / 81 known failures / 1 skipped.
- **Pending with the user:** do any real project folders contain '#' or '?'?

### Review #7: the Video workspace tracks its Runway tasks (2026-12-12, main, local, not pushed)
- **Verified by code trace:**
  - `useRunwayVideo.generate` and `enhanceDraft` passed no `onTaskStarted`, so a timed-out Runway task from Video was recorded nowhere.
  - The timeout message said "collect it later from the shot", but Video has no shot.
- **Fix:**
  - `utils/runwayPendingTasks.ts`:
    - new `trackRunwayTask(meta, run, {add, remove})` (the old `runTrackedRunwayTask` logic: add on start, remove on finish or definite failure, keep on `RunwayTaskStillRunningError`);
    - `withPendingTask` / `withoutPendingTask`.
    - ProjectHub's `runTrackedRunwayTask` now calls `trackRunwayTask`.
  - Project-level `videoRunwayPendingTasks`:
    - saved, loaded and reset in App;
    - part of the save state and of the autosave trigger;
    - stored in project.json only when non-empty.
  - `useRunwayVideo`:
    - generate and enhance are tracked;
    - new `collectTask` (adds the result to the project media; drops the task if it ended without a result; "still not done" otherwise) and `forgetTask` (with a confirm).
  - `VideoGenerationWorkspace` shows `RunwayPendingTasksNotice` (new props: `placement="inline"`, `destination`) above the status.
  - Timeout messages now say "Collect, on the shot or in Video".
- **Tests:**
  - 2 new for `trackRunwayTask` in `runwayPendingTasks.test.ts` (6/6).
  - Save/load of `videoRunwayPendingTasks` added to `projectServiceRunwayTasks.test.ts`.
  - tsc 0 errors; npm test 1413 pass / 81 known failures / 1 skipped.
- **E2E:**
  - A task injected through the Video props shows the amber notice in Video (screenshot).
  - A manual save writes it to project.json.
  - Forget removes the notice, and the autosave dropped it from project.json in about 20 s.
  - A real Collect was not run (it needs a real Runway task).

### Review #8: storyboard images stay in their files; new ones get the next free number (2026-12-12, main, local, not pushed)
- **Reproduced in tests:**
  - Images were saved by position (`shot_NN_image_v{index+1}`) and re-read and rewritten on every save.
  - Undo v2 and a new image v3 → v3 written over v2's file, so redo showed v3.
  - Kept images were fetched again on every save.
  - Both new tests failed on the old code.
- **Fix** (`projectService.ts`), the same rule as takes:
  - An image already in the project (file URL in the folder, or in the session registry) keeps its path and is not read or written.
  - A new image gets the first number after `max(lastImageFileNumber, numbers of kept images)` whose path is free in this save, not kept, and not on disk.
  - New `ShotPrompt.lastImageFileNumber` and `shotTakes.imageFileNumber`.
  - Kept image paths are reserved up front with the takes.
  - New helper `pickNewNumberedPath` is shared by takes and images (the take loop now uses it).
- **Partly done:** "one unreadable image, reference or frame aborts the whole save".
  - Kept images are no longer read, so a missing kept image no longer aborts the save.
  - A new unreadable image, a reference, a sketch or a frame still aborts it (they have no pending mechanism like takes). Left open.
- **Tests:** 2 new in `projectServiceTakes.test.ts` (13/13). tsc 0 errors; npm test 1415 pass / 81 known failures / 1 skipped.

### Review #9: filming references are saved as project files (2026-12-12, main, local, not pushed)
- **Reproduced in a test.** `filmingReferences` went into project.json as-is (part of `...rest`):
  - uploads as base64 `data:`;
  - Library picks as absolute `file:///` paths outside the project folder;
  - `blob:` URLs as they were.
  - These broke after a move or Save As.
- **Fix** (`projectService.ts`):
  - The shot record stores each reference with `path` (no `url`) when it is a project file.
  - A reference already in this folder (or in the session registry) keeps its file.
  - Any other reference is fetched and written to `media/images/storyboards/shot_NN_filming_ref_<id>.<ext>`.
  - One that cannot be read is kept by URL with a console warning; it does not abort the save.
  - On load, `url = resolveAssetUrl(path) || url`.
  - Save As copies the references into the new folder: their old-folder file URLs are not project files there.
- **Tests:**
  - 1 new in `projectServiceTakes.test.ts` (14/14; fails on old code): upload, Library file outside the folder, revoked blob, then Save As.
  - The test fetch mock now reads `data:` URLs.
  - tsc 0 errors; npm test 1416 pass / 81 known failures / 1 skipped.

### Review #10: trailing slash in the project folder path (2026-12-12, main, local, not pushed)
- **Reproduced:** new test "…after a restart (review #10)" in `projectServiceTakes.test.ts`.
  - It uses two fresh module instances (`import('./projectService.ts?session=…')`), so the in-session take registry cannot hide the bug.
  - The test's fake disk now collapses `//` like a real one; before, it hid the bug by failing to read the take.
  - On the code before #6 (`e7e7ab2~1`): reopening `/pT/` and saving wrote `shot_05_video_v2.mp4`, a duplicate of a take already in the project.
- **Fix:** already in place since #6. `toFileUrl` trims trailing slashes (`trimFolderPath`), so `projectRelativePath` matches. No code change here; the test only.
- **Tests:** projectServiceTakes 15/15; npm test 1417 pass / 81 known failures / 1 skipped.

### Review #11: Collect without a key, and which polling errors are retried (2026-12-12, main, local, not pushed)
- **Reproduced in tests:**
  - Without a key, `runwayFetch` throws a plain Error, and `isTransientRunwayError` treated every non-HTTP error as transient, so polling retried with backoff for the full 20 minutes.
  - Any unexpected error (for example a RangeError) behaved the same.
- **Fix** (`runwayService.ts`):
  - `waitForRunwayTask` checks `hasRunwayApiKey()` first and throws `RunwayTaskStillRunningError` ("add the key in Settings, then Collect; the task is kept").
  - `isTransientRunwayError` now retries:
    - HTTP 408/425/429/5xx;
    - `TypeError` (fetch's network failure);
    - `SyntaxError` (an unreadable reply);
    - errors named AbortError/TimeoutError/NetworkError.
  - Any other error ends the wait at once as `RunwayTaskStillRunningError`, so the task is kept.
- **Tests:** 2 new in `runwayTaskFlow.test.ts` (20/20; both failed on old code). tsc 0 errors; npm test 1419 pass / 81 known failures / 1 skipped.

### Review #12: credits charged on failed or cancelled Runway tasks are recorded (2026-12-12, main, local, not pushed)
- **Reproduced in a test:** a FAILED task reporting `cost.credits: 40` recorded nothing, because `waitForRunwayTask` threw before any caller recorded usage.
- **Fix:**
  - `waitForRunwayTask` records `credits` (model `credits`, note "failed/cancelled; charged by Runway") when a FAILED or CANCELLED task reports credits > 0, then throws as before.
  - New opt `usageKind` (default video): Ruby passes `edit`, speech passes `audio`.
  - Voice creation (`/voices`) reports no task cost; not changed.
- **Tests:** 1 new in `runwayTaskFlow.test.ts`: a charged failure is recorded; a cancel with 0 credits is not. 21/21; failed on old code. tsc 0 errors; npm test 1420 pass / 81 known failures / 1 skipped.

### Review #13: pending Runway tasks are outside undo/redo (2026-12-12, main, local, not pushed)
- **Verified by code trace.** Adding or removing a shot's pending task went through `setShotPrompts`, which pushes an undo step. Undo then restored an old `runwayPendingTasks`:
  - it erased a running task;
  - or it brought back the banner of a task already collected.
  - Forgetting a task was itself an undo step.
- **Fix:**
  - `historyState`:
    - `replaceHistoryPresent` changes the present without an undo step;
    - `undoHistoryState` / `redoHistoryState` take an optional `carry(from, to)`.
  - `useHistoryState(initial, { carry })` returns a 9th element, `setWithoutHistory`.
  - `runwayPendingTasks.carryRunwayPendingTasks`: a restored shot keeps the pending tasks of its current version; a shot only in the restored state (undoing a delete) keeps its own.
  - App: shots history uses that carry and passes `updateShotsWithoutHistory` to ProjectHub.
  - ProjectHub routes all pending-only changes through it: track add/remove, collect failure, Forget.
  - Collecting (a new take plus removing the task) stays one undo step; undoing it removes the take and does not bring the banner back.
- **Tests:** 1 new in `runwayPendingTasks.test.ts` (tracking adds no step; undo keeps a running task; redo does not resurrect a collected one). tsc 0 errors; npm test 1421 pass / 81 known failures / 1 skipped. No live E2E.

### Review #14: every shot-creation path numbers above the highest number ever used (2026-12-12, main, local, not pushed)
- **Verified:**
  - Scene Map `syncStoryboard` started at max(current)+1. Reproduced in a test: after shot 3 was deleted, it reused 3. App then reissued it, so the Scene Map link pointed at the wrong number.
  - MCP `storyboard_burst_apply_stills` did not pass `highestEver` (the Burst panel did).
  - Microdrama used max(current)+1.
  - `highestShotNumberRef` was only raised in an effect, one render late.
- **Fix:**
  - `syncStoryboard` takes `opts.highestEver`.
  - The Scene Map bridge exposes `getHighestShotNumber`, used by "Alle ins Storyboard" and the MCP `scene_map` sync tool.
  - New read-only MCP extra `lastShotNumber`, used by burst apply.
  - Microdrama gets a `getHighestShotNumber` prop.
  - App's `setShotPromptsWithHistory` raises the ref inside the updater. The ceiling is read once outside the updater, so a second updater run (StrictMode) does not treat the first run's new numbers as retired.
- **Tests:** new `shotdesigner/storyboardLink.test.ts` (2):
  - numbering above `highestEver` (fails on old code: got 3);
  - reissue stable across two updater runs.
  - tsc 0 errors; npm test 1423 pass / 81 known failures / 1 skipped.

### Review #15: local agent writer: start timeout, process-tree stop, temp folder cleanup (2026-12-12, main, local, not pushed)
- **Reproduced (Windows):** an agent started through a `.cmd` shim (`shell: true`, so cmd.exe → node) and stopped with the old `proc.kill('SIGTERM')`:
  - its node process stayed alive;
  - `rmSync(cwd)` failed with EPERM, so the `avpe-writer-*` folder leaked.
  - A direct node child did die with the old kill, so the shim case is what matters.
- **Fix:**
  - New `electron/process-tree.js` `stopProcessTree`:
    - Windows: `taskkill /PID … /T /F`;
    - elsewhere: SIGTERM, then SIGKILL after 3 s;
    - resolves on exit or after 8 s, and never rejects.
  - `AcpConnection.stop()` (local-agents.js) rejects every pending request at once (so `cancelWrite` unblocks `writeText`), stops the tree, and returns a promise.
  - Writer (`agent-writer.js`):
    - init + `set_mode` limited to 45 s (`WRITER_INIT_TIMEOUT_MS`);
    - `finally` awaits `stop()` and then removes cwd with `maxRetries`;
    - folders it cannot remove are kept in `leftoverFolders` and retried in `dispose()`;
    - `register` sweeps `avpe-writer-*` folders older than 1 h.
    - The helpers live in the new `electron/writer-temp.js` (testable without Electron).
  - Text-only hardening: Claude Code text sessions pass `persistSession: false`. The bundled claude-agent-acp spreads user options into the SDK; the SDK documents `persistSession`, default true.
- **Left open:** Codex text turns still merge `~/.codex/config.toml` (user MCP servers) and can read outside cwd. Isolating that needs a separate CODEX_HOME, which would break its own login; reading or copying its tokens is not allowed. Needs codex-acp support.
- **Tests:**
  - `electron/process-tree.test.js` (5): fake Windows/POSIX; a never-exiting process; real child + grandchild; real `.cmd` shim.
  - `electron/writer-temp.test.js` (2): init timeout; stale-folder sweep.
  - `agent-utils.test.js` updated for `persistSession`.
  - npm test 1430 pass / 81 known failures / 1 skipped.
- **Checked in the app:** main bundle builds (taskkill present); the E2E app starts and `localAgents.listWriters()` answers (claude-code, codex installed). No real agent turn was run (it would spend the user's agent quota).

### Review #16: pending-take count on project load (2026-12-12, main, local, not pushed)
- **Verified by code trace.** `handleLoadProject` never set `pendingTakeCount`, so after opening a project the header kept the previous project's count, or 0, until the next save. Closing a project already reset it.
- **Fix:**
  - `loadProjectFromFolder` returns `pendingTakeCount` (the sum of the raw records' `pendingVideoVersions`).
  - `handleLoadProject` sets it right after `resetShotPrompts`.
- **Tests:** 1 new in `projectServiceTakes.test.ts`: 2 pending after an offline save, 0 once they are stored. 16/16. tsc 0 errors; npm test 1431 pass / 81 known failures / 1 skipped.

### Review #17: Video workspace Runway estimate counts input images (2026-12-12, main, local, not pushed)
- **Verified by code trace.** `useRunwayVideo` called `estimateRunwayCost` without `imageCount`, so MiniMax H3 (2 credits per input image) was estimated as text-only.
  - Example: 768p, 5 s, start frame + 3 references: 50 credits shown, 58 billed.
- **Fix:**
  - New `runwayInputImageCount(model, mode, {hasStart, hasEnd, referenceCount})` in `runwayVideoRequest.ts`. It applies `pickRunwayImages` to placeholders, so it follows the same rules: keyframes vs references, an end frame only with a start frame, the start frame deduplicated from references.
  - `useRunwayVideo` takes `pickedImages` and passes the count.
  - `VideoGenerationWorkspace` passes what is picked: the start/end frame file or URL, and storyboard references other than the start frame.
- **Tests:** 2 new in `runwayVideoRequest.test.ts`: counts per mode; H3 estimate 50 → 58 credits. tsc 0 errors; npm test 1433 pass / 81 known failures / 1 skipped. No live UI check.

### Review #18: a scoped storyboard run keeps the Scene Wall links of the other scenes (2026-12-12, main, local, not pushed)
- **Verified.** After a scoped run, the shots were set to the merged list (`mergeShotsIntoScenes`), but the Scene Wall was rebuilt from `numberedShotPrompts` (only the new shots). `attachStoryboardLinks` clears every link and re-adds only the shots it gets, so the other scenes lost their storyboard links. Shown in the test.
- **Fix:**
  - New `directorScenes.shotsAfterStoryboardGeneration(existing, incoming, {scopedSceneNumbers, highestEver})`.
  - ProjectHub builds one `finalShotPrompts` and uses it for both `setShotPrompts` and `buildSceneWallFromProjectContext`.
  - `sceneWallTypes.ts` now imports its types with `import type` (no runtime change), so it loads in node tests.
- **Tests:** 1 new in `directorScenes.test.ts`: the merged list keeps scene 1's links; the old input unlinks them. tsc 0 errors; npm test 1434 pass / 81 known failures / 1 skipped.

### Review #19: small leaks and polish (2026-12-12, main, local, not pushed)
- **VoiceWorkspace:** each ▶ on a sample created a `blob:` URL that was never revoked, even on the click that stopped playback.
  - `play()` now takes a Blob, creates the URL only when it really plays, and revokes it on the next play/stop and on unmount.
- **Character voice preset samples** (`characterVoiceService`):
  - They were copied into the open project's `media/audio/` (orphan files, not in the media list).
  - When that copy failed, the expiring Runway URL was stored in localStorage.
  - Now:
    - Samples go to `userData/voice-samples`, through the new IPC `voice:sampleCacheDir` (preload `electron.voice.sampleCacheDir`).
    - Only `file:` URLs are remembered (`isDurableSampleUrl`); stored non-file URLs from older builds are ignored.
    - `generatePresetSample(name)` no longer takes a project path.
- **`window:refocus`:** the main handler returns at once unless `process.platform === 'win32'`.
- **Checks:**
  - tsc 0 errors; npm test 1434 pass / 81 known failures / 1 skipped; main bundle builds.
  - E2E app: `sampleCacheDir` returns `<profile>/voice-samples`; with a stored Runway URL and a `file:` URL, `cachedPresetSample` drops the first and keeps the second.
  - No paid sample was generated.
- **The external review backlog (1–19) is complete.** Open follow-ups noted in the entries above:
  - #8: a new unreadable image, reference or frame still aborts a save;
  - #15: Codex config isolation;
  - #6: other renderer `file://` builders still use `encodeURI`.

## Second external review (2026-12-12)
The user pasted a second review (9 items). Checked against the current code:
- **Already fixed:**
  - its #5 (= our #17);
  - its #9 Voice blob URLs (= #19);
  - most of its #7 (= #15): tree kill, SIGKILL, pending rejected, 45 s init timeout, dispose and startup cleanup, `persistSession: false`.
    - Still open: an agent without `modes` proceeds unrestricted; Codex reads `~/.codex/config.toml`.
  - part of its #8 (= #3).
- **Open, done one by one in this order:**
  - [x] R2-1: kept filming references overwritten on disk.
  - [x] R2-2: a draft upscale, Collect, or a filming result is lost when its shot is merged or deleted meanwhile. `isShotBusy` ignores `isUpscalingDraft` and collecting; results look up the old shot number.
  - [x] R2-3: Seedance enhance can be paid twice in Video (button only disabled while generating).
  - [x] R2-4: `imageVersions`, `motionPromptIsGenerating` and `openPoseIsGenerating` leak into `project.json` (base64 on first save); the image index ignores `imageUrl`.
  - [x] R2-5: `project_upsert_shots` with `replace: true` reuses existing numbers (planned: an existing number updates that same shot); `project_delete_shots` bypasses `deleteShots` and the busy/pending checks.
  - [x] R2-6: save race on load/close; old-folder URLs after Save As; no resave with autosave off.
  - [x] R2-7: project at a drive root duplicates takes; plain-path Library takes cannot be read.

### R2-1: filming references never overwrite each other (2026-12-12, main, local, not pushed)
- **Reproduced** with 2 failing tests in `projectServiceTakes.test.ts`:
  - (a) a kept reference plus a new one with the same id (after a merge): the new one rendered the same file name and overwrote the first image;
  - (b) a reference replaced under the same id overwrote the old file that Undo needs.
- **Fix** (`projectService.ts`):
  - Kept filming reference paths are added to `reservedTakePaths` up front.
  - New references get their path from `pickNewNumberedPath` (not taken, not on disk), with a `_2`, `_3` suffix (`withNumberSuffix`).
- **Tests:** both pass after the fix. tsc 0 errors; npm test 1436 pass / 81 known failures / 1 skipped.

### R2-2: Runway results reach their shot even after a merge (2026-12-12, main, local, not pushed)
- **Reproduced** in `runwayPendingTasks.test.ts`, old flow:
  1. A draft upscale was running on shot 5, which did not count as busy.
  2. Merging 4+5 moved the pending task onto shot 4.
  3. When Runway finished, `trackRunwayTask` removed the task, then the result was attached to shot 5, which no longer existed. The result ended up on no shot and the task was gone.
- **Fix:**
  - `isShotBusy` also covers `isUpscalingDraft` and a task being collected, so delete, merge and move are disabled. `handleConfirmMerge` re-checks, because a shot can start working while the dialog is open.
  - `trackRunwayTask` takes an optional `store.finish(taskId, result)`.
  - New pure `deliverRunwayResult(shots, taskId, startedOn, apply)` puts the result on the shot that holds the task now (fallback: the shot it started on) and removes the task in the same update.
  - ProjectHub `runTrackedRunwayTask(..., deliver)` uses it for the draft upscale; Collect uses it too.
  - If neither shot exists, the error says so and gives the video URL.
  - Filming results are unchanged: `isFilming` already blocks UI merge/delete. Agent deletes are R2-5.
- **Checks:**
  - 2 new tests: merged while the upscale runs (new flow delivers to shot 4; old flow attached nowhere); fallback and deleted shot.
  - tsc 0 errors; npm test 1438 pass / 81 known failures / 1 skipped.
  - E2E smoke only: the app opens the project with no errors; the Storyboard view was not reached.

### R2-4: storyboard frames saved without base64 or runtime flags, shown frame kept (2026-12-12, main, local, not pushed)
- **Reproduced** in `projectServiceTakes.test.ts`, old code:
  - the record kept `imageVersions` (base64 `data:` URLs on a first save), `motionPromptIsGenerating` and `openPoseIsGenerating`;
  - with `imageUrl` = frame A and a stale `selectedVersionIndex` = 1, the reload showed frame B.
  - The loader rebuilds `imageVersions` from `imageVersionPaths`, so the leaked copy was dead weight in `project.json`.
- **Fix** (`saveProjectToFolder`):
  - Those three fields are destructured out of the record.
  - `imagePath` is the version equal to `imageUrl` (like video takes), falling back to the index.
  - `selectedVersionIndex` is rewritten to match.
- **Tests:** 1 new. tsc 0 errors; npm test 1439 pass / 81 known failures / 1 skipped.

### R2-3: Video workspace draft enhance cannot be paid twice (2026-12-12, main, local, not pushed)
- **Verified by code trace.** `RunwayDraftEnhanceButton` was only disabled while generating. After a timeout (task pending) or a finished enhancement, another click started a second paid task.
- **Fix:**
  - New pure `draftEnhanceStatus(draftTaskId, {running, done, pendingTasks})` in `runwayPendingTasks.ts`, returning `running`, `pending` or `done`.
  - `useRunwayVideo`:
    - tracks running drafts (with a ref against double clicks) and drafts enhanced this session, including ones collected later;
    - `enhanceDraft` refuses when a status is set;
    - exposes `enhanceStatus`.
  - The button is disabled and relabelled: "Enhancing to 1080p…", "Enhancement pending: Collect it above", "Enhanced to 1080p".
  - Session scope is enough: the button only appears in "Latest results", which is session-only.
- **Tests:** 1 new (status per case). tsc 0 errors; npm test 1440 pass / 81 known failures / 1 skipped. No paid UI check.

### R2-5: agent shot tools never reuse numbers nor delete working or paid shots (2026-12-12, main, local, not pushed)
- **Reproduced.** The old code failed 4 tests:
  - `upsertShots(..., replace=true)` accepted an existing number and created a blank new shot under it, so it collided with that number's files, reviews, Scene Wall links and Kling slots. An old test even asserted this.
  - `project_delete_shots` filtered the list directly: no Kling slot cleanup or scene relabel, and rendering or paid shots could be deleted.
- **Fix** (`projectAgentTools.ts`):
  - **`replace`:**
    - retires every current number; inputs get new numbers above the ceiling, in order, and a repeated input number maps to the same new shot;
    - refused while a shot is rendering, or has uncollected Runway tasks (unless `force`).
    - I first planned to keep the existing shot for its number, but rejected that: it would keep old frames and takes under a new prompt.
  - **`project_delete_shots`:** goes through `deleteShots`, and is refused by the new exported `shotDeletionBlockers`:
    - always for rendering shots (generating, filming, angle, upscaling, editing, sketching);
    - for shots with `runwayPendingTasks` unless `force=true`.
  - Tool descriptions and schemas updated (`force`).
- **Tests:** 2 updated, 2 new (including executor-level). tsc 0 errors; npm test 1442 pass / 81 known failures / 1 skipped.

### R2-6: saves stay with their project; Save As reopens from the new folder; unsaved changes shown (2026-12-12, main, local, not pushed)
- **Verified by code trace:**
  - A save queued for project A ran after B was opened and wrote B's state (`latestSaveStateRef`) into A's folder. A save running during the switch also applied its results (removed takes, name, folder) to B.
  - After Save As, the state still pointed at the old folder's files.
  - With autosave off, changes made during a manual save were silently left unsaved. The app has no dirty indicator.
- **Fix** (`App.tsx`):
  - `projectSessionRef` is bumped on load (after it succeeds), on choosing a new folder, and on close.
    - `saveProjectAt` and autosave capture it when queued.
    - A queued save for a replaced project is skipped (it throws with `throwOnError`).
    - A save that finishes after a switch writes its files but applies nothing to the new project.
  - After Save As (agents only, there is no UI button), the project is reopened from the new folder with `handleLoadProject`. This drops undo history. If state changed during the save, it is not reopened and stays flagged instead.
  - Autosave off and changes during a save: new `changesAfterSave` state, shown in the header as "Changes not saved" (Header prop `hasUnsavedChanges`). Cleared by the next save, load or close.
- **Checks:**
  - tsc 0 errors; npm test 1442 pass / 81 known failures / 1 skipped. No unit test: the logic lives in App.
  - E2E: a manual save from the project menu still writes `project.json`.
  - Not reproduced live: the queued-save-across-switch race (timing) and agent Save As.

### R2-7: projects at a root and plain-path Library takes (2026-12-12, main, local, not pushed)
- **Verified** with a direct probe and tests:
  - `C:/`: the folder URL ended in `/`, so `projectRelativePath` looked for `file:///C://` and never recognised the project's own files. Takes were copied again on every save.
  - `/`: joining gave `//media/...`, read as a network host (`file://media/...`). The first save test passed only because the fake disk made the same mistake.
  - A Library take given as a plain path (`C:\\…`, `/…`) could not be read (`fetchAsset` only fell back for `file://`), so it stayed pending as unreadable.
- **Fix:**
  - New `fileUrl.projectFileUrl(folder, relative)` joins without doubling the slash; `projectService.toFileUrl` uses it.
  - `projectRelativePath` accepts a folder URL ending in `/`.
  - New `isPlainDiskPath` and `asFileUrl`: `fetchAsset` and `keptTakePath` turn plain paths into file URLs first.
- **Tests:** 3 new (root URLs for `C:/`, `C:\\`, `C:`, `/`; root project across two sessions; plain-path take copied in). tsc 0 errors; npm test 1445 pass / 81 known failures / 1 skipped.
- **The second review is done.** Still open: agents without `modes` run unrestricted; Codex config isolation; plus the earlier open items (#8 unreadable new media aborts a save, #6 other `encodeURI` builders such as `localAssetLibrary.toFileUrl`).

## Third pass of the external review, on bcf7c27 (2026-12-12)
The reviewer verified that all 9 items of the second review are fixed, and found one regression of mine plus small remainders.

### R3-1 (high, regression from #15 `6fe8e34`): `agent-writer.js` lost `const activeWrites = new Map()` (main, local, not pushed)
- **Impact:** every text-only local-agent turn (AI Writer, `agentLlmService`), every cancel and the quit handler threw `ReferenceError`.
- **Why nothing caught it:** tsc does not check `electron/*.js`, and no test loaded `agent-writer.js`.
- **Fix:**
  - Map restored.
  - New `electron/agent-writer.test.js` loads the real module with Electron and `local-agents` faked (no agent started). It reproduced the ReferenceError and now covers writeText, cancel and dispose.
  - Also from the review:
    - `dispose()` now removes the running turns' temp folders (`activeFolders`);
    - the turn promise gets `.catch(() => {})`, so a late failure after the 15-min timeout is never unhandled.
  - An eslint `no-undef` pass over `electron/**/*.js` (eslint fetched by npx, not added to the project) found no other undeclared names.

### R3-2 (low): remainders
- `classifyTakeFailure` and `fileUrlExtension` now get `asFileUrl(url)`: a missing plain-path take is `permanent`, and a plain-path `.mov` keeps its extension. New test; it fails on the old code.
- `project_director_write_scene` applies `shotDeletionBlockers` to the scene's replaced shots (new `force` param). New executor test.
- **Not done, needs the user:** the stale merged branch `fix/take-files` on the fork remote.

**Checks:** tsc 0 errors; npm test 1449 pass / 81 known failures / 1 skipped.

## Independent review (Fable 5.2) of main at 5acc03f (2026-12-12)
The user asked to record every item and go through them one by one, as before. The reviewer's repros are in `C:\Users\jorge\.cache\scratch\review-notes\` (save-load, runway, numbering, agents, misc); tests named DEFECT pass while the bug exists.

**High**
- [x] R4-1: "Film all" (and single Film/Re-Film, agent film) pays again for shots with an uncollected Runway task (ProjectHubWorkspace ~14159, ~21304, ~21332, ~14330).
- [x] R4-2: one unreadable non-take asset (frame, sketch, voiceover, reference, Library media) aborts every save; autosave failures are only logged (= open #8).
- [x] R4-3: Codex/Antigravity text turns are not isolated:
  - no-modes agents proceed unrestricted;
  - Codex keeps `config.toml`, MCP servers (including the editor's own) and the full environment;
  - the UI label promises "no tools or files".

**Medium: data**
- [x] R4-4: cleared start/end frame, sketch, voiceover or motion reference comes back after reload (stale `*Path` fields in the loaded record).
- [x] R4-5: frames, voiceovers and character reference versions are rewritten in place. This breaks Undo; references are named by position, so removing or reordering swaps images.
- [x] R4-6: delivering a Runway result is an undo step: Undo right after removes the take, and nothing is left to collect.
- [x] R4-7: stale whole-list writes (director apply ~14119, ~10934, ~11198) bring deleted shots back renumbered and drop edits made during the run.
- [x] R4-8: "After shot N" appends at the end for shots without a scene (`shotEditing.ts` ~101).

**Medium: money**
- [x] R4-9: filming drops the task id when the render returns, before the take is attached (after review and refine passes).
- [x] R4-10: a task id reaches disk only at the next autosave (none when autosave is off, none on close). Save when Runway accepts a task.
- [x] R4-11: Video workspace: the enhanced state is session-only, but the button also lists saved project videos, so a draft can be enhanced again after a switch or reopen.
- [x] R4-12: "Collect" is offered while the original wait still runs, which gives two takes and records the cost twice.
- [x] R4-13: hosted web build only: Runway usage on the user's key is also debited from the hosted balance (`api/usage/record.js`).
- [x] R4-14: Runway voices: one failed status check after creation leads to a duplicate; the shared busy flag re-enables Create.
- [x] R4-15 (added by the user, do right after R4-14): the same lost-task problem for every other video provider. fal (Kling, fal Seedance, catalog, Grok I2V, Aurora), Higgsfield, xAI/Grok, MAGI-2, MachGen and Veo all run queued jobs with an id that lives only in memory: a timeout, network error, close or crash loses a paid result with no Collect.
  - Plan:
    1. Generalize `RunwayPendingTask` into a provider-neutral pending task: provider, id, and status/response URLs for fal and Higgsfield.
    2. Register it when the provider accepts the job; the R4-10 journal becomes `pending-tasks.json`.
    3. Add one collector per provider.
  - Check first how long each provider keeps results. Tests use mocked responses (no paid runs).
- [x] R4-16: opening another project while a shot films: results are applied by shot number to the other project.

**Medium: other**
- [x] R4-17: "Film all" ignores per-shot model overrides; a voiceover-needing override stops the batch silently.
- [x] R4-18: Claude Code installed via npm on Windows (`claude.cmd`) cannot start (spawn without shell, `local-agents.js` ~175).
- [x] R4-19: text steps have no idle timeout and no cancel.

**Low**
- [x] R4-L1: undoing a merge leaves one pending task on two shots.
- [x] R4-L2: `project_upsert_shots` accepts shot 2.5 or 5000.
- [x] R4-L3: the SDK embed passes no high-water mark.
- [x] R4-L4: Runway "Play test line" writes an audio file into the project on every press.
- [x] R4-L5: a failed POST always says the task "was not started", even after a network error.
- [x] R4-L6: fork installers keep upstream's appId and product name, so they replace an upstream install.
- [x] R4-L7: a renderer reload orphans a running agent turn; a hanging `.cmd --version` probe leaks a process.
- [x] R4-L8: upstream:
  - saving into a folder that holds another project overwrites it, and the `.bak` is a copy of the new file;
  - a load with duplicate numbers renumbers every shot.
- [x] R4-L9: Veo through the Gemini API was shut down by Google; the app still offered it and Auto picked it.

**Test gaps noted:**
- no tests for the App save queue/session guard, the Filming wiring, `useRunwayVideo`, `keepRunwayVideo`, `waitForRunwayVoice`, `local-agents.js`, or non-take assets in save;
- `agent-writer.test.js` fakes the whole connection.

### R4-1: filming never pays again for an uncollected Runway take (2026-12-12, main, local, not pushed)
- **Verified by reading:** "Film all", the continuity re-film queue, single Film/Re-Film, Burst, the Advanced window and the agent's film tool all filmed a shot whose Runway take was paid but not collected.
- **Fix:**
  - New `hasUncollectedRunwayTake` and `splitShotsWithUncollectedTakes` (`runwayPendingTasks.ts`). Only `kind: 'video'` counts; a pending 1080p enhancement does not.
  - `handleGenerateShotVideo(shot, { confirmUncollected })` checks it first:
    - the Film/Re-Film buttons, Burst and the Advanced window ask with `window.confirm` ("Runway charges again");
    - every other caller (batch, agents, MCP) gets an error asking to Collect first.
  - "Film all" and the continuity re-film skip those shots and say which, in the status line and in the returned message.
- **Tests:** 1 new (helpers). The ProjectHub wiring has no test (as the review notes). tsc 0 errors; npm test 1450 pass / 81 known failures / 1 skipped. No live check (it would need a real paid task).

### R4-2: an unreadable asset no longer aborts the save; save problems shown in the header (2026-12-12, main, local, not pushed)
- **Verified with the reviewer's repro.** Any non-take asset that could not be read (offline, expired URL, revoked `blob:`) threw out of `saveProjectToFolder`, so nothing was written, not even new takes. Autosave only logged it. This also closes open item #8.
- **Fix** (`projectService.ts`):
  - The 23 non-take reads in the save go through `readAssetForSave`. On failure it returns an empty marker buffer and records the asset in `unreadableAssets`.
  - Before writing:
    - assets with a marker are dropped;
    - their paths are replaced by the original URL everywhere in `project.json` (`replaceExactStrings`; paths are unique per save);
    - the take registry ignores those paths.
  - The loader's `resolveAssetUrl` accepts `blob:` too. Media items, reference `imagePath` and avatars now use it, so a URL kept there loads back and is retried on the next save.
  - The save result has `unreadableAssets`.
- **Header** (`App` `saveIssue` → Header prop `saveIssue`):
  - shows "N file(s) not saved", with the URLs and reasons in the tooltip;
  - shows "Auto-save failed" when autosave throws;
  - is cleared by the next clean save, load or close.
- **Checks:**
  - New test: a start frame, storyboard image, reference and Library video are all unreadable. The take and `project.json` are written, all four load back by URL, and once the reference is reachable the next save stores it as a file.
  - tsc 0 errors; npm test 1451 pass / 81 known failures / 1 skipped.
  - E2E: a media item with an unreachable URL added to the e2e project's `project.json` (restored afterwards). The save completed, the header showed "1 file not saved" with the detail, and the item stayed in `project.json` by URL. A normal save still shows "Saved".

### R4-3: text steps fail closed without a read-only mode; Codex without MCP or web search; honest labels (2026-12-12, main, local, not pushed)
- **Verified by reading:**
  - `agent-writer` ran the turn when an agent reported no session modes.
  - Codex kept `config.toml` with every MCP server, including this editor's, which is only excluded from the session/new list.
  - The label promised "no tools or files" for all three agents.
- **User's choice** (AskUserQuestion): fail closed + labels, **and** try `CODEX_CONFIG`. The user will test one Codex text step; I did not start Codex (quota).
- **Fix:**
  - `agent-utils.textOnlyModePlan(agentId, modes)` returns `{switchTo}`, `{}` or `{error}`. No modes, or no read-only mode, means refusal.
    - Claude Code may run without modes because it has no tools in a text turn, but it is refused in a non-restricted mode.
    - `agent-writer` uses it.
  - `agent-utils.textOnlyEnv('codex')` sets `CODEX_CONFIG={"mcp_servers":{},"web_search":"disabled"}`. codex-acp 2.2.2 reads it at startup and passes it to every `thread/start` as config overrides. `AcpConnection.start` adds it for text-only connections only. Sign-in is untouched.
  - **Not verified:** whether Codex replaces (rather than merges) `mcp_servers` with `{}`, and whether `web_search = "disabled"` is the key for the user's Codex version.
  - **Labels:** new `AGENT_TEXT_PROVIDER_ISOLATION` per agent, used in Local AI (`AgentTextProviderOptions`) and the Script writer status line.
    - Claude Code: fully isolated.
    - Codex: read-only, no MCP or web search, can still read files.
    - Antigravity: read-only mode required, keeps its settings, can read files.
  - **Not done:** a minimal environment for the agent process (it still inherits the app's environment).
- **Tests:** 3 new (mode plan, Codex env, writer refuses a no-modes agent). The writer test's fake now reports a read-only mode. tsc 0 errors; npm test 1454 pass / 81 known failures / 1 skipped; main bundle builds.
- **User to test:**
  1. One Codex text step: it should still answer.
  2. Ask it which MCP tools it has.
  3. If it fails with a config error, report the message.
  4. With Antigravity: whether text steps are now refused (no modes).

### R4-4: a cleared frame, sketch, voiceover or reference stays cleared after reload (2026-12-12, main, local, not pushed)
- **Reproduced:** a test saves a shot with all seven single-file fields, loads it, clears them, saves and loads again. `sketchUrl` (and the rest) came back, because the loaded shot still carried `sketchPath`, `startFramePath`, `endFramePath`, `voiceoverPath`, `motionReferencePath`, `openPoseSourcePath` and `openPoseReferencePath` in `...rest`, and save only overwrote them when the URL was set.
- **Fix:** `saveProjectToFolder` deletes those seven fields from the shot record before recomputing them, as it already did for `imagePath`/`videoPath`.
- **Checked, not affected:** references, outfits, garment pieces and avatars always write their path fields explicitly.
- **Tests:** 1 new in `projectServiceTakes.test.ts`. tsc 0 errors; npm test 1455 pass / 81 known failures / 1 skipped.

### R4-5: project files are never rewritten in place (2026-12-12, main, local, not pushed)
- **Reproduced (tests, on the old code):**
  - Replace a start frame or voiceover, autosave: the Undo state's file now holds the new frame.
  - Remove reference version 1, autosave: the Undo state's URLs read 2, 3, 3.
  - Reorder versions ("use result"): every autosave rotates the images under the same URLs.
  - Every save re-read and rewrote every frame, reference and Library file.
- **Fix:** new `storeFile(url, placeFor)` in `saveProjectToFolder`, used by all 22 non-take writers: Library media, reference versions, angles, swimsuit base, outfits (image, clothing refs, angles), garment pieces (image, refs), avatars, poster, moodboard, categorized moodboard, sketch, start/end frame, voiceover, motion reference, OpenPose source/reference, context references and review annotations.
  - A file already in the project is kept: no read, no write.
  - A new file gets the template name, or `_2`, `_3`… when that name is used in this save or exists on disk (`pickNewNumberedPath` + `withNumberSuffix`, moved above the first writer).
  - New files are registered in the take registry, so the same base64 or remote state is not written again by the next autosave.
  - Unreadable files still go through `readAssetForSave` (R4-2).
- **Trade-off:** replaced or removed files stay on disk (as for takes and storyboard images), so Undo can find them. There is no cleanup.
- **Test harness:** the fake fetch now answers `image/png` for `.png` file URLs. Before, it said `video/mp4`, which renamed references to `.mp4` and hid the defect.
- **Tests:** 4 new (3 fail on the old code). tsc 0 errors; npm test 1459 pass / 81 known failures / 1 skipped.
- **E2E (packaged build untouched, E2E profile only):** opened `avpe-e2e-project` and saved: "Saved". Library files were not rewritten (mtimes unchanged), and `project.json` only changed its timestamps.

### R4-6: a Runway result that arrived survives Undo (2026-12-12, main, local, not pushed)
- **Verified by reading:** `runTrackedRunwayTask`'s `finish` (draft 1080p enhancement) and `handleCollectRunwayTask` delivered with `setShotPrompts`, which is an undo step. The task was removed in the same update, so Ctrl+Z right after (meant for an earlier edit) removed the take and left nothing to collect. The reviewer's repro is `review-notes/save-load/undoDelivery.repro.test.ts`.
- **Fix:**
  - `historyState.applyToWholeHistory(state, update)` applies the change to past, present and future without adding a step.
  - `useHistoryState` returns it as a 10th element.
  - App passes it as `updateShotsInWholeHistory`.
  - ProjectHubWorkspace delivers both results through it (`deliverToShots`).
  - In older states the take goes to the shot holding the task, or else the shot with the same number (`deliverRunwayResult`).
- **Not changed:** a normal filming result (the user waited for it) is still an undo step. R4-9 covers that flow.
- **Tests:** 1 new in `runwayPendingTasks.test.ts` (the reviewer's scenario: Undo removes the edit and keeps the take; Redo too). tsc 0 errors; npm test 1460 pass / 81 known failures / 1 skipped.

### R4-7: long runs write into the current shot list, not the one captured at the start (2026-12-12, main, local, not pushed)
- **Verified by reading** (reviewer's repro: `review-notes/numbering/numbering.repro.test.ts`, DEFECT 2). Three writes built the new list from the `shotPrompts` of the render where the run started, after one or more model calls:
  - `handleApplyDirectorToStoryboard`, reached after the background "Direct scene".
  - The extra-shot insert.
  - Storyboard generation.
  A shot deleted meanwhile came back under a new number (the retired-number safety net), still pointing at its old files, and edits made during the run were lost.
- **Fix:**
  - Director apply merges in a functional update (`prev`); its confirmation counts the shots replaced in `latestShotsRef.current`.
  - Extra-shot insert and storyboard generation build from `latestShotsRef.current`. Storyboard generation needs the result for the Scene Wall too.
- **Tests:** 1 new in `directorScenes.test.ts`: merging into the current list keeps the deleted shot deleted and clears its Kling slot. It documents the contract; the component wiring itself is not covered by a test, and there was no E2E because the paths need model calls. tsc 0 errors; npm test 1461 pass / 81 known failures / 1 skipped.

### R4-8: "After shot N" is no longer offered for shots without a scene (2026-12-12, main, local, not pushed)
- **Verified by reading:**
  - Shots without a scene are ordered by shot number (`screenOrder`, which uses `sceneShotNumber` when set, else the number).
  - `insertShotAfter` gives a new shot the highest number and appends it when the anchor has no scene.
  - So "After shot 1" put the shot at the end.
- **Choice:** say what happens instead of faking a position. A fractional `sceneShotNumber` without a scene would sort correctly, but Previs shows it as the label (`staging.ts` ~260), and Scene Wall inference also labels shots without a scene.
- **Fix:** `insertPositionGroups` offers one "At the end (no scene)" option (`after:<last shot>`) in the "No scene" group. The default position falls back to it when the focused shot has no scene. The model's context already names the last shot without a scene as the anchor.
- **Tests:** 1 updated, 1 new in `shotEditing.test.ts`. tsc 0 errors; npm test 1462 pass / 81 known failures / 1 skipped.

### R4-9: filming keeps its Runway tasks pending until the takes are on the shot (2026-12-12, main, local, not pushed)
- **Verified by reading** (reviewer's REPRO A in `review-notes/runway/task-lifecycle-repros.test.ts`):
  - Filming called `runTrackedRunwayTask` without `deliver`, so the task was removed as soon as each pass rendered.
  - The takes were attached only after every continuity review and refine pass, which can take minutes.
  - A crash, a close or an error in between lost a paid video with nothing to collect.
- **Fix:**
  - `runTrackedRunwayTask` takes a `keepPending(taskId)` callback. The finished task stays on the shot, and filming notes its id in `filmingTaskIds`.
  - The final step is split in two:
    1. `deliverToShots` (every undo state, as in R4-6) adds the takes and new drafts, deduplicated by task id, and removes the filming tasks in the same update.
    2. A normal undo step sets the prompt, notes and continuity review.
  - So Undo right after filming takes back the prompt and notes, not the paid takes. This is deliberate and consistent with R4-6: a take is removed with "Remove take", not with Undo.
- **Interaction:** the Collect notice is shown for these tasks during the review passes too. R4-12 (Collect while the wait still runs) is the next money item and covers this.
- **Tests:** 1 new in `runwayPendingTasks.test.ts`. tsc 0 errors; npm test 1463 pass / 81 known failures / 1 skipped. No E2E (needs a paid Runway render).

### R4-10: Runway tasks reach disk when Runway accepts them (2026-12-12, main, local, not pushed)
- **Verified by reading:** a task id was written only by the next save. None ran when autosave was off, and none ran when the app closed first. A paid task then disappeared after a restart.
- **Choice:** a small task journal instead of forcing a full save, which would ignore "autosave off".
- **Fix:**
  - New `src/utils/runwayTaskJournal.ts` writes `runway-tasks.json` in the project folder (`{version: 1, shots: [{shot, tasks}], video: [tasks]}`).
  - App rewrites it via `writeRunwayTaskJournal` whenever the set of pending tasks (shots + Video workspace) changes. Nothing is written when a project is opened, only on later changes.
  - `loadProjectFromFolder` merges it (`mergeRunwayTaskJournal`) and returns `journalTaskCount`:
    - tasks project.json lacks are added;
    - nothing is removed: a task collected after the last save has an unsaved take, so collecting it again is right;
    - a task whose shot was never saved goes to the Video workspace list, to be collected into the Library.
- **Not covered:** a project that was never saved has no folder, so there is no journal until the first save.
- **Tests:** 2 in the new `runwayTaskJournal.test.ts`, plus 1 load test in `projectServiceTakes.test.ts`. tsc 0 errors; npm test 1466 pass / 81 known failures / 1 skipped.
- **E2E** (E2E profile, no Runway; a fake task injected through `updateShotsWithoutHistory`):
  - Opening wrote no file. Adding the task wrote the journal at once, while project.json did not have it.
  - After killing and relaunching Electron and reopening the project, shot 1 had the task again.
  - Removing it emptied the journal, and project.json stayed clean.
  - The test journal was deleted afterwards.

### R4-11: a draft enhanced in an earlier session is not offered again (2026-12-12, main, local, not pushed)
- **User request, same turn:** a generic version of R4-9/R4-10 for every other video provider was added as **R4-15**, to do right after R4-14. The old R4-15..18 became R4-16..19.
- **Verified by reading:**
  - `useRunwayVideo` kept "enhanced" in component state only, and VideoGenerationWorkspace unmounts on every workspace switch.
  - The enhanced MediaItem's id holds the enhancement task id, not the draft's, so nothing linked a saved 1080p video to its draft.
  - After a switch or a reopen, "Enhance draft to 1080p" was offered and paid again.
- **Fix:**
  - New `MediaItem.enhancedFromDraftTaskId`, set by `enhanceRunwaySeedanceDraft` and by `collectRunwayTask` for draft-enhance tasks. It is saved with the Library item.
  - `runwayPendingTasks.enhancedDraftTaskIds(media, shots)` returns those ids plus shot drafts with `upscaledUrl` (enhanced from Project Hub).
  - `useRunwayVideo` adds them to the "done" list. VideoGenerationWorkspace passes `mediaItems` and `shotPrompts`.
- **Not covered:** 1080p videos enhanced before this change carry no link. Their drafts are still offered, unless the draft is a shot's draft with an upscaled take.
- **Tests:** 2 new assertions in `runwayTaskFlow.test.ts` (enhance and collect both set the link), and 1 new test in `runwayPendingTasks.test.ts`. tsc 0 errors; npm test 1467 pass / 81 known failures / 1 skipped.

### R4-12: no Collect while this session still waits for the task (2026-12-12, main, local, not pushed)
- **Verified by reading** (reviewer's REPRO B): the "not collected" notice showed Collect as soon as a task was pending, including during the original wait (and, since R4-9, during filming's review passes). Collecting then gave two takes and recorded the cost twice.
- **Fix:**
  - New in-memory registry `runwayTasksInFlight` in `runwayPendingTasks.ts` (with subscribe/version for `useSyncExternalStore`).
    - `trackRunwayTask` marks a task when Runway accepts it, and releases it when the wait ends (result, failure or "still running" timeout).
    - Filming re-marks its tasks in `keepPending` and releases them in a `finally`, once the takes are attached or filming failed.
  - `RunwayPendingTasksNotice` (shots and Video workspace) uses the new `useRunwayTasksInFlight` hook. A task in flight shows "Runway task running … Its result is added when it is ready." with no Collect or Forget buttons.
  - `handleCollectRunwayTask` and `useRunwayVideo.collectTask` refuse in-flight tasks too.
- **Tests:** 1 new (registry lifecycle: during the wait, released on result and on timeout, kept by a filming-style finish). tsc 0 errors; npm test 1468 pass / 81 known failures / 1 skipped.
- **E2E** (E2E profile, fake task): the notice showed Collect/Forget, switched to "Runway task running" with no buttons when the app's own module instance marked the task in flight, and went back when it was released.
  - The fake task was removed afterwards. An autosave had written it into the E2E project's project.json and project.backup.json, so it was removed from both by hand.

### R4-13: Runway usage is not charged to the hosted balance (2026-12-12, main, local, not pushed)
- **Verified:**
  - `api/runway/proxy.js` always forwards the user's own key (`x-runway-api-key`).
  - The hosted web build still POSTed every usage entry to `/api/usage/record`. With no Runway rate there, each Runway credit was priced at the generic video rate and debited from the team's hosted balance; Runway's own preflight could also be blocked by it.
  - The new test reproduces it on the old handler: 150 credits gave a 402 "blocked".
- **Fix:**
  - New `src/utils/hostedBilling.ts` (`OWN_KEY_ONLY_PROVIDERS = ['runway']`, `usesOwnKeyOnly`). App no longer posts those entries, and `validateHostedGeneration` lets them through. They stay in the project's own usage ledger.
  - `api/usage/record.js` answers `billed: false, ownKey: true` for them (defence for older clients).
- **Open question for the user:** MachGen is described as "BYOK only" in the rate table but still has hosted rates, so it is still charged. It was not changed without knowing whether the hosted build calls it with a platform key.
- **Tests:** new `src/utils/hostedBilling.test.ts` loads the real handler with a fake Supabase: Runway is not billed and not blocked, and fal is still billed. tsc 0 errors; npm test 1469 pass / 81 known failures / 1 skipped. Not deployed; the Vercel function changes only on the next deploy.

### R4-14: a Runway voice is not lost or created twice (2026-12-12, main, local, not pushed)
- **Verified** (reviewer's REPRO V1 and code):
  - `waitForRunwayVoice` gave up on the first failed status check; `waitForRunwayTask` retries transient errors. The voice already existed on Runway, the UI showed only an error, and Create again made a duplicate.
  - VoiceWorkspace's `busy` was one value: any action ending meanwhile (rename, library pick) set it to null and re-enabled Create while a voice was still being created.
- **Fix:**
  - `waitForRunwayVoice` retries transient errors (`isTransientRunwayError`). Otherwise it throws the new `RunwayVoiceUnconfirmedError` ("created on Runway (id …) … do not create it again"), and VoiceWorkspace then refreshes the Runway voice list.
  - `busy` is a list of running actions: buttons are disabled while any action runs, and labels check their own entry.
  - `creatingRef` refuses a second Create before re-render.
- **Not done:** REPRO V2 to V4 from the same notes (test line writes files, upstream legacy voice fields, typeless clone sample) were not in the R4 list and are left as they are.
- **Tests:** new `src/services/runwayVoiceWait.test.ts` (503 then READY: one voice, three checks; a non-transient error gives the "created on Runway" error). tsc 0 errors; npm test 1471 pass / 81 known failures / 1 skipped. No E2E (needs Runway).

### R4-13 follow-up: MachGen is not charged to the hosted balance either (2026-12-12, main)
- **Verified:** `machgenService.ts` calls `https://api.machgen.ai` from the browser with the user's own `MGA_` key (`machgen_api_key`), with no platform proxy. Yet `record.js` had MachGen rates ("BYOK only"), so the hosted web build charged the team's balance as well.
- **User approved:** `'machgen'` was added to `OWN_KEY_ONLY_PROVIDERS` in `src/utils/hostedBilling.ts` and `api/usage/record.js`. The rate table was left in place, unused for billing.
- **Tests:** `hostedBilling.test.ts` also checks MachGen (not billed, nothing written). npm test 1471 pass / 81 known failures / 1 skipped. Takes effect on the next Vercel deploy.

### R4-15 research: collecting a job later, per provider (2026-12-12, official docs only, no API calls)
Every provider identifies a job by id + key with nothing session-bound.

| Provider | Poll by id | Job kept | Output URL | Billing |
|---|---|---|---|---|
| fal queue | GET queue.fal.run/{owner}/{app}/requests/{id}/status and /requests/{id} | payloads 90 days by default (X-Fal-Store-IO: 0 disables) | CDN, configurable; FAQ says ≥ 7 days | 5xx never charged |
| Higgsfield | GET /requests/{id}/status (returns expires_at) | 7 days after finish | 7 days | success only (reserve refunded) |
| xAI Grok | GET /v1/videos/{request_id} | unknown | "temporary", unknown | unknown |
| Gemini Veo 3.1 | GET /v1beta/{operation} | unknown | 2 days | blocked not charged |
| MAGI-2 via WaveSpeed | GET /api/v3/predictions/{id}/result | ~7 days | up to 7 days | unknown |
| MachGen | GET /api/v0/tasks/{id}, /assets/{id} | unknown | unknown | charged at submit; failed/cancelled refunded |
| Replicate | GET /v1/predictions/{id} | data removed after 1 h | 1 h | failed not charged |
| BytePlus ModelArk | GET .../contents/generations/tasks/{id} | 7 days (Draft 14) | 24 h, max 100 downloads | unknown |
| LTX | GET /v2/{endpoint}/{id} | up to 24 h after terminal | 1 h, refreshed by re-fetch | unknown |
| Runway | GET /v1/tasks/{id} | unknown | 24-48 h, refreshed by re-fetch | estimatedCost is the maximum |

- **Separate finding:** Google's Veo page says Veo 3.1 Preview in the Gemini API was shut down on 2026-10-22. The app still offers `veo-3.1-generate-preview` and `veo-3.1-fast-generate-preview` (App.tsx ~515). Not verified against the live API.
- **Code findings:**
  - Default waits: fal 10 min (video models 15-30 min), Higgsfield 20 min, xAI 5 min, MAGI-2/MachGen 30 min.
  - fal, Higgsfield and xAI end the wait on a single failed status check.
  - Each fal model parses its own result shape.

### R4-15 phase 1 (done): provider-neutral pending task, retrying waits, pending-tasks.json
The user chose: phased, fal first; Veo 3.1 noted for later (new low item **R4-L9**: Veo 3.1 Preview shut down in the Gemini API per Google's docs; models still offered in App.tsx).
- **`src/services/providerTasks.ts` (new):**
  - `TaskProvider`-aware `TaskStillRunningError` (`RunwayTaskStillRunningError` now extends it);
  - `isTransientProviderError` (network/abort/timeout, 408/425/429/5xx, from `status` or a "(NNN)" in the message);
  - `MAX_STATUS_CHECK_FAILURES = 5`;
  - `statusCheckFailed`, `waitRanOut`, `providerLabel`.
- **`types.ts`:** `TaskProvider`; `RunwayPendingTask` gets optional `provider` (absent = Runway), `statusUrl` and `responseUrl`.
- **Waits:**
  - fal `runFalQueueInner`: a failed status check is retried while transient (up to 5 in a row); a non-transient one, a wait that runs out, or a result that cannot be read after COMPLETED throws `TaskStillRunningError` with the request id. FAILED/ERROR/CANCELED still fail normally.
  - `runHiggsfieldQueue`: the same, and running out of checks is now an error (it used to fall through to "ended with status in_progress").
  - `generateVideoWithGrok` (xAI): the same.
- **Journal:**
  - The file is now `pending-tasks.json` (`PENDING_TASK_JOURNAL_FILE`). Load reads `runway-tasks.json` (`LEGACY_RUNWAY_TASK_JOURNAL_FILE`) and then `pending-tasks.json`, a union by task id.
  - A folder whose legacy file was read gets that file deleted after the first `pending-tasks.json` write, so a task removed later cannot come back from it.
- **UI:**
  - `RunwayPendingTasksNotice` names the provider.
  - The collect handlers (shot and Video) keep any `TaskStillRunningError`.
  - `collectRunwayTask` rejects a non-Runway task with a `TaskStillRunningError` (kept) until phase 2 adds collectors.
- **Not yet:** jobs are not registered as pending tasks yet. Phase 1 makes the error carry the job id and stops losing jobs to one failed status check. Phase 2 (fal) registers tasks and collects them.
- **Tests:**
  - `src/services/providerTaskWait.test.ts` (7 tests) bundles the services with esbuild, because their extensionless imports don't load in Node's runner. The error is matched by name because the bundle has its own class copy.
  - New load test `/r15` in `projectServiceTakes.test.ts` (both files, provider kept, legacy deleted once).
  - npm test: 1479 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **Observation (not changed):** `corsproxy.io` is still used by upstream code in falAiService, xaiService, replicateService, falAudioService and moodboardResearchService when not running in Electron (browser build). The key travels to a third party there. It is upstream code (84d4cd4); it could be a later item.

### R4-15 phase 2 (done): fal video jobs are listed while they run and can be collected
- **Design:** fal is called from many places (Project Hub shots, Make Video, Burst, Compositing, avatars) through about 25 generators, so jobs are not attributed to a shot. Every fal video job (`falTaskKind(model) === 'video'`) is listed in the **Make Video tasks list** (`videoRunwayPendingTasks`, saved with the project and in `pending-tasks.json`). Collect adds the result to the project's media; from there it can be put on a shot.
- **`providerTasks.ts`:**
  - `providerJobs` event bus: `started` (with the pending task) and `ended` (`kept` = TaskStillRunningError and not cancelled by the user);
  - `errorStatus`.
- **`falAiService`:**
  - `runFalQueue` announces a video job when fal accepts it (`onQueued` now also gets `requestId`, `statusUrl` and `responseUrl`), and announces `ended` on success, failure or cancel.
  - `falQueueGet` (own key, or the hosted proxy without one).
  - `collectFalVideoJob(pending)` asks for the status, then the result, and takes the video with `collectFalVideoUrls`. It records usage like a generation.
    - Kept (TaskStillRunningError): still running, network or 5xx failure, 401 or any other check failure.
    - Dropped (plain error): FAILED/ERROR/CANCELED, 404/410 (expired), or no video in the result.
- **`runwayPendingTasks.trackProviderJobs(store)`:** adds and marks in flight on `started`; on `ended` releases, and removes unless kept. App subscribes once and feeds the Video tasks list.
- **`runwayVideoModels.collectRunwayTaskResult`:** routes `provider: 'fal'` to `collectFalVideoJob`. It uses a dynamic import so node tests of runwayVideoModels don't load falAiService. `keepRunwayVideo` takes the provider name for its messages.
- **`useRunwayVideo`:** collect and forget messages name the provider.
- **Tests:**
  - `providerTaskWait.test.ts` +3. The esbuild bundle now shares the real `providerTasks.ts` through a plugin that marks it external, so the test can listen to job events. The tests cover announce/ended/kept, image jobs not tracked, and collect (completed, kept cases, dropped cases).
  - `runwayPendingTasks.test.ts` +1 (`trackProviderJobs`).
  - npm test: 1483 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **E2E** (fake job events through `/src/services/providerTasks.ts`, no fal call):
  - `pending-tasks.json` got the fal task with provider, model and statusUrl;
  - Make Video showed "fal task not collected … Collect Forget", and a second job "fal task running" without buttons;
  - a delivered job left the list;
  - Forget emptied the list and the journal.
  - Collect itself was not clicked (it would ask fal). The E2E project was left clean.
- **Next (phase 3, one commit each, asking first):** Higgsfield, BytePlus, MachGen, xAI, MAGI-2, then Replicate/Veo/LTX.

### R4-15 phase 3a (done): Higgsfield
- `runHiggsfieldQueue` announces video jobs (not Soul image jobs) when Higgsfield accepts them, with `statusUrl`, label and duration. It announces `ended` on success or failure, kept on TaskStillRunningError.
- `collectHiggsfieldVideoJob(pending)`:
  - kept: queued, in_progress, network or 5xx failure, 401, no key;
  - dropped: failed, nsfw, 404/410, or completed with no video.
  - It records usage like a generation. Higgsfield keeps finished requests for 7 days.
- `collectRunwayTaskResult` routes `provider: 'higgsfield'` (dynamic import).
- Tests: `providerTaskWait.test.ts` +2. npm test: 1485 pass / 81 known failures / 1 skipped. tsc: 0 errors. No E2E: App wiring is the same as for fal and was checked in phase 2.

### R4-15 phase 3b (done): BytePlus (Seedance 2.5 direct)
- `generateVideoWithBytePlusSeedance25`:
  - status reads go through a new `readSeedanceTask`;
  - a transient failed check is retried (up to 5 in a row); otherwise `statusCheckFailed`;
  - running out of checks is `waitRanOut` (before, it threw "ended with status running");
  - the task is announced when BytePlus accepts it, and announced `ended` (kept on TaskStillRunningError).
- `collectBytePlusVideoJob(pending)`:
  - kept: queued, running, network/5xx, 401;
  - dropped: failed, expired, 404/410, or succeeded with no video URL.
  - BytePlus keeps tasks 7 days but video URLs only 24 h. After 24 h a collect gets a dead URL: `keepRunwayVideo` then reports that it could not copy the video and keeps the link.
- `collectRunwayTaskResult` routes `provider: 'byteplus'`.
- Tests: `providerTaskWait.test.ts` +2. npm test: 1487 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-15 phase 3c (done): MachGen
- **`runMachgenTask`:**
  - status reads go through a new `readMachgenTask`;
  - a transient failed check is retried (up to 5 in a row); otherwise `statusCheckFailed`;
  - the 30-minute limit is now `waitRanOut` (the old plain "took too long" error lost the id);
  - new optional `onAccepted(taskId)`.
- **`generateVideoWithMachgen`:**
  - announces the task on acceptance; MachGen charges at submit;
  - announces `ended` only after the video is downloaded;
  - a failed download of a COMPLETED task throws `statusCheckFailed` (kept), because that video is paid for and still on MachGen.
  - Image tasks are not announced.
- **`collectMachgenVideoJob(pending)`:**
  - kept: PENDING, RUNNING, network/5xx, 401, or a failed download;
  - dropped: FAILED (MachGen refunds those) or 404/410 on the task or the asset.
  - MachGen does not document how long it keeps results.
- `collectRunwayTaskResult` routes `provider: 'machgen'`.
- Tests: `providerTaskWait.test.ts` +2. npm test: 1489 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-15 phase 3d (done): xAI (Grok direct)
- **Pre-existing upstream defect, fixed:**
  - xAI's documented reply to `GET /v1/videos/{id}` is `status: pending | done | failed` with the result in `video.url`. `extractVideoStatus` did not read `video.url`, so a done request threw "completed but did not return a URL". Not verified against the live API (the docs say so; no paid run).
  - `status: failed` without an `error` field also looped until the 5-minute timeout.
- **New `readGrokVideoState`:** url / failed (error, failed, expired, cancelled, done without URL) / running. **New `pollGrokVideo`.**
- **`generateVideoWithGrok`:** announces the request after xAI accepts it, and `ended` in a `finally` (kept on TaskStillRunningError).
- **`collectGrokVideoJob(pending)`:**
  - kept: pending, network/5xx, 401;
  - dropped: failed, expired, done without URL, 404/410.
  - xAI calls result URLs temporary, without saying for how long.
- `collectRunwayTaskResult` routes `provider: 'xai'`.
- Tests: `providerTaskWait.test.ts` +2, including the documented reply shape. npm test: 1491 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-15 phase 3e (done): MAGI-2 (Sand AI and WaveSpeed)
- **`magi2Service.ts`:** the two poll loops became one `waitForMagi2Job` over `readMagi2Job`, which parses by host, read from the status URL.
  - The job is announced on acceptance with `statusUrl` (the host can be read from it), then `ended` in a `finally`.
  - A transient failed check is retried (up to 5 in a row); otherwise `statusCheckFailed`.
  - The 30-minute limit is now `waitRanOut` (the old plain error lost the id).
  - The imports use `.ts` because the file is loaded by node tests.
- **`checkMagi2Job(pending, deps)`:**
  - kept: running, network/5xx, 401, no key for that host;
  - dropped: failed/cancelled/timeout/deleted, 404/410, or done without a URL.
  - **`magi2Editor.collectMagi2VideoJob`** builds the media item and records usage.
  - WaveSpeed keeps results about 7 days. Sand AI has no public retention docs; its endpoints follow the platform docs the code already cites.
- `collectRunwayTaskResult` routes `provider: 'magi2'`.
- Tests: `magi2Service.test.ts` +1 (both hosts: announce, retry, kept on outage or timeout, collect cases). npm test: 1492 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-15 phase 3f (done): Replicate and LTX HDR; R4-15 closed (Veo deferred to R4-L9)
- **Replicate, pre-existing upstream defects fixed:**
  - Both prediction waits (direct and hosted proxy) gave up after about 60 checks a second apart, about a minute, with a plain "Prediction timed out." That loses most paid video predictions, which take minutes.
  - The direct wait retried 5xx without counting them.
  - `generateVideoWithVeoReplicate` re-ran the model with a reduced payload after *any* error, which creates a second paid prediction when the first only timed out. It now rethrows a TaskStillRunningError.
- **Replicate, changes:**
  - New `getPrediction` (direct or proxy) and `createPrediction` (the old submit logic, unchanged).
  - New `waitForPrediction`: videos get 30 minutes at 3 s; other predictions keep about 60 checks at 1 s. A transient failed check is retried (up to 5 in a row). A timeout is `waitRanOut`; a check that cannot be made is `statusCheckFailed`.
  - `runReplicateInner` announces video predictions (`statusUrl` = `urls.get`) and `ended` in a `finally`.
  - `replicateTaskKind` also treats omni-human and rife as video (longer wait, tracked).
  - `collectReplicateVideoJob`:
    - kept: starting, processing, network/5xx, 401;
    - dropped: failed/canceled, `data_removed` or null output (Replicate keeps API results for an hour), 404/410.
- **LTX HDR (`ltxService.ts`, `.ts` imports for the node tests):**
  - `waitForCompletedJob` retries transient checks; the timeout becomes `waitRanOut`, a failed check `statusCheckFailed`.
  - `upscaleVideoToAcesHdr` announces the job (`statusUrl` = base + `/video-to-video-hdr/{id}`, duration 0, because `duration` is required) and `ended` in a `finally`.
  - New `collectHdrJob` and `collectLtxHdrJob`. LTX keeps finished jobs for up to 24 h. The result is the same EXR ZIP media item as a normal run, and Collect puts it in the project's media.
- `collectRunwayTaskResult` routes `replicate` and `ltx`.
- **Tests:** `providerTaskWait.test.ts` +1 (Replicate: 70 checks with hiccups succeed, announce, kept, collect cases) and `ltxService.test.ts` +1. npm test: 1494 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **R4-15 status:** done for fal, Higgsfield, BytePlus, MachGen, xAI, MAGI-2, Replicate and LTX. Veo (Gemini) is deferred with R4-L9. Next: R4-16.

### R4-16 (done): work from a replaced project no longer lands in the open one
- **Verified:** reviewer repro E (`review-notes/runway/task-lifecycle-repros.test.ts`) plus a code trace. Project Hub, Make Video and the other workspaces write results through App setters by shot number, so a filming flow that ends after another project was opened writes into that project.
- **Fix (App):**
  - **Session state:** the existing `projectSessionRef` is now mirrored as state (`projectSession`) by `startProjectSession()`, which load, new folder and close call. It records the replaced project (path, shots, video tasks, task journal) in `replacedProjectsRef`.
  - **`sessionWriters`:** a `useMemo` per session wraps the writers given to workspaces: `setShotPrompts`, `updateShotsWithoutHistory` and `updateShotsInWholeHistory` (Project Hub plus the two other `setShotPrompts` props), the Video task list, and the 12 `onAddGeneratedMedia` callbacks. A long-running flow holds the writers of the render it started in, so after a switch they no longer apply.
  - **Late writes go to the replaced project:** a late shot or video-task update keeps only the pending tasks it *adds*, through new `utils/projectSessionGuard.ts` (`lateShotUpdate`, `lateVideoTaskUpdate`, `unionTaskJournals`). They are written to the replaced project's `pending-tasks.json`, so a task accepted after the switch is collected on reopen.
    - Deliveries, removals and edits are dropped; the task stays in that journal and Collect fetches it again.
    - Late media for a replaced project are dropped, with a console warning.
  - **Confirmation:** `confirmLeavingRunningWork()`, using the new `runwayTasksInFlight.count()`, asks before load, new folder or close while paid jobs are being waited for. `handleLoadProject` takes `leavingConfirmed` so the folder picker doesn't ask twice.
- **Tests:** `src/utils/projectSessionGuard.test.ts` (4). npm test: 1498 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **E2E** (E2E project, fake in-flight id, no provider call):
  - Close with a job in flight showed the dialog; Cancel kept the project open.
  - After OK closed it, the Project Hub pending-task writer captured before the close was called with a new task for shot 3. The new (empty) state was untouched, and the closed project's `pending-tasks.json` got the task on shot 3.
  - Reopening showed the task on shot 3.
  - Cleaned up afterwards: project.json had no fake ids, the journal was removed, and no E2E Electron is left.
- **Known limit:** a provider job (fal etc.) *accepted* in the second or so between submit and acceptance, after a switch, is announced through `providerJobs` to the open project's Video list. Rare; not handled.

### R4-17 (done): "Film all" uses each shot's own model and reports what it skipped or failed
- **Verified by code trace:**
  - `handleGenerateAllVideos` and `handleRefilmContinuityPriorityShots` filtered and validated with the *toolbar* model (`isTextOnlyVideoModel`, `requiresShotAudio`, Kling motion and O3 reference checks), while `handleGenerateShotVideo` films with `resolveShotFilmingSettings(shot)` (the shot's override).
  - A voiceover-needing toolbar model blocked the whole batch, even for shots overridden to image models.
  - A voiceover-needing override threw inside the loop, which did `break` with only a `console.error`: the batch stopped silently.
  - A shot without a frame under a frame-needing override returned early and was counted as filmed.
- **Fix:**
  - New pure `filmingBlocker(...)` in `utils/filmingShotSettings.ts`, mirroring the checks at the start of `handleGenerateShotVideo`: voiceover, references-only Burst Frame, storyboard/start frame, motion reference.
  - In Project Hub, `shotFilmingBlocker(shot)` resolves the shot's settings, and the shared `filmShotsInTurn(candidates, …)` does the rest:
    - skips blocked shots and uncollected Runway takes, each with its reason;
    - films the others one by one;
    - **continues after a failed shot**, but stops when the error is the user's cancel ("Cancelled." / AbortError);
    - ends with a message such as "Filmed X of N shots. Failed: … Skipped: …", returned to agent callers as `error`.
  - Both batch handlers use it.
- **Tests:** `src/utils/filmingBlocker.test.ts` (4). npm test: 1502 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **No E2E:** "Film all" on a filmable shot starts paid generations. The user should try it with mixed per-shot overrides.

### R4-18 (done): Claude Code installed with npm on Windows (claude.cmd) starts
- **Reproduced:** with the reviewer's probe (`review-notes/agents/claude-adapter-probe.js`, pointed at this repo), which runs the real `claude-agent-acp` adapter through `AcpConnection` with a **fake** Claude CLI (no real agent turn).
  - With `claude.cmd`, the adapter logged `spawn EINVAL` and the fake CLI was never started. The Claude Agent SDK spawns `CLAUDE_CODE_EXECUTABLE` without a shell, and Node refuses .cmd/.bat that way.
- **Fix (`electron/agent-utils.js`):**
  - New `cmdShimTarget(cmdPath)` reads an npm cmd-shim and returns the quoted `.js`/`.mjs`/`.cjs`/`.exe` it runs: `%dp0%` is resolved to the shim's folder, the shim's own `node.exe` is skipped, and the target must exist.
  - New `directExecutable(path)` uses that target for a .cmd/.bat, and leaves the path unchanged otherwise.
  - `local-agents.js` sets `CLAUDE_CODE_EXECUTABLE` from it. When a shim cannot be resolved, it logs a hint.
- **After the fix:** the probe starts the fake CLI with the expected text-only flags. The result is now identical to the .js case, and the session then fails only because the fake CLI does not speak the protocol.
- **Side note:** the adapter's `claude auth status` probe spawns a .js target directly (`EFTYPE`). The adapter treats that as "not reported", which is not fatal; only the identity readout is missing.
- **Codex is not affected:** `codex-acp` spawns `CODEX_PATH` through cross-spawn on Windows.
- **Tests:** `electron/agent-utils.test.js` +2, using the standard npm shim template. npm test: 1504 pass / 81 known failures / 1 skipped.
- **The user should test** a real npm-installed Claude Code on Windows.

### R4-19 (done): text steps stop when the agent goes quiet, and can be cancelled
- **Verified:**
  - `electron/agent-writer.js` had a 45 s start limit and a 15-minute *total* cap only. An agent that hung after the prompt held one of the two `agentTurnQueue` slots for 15 minutes.
  - The text steps (`generateContentWithAgent`, used by geminiService/autoCut/editorAgent through `withAgentLlm`) were not in the Activity center and had no way to be cancelled. Only the AI Writer had a Cancel button.
- **Fix:**
  - **Idle limit (`agent-writer.js`):**
    - New `WRITER_IDLE_TIMEOUT_MS` = 5 min. Any session update (text, thought, tool call, plan) resets the clock, which starts when the prompt is sent.
    - The turn ends with "sent nothing for 5 minutes; the turn was stopped". The 15-minute cap stays.
    - `writeText(payload, limits)` takes the limits for tests; IPC passes only the payload.
    - The cancel message is now generic: "The <agent> turn was cancelled." It used to say "Script generation…".
  - **Cancel (`agentLlmService.ts`):**
    - New `trackedAgentWrite(write, cancelWrite)`, the default writer of `generateContentWithAgent`. Each turn (and its JSON retry) is an Activity center task, "<agent> text step" (kind `agent`).
    - The task's Cancel calls `cancelLocalAgentWrite`: a queued turn is dropped, and a running one is cancelled in the main process. The task is then marked cancelled, and the caller gets "The <agent> text step was cancelled.".
- **Tests:**
  - `electron/agent-writer.test.js` +2: the idle stop, a slow but streaming turn that is not stopped, and cancelWrite.
  - `agentLlmService.test.ts` +3: task done, Cancel, failed.
  - npm test: 1509 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **No real agent turn was run** (standing rule). The user should try a text step with Codex or Claude Code and cancel it from the Activity center.

### R4-L1 (done): undoing a merge no longer puts one pending task on two shots
- **Cause:** `carryRunwayPendingTasks` (the undo/redo carry) copied the current tasks onto the restored shots **by shot number**.
  - After merging 2 into 1, shot 1 holds task t1. On undo, shot 1 got t1 from the current state, and shot 2 kept t1 from the snapshot, because shot 2 does not exist in the current state.
  - Both shots then showed Collect. Collecting on each downloaded the take twice and recorded the cost twice. The reviewer's repro is `review-notes/runway/task-lifecycle-repros.test.ts` (REPRO C).
- **Fix (`utils/runwayPendingTasks.ts`):** a task has one holder.
  - A current task that the restored state places on another shot goes to that shot.
  - A restored task that is still pending takes its latest copy.
  - A shot that exists only in the restored state keeps its own tasks, as before (undoing a delete).
  - Unchanged shots keep their identity.
- **Tests:** `runwayPendingTasks.test.ts` +3: merge undo and redo, merge then collect then undo, a task started after the snapshot, and delete undo. npm test: 1512 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **Limit (not new):** after merge → collect → undo, the restored shot 2 shows the collected task again, just as undoing a delete already did. The carry cannot tell a collected task from one whose shot was deleted. Collecting it again would download the take again.

### Agent activity window (user request, 2026-12-12, between R4-L1 and R4-L2)
- **Asked for:** feedback while agents work, through a floating window that appears and closes by itself, keeps a history, and has a turn selector.
- **Before:**
  - only the assistant chat showed live agent output;
  - the AI Writer showed a spinner;
  - text steps showed only an Activity center row (added in R4-19).
- **Main process:**
  - `agent-utils.writerActivity(update)` turns an ACP update into `{kind: text|thought|tool|plan}`. A tool call carries only its id, title and status: raw tool inputs are not forwarded.
  - `mergeActivity` joins pieces.
  - `agent-writer.js` batches each turn's activity every 150 ms, sends it on `localAgents:writeActivity` (`{requestId, items}`), and flushes before returning. `setActivityBroadcast` is used in tests.
  - Preload: `localAgents.onWriteActivity`.
- **Renderer:**
  - `services/agentActivity.ts` is a store that lives in memory only:
    - each turn goes queued → running → done/failed/cancelled;
    - the last 50 turns are kept;
    - prompts are cut to 20k characters, and stored text per turn is limited to 200k (the newest is kept);
    - tool updates merge in place, and the latest plan replaces the previous one.
  - `agentWriterClient.writeTextWithLocalAgent(agent, text, id, label?)` records each turn: begin, start when a queue slot frees, then finish. It subscribes to the activity once.
  - Step names:
    - `agentLlmService.agentStep(label, params)` keeps the name in a WeakMap, so nothing extra is sent to Gemini.
    - 33 text calls in geminiService are labelled (Script, Shot prompts, Scene breakdown, …), as are autoCut ("Auto cut") and the editor agent. The AI Writer is "AI Writer script".
    - Other calls are named after the first meaningful line of the request. A JSON retry is "<step> (retry)".
    - The Activity center row now reads "<step> (<agent>)".
  - `components/AgentActivityWindow.tsx`, shown bottom right:
    - it opens on a new turn, selecting the active one;
    - it closes 6 s after nothing runs, unless pinned or under the pointer;
    - the list shows each turn's status dot, agent and duration;
    - the detail shows the prompt sent (folded), then the stream: thoughts folded except the live one, tool rows, the plan, the reply text with auto-scroll, and the error;
    - it has Cancel, Clear and Pin buttons.
  - Header: an "Agents" button (with "· n" while turns run) appears after the first turn of the session and reopens the window.
- **Tests:**
  - `agentActivity.test.ts` (5);
  - `agent-utils.test.js` +1;
  - `agent-writer.test.js` +1 (batched stream, flushed);
  - `agentLlmService.test.ts` +1 (step names, retry, request object untouched).
  - npm test: 1520 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **E2E (fake turns fed to the store, no agent started):**
  - the window opened, listed the turns, and showed the stream (thinking, plan, failed tool, text) with Cancel;
  - it closed by itself after about 6 s, and "Agents" reopened it;
  - the real client path with an unknown agent id recorded a failed turn named after the prompt, with the main process error;
  - preload exposes `onWriteActivity`.
  - The live stream from a real agent through IPC is covered by the writer test only, so the user should watch a real text step.

### R4-L2 (done): `project_upsert_shots` refuses odd shot numbers
- **Verified:** `upsertShots` refused only numbers of deleted or merged shots.
  - Shot 2.5 became a new shot "2.5", a number that ends up in file names and labels.
  - Shot 5000 became shot 5000 and raised the never-reuse mark to 5000 for good.
- **Fix (`services/projectAgentTools.ts`)**, outside `replace` (where the agent's numbers only group entries and are renumbered):
  - A requested number must be a whole number from 1.
  - A new number may be at most `ceiling + inputs + 100` (`MAX_NEW_SHOT_NUMBER_GAP`). Small gaps stay allowed, as the existing tests intend: "a number above everything ever used is a new shot with exactly that number".
  - The errors tell the agent to omit "shot" and give the number the new shot will get.
- **Tests:** `projectAgentTools.test.ts` +1. npm test: 1521 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-L3 (done): the SDK embed keeps the never-reuse mark for shot numbers
- **Verified:** `src/sdk/StoryProjectPage.tsx` rendered ProjectHubWorkspace without `getHighestShotNumber` (Project Hub then falls back to `?? 0`), and without App's `reissueRetiredShotNumbers` safety net.
  - Deleting shot 3 and then inserting a shot reused 3, together with its files on disk and its references. This is the reviewer's DEFECT 5.
- **Fix:**
  - New `utils/shotEditing.guardShotNumbers(prev, next, highest)` returns the guarded list and the new mark.
  - `StoryProjectPage` keeps a mark: the highest of the optional new `highestShotNumber` prop and every shot it has seen.
    - It passes `getHighestShotNumber` to Project Hub.
    - It wraps `setShotPrompts` with the guard, reading the mark outside the updater.
    - It reports a raised mark through the new `onHighestShotNumberChange`.
  - A host that saves projects should pass `highestShotNumber` (the desktop app's `projectHub.lastShotNumber`). Otherwise the mark only covers the current session. (Review 6, L13: the iframe embed could not do this until then; see R6-L13.)
- **Tests:** `shotEditing.test.ts` +1: delete, then insert gets 4, and a stray reuse is renumbered. npm test: 1522 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-L4 (done): "Play test line" no longer writes an audio file into the project on every press
- **Verified:** `VoicePickerModal.runTest` called `speakWithVoice(…, { projectPath })`, and `keepRunwayVideo` copied every Runway test line into the project folder. Pressing it again with the same text paid again and added another file.
- **Fix:**
  - The test line is generated with `projectPath: null`, which keeps a blob in memory (ElevenLabs already returned one).
  - The modal remembers the last test (`voiceTestKey(text, voice)` in `utils/characterVoice.ts`: trimmed text, provider, voice id, model, output format, sorted settings). An unchanged press replays it without generating again.
  - A replaced test's blob is revoked, and so is the last one when the modal closes.
  - The modal's now-unused `projectPath` prop was removed, along with the two callers in Project Hub.
  - Preset samples (`generatePresetSample`) are unchanged: they still go to the app's sample cache, as intended.
- **Tests:** `characterVoiceTestKey.test.ts` (1). npm test: 1523 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-L5 (done): a Runway POST that may have reached Runway no longer says "was not started"
- **Verified:** `submitRunwayTask` turned every POST failure into "<label> was not started. …", including a lost connection, a 5xx or 504 gateway timeout, or an unreadable 2xx answer. In those cases Runway may have created and charged the task.
- **Fix (`services/runwayService.ts`):**
  - New `runwaySubmitMayHaveStarted(error)`. It returns true for a RunwayHttpError of 5xx or 408, and for TypeError (network), SyntaxError (unreadable 2xx), AbortError, TimeoutError and NetworkError.
  - A 4xx refusal or a request that was never sent (no key, body too large) still says "was not started".
  - In the uncertain case, `runwaySubmitFailureMessage` says the task may have started and been charged, and asks the user to check the task history in the Runway developer portal before trying again. The public API has no way to list tasks, and without a task id there is nothing to collect.
- **Tests:** `runwayTaskFlow.test.ts` +2: 503, 504, unreadable 200 and a network error through the real flow, plus the classifier. npm test: 1525 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R4-L6 (done, by decision): fork installers keep upstream's identity, now documented
- **Verified:** `package.json` has `build.appId` set to `com.aivideoproductioneditor.app` and `productName` set to "AI Video Production Editor". Fork Release does not override either.
  - As a result, a fork installer replaces an upstream install, and both share `%APPDATA%\AI Video Production Editor`: settings, keys (localStorage), recent projects and caches.
- **User's choice (2026-12-12):** keep the shared identity, since they use the fork instead of upstream, and document it. Separating would need a one-time copy of the settings, or would start the fork empty.
- **Changes:**
  - `fork-release.yml`: a header comment explains why.
  - Each release body now begins (via `--notes` before the generated notes) with "Fork build. It installs over the upstream … and shares its settings and API keys …; projects are not affected. The installers are unsigned."
  - The job summary has the same line.
  - `docs/BUILD_GUIDE.md`: a new "Fork release workflow" entry.
- **No code change, so no tests.** The workflow change has not been run; it applies at the next Fork Release.

### R4-L7 (done): a reload cancels the agent turns the page started; a hanging version probe no longer leaks a process
- **Probe leak, verified with a real process:**
  - `readVersion` used `execFile(…, { shell: true, timeout: 8000 })` for a .cmd shim. On timeout it killed cmd.exe only. A hanging `.cmd` reproduced it: "killed cmd.exe | program still alive: true".
  - Fix: new `process-tree.runShortCommand(command, args, {timeoutMs, shell, env})` resolves with stdout, or null on failure or timeout. On timeout it calls `stopProcessTree` (`taskkill /T /F` on Windows). `readVersion` uses it.
- **Orphaned turns:** after a reload or a closed window, the main process kept running the page's turns.
  - A text turn held an agent slot, up to the idle limit or the 15-minute cap.
  - A chat turn waiting for a permission could never be answered: the waiter timed out only after 10 minutes.
  - Fix:
    - New `electron/renderer-lifecycle.js`: `whileRendererLives(sender, onReset)` and `untilRendererResets(sender, onReset, work)` watch the requesting webContents for `did-navigate` (a full main-frame navigation, which includes a reload), `render-process-gone` and `destroyed`.
    - `localAgents:writeText` cancels its request (`cancelWrite`) when that happens, and `localAgents:prompt` (main.js) cancels the agent's turn.
    - `AcpConnection.cancel()` now also answers every waiting permission request with "cancelled", as ACP requires.
- **Tests:**
  - `renderer-lifecycle.test.js` (5);
  - `local-agents-cancel.test.js` (1);
  - `process-tree.test.js` +2, including a real hanging .cmd whose program must end.
  - npm test: 1533 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **App boot check:** the main process was rebuilt and the E2E app booted; `listWriters` (which uses the new probe) listed the three agents. A reload during a real agent turn was not tested, because no real agent turns are run.

### R4-L8 (done): saving into another project's folder asks first; the backup keeps the replaced file; a load with a duplicate shot number keeps the other numbers
- **Verified by reading:**
  - Save As, a first save, and the agents' `project_save`/`project_save_as` wrote into any folder; a `project.json` already there was replaced without a word. "Open folder" offered to load an existing project, and on "Cancel" it started the open project there, so the next save replaced it.
  - `writeProjectJsonAtomic` wrote `project.backup.json` with the NEW content after every save, so the backup could never bring back what a save replaced.
  - `normalizeShotPromptList` (App, used on load and on collaborative snapshots) renumbered every shot 1..n when two shots shared a number, which moved every shot away from its frames, takes, Kling slots and pending tasks.
- **Fix:**
  - New `src/utils/projectFolder.ts`: `sameProjectFolder(a, b)` (slashes, trailing slash, drive-path case) and `otherProjectInFolderMessage`.
  - `saveProjectAt`: when the target folder is not the open project's own folder and already holds a `project.json`, agents get an error ("Choose an empty folder.") and the user is asked "Save here anyway?". "Open folder" asks a second time before starting the open project in a folder that holds another one.
  - New `electron/project-file.js` (moved from main.js): `writeProjectJsonAtomic` copies the previous `project.json` to the backup before the rename, if it parses. A torn previous file is not copied over a good backup. The first save of a folder still writes a backup. The load fallback (primary unreadable → backup) is unchanged.
  - New `shotEditing.uniqueShotNumbers(shots, highest)`: the first shot with a number keeps it; only a later duplicate or a missing number gets a new one above every number in use and above `lastShotNumber`. Load raises `highestShotNumberRef` to the highest number loaded.
- **Not changed:** the files of the other project are still overwritten if the user confirms "Save here anyway?".
- **Tests:**
  - `electron/project-file.test.js` (2, real temp folder);
  - `projectFolder.test.ts` (1);
  - `shotEditing.test.ts` +1.
  - npm test: 1537 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **App check:** the main process was rebuilt and the E2E app booted. Two saves through `window.electron.project.saveProject` into a scratch folder left `project.json` = second and `project.backup.json` = first. The confirmation dialogs were not clicked through in the app.

### R4-L9 (done): Veo through the Gemini API stops before any request; Auto no longer picks it there
- **Google's docs (2026-12-13; ai.google.dev now redirects to aistudio.google.com/docs):**
  - the deprecations page lists `veo-3.1-generate-preview`, `veo-3.1-fast-generate-preview` and `veo-3.1-lite-generate-preview` as shut down on October 22, 2026, replacement `gemini-omni-1.2-flash`;
  - `veo-3.0-*-001` and `veo-2.0-generate-001` were shut down on June 30, 2026, and the Veo 3.0 previews on November 12, 2025;
  - Gemini Omni Flash uses the Interactions API (`POST /v1beta/interactions`, `response_format`), so it is not a model-id swap.
- **What the app did:** Project Hub (toolbar default `veo-3.1-fast-generate-preview`), Video Generation, Nodes, the Smart Fill and "Generate Video (Veo)" tools and the agents all called the shut-down ids through the Gemini API. Auto (Project Hub) ranked Veo first for dialogue, animal, environment, architecture and food shots.
- **The user chose:** retire now, Gemini Omni Flash later.
- **Found while doing it:** with "Run Google models via: Replicate" the same ids run as `google/veo-3.1` and `google/veo-3.1-fast` on Replicate. So the options stay, and only the Gemini API route is blocked.
- **Fix:**
  - New `src/utils/geminiVeo.ts`: `isGeminiVeoModel`, `geminiVeoShutdownMessage`, `geminiVeoAvailable`, `withoutShutDownVeo`.
  - `geminiService.generateVideoWithVeo` rejects before any request (and before a task is created) when Google models do not run through Replicate. The message says nothing was sent or charged, and how to switch to Replicate. Every Veo caller goes through it.
  - Project Hub:
    - Auto leaves Veo out unless Google runs through Replicate;
    - the toolbar default is now Auto;
    - the Veo option descriptions say they need Replicate;
    - "Film all" skips a Veo shot with that reason (`filmingBlocker` gets `veoUnavailable`).
  - The Settings hint under "Run Google models via" says Veo needs Replicate.
- **Not changed:** the cost rates keep the Veo rows (old ledger entries). Video Generation's Auto never ranked its `veo`/`veo-fast` ids, so it needed no change. A saved toolbar or shot preference that names Veo stays; it gets the message when filmed.
- **Later:** Gemini Omni Flash through the Interactions API.
- **Tests:**
  - `geminiVeo.test.ts` (2);
  - `filmingBlocker.test.ts` +1.
  - npm test: 1540 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **App check:** in the E2E app, with the Google route set to Gemini, `generateVideoWithVeo(…, 'veo-3.1-fast-generate-preview')` rejected with the message and made no request to Google; the route setting was restored afterwards. The Replicate route was not run, because it is paid.

## Current request and investigation: review 5 backlog (2026-12-13)

The user pasted another independent review (line numbers from a snapshot before the R4 fixes; its repros `repro-runway-money.test.ts` and `repro-data-safety.test.ts` are not on this machine). Verified by reading against `942da8a`:
- **Already fixed:** H1 part 1 (R4-9), H2 (R4-11), H3 (R4-5: kept files are not re-allocated), M1 (R4-12), M4 cancel/idle limit (R4-19) and Codex MCP/web search (R4-3), L2 (R4-L4).
- The user said to record the open ones and go one at a time, starting with R5-1 and R5-2.

**High**
- [x] R5-1 (H1 part 2): storyboard regeneration and director apply replace shots without checking pending Runway/provider tasks or shots being filmed; the confirmation only counts shots with frames or videos.
- [x] R5-2 (H4): `selectShotTake`, review "select best" and `removeShotTakes` work on `videoVersions`, not `takesOf(shot)`: on upstream projects the shown take drops out of the list.

**Medium**
- [x] R5-3 (M2): Runway resolution selects (Filming toolbar, ShotAdvancedWindow) show the raw value, not `effectiveRunwayResolution`: after a model switch they can show 480p and bill 720p.

**Low**
- [x] R5-4 (M3): `savedTakeFiles` hits are trusted without checking the file still exists; agent Save As with edits during the save keeps URLs on the old folder; `c:` vs `C:` file URLs count as different folders.
- [x] R5-5 (M4 rest): Codex sessions are not ephemeral (`~/.codex/sessions/`); Antigravity has no `disableBuiltInTools` / extra flags and its login command opens the TUI (flags not verified against `agy`); POSIX stop does not reach grandchildren; `dispose` removes temp folders without awaiting `stop()`.
- [x] R5-6 (L1): without `lastShotNumber`, the high-water mark ignores numbers still referenced by reviews, Scene Wall and Set Design; `lastShotNumber` is not synced over Yjs.

### R5-1 (done): regenerating the storyboard or applying the director no longer drops shots that are filming or hold paid tasks
- **Verified by reading:**
  - `handleGenerateStoryboard` asked only for a full regeneration over shots with frames or videos (scoped runs never asked).
  - `handleApplyDirectorToStoryboard` asked only when replaced shots had frames or videos.
  - Neither looked at shots being filmed, or at `runwayPendingTasks`. A shot holding only an uncollected paid task was replaced without a word. Undo brought it back, but after a save or close the task id was gone. A result still rendering arrived for a shot that no longer existed.
- **Fix:**
  - New helpers in `runwayPendingTasks.ts`: `replacedShotRisks(shots, isBusy, accepted?)`, `replacedShotsBusyMessage`, `replacedShotsPendingWarning`.
  - ProjectHub:
    - `isShotBusyForReplace` = `isShotBusy` or a task still in flight.
    - `confirmReplacingShots(replaced, action, ask, accepted?)`: refuses with an error banner while a replaced shot is busy. It adds the "not collected (already paid)" warning to the confirmation, and asks even when no frame or video question is needed.
  - Storyboard generation checks the shots it will replace (all, or those of the selected scenes) at the start, and again before applying, against the list as it is then. At that point it asks only about tasks that appeared during the run, and clears the loading state when it stops.
  - Director apply uses the same check for the shots it replaces.
- **Not changed:** the pending tasks are not moved anywhere. The user is told to collect them first, as when deleting a shot.
- **Tests:** `runwayPendingTasks.test.ts` +1. npm test: 1541 pass / 81 known failures / 1 skipped. tsc: 0 errors. No E2E: both paths need model calls.

### R5-2 (done): choosing or removing a take keeps the shown take of an upstream project
- **Verified by reading:** an upstream project can load with `videoUrl` on its local file and `videoVersions` holding only raw remote URLs. Three paths broke it:
  - `selectShotTake` ("Use take") and review "select best" set `videoUrl` without folding the shown take into `videoVersions`, so the local take dropped out of `takesOf`, and out of `videoVersionPaths` at the next save.
  - `removeShotTakes` (removing unreadable takes after a save) filtered `videoVersions` only, which could leave `selectedVideoIndex: -1`.
  - `stepTake` (the arrows) was already right.
- **Fix:** new `shotTakes.selectTake(shot, url)`, which works over `takesOf` and stores that list, and ignores a URL that is not a take of the shot. Both ProjectHub paths use it. `removeShotTakes` filters `takesOf(shot)`.
- **Tests:** `shotTakes.test.ts` +1. npm test: 1542 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R5-3 (done): Runway resolution selects show the resolution that is sent and billed
- **Verified by reading:** the Filming toolbar and the ShotAdvancedWindow bound the select to the raw `runwayResolution`. Filming sends `effectiveRunwayResolution(model, value)`, which falls back to the model's default. A value kept from another model (2K on MiniMax H3, then Seedance 2.5) matched no option, so the select showed its first option (480p) while 720p was sent and billed.
- **Fix:** new `runwayVideoOptions.shownRunwayResolution(model, picked)`, which gives the effective resolution for Runway models and the value unchanged otherwise. Both selects use it. The stored value is unchanged until the user picks another one.
- **Tests:** new `runwayVideoOptions.test.ts` (1). npm test: 1543 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R5-4 (done): take files deleted outside the app are written again; Save As with edits during it ends on the new folder; drive-letter case
- **Verified by reading:**
  - `savedTakeFiles` (URL → path this session wrote) was trusted without checking the file. A take deleted or moved in Explorer while the app was open was not written again, and project.json named a missing file.
  - App: a Save As with changes made during it skipped the reopen from the new folder, so the project kept using the old folder's files until reopened by hand. The registry prevented duplicate copies.
  - `projectRelativePath` compared file URLs case-sensitively, so `file:///c:/…` and `file:///C:/…` were different folders and an in-project take was copied again.
- **Fix:**
  - `saveProjectToFolder` checks every registry entry with `statProjectPath` (in parallel) and forgets the missing ones. Those takes are read and written again, or reported as unreadable. A failed check keeps the entry.
  - `saveProjectNow`: after a Save As with changes during it, save again into the new folder (up to two more times), then reopen from it once a save finishes with nothing changed.
  - `projectRelativePath` upper-cases the drive letter of both URLs before comparing.
- **Tests:**
  - `projectServiceTakes.test.ts` +1 (deleted take written again, project.json names an existing file);
  - `shotTakes.test.ts` +1 (drive case).
  - The App Save As loop is not covered by a test.
  - npm test: 1545 pass / 81 known failures / 1 skipped. tsc: 0 errors.

### R5-5 (done, in part): agents stopped as a process group on macOS/Linux; quit removes temp folders after the agent stops; Antigravity asks for no built-in tools
- **Verified by reading:**
  - `stopProcessTree` signalled only the child's pid outside Windows. codex-acp starts `codex app-server` and has no SIGTERM handler (it shuts down on stdin close), so its children could be orphaned.
  - `agent-writer.dispose` called `stop()` without waiting and removed the folder at once.
  - Antigravity's text-only session params were `{}`.
- **Fix:**
  - `process-tree`: new `treeSpawnOptions()` returns `{ detached: true }` outside Windows. Agents and the version probe are spawned with it, so each is a process-group leader.
  - Outside Windows, `stopProcessTree` closes stdin, then sends SIGTERM and, after the grace period, SIGKILL to `-pid` (the group). It falls back to the child alone when that fails. `killFn` is injectable. Windows is unchanged (`taskkill /T /F`).
  - `dispose()` removes each running turn's folder once its agent's `stop()` has settled, and returns that promise. Quitting does not wait for it; a busy folder is still swept at the next start.
  - `textOnlySessionParams('antigravity')` returns `{ _meta: { disableBuiltInTools: true } }`.
- **Not done:**
  - **Codex sessions stay persistent:** codex-acp 2.2.2 calls `threadStart` without `ephemeral` in `newSession` and reads no ACP parameter for it (only its own title helper uses `ephemeral: true`). Changing it would mean patching the adapter.
  - **Antigravity:** the reviewer's `--include-default-customizations=false` / `--sandbox` flags and `agy acp --login` were not applied. `agy` is not installed here, so they cannot be verified, and an unknown flag could stop it from starting. The `disableBuiltInTools` key is also the reviewer's finding, unverified. An unknown `_meta` key is ignored.
- **Tests:**
  - `process-tree.test.js` +3 (group signals and stdin, fallback, spawn options). The old Linux tests now use a fake `killFn`, so a fake pid never reaches the real `process.kill` (on Linux, `-pid` is a real group). The real-process test spawns like the agents.
  - `agent-writer.test.js`: dispose waits for stop before removing the folder. The fake stop takes a tick; the test fails with the old dispose.
  - `agent-utils.test.js`: Antigravity params.
  - npm test: 1548 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **App check:** the main process was rebuilt and the E2E app booted. `listWriters` showed Claude Code 2.1.346 and Codex 0.174.0 (version probes through the new spawn), and Antigravity not installed. POSIX behaviour is not run here (Windows).

### R5-6 (done): numbers still referenced elsewhere are not reissued; the high-water mark is shared in collaboration
- **Verified by reading:**
  - On load, the high-water mark was `lastShotNumber`, or (since R4-L8) the highest loaded shot. For a project saved without `lastShotNumber` whose last shots were deleted, numbers still named by review tasks and annotations, Scene Wall links or provenance were reissued, and the new shot inherited the old one's notes and links.
  - The collaborative doc had no `lastShotNumber`.
- **Fix:**
  - New `src/utils/referencedShotNumbers.ts`: `highestReferencedShotNumber(...sources)` reads `shotNumber`, `sourceShot`, a numeric `shot`, and arrays named `…ShotNumbers`. It counts integers 1–100000 only, and is bounded in depth and node count. Overcounting only skips numbers.
  - Load uses the max of `lastShotNumber` and the numbers referenced in reviewData, sceneWall, sceneMap, setDesign, previs and mediaItems. Duplicates found on load are renumbered above it.
  - Collaboration: `storyboard-meta.lastShotNumber` in the Yjs doc is only ever raised. `fromProjectSnapshot`/`toProjectSnapshot` and the doc reader carry it. App sends `highestShotNumberRef` with its snapshot and raises its own mark from a peer's.
- **Tests:**
  - `referencedShotNumbers.test.ts` (2);
  - `collaborativeProjectService.test.ts` +1 (only raised, a peer's value arrives).
  - npm test: 1551 pass / 81 known failures / 1 skipped. tsc: 0 errors.
- **Review 5 status:** R5-1..R5-6 done. Left open: Codex persistent sessions (needs an adapter change); Antigravity flags and login command (unverified, `agy` not installed here).

## Review 6 (independent, read-only) of main at fdd0e19 (2026-12-13)

Nothing in the repository was changed by this review. It ran on this Windows machine in a fresh clone (`C:\Users\jorge\.cache\scratch\review-avpe`); `origin/fix/take-files` no longer exists (merged at `4bf1129`), so only `main` was reviewed.
- **Report:** `C:\Users\jorge\.cache\scratch\review-notes\r6\REPORT.md`. Repros are next to it (`save-load/`, `runway/`, `numbering/`, `agents/`); run each with `node --test <file>` from the clone. Tests named DEFECT pass while the bug exists.
- **Checks on main:** tsc 0 errors; web build OK; npm test 1551 pass / 81 known failures / 1 skipped (all 81 in files identical to upstream).
- **No high-severity defect. Medium, none fixed yet:**
  - M1: a take that arrived but is not saved yet is in neither `project.json` nor `pending-tasks.json` (the journal drops the task at delivery).
  - M2: Re-Film can start a second paid render (`handleGenerateShotVideo` never checks `isFilming`).
  - M3: "Film all" counts failed renders as filmed and a cancel does not stop the batch (the handler's catch swallows the error; R4-17 is not effective for render errors).
  - M4: `isFilming` is set through the undoable setter: Undo during filming re-enables merge and Film, and the take can land on no shot.
  - M5: undoing the step that created a shot drops its paid, uncollected task (`carryRunwayPendingTasks`).
  - M6: Codex text steps still start the MCP servers of the user's Codex config (`mcp_servers: {}` removes nothing; per-server `enabled=false` works).
- **Low:** L1–L16 in the report (duplicate files after a failed project.json write, silent recovery from the backup, plain disk paths kept as relative paths, and others).
- **Not verified:** anything that needs Electron, macOS/Linux, real providers or a collaboration server.

## Current request and investigation: review 6 backlog (Fable review, 2026-12-13)

The user pasted a new independent review of `main` at `fdd0e19`. Its repro files (`save-load/deliveredUnsaved.probe.test.ts`, `runway/undo-during-filming.repro.test.ts`, `numbering/undo-creation-pending-task.test.ts`, `agents/codex-appserver-mcp.repro.mjs`, `save-load/realDisk.probe.test.ts`, `save-load/crossVersion.probe.test.ts`) are not on this machine. High: none.

**Medium** (each confirmed by reading here; M6 not run, since Codex is not started here):
- [x] R6-M1: a delivered take not saved yet is in neither file. Delivery drops the task from `pending-tasks.json` at once (the journal is built from shots); the take lives only in memory until the next save. A close or crash in between loses the paid take.
- [x] R6-M2: Re-Film can start a second paid render. `handleGenerateShotVideo` never checks `isFilming`, and the button is disabled only by `!isReadyToFilm`.
- [x] R6-M3: Film all counts failed renders as filmed, and Cancel does not stop the batch. `handleGenerateShotVideo` catches render errors itself, so `filmShotsInTurn` (R4-17) never sees them and its "Cancelled." branch is unreachable.
- [x] R6-M4: `isFilming` is set through the undoable setter: Undo clears it (re-enabling Film), or leaves "Filming in progress" stuck after one Ctrl+Z. Filming's delivery attaches to `shotNumber` without checking that the shot still exists (merged meanwhile): the task is removed and the take lands nowhere.
- [x] R6-M5: undoing past a shot's creation drops its uncollected paid task. `carryRunwayPendingTasks` maps only over the restored shots.
- [x] R6-M6: Codex merges override tables, so `CODEX_CONFIG` `mcp_servers: {}` disables nothing. The reviewer ran it: the user's MCP servers start; `mcp_servers.<name>.enabled=false` works. `web_search` was also still "live". The label says "no MCP servers".

**Low** (reviewer's findings, to verify one by one):
- Save/load:
  - [x] L1: a failed project.json write duplicates new media files at each retry (registry updated only after success).
  - [x] L2: an unreadable project.json is replaced by the previous save silently (`recoveredFromBackup` dropped by the renderer).
  - [x] L3: an unreadable asset with a plain disk path is saved as a relative path.
  - [x] L4: the same folder in another letter case copies every file again (beyond the drive letter).
  - [x] L5: a `file:` take on an unplugged drive is classed "permanent", so the dialog defaults to "Remove these takes and save".
  - [x] L6: upstream projects: the first fork save downloads upstream's raw take URL again as a second identical take, or lists it as unreadable.
- Runway:
  - [x] L7: shots with no frame and no references count as ready on Kling 4.0 and on Seedance/H3/WAN in references mode, so Film all pays text-to-video for them.
  - [x] L8: Ruby HDR and Runway speech tasks are not tracked, yet their timeout says "use Collect".
  - [x] L9: Undo in the Video workspace can remove a just-generated paid video.
  - [x] L10: Runway credits priced with the 2% margin although the note says "charged by Runway".
- Shot numbers:
  - [x] L11: the R5-6 scan misses Scene Map `storyboardShot`, `storyBible.extraAssets[].linkedShotNumbers` and Scene Wall `linkedShotNumber`.
  - [x] L12: merge does not repoint review annotations, shot tasks or Scene Map links of the removed shots.
  - [x] L13: the SDK embed does not persist the high-water mark (the journal says it does).
- Voices and agents:
  - [x] L14: a failed POST /v1/voices re-enables Create without reloading the list.
  - [x] L15: one busy value in the voice picker lets a second sample be paid again.
  - [x] L16: a writer turn cut off by the model is returned as complete.
- Compatibility note: an upstream build saving a fork project rewrites `shot_NN_video.mp4` in place with the shown take, which can lose an older take. This is not a fork defect.

## R6-M1: results delivered after the last save survive a close or crash

- `runwayTaskJournal.ts`: the journal gets optional `delivered` (shot, take URLs, task) and `media` (Library items) lists; parsed tolerantly, written only when non-empty. An in-memory registry `unsavedDeliveries` (recordTake, recordMedia, adopt, mark, clearThrough, clear, subscribe). `restoreDeliveredResults` on load: a take goes back on its shot (with draft/upscale data via `applyCollectedRunwayTask`) unless the shot already has it; a shot not in the project sends it to the Library as "Shot N take (recovered)"; a take only in a blob: comes back as its task, to collect; Library items come back when missing. No file is downloaded or copied again.
- ProjectHub records deliveries at filming, tracked-task finish and Collect. App records Library items added through `addGeneratedMedia` (blob:/data: skipped), puts the registry in the journal signature (`useSyncExternalStore`), clears what a save wrote (mark taken at save start, so results delivered during the save stay), clears it when another project session starts, and adopts what a load restored (project marked changed, with a status message), so a second crash before saving still keeps it.
- `loadProjectFromFolder` returns `journalRestoredCount` and `journalUnsaved`.
- Tests: runwayTaskJournal +1 (journal, restore cases, registry mark/clear), projectServiceTakes +1 (load). npm test: 1553 pass, 81 known failures, 1 skipped; tsc 0 errors.
- E2E (Electron + CDP, real project IPC): saved a project with shot 1 and no takes, wrote pending-tasks.json with a delivered take of a file in media/; the load put it on shot 1 as the shown take, no pending task, restored 1, and the file played (3 bytes fetched). Test folder removed.
- Not checked end to end: the App-side journal write after a live delivery (needs a real paid render); it uses the same signature effect as pending tasks.

## R6-M2: Re-Film cannot start a second paid render

- New `src/utils/shotFilmingGuard.ts`: `createShotFilmingGuard()` (claim/release/has) and `shotAlreadyFilmingMessage`. ProjectHub keeps one guard at module level (it survives Project Hub unmounting on a workspace switch).
- `handleGenerateShotVideo` refuses a shot the guard holds (error shown for clicks, returned to agents, listed as a failure in Film all), claims it in the same synchronous step as `isFilming: true` (nothing awaited between the check and the claim), and releases it in the `finally`. The check uses the guard, not `shot.isFilming`, because that flag can be stale after an undo (R6-M4).
- The Re-Film button is also disabled while `shot.isFilming`.
- Tests: shotFilmingGuard +1. npm test: 1554 pass, 81 known failures, 1 skipped (one run showed 82: an intermittent upstream OFX sidecar test; the failing set was identical with the change stashed); tsc 0 errors.

## R6-M3: Film all counts failures and stops on Cancel; agents get filming errors

- `handleGenerateShotVideo` now resolves true when the shot was filmed, false when nothing started (no frame, the user declined the uncollected-take question), and rethrows render errors after clearing `isFilming` (before it showed and swallowed them).
- Clicks (Film, Re-Film, Advanced window, Burst Frame dialog) show the error through `reportFilmError` (same "Failed to film Shot N" message and 403 handling as before).
- New `src/utils/filmBatch.ts`: `runFilmBatch` (counts only filmed shots, lists a false result as "nothing was filmed", stops on Cancel) and `isFilmCancellation`. `filmShotsInTurn` uses it.
- The agent tool `generateShotVideo` fails when nothing was filmed, instead of reporting "filmed".
- Tests: filmBatch +1. npm test: 1555 pass, 81 known failures, 1 skipped; tsc 0 errors.

## R6-M4: activity flags stay out of undo; filming results never land nowhere

- New `src/utils/shotActivityFlags.ts`: `SHOT_ACTIVITY_FLAGS` (isGenerating, isEditing, isSketching, isFilming, isAngleGenerating, isUpscalingDraft, motionPromptIsGenerating), `carryShotActivityFlags` (restored shots take the flags of the shots on screen; a shot not on screen gets none), `carryLiveShotState` (pending-task carry + flags, now the shot history's carry in App), `filmingResultHolder` (the shot holding a filming task, else the shot it started on, else null).
- Filming sets `isFilming: true`, and clears it on failure, without an undo step (`updatePendingTasks`).
- Filming delivery goes to `filmingResultHolder` in each history state (a shot merged meanwhile gets the takes). When neither the task holder nor the shot exists, the takes go to the Library as "Shot N take (shot removed while filming)" with a status message; the journal record (M1) uses the same holder.
- Tests: shotActivityFlags +2. npm test: 1557 pass, 81 known failures, 1 skipped (one run had 82: the intermittent upstream test; the failing set matched the baseline); tsc 0 errors.

## R6-M5: undoing past a shot's creation keeps its uncollected paid task

- `carryRunwayPendingTasks`: a shot of the current list that the restored list lacks, holding a pending task no restored shot holds, stays in the restored list (inserted in shot-number order) with those tasks. Before, the carry mapped only over the restored shots and the task was dropped. A shot without such a task is removed by undo as before.
- Tests: runwayPendingTasks +1 (create shot, task starts without an undo step, Undo keeps shot 2 between 1 and 3 with its task; a plain new shot still goes). npm test: 1558 pass, 81 known failures, 1 skipped; tsc 0 errors.

## R6-M6: Codex text turns turn off the user's MCP servers by name

- Checked with Codex 0.174 (`codex app-server`, `codex mcp list`) on a temporary CODEX_HOME with two fake servers, no turn sent, the user's config and login untouched:
  - an override `mcp_servers = {}` leaves both servers enabled and both start on thread/start (the reviewer was right);
  - `mcp_servers.<name>.enabled = false` for each name: thread starts, no server starts;
  - an override for a name the config does not define makes thread/start fail, so only real names may be listed;
  - Codex's own deprecation notice names top-level `web_search = "disabled"` as the setting, which is what we already send. The reviewer's "live" was likely the effective config read without the thread override; not reproducible without a model turn.
- `agent-utils.js`: `codexMcpServerNames(tomlText)` (names only: `[mcp_servers.NAME]` and sub-tables, quoted names, `NAME = {…}` under `[mcp_servers]`, top-level dotted keys; comments and profiles skipped). `textOnlyEnv('codex', { codexConfigText })` sends `mcp_servers.<name>.enabled=false` for each, plus `web_search: "disabled"`.
- `local-agents.js`: `readCodexConfigText()` reads only `$CODEX_HOME/config.toml` (or ~/.codex/config.toml), never auth files.
- The Codex isolation label now says the MCP servers in its config.toml and web search are turned off.
- Verified the generated override end to end on the fake home: no MCP startup.
- Not covered: servers defined in managed/system config layers outside config.toml.
- Tests: agent-utils test rewritten (parser cases, override shape, no servers → no table). npm test: 1558 pass, 81 known failures, 1 skipped; tsc 0 errors.

## R6-L1..L6: save and load (all confirmed by reading, then fixed)

- L1: `saveProjectToFolder` registered new take files only after `api.saveProject` succeeded. New take paths avoid files on disk, so after a failed project.json write (assets already written) every retry wrote the take again under the next number. Now, on failure, each new take path that exists with the full size is registered before the error is rethrown.
- L2: main's `project:load` now copies the unreadable project.json to `project.unreadable.json` before the backup replaces it, and returns `recoveryReason`. `loadProjectFromFolder` returns `recoveredFromBackup`/`recoveryReason`; App shows it in the project status ("project.json could not be read (…), so the previous save was opened…") and logs it.
- L3: an unreadable asset is kept in project.json as `asFileUrl(url)`: a plain disk path was read back as project-relative.
- L4: `projectRelativePath` compares Windows (drive or UNC) folder prefixes ignoring letter case; POSIX paths keep their case. The session take registry is keyed by a lower-cased Windows folder (`takeRegistryKey`).
- L5: `fileUrlVolumeRoot` (drive letter, UNC share, /Volumes, /media, /run/media, /mnt). A "permanent" failure of a file on a volume whose root does not exist becomes "transient" with "(E:/ is not connected)", so the dialog no longer defaults to removing it.
- L6: `loadShotTakes`: an upstream record (videoPath, raw `videoVersions`, no `videoVersionPaths`) gets its shown raw entry (`selectedVideoIndex`, else the last) replaced by the saved file, so the first fork save neither downloads it again nor lists it as unreadable.
- Tests: projectServiceTakes +2 (L1; L2/L3/L5/L6), shotTakes +2 (L4, L5). All new tests fail with the change stashed. npm test: 1562 pass, 81 known failures, 1 skipped; tsc 0 errors.
- E2E (Electron + CDP): two saves ("first", "second"), project.json corrupted from the shell; load opened "first" with recoveredFromBackup and the JSON error as reason, project.unreadable.json held the broken text, project.json parsed again. Test folder removed.

## R6-L7..L10: Runway

- L7 (confirmed): `filmingBlocker` let Runway models that film from references (Kling 4.0 always; Seedance 2.5, Hailuo 3, WAN in references mode) through with no frame, so a shot with no frame and no reference image was paid as text-to-video. New input `referenceImageCount` (ProjectHub passes `selectShotFilmingImages(shot, filming).length`) and reason "no storyboard frame and no reference images". `handleGenerateShotVideo` refuses the same case with a clear error. The old test that expected references mode to pass with no count now gives 3 references.
- L8 (confirmed): Ruby HDR and Runway speech tasks are not kept as pending tasks, yet their timeout and key/check errors said "use Collect". `waitForRunwayTask` takes `collectable: false` (Ruby, speech): the messages say the app does not keep the task and to check it in the Runway dashboard before running it again.
- L9 (confirmed): generated media were added with an undo step, so Undo could remove a paid video. `addGeneratedMedia` now adds it in every undo state (`setMediaItemsInWholeHistory`, skipped if the id is already there).
- L10 (decision): every cost rate carries the 2% billing margin, so the charged-credit rate keeps it for consistency; its label now says "$0.01 each plus the billing margin".
- Tests: filmingBlocker +1 (one old case adjusted), runwayTaskFlow +1, runwayVideoPricing +1, runwayPendingTasks +1 (whole-history add survives undo). npm test: 1566 pass, 81 known failures, 1 skipped; tsc 0 errors. No paid runs.

## R6-L7 reverted, R6-L10 redone: no margin anywhere (user decision, 2026-12-13)

- L7 reverted completely (user): Runway text-to-video without images is a valid choice when the user films; `filmingBlocker`, `handleGenerateShotVideo` and the test are back to 6bef67a.
- L10 (user): the 2% is upstream's margin for its hosted version with managed keys (`api/usage/record.js`, Stripe/Supabase billing; docs/BYOK_PROVIDER_SETUP.md). With the user's own keys nobody charges it, yet every default cost rate showed provider price × 1.02. Removed everywhere:
  - App `withMargin` returns the provider price (name kept for merges); `BILLING_MARGIN_MULTIPLIER` = 1 (estimates: providerUsd = hostedUsd = rate); `api/usage/record.js` and `server/byok/pricing.js` `PROFIT_MARGIN_MULTIPLIER` = 1, with comments naming upstream's value.
  - Saved cost settings: `withoutUpstreamMargin` (generationPricing.ts) turns a saved rate still equal to upstream's default (default × 1.02) into the provider price; edited rates stay.
  - Runway credit label back to "Runway credits charged (kind)".
  - Docs: model-pricing-reference.md and BYOK_PROVIDER_SETUP.md say the fork adds no margin.
  - generationPricing.ts imports its types with `import type` (node-loadable for the new test).
- License check (for the user): GPL-3.0-or-later (LICENSE, package.json, NOTICE). TRADEMARK.md asks forks to use a distinct name and not present themselves as the official release; the fork still ships as "AI Video Production Editor" with upstream's appId (R4-L6 decision) — raised with the user.
- Tests: new generationPricing.test.ts (2), runwayVideoPricing L10 label test removed, filmingBlocker L7 test removed. npm test: 1566 pass, 81 known failures, 1 skipped; tsc 0 errors; api/server files pass `node --check`.

## Fork renamed to AI Video Studio (user decision, 2026-12-13; replaces the R4-L6 shared identity)

- Why: TRADEMARK.md asks forks to use a distinct name; the user chose "AI Video Studio" and a one-time copy of settings.
- Verified first: the installed app's packaged package.json has no productName, so Electron's app name, the data folder (`%APPDATA%\ai-video-production-editor`) and the install folder (`%LOCALAPPDATA%\Programs\ai-video-production-editor`) all come from package.json `name`. Changing only productName/appId would have installed into upstream's folder.
- package.json: `name` ai-video-studio (and package-lock), `build.appId` com.aivideostudio.app, `build.productName` AI Video Studio.
- New `electron/user-data-migration.js` (`migrateUserDataOnce`), called at the top of main.js unless `--user-data-dir` is given: when the new data folder has no Local Storage/Preferences and no marker, copies `%APPDATA%\ai-video-production-editor` (else `AI Video Production Editor`) once, skipping Chromium caches, media-cache and crash dumps, writes `.copied-from-previous-app.json`, leaves the original. A failure (old app open, files locked) is logged and the app starts empty.
- Visible identity: studio.html title, header brand tooltip, onboarding welcome, About dialog (was a template: "Retail" licence, Gumroad link, "All rights reserved"; now name, attribution to Ludwig Maximillian Kienle with the official repo link, GPL notice, Check for Updates → this fork's releases), agent prompts and MCP texts, CorridorKey error, invoice software label.
- Kept on purpose: upstream's websites (landing, portal, docs pages), file-format schema ids (`ai-video-production-editor.*`), the Dropbox root folder (would break sync), the MCP discovery folder `~/.ai-video-production-editor` and server name, fx vendor and export "Generated by" strings.
- fork-release.yml: header comment, release title "AI Video Studio vX", notes (independent fork, attribution, installs next to upstream, copies settings once), job summary. docs/BUILD_GUIDE.md entry updated. NOTICE: an "AI Video Studio" section (upstream's notice kept). README: a fork note at the top.
- Note for the user: agent connections made from the old install run its executable (`process.execPath`); press Connect again in AI Video Studio.
- Tests: electron/user-data-migration.test.js (2: copy once without caches, original kept; no copy over own data or with no previous folder). npm test: 1568 pass, 81 known failures, 1 skipped; tsc 0 errors. E2E boot: title "AI Video Studio", header tooltip updated. The real first-start copy runs on the user's machine (Electron's appData cannot be redirected for a test).

## R6-L11–L13 (done): shot numbers

### L11: the never-reuse scan sees every shot link
- **Verified:** `highestReferencedShotNumber` read `shot`, `shotNumber`, `sourceShot` and `…ShotNumbers`, so it missed Shot Designer/Scene Map `storyboardShot` (in `setDesign.stage.shots`) and Scene Wall `linkedShotNumber`. App never passed the story bible, so `extraAssets[].linkedShotNumbers` was not read either.
- **Fix:** `storyboardShot` and `linkedShotNumber` added to the keys. App also passes `storyBible.extraAssets` and `storyBible.sceneMap`.
- **Test:** `referencedShotNumbers.test.ts` +1. It fails on the old scan.

### L12: merging shots moves their notes and links to the kept shot
- **Verified:** `handleConfirmMerge` only changed the shot list. Review annotations, review shot tasks and Shot Designer links of the removed shots kept pointing at numbers that no longer exist.
- **Fix:**
  - New `utils/mergedShotReferences.ts` with `repointReviewShots` (`shotAnnotations`, `shotTasks`) and `repointStageShots` (`setDesign.stage.shots[].storyboardShot`). Set Design snapshots stay as they are, since they are history. Nothing changed means the same object comes back.
  - ProjectHub has a new optional `onShotsMerged(keep, removed)` prop, called after a merge. App's `handleShotsMerged` updates `reviewData` and `setDesignState`.
  - Limitation: those two states have no undo history, so undoing a merge brings the shots back but leaves their notes on the kept shot. Nothing is lost.
- **Test:** `mergedShotReferences.test.ts` (2 tests).

### L13: the SDK embed now carries the high-water mark to the host
- **Verified:** R4-L3 added `highestShotNumber` and `onHighestShotNumberChange` to `StoryProjectPage`, but the iframe embed (`StoryProjectEmbed`, `embed.html`) neither accepted the mark from the host nor reported it, so a host had nothing to save. That made the R4-L3 note "a host that saves projects should pass highestShotNumber" impossible for embed hosts. In addition, the page reported only raises made by an edit, so shots passed in above the host's saved mark were never reported.
- **Fix:**
  - The embed takes `highestShotNumber` in `STORY_PROJECT_INIT` and a new `STORY_PROJECT_SET_HIGHEST_SHOT_NUMBER` message, which only raises the mark.
  - It sends a `highestShotNumberChanged` event.
  - The host client has a new `setHighestShotNumber`, and its types are updated.
  - `StoryProjectPage` reports, from an effect, every mark above what the host was told (the prop or the last report), not only raises made by an edit.
  - `docs/storyboard-embed.md` documents the message, the event and the save/restore duty.
- **E2E** (real `embed.html` in an iframe inside the E2E app, driven by postMessage):
  - INIT with shots 1–3 and no mark sends the event 3.
  - INIT with 2 shots and mark 7 sends no event.
  - Then SET_SHOT_PROMPTS with 9 shots sends the event 9.
  - The test shots need `characters`, `products`, `visualTriggers` and `contextReferences`, or Project Hub throws.
- **Tests overall:** npm test: 1571 pass, 81 known failures, 1 skipped. tsc: 0 errors.

## R6-L14–L16 (done): voices and agents

### L14: a voice Create with no answer from Runway no longer invites a second, paid voice
- **Verified:** `createRunwayVoice` passed a timeout, network error or 5xx straight through. Runway may have created (and charged for) the voice by then. The Voice workspace showed the error, enabled Create again, and reloaded the list only for `RunwayVoiceUnconfirmedError` (thrown after the POST had returned an id).
- **Fix:**
  - New `RunwayVoiceOutcomeUnknownError` for transient POST failures ("may exist anyway; check the voice list before you press Create again"). A refusal (4xx) stays a plain error.
  - Any failed Create now reloads the library of that provider. Listing voices is free.
- **Test:** `runwayVoiceWait.test.ts` +1 (a 502 gives the new error; a 400 does not).

### L15: the voice picker tracks each paid job on its own
- **Verified:** one `busy` string covered both preset samples and the test line. Starting the test line while a sample was generating re-enabled that sample's button, so a second confirm paid for it again. When either job ended, it cleared the other's flag.
- **Fix:**
  - New `utils/paidTaskGuard.ts` (`createPaidTaskGuard`: claim, release, has, list), held in a ref. A job is claimed synchronously, so a double click before the next render cannot start it twice.
  - The rendered busy list mirrors the guard. `makeSample` and `runTest` claim and release their own key.
- **Test:** `paidTaskGuard.test.ts` (1).

### L16: a writer turn cut off by the model is an error
- **Verified:** `electron/agent-writer.js` rejected only `stopReason: 'cancelled'`. `max_tokens`, `max_turn_requests` and `refusal` returned the partial text as `ok`, so a script cut off mid-scene was used as a finished one.
- **Fix:** `INCOMPLETE_STOP_REASONS` maps those three to clear errors (for `max_tokens`: "cut off; try a shorter request or split it"). `describeAgentError` keeps the text.
- **Test:** `agent-writer.test.js` +1 (all three reasons are rejected).

### Checks
- npm test: 1574 pass, 81 known failures, 1 skipped.
- tsc: 0 errors.
- No real agent turns or paid voice calls were made.

## R5-5 rest (done): Codex writer threads are deleted after the turn; Antigravity gets the text-only flags its agy lists

### Codex
- **Verified:**
  - codex-acp 2.2.2 (installed) and 2.14.1 (latest, downloaded to the scratchpad, not run) both start `newSession` threads without `ephemeral`, and neither reads any option for it.
  - ACP `session/delete` only archives the thread (it stays in `archived_sessions`). A real delete only happens when the client declares JetBrains' AIR `sessionIndex` capability, which we must not pretend to have.
  - Codex 0.174 app-server has `thread/delete`. Probed with a temporary fake `CODEX_HOME` (no auth, no turn):
    1. `thread/start` gives the rollout path; the file is written lazily.
    2. `thread/name/set` writes the file.
    3. A separate, short-lived `codex app-server` with `thread/delete` removes it.
    4. Deleting again answers "no rollout found".
- **Fix:**
  - New `electron/codex-thread-cleanup.js`: `deleteCodexThread({ binary, threadId, env })` spawns `<codex> app-server` and sends `initialize`, `initialized` and `thread/delete`. It resolves to 'deleted', 'missing' or 'failed' and never rejects. It times out after 20 s and stops the process tree. It uses the user's own CLI and login; no token is read.
  - `agent-writer.writeText` calls it in the background, after the adapter has stopped and the temp folder is gone, for Codex turns with a session id. It uses `connection.codexPath` or the user's binary.
  - `local-agents` exports `pathWithExtras`.
- **Real check:** the module, run against the real Codex 0.174 with a fake `CODEX_HOME`, gave 'deleted' (file gone), then 'missing'.
- **Not run:** a real Codex writer turn (paid/agent turns are off limits). The user's next Codex script turn should leave nothing new in `~/.codex/sessions`.

### Antigravity
- **Verified:** Google's ACP docs (antigravity.google/docs/cli/acp) document these for `agy acp`:
  - `--sandbox` (terminal sandbox restrictions);
  - `--disable-telemetry`;
  - `--login` (personal Google account sign-in in the terminal).

  Neither `--include-default-customizations` (seen only in third-party copies of `agy acp --help`) nor `disableBuiltInTools` is documented. The docs advise checking `agy acp --help`. `agy` is not installed here.
- **Fix:**
  - New `agentUtils.antigravityTextOnlyFlags(helpText)` adds `--sandbox`, `--disable-telemetry` and `--include-default-customizations=false` only when this agy's help lists them, matching whole flag names.
  - `local-agents.antigravityTextOnlyArgs(binary)` runs `agy acp --help` once per binary (8 s, through `runShortCommand`).
  - `AcpConnection` appends `extraArgs` for native ACP agents, and `agent-writer` sets them for Antigravity.
  - The login hint mentions `agy acp --login`.
  - The `disableBuiltInTools` `_meta` stays; unknown keys are ignored.
- **Not verified:** a real agy (not installed here).

### Tests
- New `codex-thread-cleanup.test.js` (2).
- `agent-writer.test.js` +2 (a Codex turn deletes its thread after stop, other agents don't; Antigravity extra args).
- `agent-utils.test.js` +1 (help parsing).
- npm test: 1579 pass, 81 known failures, 1 skipped.
- tsc: 0 errors.
- E2E boot: `listWriters` shows Claude Code 2.1.346, Codex 0.174.0, and Antigravity not installed.
- Probe files removed from the scratchpad.

## Handover file (2026-12-13)

- New `handover.md`: the user's rules (until now only in conversations and one machine's agent memory), the current state, the next steps and environment notes. It is rewritten at the end of every task, not appended to.
- `AI.md` is the single entry point: read handover.md, use this journal as history, update both after a task. `CLAUDE.md` and `AGENTS.md` only point to AI.md, so the instructions are kept in one place.
- This journal's header now says it is the history; old "Current request"/"Next steps" sections stay as they were.
- None of these files exist upstream, so `git merge upstream/main` does not touch them. No code changed; no tests run.

## Release notes for the fork (2026-12-13)

- Request: list every change since upstream as release notes, and advise on the version number (3.5.0-beta.1 or 1.0.0-beta.1).
- Explored: the merge base with `upstream/main` is `d18345d` (upstream 3.4.0, 2026-12-08); upstream has nothing newer. The fork adds 139 non-merge commits (2026-12-07 to 2026-12-13). Notes written from the commit list and this journal.
- New `docs/release-notes/ai-video-studio-1.0.0-beta.1.md` (English, like upstream's notes): installing and moving from upstream, Runway models, Filming, voices, local agents, storyboard and shot editing, paid work not lost, saving, Library, costs, app, behaviour changes, known limitations, developer notes. The file name has the fork's name so it cannot clash with upstream's `docs/release-notes/vX.md`.
- Version advice (user decides): 1.0.0-beta.1. The fork is now its own app (name, appId, data folder), so continuing upstream's numbers would make "3.5.0" mean two different things once upstream ships its own 3.5.0. Nothing in the app compares versions (only `app.getVersion()` for the MCP server info and the 3D library download); the About dialog only links to the releases page. The notes name the upstream base (3.4.0). package.json keeps 3.4.0 so upstream merges don't conflict; the release workflow stamps the version.
- Found: GitHub's `/releases/latest` (the About dialog's link) ignores pre-releases, so with only a beta published as a pre-release that link has nothing to show. Also, `fork-release.yml` writes fixed notes plus `--generate-notes` and does not read this file. Both reported to the user, nothing changed.
- No code changed; no tests run.

## Filming model picker grouped by provider, only providers with a key (2026-12-13)

- **Request (user, with a screenshot of the Filming "Video Model" list):** group the models by provider (filter or submenus) instead of one mixed list, and show only providers with an API key, because the others cannot be used.
- **Verified first:** the list's `provider` field is a display label, not the routing. Examples:
  - Kling 2.6 and Wan 2.2, labelled "Bytedance", run on Replicate.
  - Seedance 2.5 "(FAL)" may run on BytePlus.
  - Catalog "(FAL)" models may run on Higgsfield.
  - MAGI-2 runs on Sand AI or WaveSpeed.
  - Veo runs only through Replicate (the Gemini API route is shut down).

  Auto also ranked models without checking keys, and fell back to Seedance 2.5 on fal even with no fal key.
- **New `src/utils/videoModelHosts.ts`** (pure; the live lookups are injected as `VideoHostEnv`):
  - `resolveVideoModelHost(id, env)` → `{host, available, reason, blockedBy: key|route}`. It follows `renderVideoAttempt` and the services:
    - Runway → `runway`.
    - Veo → `replicate`, and only with "Run Google models via: Replicate".
    - `grok-imagine-video` → `xai`.
    - The 9 replicateService ids → `replicate`.
    - Seedance 2.5 i2v/t2v/omni → `byteplus` when `shouldUseBytePlus()`, else `fal`.
    - 11 fal-only ids → `fal`.
    - Catalog models and DoP Lite → `resolveCatalogProvider`.
    - MAGI-2 → Sand AI or WaveSpeed, following its preference.
    - An unknown id → `replicate`, like the LTX fallthrough.
  - `groupVideoModels(options, selected, env)`:
    - groups the runnable models by host, in a fixed order;
    - keeps a selected model that cannot run visible, with its reason and `blockedBy`;
    - counts hidden models per host and separately for the Veo route;
    - marks Auto unavailable when no other model can run.
  - `autoVideoModelPool(ids, env, preferred, exclude)`: Auto's pool is the runnable models only. Its fallback is `preferred` if runnable, else the first one. It throws when nothing can run.
- **New `src/services/videoModelAvailability.ts`:** `liveVideoHostEnv()` reads key presence only.
  - fal, Replicate and xAI also count the hosted BYOK proxy (`shouldUseByokProxy`).
  - Sand AI and WaveSpeed are checked by storage key, so the value never leaves the check.
  - Every read is wrapped: storage that throws counts as no key.
- **New `src/components/filming/VideoModelPicker.tsx`**, which replaces the inline Filming toolbar dropdown in `ProjectHubWorkspace` (54 lines out, 1 in):
  - provider chips (All, then one per provider with its count) and sticky group headings;
  - a "Selected, cannot run" block, and "⚠ no key" or "⚠ cannot run" on the trigger;
  - a footer naming the hidden providers and the Veo route;
  - it closes on outside pointerdown or Esc, and Esc returns focus to the trigger; rows can be focused and chosen with Enter or Space;
  - it is not memoised, so key changes show on the next render.
  - Group headings use `bg-gray-800`, which the theme maps to the panel colour; `bg-gray-950/95` was nearly black in the light theme.
- **Advanced window:** the per-shot model `<select>` is grouped by the real host and hides providers without a key (`getModelEnv` prop). A selected override that cannot run is kept in a "Selected, cannot run" group. "Project model (X)" shows why X cannot run.
- **Filming:**
  - `handleGenerateShotVideo` fails before any paid step (motion prompt, context suggestions) when the model cannot run. For Auto, that means when no model can run. The message says nothing was sent.
  - In `renderVideoAttempt`, Auto picks from `autoVideoModelPool`. It leaves out Kling 2.6 Motion Control when the shot has no motion reference video.
- **Reviews** (paseo agents; all read-only):
  - **Sol (Codex):** 3 high findings fixed:
    - the Auto fallback ignored keys;
    - Auto could pick Motion Control without a reference;
    - the Auto test never exercised the fallback.

    Known and kept:
    - Seedance 2.5 Omni with only a BytePlus key works per shot. It goes to fal when the shot sends a reference video or audio.
    - The hosted proxy counts as a key whenever a team id is stored. This matches request-time routing.
  - **Neon (Antigravity):** checked all 45 ids against the routing. 4 high findings fixed:
    - Auto was shown as runnable with nothing runnable;
    - the memo kept the trigger stale;
    - "no key" was shown for the Veo route;
    - Auto failed only after paid Gemini steps.

    Minor findings fixed: unknown-id host, keyboard and pointer handling, and a double env read in the Advanced window.
  - **Security (Claude and Alt):** nothing critical or high. Key values are never rendered, logged or sent, and there is no XSS sink. Their minor findings are fixed: storage reads that can throw, and raw Sand AI/WaveSpeed key getters.
- **Tests:**
  - New `src/utils/videoModelHosts.test.ts` (12 tests). It covers grouping, display label versus real host, BytePlus and Higgsfield routing, the Veo route, MAGI-2, a selected model without a key, Auto's pool, fallback, exclusion and empty case, and an unknown id.
  - npm test on Linux: 1669 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` is clean.
- **E2E** (Electron under xvfb, throwaway profile, fake keys only, no generation):
  - with only a Runway key, the picker shows Studio (1) and Runway (6), and the footer lists 34 hidden models plus the Veo line;
  - with fal and Replicate keys added, the chips show fal (22) and Replicate (9), and the fal chip filters to fal;
  - after picking Kling v3 Pro and removing the fal key, the trigger shows "⚠ no key" and the "Selected, cannot run" block appears;
  - an outside click closes the list.
- **Sol re-check:** confirmed every fix above. One new high finding is fixed:
  - **Problem:** with only a Runway key, Auto fell back to the first runnable id, Gen-4.5, which refuses prompts over 1,000 characters.
  - **Fix:** `autoVideoModelPool` takes an ordered preference list, `AUTO_VIDEO_FALLBACKS` = Seedance 2.5 on fal, then Runway Seedance 2.5. Runway models are not in Auto's ranking.

  Also fixed: "Project model (Auto)" in the Advanced window now says when Auto has nothing to pick from, and choosing a row returns focus to the trigger. Kept: the Advanced window stays a native grouped `<select>` without chips. Tests: 13 in `videoModelHosts.test.ts`.
- **QA (paseo "Personal - QA", Electron under xvfb, fake keys only, no Film or Generate): PASS.**
  - no keys: Auto shows "⚠ no key" and "No video model has an API key", and the footer lists 40 hidden models;
  - only a Runway key: Studio (1) and Runway (6);
  - fal and Replicate keys added without a reload: fal (22) and Replicate (9), and the fal chip filters;
  - the fal key removed after picking Kling v3 Pro: "⚠ no key" and "Selected, cannot run";
  - Veo route line present;
  - keyboard: Tab and Enter pick a row, Esc returns focus to the trigger, an outside click closes the list;
  - no React warnings or page errors.

  QA ran before the last Sol fixes (fallback list, focus after picking). Those are covered by unit tests and tsc.
- **Final checks:** npm test 1670 pass, 0 fail, 4 skipped (Linux). tsc: 0 errors.

## Model pickers grouped by provider everywhere, consistently (2026-12-13)

- **Request (user):** "sube y aplica a otros sitios de forma que sea consistente". 944dc40 (Filming picker) was pushed (`19dd89f..944dc40`), then the same treatment applied to the other model pickers.
- **Shared layer:**
  - `src/utils/modelHosts.ts` (new): hosts, labels, order, `needsKey`, `groupModels` (optional `isAutoCandidate`: Auto shows as runnable only when a model Auto may pick can run), `runnableModels`.
  - `src/utils/videoModelHosts.ts` now builds on it and also knows the Video workspace ids. New `VIDEO_WORKSPACE_RANKING_IDS` + `pickWithRankingIds`: Auto's ranking uses Filming ids, so before this the Video workspace's Auto never matched its own ids and always took the fallback.
  - `src/utils/imageModelHosts.ts` (new): image routing. Google models follow "Run Google models via"; the Gemini→Replicate fallback for gemini-flash/gemini-pro exists only in the Images workspace (`env.geminiReplicateFallback`); Imagen is route-blocked on the Replicate route; ByteDance Seedream 5 Pro/5.5 go to BytePlus or fal; Midjourney only in the desktop app; local models need no key. `isAutoImageCandidate` leaves out local, Midjourney and base-image models (qwen, multi-angle, firered, z-turbo-img2img). `imageModelBlockReason` for the pre-flight check.
  - `src/services/modelAvailability.ts` (renamed from videoModelAvailability.ts): `liveModelEnv`, `liveImageModelEnv(opts)`; presence checks only, every storage read in `safely`.
- **UI:** `src/components/ModelPicker.tsx` (generic dropdown with chips, moved from filming/VideoModelPicker.tsx, which is now a wrapper), `src/components/HostGroupedSelect.tsx` (native select with optgroups and a "Selected, cannot run" group), `hostGroup` prop on `imageGen/ImageModelPicker.tsx`.
- **Applied in:** Concept and Storyboard reference pickers, Marketing (chip list → picker), outfit/angle `EditModelSelect`, character sheet and clay selects, Video workspace engine (native select → picker), Images workspace picker.
- **Pre-flight "cannot run" checks** ("… cannot run: reason. Nothing was sent."): Images workspace (before hosted billing validation and uploads), Concept (`generateReferenceImage`, angles path), Storyboard (`handleGenerateShotImage`, before the paid context helpers), Marketing, Video workspace.
- **Reviews:**
  - **Sol (Codex), 6 high, fixed:**
    - Storyboard Auto could pick Flux/Z-Turbo, which had no Storyboard branch and fell to Gemini → branches added (Replicate, as in Concept);
    - Project Hub listed Gemini 3 Pro under Replicate (fallback exists only in Images) → fallback opt-in;
    - Images Auto computed the Replicate fallback from `modelId` ('auto') → one flag checked inside the case;
    - Images Auto sent MachGen/Seedream/GPT Image/Higgsfield variants from `modelId` → every branch reads `resolvedModelId` (this also fixes the older bug noted in the mapping);
    - Video Auto chose I2V for text prompts → ranking ids + T2V-first fallback without a start frame;
    - Seedance 2.5 at 4K blocked with a BytePlus key and fal preference → 4K counts as BytePlus in the run check.
  - **Security (Claude):** nothing critical/high; mediums (same Gemini fallback and Images Auto issues) fixed. Low "build-time Gemini key ignored" does not apply: Vite defines `process.env` as `{}`.
  - **Security (Alt):** no key leaks, XSS or Electron issues. Highs overlapped Sol's, plus: multi-angle used Concept's route in Marketing/Auto (`editMultiAngleImages` takes `useFal`), missing pre-flight checks (added), Images fallback ignored the hosted proxy (now uses the same env as the picker).
  - **Neon (Antigravity), 2 high, fixed:** a stale 4K hid every Seedance 2.5 model with no control left to change it (override now only in the run check, `runHostEnv`); `generateReferenceImageWithAngles` skipped the check and the fal route. Minor fixed: model missing from the Video engine list appended (`videoEngineOptionsFor`), Escape from Image picker chips, `aria-pressed`, popover max width, visible-model count, empty-state copy, route reasons in HostGroupedSelect's title.
  - **Re-checks:** Neon: all fixed, no new high. Sol: earlier fixes confirmed; new highs fixed: Storyboard Imagen 4 ran Nano Banana (Imagen branch added); Seedance 2.5 Omni with a video/audio reference needs fal (run check); the global "any key" gate ignored BytePlus and Higgsfield keys (`hasAnyLocalApiKey`).
  - **Kept (older, reported to the user):** Video Auto drops storyboard references before ranking (`supportsStoryboardRefs` is false for Auto); hosted web Auto validates credits against the 'auto' pricing entry before resolving; Creature workshop swaps Soul to Seedream without a Higgsfield key; ComfyUI address saved as `url` but read as `baseUrl` (always 127.0.0.1:8188); outfits "same" falls back to Replicate Seedream 4.5. No catalog-drift test (option tables live in the .tsx files). Pickers not converted: Photo inpaint, Project Hub inpaint, NodeWorkspace, Avatar, SetDesign, BurstScenePanel, Upscale.
- **Tests:** new `src/utils/imageModelHosts.test.ts` (8 tests); `videoModelHosts.test.ts` now 17 (Video ids, ranking aliases T2V/I2V, Auto candidates, 4K). npm test (Linux): 1682 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, fake fal key, no generation):** Concept chips Studio/fal/Midjourney/Local, footer lists 22 hidden models; Images picker "Gemini 3 Pro ⚠ no key", chips Studio/fal (32)/Local (7), 21 hidden; Video "Veo 3.1 Fast ⚠ cannot run" with the route line.
- **QA (paseo "Personal - QA", Electron under xvfb, throwaway profile, fake keys only, no Generate/Film): PASS.**
  - Images, only fal: Studio (1) / fal (32) / Local (7), placeholder "Search 40 models…", 21 hidden; Gemini 3 Pro "⚠ no key" + "Selected, cannot run"; fal chip filters and sets `aria-pressed`; Escape from a chip closes.
  - Images, only Replicate (Gemini route): Nano Banana 2 and Gemini 3 Pro listed under Replicate (Images fallback).
  - Concept/Storyboard, only Replicate: Studio / Replicate (12) / Midjourney / Local, Gemini 3 Pro not listed; Imagen "⚠ no key". Marketing: one Replicate group, 14 hidden.
  - Video: only Runway → Veo "⚠ cannot run" with the route reason, Runway group only; only fal → fal (17), Seedance 2.5 listed; 4K then another model → Seedance 2.5 still listed (no trap).
  - Filming picker unchanged (Studio / Replicate (9)). No React errors or page errors.
  - Not verified in the app: the native outfit/angle and sheet/clay selects (they need a character/project); covered by tsc and the shared grouping tests.

## 2026-12-13: 18 more Runway video models (user's list "A")

- **Request:** add Gemini Omni Flash 1.2, every Kling, every Seedance, every MiniMax, HappyWan, HappyWan Prime and every Grok that Runway's API offers for text/image to video, each with its own characteristics. B (video-to-video: Aleph 2, edit/extend/reference video) and C (Runway image models, upscale, HDR, Act-Two, avatars, audio, 3D) noted as pending in handover.md.
- **Added (API id → app id):** `gemini_omni_flash_1.2` → runway-gemini-omni-flash-12; `kling_4_flash` → runway-kling4-flash; `kling3.0_standard/pro/4k` → runway-kling3-standard/pro/4k; `klingO3_standard/pro/4k` → runway-klingo3-standard/pro/4k; `kling2.5_turbo_pro` → runway-kling25-turbo; `seedance2`, `seedance2_fast`, `seedance2_mini`, `seedance2_5_flash` → runway-seedance2(-fast/-mini), runway-seedance25-flash; `h3_max` → runway-h3-max; `happywan`, `happywan_prime`; `grok_imagine_1_5(_lite)` → runway-grok15(-lite). 24 Runway video models in total.
- **Not offered:** MiniMax H3 High-speed and Lite (`hailuo3_highspeed`, `hailuo3_lite`): no price on Runway's pricing page or models guide on 2026-12-13 (same rule as Kling 4.0 4K).
- **Specs (`runwayVideoRequest.ts`):** prompt limits (new `promptMin` 2 for Kling 3.0/O3/2.5), durations (new `durationValues` for Kling 2.5: 5 or 10 s), resolutions (new 360p for Gemini), end frame, reference caps, `referencesNeedStart` (Kling O3: text_to_video has no references), `referencesMaxResolution` (Grok 1.5: 720p with references), audio toggle/always/none. Body per model: pixel ratios (new tables for Seedance 2.0, Gemini, Grok Lite), `auto_*` ratios with a start frame (HappyWan, Kling 4.0 Flash, Grok Lite), `resolution` field only for H3 Max, no ratio on image_to_video for Kling 3.0/O3/2.5.
- **Prices (`runwayVideoPricing.ts`, list prices from 2026-12-01):** credits/s per resolution, minimums (Gemini 6, Kling 4.0 Flash 29, Seedance 2.0 56 / Fast 44 / Mini 28 / 2.5 Flash 52), +1 credit per image (Gemini, Grok 1.5, Grok Lite). Kling 3.0 Standard/Pro have a higher rate with audio (13/17 vs 9/12): usage key `model:res:audio`, dashboard rates for both. Audio counts as on unless switched off, like the request.
- **Table-driven UI:** `runwayVideoOptions.ts` now has one `RUNWAY_MODEL_TABLE` (id, API model, hint, durations, aspects; H3 Max is 16:9 only); ids, API map, options, aspects, pricing keys and durations derive from it. `filmingShotSettings.ts` derives reference limits, end-frame models, keyframes-or-references mode, audio and draft controls and aspects from the specs. The Video workspace sends every Runway model through one branch.
- **Reviews:**
  - Neon: HIGH promptMin 2 missing (fixed); HIGH shot card and advanced window still let Kling O3 film without a start frame (fixed with `filmsFromReferencesAlone`). Minor fixed: generic "both" hint (`runwayBothImagesHint`), per-model keyframes label, H3 Max aspect leaking 9:16 into the prompt (`shownRunwayAspectRatio`). Re-check: no high.
  - Sol: HIGH Grok 1.5 1080p with references (refused: builder + `runwaySettingsProblem` pre-flight, before Filming's Gemini motion prompt); HIGH Kling O3 could film text-only when the shot had references but no start frame (fixed); HIGH Video let 9 references through for Gemini (5) and O3 (7) (cap per model/mode/frames `runwayReferenceCap`, pre-flight "remove N. Nothing was sent."). Re-checks: the agent action `add_storyboard_reference` trimmed existing picks when the cap fell → now refuses instead. Minor fixed: fallback usage now logs the estimate in credits (minimums and per-image credits). Minor kept: Filming requires a frame for Runway models without references (Kling 3.0, 2.5, Grok Lite), as before for Gen-4.5.
  - Security (Claude): no critical/high. Fixed: audio default mismatch between estimate and request; usage fallback ignored minimums; `test-results/` added to .gitignore. Kling 3.0 4K and O3 list one rate (comment added).
  - Security (Alt): HIGH task output URL not checked → only `https:` outputs are kept (`runwayOutputUrl`, every task consumer). MEDIUM task id from project files → `getRunwayTask` refuses anything but `[A-Za-z0-9-]`; a collected task is a draft only when the model has drafts. Kept (older, not in this diff): `toRunwayImageUri` MIME/URL strictness, IPC project-file path containment in electron/main.js, `webSecurity: false`.
- **Tests:** new `src/services/runwayVideoOptions.test.ts` (reference caps, O3 blocker, aspects, hints, default price keys, https outputs, task ids, Grok pre-flight); new request tests (Kling 3.0/O3/2.5, Grok Lite/HappyWan auto ratio, H3 Max, Gemini 360p, end frame kept for start-only models, prompt minimum, Grok 720p); pricing tests for all new rates; contract test now caps references like Filming for every "both" model and adds rules R11 (O3 references need a start frame), R12 (Grok references ≤ 720p), R13 (Kling prompt ≥ 2); `runwayTaskFlow.test.ts` expects the credits estimate as fallback. Contract: every UI combination of the 24 models validates against the vendored OpenAPI spec. npm test: 1697, 1693 pass, 0 fail, 4 skipped (the R5-3 resolution test, overwritten by mistake when runwayVideoOptions.test.ts was written, was restored in a follow-up commit). tsc: 0 errors. `git diff --check` clean.
- **QA (paseo "Personal - QA", Electron under xvfb, throwaway profile, fake Runway key, nothing generated): PASS.** Video picker: Runway group with exactly 24 models. Per model: Kling 3.0 Pro fixed 1080p, 3–15 s, audio on by default, 5 s = $0.85 with audio / $0.60 without; Kling 2.5 Turbo only 5/10 s, no audio; Seedance 2.0 480p–4K; H3 Max 480p/768p; Grok 1.5 keyframes "start frame" only; Gemini 360p–4K, references counter 0/5; Kling O3 Pro counter 0/0 without a start frame and 0/7 with one, hint says references need a start frame. Filming: 24 Runway models; H3 Max aspect 16:9 only; Seedance 2.0 Mini resolution and images-mode selects. All 24 cycled in Video and Filming with no React or page errors. Not covered: Filming with real shots (no project shots in the profile). QA ran before the last two small fixes (agent action refuses instead of trimming; pre-flight checks), which are covered by tsc and unit tests.

## 2026-12-13: "Save frame" — a video frame as a project image

- **Request:** save the current frame of a video as a new image asset in the project (same media pool), usable as start/end frame or reference; toast, not `alert`; tainted canvas handled; optional MCP tool; unit tests for the pure parts.
- **Where:** Edit page source monitor: button "Save frame" (`pp.source.saveFrame`) in the transport actions and shortcut **Ctrl/Cmd+Shift+E** (documented in `editShortcuts.ts`). MCP: `media_save_frame { mediaId, time }` (`src/mcp/modules/mediaTools.ts`, `saveFrameTool`). The Library quick look was not done (optional in the request).
- **How:**
  - Pure logic `src/utils/videoFrameStill.ts`: `clampFrameTime` (0..duration−1 ms), `frameStillFileName` → `<clip>_frame_HH-MM-SS-mmm.png` (extension dropped, unsafe/control/BiDi characters replaced, 120 chars max), `dataUrlToBytes`, `pngSize` (signature + IHDR), `isTaintedCanvasError`, `TAINTED_FRAME_MESSAGE`.
  - Service `src/services/videoFrameStill.ts`: native-size PNG. A proxied clip is captured from its original file (`sourceUrl`) when Chromium decodes it, else from the proxy (toast says so). Otherwise the frame the player already shows is drawn when it is at that time (±1/240 s, and only if the player still shows the same source), else a hidden element loads the video (`extractFrameFromVideo`). One save at a time; 8192² pixel cap checked before the canvas is sized; canvases released.
  - Into the project: the same path as other generated images (`onAddGeneratedMedia` / `addMediaItem`, `source: 'generated'`, `generatedBy: 'Saved frame'`). With a project folder the PNG is written at once to `media/images` through the new `writeMediaIntoProject` (factored out of `collectMediaIntoProject`, same naming `name_id.png`); without one it stays a data URL and is written at the next save. The video is never copied or moved.
  - `extractFrameFromVideo` (helpers.ts) gains optional `mimeType: 'image/png'`, `onSeeked` (where the seek landed) and `maxPixels`; defaults unchanged for the existing callers (JPEG 0.85). The timeout now cleans up; the seek is clamped to the duration.
  - The Edit page and the MCP tool refuse to add the frame if the project (or, in MCP, the clip's URL) changed during the capture.
- **Also fixed (security reviews, pre-existing):** `electron/project-paths.js` `resolveProjectTarget` keeps `project:readProjectFile/writeProjectFile/deleteProjectFile/statPath` and the `project:save` asset paths inside the project folder (no `..`, absolute, drive, UNC or NUL; a filesystem root as folder works). `writeProjectFile` accepts only utf8/base64 and recognises `project.json` however it is written. `resolveExtension` accepts only a 1–5 char alphanumeric extension.
- **Reviews:** Sol: HIGH proxy resolution (original file first), HIGH MCP project switch (fixed); re-check HIGHs: pixel cap before canvas sizing, MCP media identity by URL, `project:save` containment (fixed); symlink/junction containment kept (lexical only). Neon: HIGHs MCP switch, stale closure/false toast, duration/end seek (fixed); re-check no HIGH; minors fixed (live player switched during the original-file load, filesystem root, canvas release). Security Claude/Alt: HIGH IPC containment (fixed as above), mediums concurrency/memory/time validation/extension/timeout (fixed). Kept: `webSecurity: false`, `project:readFile` with arbitrary paths, no root allowlist for project folders, `ensureUniqueProjectPath` cap/TOCTOU, tainted message on a plain media decode error.
- **Tests:** new `src/utils/videoFrameStill.test.ts` (clamp, names, data URL/PNG, tainted detection), new `electron/project-paths.test.js` (3), `mediaTools.test.ts` covers `media_save_frame` (original URL first, bad times, project switch, relinked clip). npm test (Linux): 1705, 1701 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project /tmp/avpe-frame-e2e with a real 1920×1080 4 s testsrc2 clip kept in place):** button at 1.5 s → toast "Saved test_clip_frame_00-00-01-500.png (1920×1080)", PNG on disk 1920×1080 and exactly frame 36; Ctrl+Shift+E at 2.25 s → second frame; after autosave project.json lists both under media/images, only the one mp4 in the project; the frames show in the Video workspace "Library assets" and work as Start Frame (naturalWidth 1920). Cross-origin http video without CORS: Electron does not taint (webSecurity false), so the tainted path is only covered by unit tests. No project path → data URL, time clamped. No page errors.
- **QA (paseo "Personal - QA", Electron under xvfb, throwaway profile and project, nothing generated): PASS.** A: button at 1.5 s → 1920×1080 PNG in media/images, only the one mp4 in the project. B: Ctrl+Shift+E held (5 repeats) → exactly one new frame at 2.25 s. C: at the end (currentTime 4) → `…_frame_00-00-03-999.png`, no error. D: Video workspace Library assets lists the frames ("Saved frame"), "Use as Start Frame" sets a 1920×1080 image. E: autosave wrote project.json with the three frames under media/images; Ctrl+S did nothing because the app has no project-save shortcut (older, not part of this change). F: after a reload and reopening, frames and video listed and a frame loads in the source monitor; no containment errors. G: no page or React errors. QA ran before the last small fixes (pixel cap before sizing, MCP URL check, `project:save` containment, player-switch guard, root prefix), covered by tsc and unit tests.

## 2026-12-13: Release notes for Save frame

- Pushed `95d20b4` (`57c729d..95d20b4`) after the user said "push, si".
- `docs/release-notes/ai-video-studio-1.0.0-beta.1.md`: new "Save frame" section (button, Ctrl/Cmd+Shift+E, full-size PNG in `media/images`, the video is not copied, usable as start/end frame or reference, original file before the proxy, MCP `media_save_frame`); "Saving and projects" notes that project file IPC is refused outside the project folder; "Known limitations" notes the proxy fallback for clips the app cannot decode (ProRes, ≤1280 px).
- Docs only; no code or tests changed.

## 2026-12-13: Save frame in the Library quick look

- **Request (user's step 2):** "Save frame" also in the Library quick look. Pushed before: `fd35c42` (`95d20b4..fd35c42`) after "si, subelo".
- **Behaviour:** a quick look of a video of the **current** project (project media or a current shot video; not recent projects, stock, packs or archives) shows "Save frame" (`library.quicklook.saveFrame`); Ctrl/Cmd+Shift+E does the same while it is open. Same service as the Edit page (`saveVideoFrameAsMedia`), same writer (`sessionWriters.addGeneratedMedia`, passed to the Library from App), toast `library.notice`. Escape now closes the quick look first, even with focus on the player.
- **Guards:** the quick look remembers the session it was opened in (folder and App's per-session writer) and closes when either changes; `frameSaveBlocker` refuses a save from another session and waits until the player has a picture (readyState ≥ 2) instead of saving frame 0 unseen; a broken video gives an error notice.
- **Shared, pure (`src/utils/videoFrameStill.ts`):** `savedFrameNotice`, `projectChangedFrameNotice`, `frameErrorNotice`/`noticeText` (control and Bidi_Control characters removed, 300 chars), `frameSaveBlocker`, `localOriginalUrl`. The Edit page uses the same notices.
- **Behaviour change (all callers, in the service):** the "original file" behind a proxy is used only when `localOriginalUrl` accepts it: a `file:` URL with no host (or localhost), not a UNC path (`file://server/…`, `file:////…`, encoded backslashes), other than the played URL. `sourceUrl` also holds web page addresses (search, moodboard), which before were loaded as video and then reported "from the proxy".
- **Reviews:** Sol: HIGH other-session save (fixed); re-check HIGH UNC paths accepted by the first `file://` check (fixed with URL parsing + tests); minors: Bidi marks (fixed), notice lost when App unmounts the Library during a capture (kept: the frame is still refused by App's session writer, and the PNG stays in the old project's media/images). Neon: HIGH Escape swallowed with focus in the quick look (fixed); minors fixed (shortcut needs a writer and respects defaultPrevented, same-text toast timer, broken video message, header truncation, literal BiDi characters in a regex, empty error text); re-check: no high. Security Claude: LOW stale quick look across a project switch (fixed). Security Alt: MEDIUM same (fixed), MEDIUM `sourceUrl` could make the app load any URL (fixed, `localOriginalUrl`), LOW notice sanitizing (fixed), LOW remote shot videos can be captured in Electron (kept: intended, e.g. a Runway result).
- **Tests:** `videoFrameStill.test.ts` now 8 tests (notices, sanitizing, session blocker, local original incl. Windows drive/UNC). npm test (Linux): 1709, 1705 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, /tmp/avpe-frame-e2e with the real 1920×1080 clip), before the review fixes:** quick look of test_clip.mp4 shows "Save frame"; at 2.75 s → toast "Saved test_clip_frame_00-00-02-750.png (1920×1080)", PNG verified visually (timecode 00:00:02.750, frame 66); Ctrl+Shift+E at 0.5 s with focus on the player → second frame; both listed as image cards (no Save frame on an image, naturalWidth 1920) and in project.json under media/images after autosave; still one mp4.
- **Release notes:** the "Save frame" section now names the Library quick look too.
- **QA:** the paseo QA agent stopped at its usage limit before reporting. Its app (Vite 5174, Electron CDP 9334, project /tmp/avpe-qa-lib-project) was reused for my own run after the fixes (Pro mode needed for the Library in that profile): A button at 1.25 s → "Saved test_clip_frame_00-00-01-250.png (1920×1080)"; B Ctrl+Shift+E held (3 keydowns) with focus on the player at 3.0 s → exactly one new frame; C Escape with focus on the player closes the quick look and keeps the selection; D frames listed as images, no Save frame on them, 1920×1080; E with the quick look open, Project menu → Close Project closes it; no page errors; one mp4 in the project. Not re-run after the fixes: Video workspace "Use as Start Frame" (passed in the previous round with the same kind of item). The project menu shows "⌘S" for Save Project but no handler exists (older; noted in handover).

## 2026-12-13: Settings → Models — provider and model switches

- **Request:** in Settings, (1) turn whole providers off (e.g. fal off even with a key; its models leave every picker) and (2) turn single models of a provider off (e.g. only Seedance on Runway, only Kling on fal).
- **Design:**
  - Stored in localStorage `model_toggles_v1` as `{ offHosts, offModels }` (`src/services/modelToggles.ts`; pure parse/catalog in `src/utils/modelToggles.ts`: known hosts only, string ids ≤ 120 chars, deduped, max 2000; stored values over 256 kB ignored). `saveModelToggles` returns `{ toggles, persisted }`; if storage refuses, the switches live in memory for the session and Settings shows a warning. A corrupt value fails open (everything on).
  - The switches apply **after** the real routing: `applyModelToggles` (`modelHosts.ts`, `blockedBy: 'off'`); `resolveVideoModelHost`/`resolveImageModelHost` wrap the new `routeVideoModelHost`/`routeImageModelHost`. A provider that is off is never replaced by a fallback (the real request would still go to it). `liveModelEnv` carries `toggles`.
  - Pickers (`ModelPicker`, `HostGroupedSelect`, `ImageModelPicker`, `ShotAdvancedWindow`) re-render on changes (`useModelTogglesVersion`: custom event + `storage`), show "⚠ off" for a selected model that is off and "N models turned off in Settings → Models". Auto never picks a model that is off; its badge says "off" when its candidates are off. The Images Smart router skips models that are off.
  - Provider level is enforced in the services: `assertProviderOn(host)` right before each new paid submission or upload (fal queue/run and fal storage upload, Replicate predictions/trainings, Runway/xAI POSTs, Higgsfield queue and upload, BytePlus (before the task entry), MachGen, MAGI-2 Sand AI/WaveSpeed, Gemini image/video incl. Gemini 3 Pro image and the Marketing poster, LTX HDR submit, Midjourney, Local/ComfyUI and Draw Things). Polls/collects of paid work stay allowed. Gemini text (script, assistant) is not blocked.
  - Model level is enforced by the resolvers (pickers, Auto, pre-flight) and `assertImageModelCanRun` in Project Hub's direct paths (renderWithEditModel, Outfits/Angles, Creature combine, shot angle adjust). Filming's pre-flight lets Seedance 2.5 Omni pass on the fal route when BytePlus is off (video/audio refs force fal; the service guard decides).
  - Settings → Models (`ModelTogglesSettingsSection.tsx`, nav "Models" with hint): one card per provider, always all providers (also LTX, BytePlus, WaveSpeedAI with no model in the pickers); host switch, All on/All off, search, "Turn everything on". Models come from every picker list (`registerModelList` at module load in Project Hub, Video and Images workspaces), grouped under the host the real routing picks (real keys, switches removed; Gemini→Replicate fallback only for the Images workspace), one row per model family (`modelFamilyKey`: drops parentheses, "· notes", host and T2V/I2V/edit words) plus explicit aliases (`MODEL_ID_ALIASES`: grok-imagine-video/grok-video, kling-v2.5-turbo-pro/kling-25). A row switches all its ids.
- **Reviews:**
  - Sol: HIGH Outfits/Angles/Creature bypass (fixed), inpaint and Filming Omni (service guard), same model under different ids (families + aliases), Settings host wrong (real routing). Re-check: HIGH fal uploads before the guard (fixed in `uploadToFalStorage`), HIGH remaining aliases (fixed), HIGH BytePlus off blocked a fal-bound Omni render in Filming (fixed).
  - Neon: CRITICAL Project Hub bypasses (fixed), HIGH Settings grouping, Smart router, ShotAdvancedWindow (fixed); minors fixed (Auto badge, empty message, storage listener). Re-check: HIGH Higgsfield upload before the guard and no guard for Midjourney/Local (fixed), MEDIUM "· note" labels split rows (fixed), MINOR BytePlus guard after the task entry (fixed).
  - Security Alt: HIGH no service enforcement (fixed), routing mismatches (fixed), MEDIUM write-failure desync (fixed), LOW size cap (done).
  - Security Claude: HIGH model-level switches not enforced in fixed-model tools (kept, documented in the Settings hint and release notes), HIGH Gemini 3 Pro/poster/LTX unguarded (fixed), MEDIUM M4 regression: a duplicate inner `assertImageModelCanRun` blocked Auto in Concept/Marketing/Storyboard (fixed, removed), M2 save failure (fixed), M3 providers without a switch (fixed), L2 second window overwrite (fixed: storage listener, update from the stored value).
  - Kept (handover item 8): fixed-model tools and MCP setters only honour the provider switch; Gemini model fallbacks may switch to a model that is off; `generateReferenceImage` sends unknown ids to Gemini Nano; corrupt storage fails open silently; Filming retry loop does not re-check a fixed model; ids shared by different models (`qwen`, `gpt-image-2-fal`) switch together; `process.env.API_KEY` in the Images workspace is always undefined under Vite (no issue).
- **Tests:** new `src/utils/modelToggles.test.ts` (11: parse, setters, provider off, Seedance-only on Runway/Kling on fal, Auto all off incl. `blockedBy`, no fallback for Gemini off, keyless Local off, pseudo-options, no-toggles equality, catalog families/aliases, `modelFamilyKey`); `videoModelHosts.test.ts` Auto message updated. npm test (Linux): 1719, 1715 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, throwaway profile with fake fal/Runway keys, nothing generated):** first pass: fal off + Runway "All off" + 5 Seedance on → Video picker shows exactly the 5 Runway Seedance models, fal none; selected model off shows "⚠ off"; Images picker with fal off shows only Local; live updates; reset clears storage. After the review fixes: Settings lists 13 provider cards (BytePlus, LTX, WaveSpeedAI with "no model in the pickers right now"); fal off → no fal model in the Video picker, footer "18 models turned off"; fal Seedance rows group aliases (Seedance 2.5 T2V row holds 4 ids); a family switch stores both ids; "Turn everything on" leaves storage empty. No page errors. Not run in the app: Concept/Marketing on Auto (would start paid generation); covered by code review. The paseo QA agent was not used (usage limit hit earlier in the session).

## 2026-12-13: Reference images from the Library when generating video

- **Pushed before:** `aed267e` (`ce2579f..aed267e`) after the user said "subelo".
- **Request:** when generating video, reference images could only be uploaded from a file, not picked from the Library (Project view and Create Video, maybe elsewhere).
- **Survey (Explore agent):** upload-only slots for video: Create Video start/end frame (the separate "Library assets" panel could set them), storyboard and Veo element refs (only from that panel); Project Hub Filming shot card start/end frame and Storyboard context refs; also Avatar, Concept sheet/outfits, Burst references. The Filming Advanced window already had a Library picker.
- **Done:**
  - Shared `LibraryImagePicker` (grouped grid, search over 8 images, focus + Escape, slot title) and `ReferenceImageAdder` ("From library" + multi-file "Upload": only the free slots are read, images only, ≤ 20 MB, per-file errors shown) in `src/components/LibraryImagePicker.tsx`; the Advanced window's picker wraps it.
  - Pure `src/utils/libraryImages.ts`: `libraryImagesFromAssets` (useLibraryAssets → images/references, this project first, dedupe by URL), `isOfferableLibraryUrl` (raster data:image and blob:; local file: URLs without UNC or `..`, recent projects only inside their own folder; https only for the current project), `filterLibraryImages`, `groupLibraryImages`, `addReferenceImages` (dedupe + cap), `safeReferenceName`, `urlForState`.
  - Create Video: "From library" under Start/End Frame; adders in Storyboard References and Veo Element References; caps match what is sent (PixVerse 4 and the Seedance collage 9, counting the start frame); MCP state shows "local file" for data/blob URLs; Veo element names sanitized in the prompt; Veo hint explains it takes one image; a picker left open closes when the frame changes.
  - Project Hub: Filming shot card "Library" for Start/End Frame; Storyboard shot edit mode "+ From library" for context references (skips images already there); `filmingLibraryImages` uses the same URL rules.
  - **Pre-existing crash fixed:** Create Video read `referencePreviewUrl` before its declaration in `runwayPickedImages` (commit c2c335e), so adding any storyboard reference (also from Library assets) crashed the page. Verified in the app (no unit test: component declaration order).
- **Reviews:** Neon: no high; mediums fixed (Escape with ≤ 8 images closed the Advanced window, data URLs dumped in MCP state); minors fixed (stale picker, upload errors, slot title). Sol: HIGH caps beyond what PixVerse/Seedance collage send (fixed); HIGH Veo elements not sent with a start frame (pre-existing, hint now explains); HIGH Filming Grok drops local start frames (by design: "Grok Imagine (Text)"); mediums kept (Runway double count, transient picks). Security Claude: no high; MEDIUM recent-project URLs unchecked (fixed with `isOfferableLibraryUrl`); LOWs fixed (upload limits/errors) or noted (remote thumbnails now filtered, MCP setters). Security Alt: HIGH same URL issue (fixed for the pickers; app-wide fetch hardening noted as leftover), MEDIUM uploads/MCP (fixed), MEDIUM recent projects in the picker (kept, grouped), LOW prompt names (fixed).
- **Re-checks:** Sol: HIGH a list filled before a start frame or a model change exceeded the new cap and was cut silently for non-Runway models (fixed: pre-flight "remove N. Nothing was sent." for every reference model); HIGH the "Library assets" panel still offered unchecked recent-project URLs (fixed: same `isOfferableLibraryUrl` filter); symlinks/junctions inside a project folder are not resolved (kept: lexical check, like project-path containment). Security Alt: no critical/high.
- **Tests:** new `src/utils/libraryImages.test.ts` (6). npm test (Linux): 1724, 1720 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, throwaway profile, scratch project /tmp/avpe-frame-e2e with one shot added and restored afterwards, nothing generated):** Create Video start frame from the picker (1920 px project file); storyboard refs 2/9 with a duplicate skipped; upload adds an image and refuses a .txt with a message; cap 1/8 once a start frame is set; Escape closes the picker (focus inside); clearing the frame does not reopen it. Project Hub: Filming start and end frame from the picker; Storyboard context refs from the picker (duplicate skipped, picker stays open); Advanced window "Add from library" still works. No page errors. The paseo QA agent was not used (usage limit earlier in the session).

## 2026-12-13: Push and new improvement tasks

- Pushed `3edbd18` (`aed267e..3edbd18`) after the user said "sube".
- The user added two tasks (handover, item 1): a traditional project menu (Open/Save/Close; brainstorm first; replaces the Ctrl+S item) and German → English for all UI text. Checked: `src/i18n` (de/en/fr) exists but only the landing page uses it; ~189 files have German-looking strings. Multi-language for the app UI would be a later, separate task.
- The user enabled GitHub issues on the fork and asked whether to replace or complement the journal with issues (opinion given; nothing created).

## 2026-12-13: Pending tasks moved to GitHub issues

- Pushed `e78b671` (`3edbd18..e78b671`) after the user said "si, subelo".
- The user chose GitHub issues to complement the journal (journal = detailed history, issues = pending work). `gh` was already signed in. Created labels ui, i18n, runway, release, security, models (plus GitHub's bug/enhancement) and issues #1–#22 from the handover's Next steps, plus three new UI tasks from the user: #1 the Library picker should be a large floating modal (the inline grid is too small in narrow slots), #2 the Filming start frame preview is too small, #3 Create Video "Generation readiness" belongs in the right column above "Latest results". The handover's Next steps now lists the issues; the new rule is in its Rules section.

## 2026-12-13: Library picker as a large floating modal (#1)

- **Request (#1):** the inline picker was cramped in small slots (Filming frame guides, Advanced window), so thumbnails were tiny; the user wanted a large floating modal, about the Library's size.
- **Done:** `LibraryImagePicker` renders in a portal on document.body (z-[210], 90 vw up to 1600 px × 85 vh, thumbnails ≥ 200 px in 16:9, `object-contain`), search always shown and focused, groups, slot title ("Pick the start frame", "Add context references · Shot 1.1"), count "N of M" while searching. List slots use `multi` (stays open, Done button, `selectedUrls` marked "Added", `remaining` stops at the cap): Create Video storyboard/element references and Storyboard context references. Keyboard: a capture-phase window listener closes only the picker on Escape (also after focus falls to body), keeps Tab inside, and stops other keys reaching the app's window shortcuts; focus returns to the opener. Backdrop mousedown closes it.
- **Reviews:** Neon: HIGH Escape lost after a multi-pick disabled the focused tile, and closed the Advanced window (fixed by the capture listener); mediums z-index equal to the Advanced window (now 210) and focus trap/restore (fixed); minors fixed. Sol: MEDIUM focus escape/restore (fixed). Security Claude: no high; LOWs focus trap/key isolation (fixed), z-index scale (raised; kept above app dialogs), context references have no limit (older, noted in #19). Security Alt: no high; LOWs fixed.
- **Tests:** UI-only change, no new unit test. npm test: 1724, 1720 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project with one shot, restored afterwards, nothing generated):** Create Video start frame modal (portal on body, 250 px thumbnails, Escape closes); storyboard references multi-pick (2 added, marked, "7 more fit", Done); Filming start frame modal titled "Pick the start frame", closes on pick; Advanced window "Add from library": Escape with focus on body closes only the picker, the Advanced window stays, focus returns to "Add from library"; Storyboard context references multi-pick, Tab stays inside, Escape closes. No page errors.
- **Follow-up (user's question about narrow windows):** the width was already a maximum (`w-full max-w-[1100px]`), but on big screens it used about half the width. Now `w-[min(90vw,1600px)] max-w-full`. Measured in the app: 420 px window → 378 px dialog, 1 column; 845 px → 761 px, 3 columns; 1900 px → 1600 px, 7 columns (thumbnails 213–333 px). tsc: 0 errors.

## 2026-12-13: Filming frame guides shown large (#2)

- **Pushed before:** `113ca67`, `85a7bc4`, `bb5332e` (`e78b671..bb5332e`); #1 closed.
- **Request (#2):** in Filming, the shot card's start frame was a 64 px cropped strip once loaded.
- **Done:** start/end frame previews keep the ratio the shot is filmed in (`resolveFilmingDeliveryAspectRatio(resolveShotFilmingSettings(shot)) || resolveShotEffectiveAspectRatio(shot)`, the same as the film-time brief), whole (`object-contain` on black), as wide as the column up to 360 px tall: new pure `src/utils/frameGuides.ts` (`frameGuideAspect`, `frameGuideStyle` → `aspect-ratio` and `width: min(100%, 360 × ratio px)` so a 9:16 box gets narrower instead of changing shape; unreadable, extreme or non-finite ratios → 16:9). Minimum 64 px tall. Empty slots stay compact (64 px) so cards without overrides do not grow.
- **Reviews:** Sol: MEDIUM ratio came from the lens/format, not the Filming output ratio (fixed); MINOR box lost its ratio at the height cap (fixed with the width rule). Neon: no high; minors fixed (empty placeholders compact, minimum height); hoisting the style kept inline. Security Claude: nothing found. Security Alt: no high; non-finite numbers (fixed).
- **Tests:** new `src/utils/frameGuides.test.ts` (2). npm test: 1726, 1722 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project with one shot, restored afterwards, nothing generated):** start frame from the Library picker shows 332×187 (16:9, whole image, width rule applied) in an 845 px window; empty end frame placeholder stays compact; no page errors. 9:16 needs a Runway model (no Runway key in the profile): covered by the unit test.

## 2026-12-13: Create Video "Generation readiness" in the right column (#3)

- **Pushed before:** `8c2c445` (`bb5332e..8c2c445`); #2 closed.
- **Request (#3):** "Generation readiness" looked floating: it was a `sticky bottom-0` bar inside the left column.
- **Done:** the whole action block (readiness, Generate button, estimated cost, Runway pending tasks, status) is now a static `app-panel` (`data-testid="video-gen.action-panel"`) at the top of the right column, above "Latest results"; the unused `.generation-action-bar` CSS rule was removed. JSX moved unchanged (handlers and conditions intact).
- **Reviews:** Neon: no high; MINOR undefined class name (removed); MINOR the button scrolls away when the form is long (accepted: the user asked for it not to float). Sol, Security Claude, Security Alt: no findings.
- **Tests:** layout only, no new unit test. npm test: 1726, 1722 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, 1500 px window, nothing generated):** panel at the top of the right column (y 72, 471 px wide, `position: static`), "Latest results" below it (y 521); readiness grid in two columns; no page errors. Light theme of the profile: the "Needs input" pill and the cost header have low contrast (older).

## 2026-12-13: German → English everywhere (#5)

- **Pushed before:** `7cda17b` (`8c2c445..7cda17b`); #3 done.
- **Request (#5):** translate all German UI text and messages to English, hard-coded (multi-language is #6).
- **How:** inventory script (umlaut and word lists) → 5 parallel translation agents on disjoint file batches (src only), then my own sweeps: the inventory had listed only lines with umlauts, so I added a dictionary scan (words in string literals, JSX text, icon labels, CSS `content:` missing from `/usr/share/dict/american-english`) and fixed about 150 more strings by hand, plus `electron/` (export/mixdown messages). About 275 files.
- **Kept German on purpose:** `src/i18n/de.ts`; legal pages (agb, datenschutz, widerruf; the imprint lines in the landing footer; a batch agent had translated agb.tsx and the imprint, reverted after Security Claude's note); `docs/` and `tutorials/` (only the Nuke tutorial's node names were updated); keyword/regex lists that match German user input (Fusion/Nuke search keywords, filler words, slugline and staging regexes, local search synonyms, falAudio keywords); German test inputs; `describeCamera().de` (the Set Pro panel now shows only the English line).
- **Values compared or stored, changed consistently:** export cancel message (`electron/export-settings.js` and `ExportWorkspace.tsx`: "Export cancelled."), `[COSTS CREDITS]`/`[DELETES]` MCP markers (toolModules + Set Design bridge), sound command groups Edit/View, Scene Map 'Eye level'/'Static', Nuke exercise levels Basics/Intermediate/Advanced (+ CSS classes), primary grade window types (stored by index). Automation ids keep their German slugs (AE `MENU_SLUGS`, Set Pro `HEADER_MENU_LABELS`, light preset `aid`).
- **Old German values still accepted:** Photo "Ebene N"/" Kopie" (layer numbering), MCP blend-mode labels, storyboard note `Kameraplan:` (replaced on re-sync, new prefix "Scene Map:"), Nuke keying exercise `BG_Neu` (check now fails clearly when the background node is missing instead of comparing the output with itself), MCP `timeline_mode_switch` (importieren/bearbeiten/exportieren), `timeline_layout_set` (schnitt/farbe/effekte/klassisch), `sound_list_commands` groups Bearbeiten/Ansicht. The timeline and sound lookups now use own keys only (`"constructor"` no longer passes).
- **Formatting:** display decimal commas → points (Set Pro number fields, Photo zoom/size, AE rotation/fps, byte sizes, Scene Map labels); inputs still accept both. Dates/money `de-DE` → `en-GB`/`en-US`. Photo Copilot reads aloud with an English voice.
- **Reviews:** Neon: no high; MEDIUM exercise 5 vs old comps (fixed), MEDIUM `Kameraplan:` note (fixed with legacy strip), LOWs leftover German (fixed), sound group filter (fixed). Sol: MEDIUM exercise 5 false pass (fixed, reproduced by Sol), MEDIUM sound group filter (fixed), LOW Copilot German voice (fixed), LOW leftovers (fixed). Security Claude: no high; LOW prototype keys in timeline maps (fixed + test), LOW legal pages translated (reverted); confirmation gates and markers verified. Security Alt: no security finding; LOW leftovers (fixed).
- **Tests:** new/updated: timelineTools (prototype keys, English modes), soundTools (legacy groups), storyboardLink (legacy note replaced, no duplicate), nk (keying with `BG_Neu`, missing background), plus string expectations in ~25 test files. npm test: 1729, 1725 pass, 0 fail, 4 skipped. Electron tests 25 pass. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, throwaway profile, nothing generated):** tour of every workspace scanning visible text, titles, aria-labels and placeholders for German: none left after fixing "Farbe" (Color page) and "Pipette"; Sound generate panel and Fusion page in English; no page errors. Set Pro could not be checked: WebGL cannot start under xvfb (environment, the page shows its error screen).

## 2026-12-14: Filming sends only the shot's cast (#23)

- **Pushed before:** `51be784` (`7cda17b..51be784`); #5 and #3 closed.
- **Request:** the user filmed a shot from Filming and the result was poor: the Prompt field seemed ignored, Seedance 2.5 on Runway would not take only an end frame, and character references were sent for a shot without characters; no Refine with AI. Plan approved (`~/.claude/plans/witty-cooking-bonbon.md`), with four issues: #23 characters, #24 one video prompt you control + Refine with AI, #25 review what is sent before paying (continuity auto-refine off by default, review panel on every "Film shot" with "don't ask again" per project), #26 end frame only where the model accepts it. Order 23 → 24 → 25 → 26.
- **Causes found (#23):** Gemini context memory ranked every project reference, characters included, and always kept the best two whatever their score; its film-time picks were saved into `shot.contextReferences`, so every retake sent them again, and they were invisible in Advanced. Text matching cast a character from description words or tags. The composed prompt (with "Continuity anchors: preserve <names>") was written back into `motionPrompt`.
- **Done:**
  - New pure `src/utils/shotCast.ts`: whole-word name matching (`castNamesMatch`), `characterNameInText` (multi-word name in any case; one-word name only capitalised; first name of a longer name as a proper noun, not The/Old/Dr…), `referenceMatchesText` (characters by name only), `leadingName` ("Mara · Raincoat" → "Mara"), `findCharacterReferences` (exact name first, else characters whose name starts with the label; a location/prop with that exact name is not a person), `isOffCastCharacter` (cast members resolved to characters, so Anna ≠ Anna Maria), `withoutOffCastCharacters`, `castFitsShot` (with references), `stripContinuityAnchorClauses`.
  - New pure `src/utils/contextSuggestions.ts`: minimum score only (no "keep two"), per-kind limits; video picks deduped.
  - `geminiEmbeddingService.ts`: reference candidates skip off-cast characters; previous-shot image/video candidates only when everyone in them is in the cast; continuity review takes `castNamesForShot`.
  - Project Hub: film-time and storyboard auto picks are not persisted (`persist: false`; the buttons still save); saved context refs filtered by cast in Filming, Storyboard frame generation and the continuity review; Advanced list uses the aligned cast for Concept images; Kling runtime refs come from the shot's ticked list (`enabledExtraReferences`), Gemini image picks are skipped when the list was edited, and Kling Concept bindings honour unticked entries; Veo element hint uses the cast; Storyboard previous/establishing frames gated by `castFitsShot`; `matchesRefName` is word-based with exact-first lookup (`findRefByName`).
  - The composed prompt is no longer written into `motionPrompt` (neither before nor after filming); the continuity rewrite is still kept in `filmingContinuityRefinedPrompt`, stripped of anchors; stale anchor clauses are stripped from the base and from `initialPrompt`.
  - `shotContextComposer.ts`: "+ Character" and a Concept character image from "+ From library" add the character to the cast (`addedToCast` on the context ref, new optional field in `ShotContextReference`); Remove undoes only that.
- **Reviews:** first round — Neon: HIGH loose text matching (The/Old/lowercase words), HIGH symmetric word matching (Anna/Anna Maria, Harbor/Harbor Guard), HIGH unfiltered refs in continuity review and storyboard, HIGH hand-added characters dropped; MEDIUM Veo substring, aligned cast for Concept/Kling. Sol: HIGH anchors written into motionPrompt, HIGH "Mara · Raincoat", HIGH Kling ignored Advanced unticks, HIGH previous takes with characters; MEDIUMs storyboard refs, first names, aligned Concept images. Security Claude: no high; LOWs substring names (fixed), neutral-named manual refs and Burst refs (not filtered, by design: user-added for that shot). Security Alt: no high; MEDIUMs substring names, storyboard refs, edited list still got Gemini picks; LOWs continuity review cast, storyboard persistence, Veo substring (all fixed). Second round — Alt: nothing left. Sol: HIGH initialPrompt unstripped, HIGH Kling Concept bindings ignored unticks, HIGH Joanne/Ann substring in Concept lookup, HIGH castFitsShot Anna/Anna Maria and storyboard previous/establishing frames; MEDIUM Remove left the cast change. Neon: HIGH post-film write-back of motionPrompt, HIGH lowercase 6+ letter rule and "Dr.", HIGH "+ From library" characters; MEDIUM matchesRefName. All fixed. Third round — Neon: no high; MEDIUMs (two library images of one character, buildContextReferencesFromConcept loose cast lookup, earlier shots' saved cast, burst prompt bypassed by a refined prompt) fixed. Sol: HIGH Kling bound the base image of a character whose sheet was unticked (now each ticked Concept entry's own URL), HIGH "Mara Ellison" in the text also cast "Mara Chen" (`charactersNamedInText`), HIGH earlier shot with an empty saved cast (now its aligned cast: `castOfShot`), MEDIUM re-adding a listed reference (flag set) — fixed. Fourth round — Sol: HIGH Kling dropped a ticked Concept image whose label was renamed in Advanced (the owner is now found by the image URL, `referenceForImageUrl`), HIGH Concept "Mara" and "Mara Ellison" both cast by "Mara Ellison opens…" (a name counts only outside longer full names named in the text), HIGH Midjourney/storyboard character lookup without exact priority (now `findRefByName`), MEDIUM renamed reference left the cast change on Remove (`addedToCast` now stores the character name) — fixed and covered by tests; not sent for a fifth review round (small, pure changes).
- **Tests:** new `shotCast.test.ts` (9), `contextSuggestions.test.ts` (3); added to `shotContextComposer.test.ts` (4) and `filmingShot.test.ts` (1). npm test: 1746, 1742 pass, 0 fail, 4 skipped. Electron tests 25 pass. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project /tmp/avpe-frame-e2e with fake references, restored afterwards, nothing generated):** shot without cast whose text starts "The lighthouse…" (character "The Stranger" exists) with a saved Theodore context ref and a saved "Continuity anchors: preserve Theodore, Mara Ellison" prompt → Advanced lists only Harbour Pier, final prompt "Slow push over wet boards." (anchors gone); shot cast Mara with refs "Mara · Raincoat" and Theodore → Mara, Harbour Pier, Mara · Raincoat (Theodore dropped); empty-cast shot "Mara opens the door…" → Mara and Harbour Pier. Storyboard "+ From library" → Mara Ellison: cast became ["Mara Ellison"] with `addedToCast: "Mara Ellison"`; Remove → Advanced of that shot lists no Mara again. No page errors.
- **Not changed (noted):** the Advanced "Video prompt" field still shows an old saved anchors sentence (ignored when filming; #24 reworks the prompt fields). A previous shot whose saved cast is empty and whose text names nobody, but whose frame shows someone, still passes `castFitsShot` (not detectable without vision). A bare first name shared by two characters casts both (ambiguous text). Burst references and neutral-named manual references are not cast-filtered.

## 2026-12-14: One video prompt you control, plus Refine with AI (#24)

- **Pushed before:** `cf89ef0` (`51be784..cf89ef0`); #23 closed.
- **Request (#24, from the plan of #23–#26):** the shot's Prompt field never reached the video model and Generate ignored it; the composed prompt was written back into the user's text; with a continuity-refined prompt the composition was skipped (preview ≠ sent); no AI refine.
- **Done:**
  - Labels and help: "Frame prompt (storyboard image)" (generates the still; not sent to the video model) and "Video prompt" (what the model reads; Filming adds camera move, style and framing, see Final prompt) in the Filming shot card and the Advanced window.
  - Generate: `buildShotVideoPromptContext` passes `framePrompt` (shot.prompt, new block "Storyboard frame prompt (what the first frame shows)" in `buildShotVideoPromptRequest`) and the aligned cast; the generated text is saved as written (camera/aspect no longer appended into the field); if the user changed the field meanwhile, their text is kept (status message); the film-time automatic prompt only fills an empty field.
  - Refine with AI: new `src/components/filming/PromptRefiner.tsx` (instruction box → proposal read-only → Accept/Discard; one request at a time via ref; Close/Escape drops a late answer; Escape handled by a capture-phase window listener so it closes only the box, and yields to an aria-modal opened on top; warning when the prompt changed while refining). Service `refineShotPrompt` (geminiService.ts; Replicate route too), pure `buildPromptRefineRequest` / `cleanRefinedPrompt` / `VIDEO_PROMPT_REFINE_GUIDE` / `FRAME_PROMPT_REFINE_GUIDE` in `src/utils/shotVideoPrompt.ts` (rules: apply the instruction, keep everything else, never add people/objects/places; inputs capped). Project Hub `handleRefineShotPrompt` sends the shot facts (description, frame prompt for video, cast or "nobody", location, props, camera move, dialogue, model + duration / style).
  - `VideoPromptHints` (lintShotVideoPrompt, collapsible) under the video prompt, with the shot's own duration.
  - Film time: `initialPrompt` = the composed prompt (same as the Final prompt preview), also with a continuity-refined base (composition is idempotent). After filming, `filmingContinuityRefinedPrompt` is saved only when a refined pass won (`bestAttemptIndex > 0`), the existing one is kept after a plain pass, and nothing is saved when the user changed the video prompt or the camera preset during the render.
  - Camera preset: no longer written into `motionPrompt`; composition adds "Camera movement: …" at film time, also on block-structured prompts.
- **Reviews:** Neon: HIGH late answer after Close (fixed), HIGH refined-prompt bookkeeping with `initialPrompt` (fixed: `bestAttemptIndex`), MEDIUMs camera preset stacking in the text, Escape outside the input, layout, card duration (fixed), LOW prefixes (fixed); second round no high, MEDIUMs status message after await, Escape vs Library picker, PromptPreview duration (fixed). Sol: HIGH preview ≠ sent because of film-time anchors/Gemini refs and auto-refine passes (agreed to move to #25), HIGH Generate overwrote later edits (fixed), HIGH a pending render brought back a discarded rewrite (fixed), MEDIUM late answer (fixed); second round HIGH preset ignored on structured prompts (fixed), MEDIUM preset change during a render (fixed). Security Claude: no high; LOW Gemini off switch not applied to text calls (same as every Gemini text call, documented), LOW Accept after renumbering (window/card are keyed by shot; left), note that the request may go to a local/agent model (messages made neutral). Security Alt: no high; LOW input caps (fixed), LOW double submit/late answer (fixed), LOW Gemini off switch (as above).
- **Tests:** `shotVideoPrompt.test.ts` +3 (frame prompt in the request, refine request incl. caps, output cleaning). npm test: 1749, 1745 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project restored, nothing generated):** labels shown; Refine without a Gemini key shows the error and keeps the text; with the Gemini endpoint stubbed by Playwright (no real call) the proposal appears, the field is unchanged until Accept, Accept replaces it; the request carried the instruction, the frame prompt and "Cast: nobody"; hints toggle ("End with Final frame"); camera preset leaves the text and appears in Final prompt; Escape closes the refine box first (focus on body too), then the Advanced window. No page errors.
- **Left for #25:** the Final prompt preview still lacks film-time anchors, Gemini image picks and auto-refine passes; the review panel will be built from the same request as the real call.

## 2026-12-14: Review before filming, record of what was sent, self-refine off (#25)

- **Pushed before:** `6ed785a` (`cf89ef0..6ed785a`); #24 closed.
- **Request (#25, plan of #23–#26):** before any paid Filming render, show what will be sent (model incl. Auto's pick, final text, frames, references, duration, cost, paid takes), let the user edit the text or untick references or cancel; on every "Film shot" with "don't ask again" per project; one summary for Film all; record on each take what was sent; continuity self-refine off by default.
- **Done:**
  - New pure `src/utils/filmingReview.ts`: request/decision types, `reviewPromptOverride` (panel's `edited` flag; an empty text is never an override), `withoutExcluded`/`excludableUrls` (only references can be unticked), take records (`filmingTakeRecord` keeps no image data, `withTakeRecords`, save/load rekeying `takeRecordsForSave`/`takeRecordsFromSave` with `project-file:` keys, validation `sanitizeTakeRecord`, own-key `takeRecordFor`, project-relative paths only), `filmingBatchSummary`, `createReviewQueue` (one review at a time, cancel on unmount), `shotsStillReady`.
  - New `src/components/filming/FilmingReviewPanel.tsx`: `FilmingReviewPanel` (portal z-[220], editable text that follows unticks via `request.promptFor` until the user types, live Runway cost via `costFor`, Film disabled on empty text, Tab trap, Escape cancels), `FilmingBatchReviewPanel`, `TakeSentDetails` ("What was sent" under the video prompt, "Copy sent text", "Reuse this prompt").
  - Project Hub `handleGenerateShotVideo`: `review: true` from user clicks (Film Shot, Re-Film, Advanced, Burst); `resolveActiveVideoModel`, `finalTextFor`, `sentImagesFor(model)` and `sentMotionReferencesFor(model)` describe each render branch and feed both the panel and the take record; approval freezes Auto's model (`approvedModel`), drops unticked references from the labelled images and the Kling bindings (`klingBound`, now with URLs, deduplicated); an edited text is sent once with no self-refine passes. Cancel releases the guard ("no video was rendered"). A film started before a project switch opens no review (`filmingReviewScope`).
  - `filmShotsInTurn`: one summary (Burst 5 s/no audio, billed Runway images via `runwayInputImageCount`, Auto "no price until picked", context-memory note); one batch at a time; shots filmed or started while the summary was open are skipped.
  - Prefs: `skipFilmingReview` and `filmingSelfRefineExtraTakes` (new key, default off) in `project_hub_ui_prefs_v1`; toolbar switch "Review before filming"; self-refine help text mentions the extra paid takes.
  - `types.ts` `ShotPrompt.takeRecords`; `projectService.ts` rekeys them on save/load; `mergeShots` merges them.
- **Reviews:** first round — Neon: CRITICAL two reviews at once (panel without key: shot 1's text could film shot 2, shot 1 locked), HIGH Auto re-picks after approval, HIGH end frame hidden with Auto, HIGH edited text + unticks left a stale REFERENCE IMAGES map; MEDIUMs per-branch mismatches (text-only start frame, Kling bindings, motion refs), batch Burst pricing, merge drops records; LOWs Reuse/notes. Sol: same HIGHs plus unmount during preparation locks the shot; MEDIUMs empty text, P-Video start frame, Gemini before Cancel, Runway billed images, merge/Collect records, Reuse. Security Claude: MEDIUM Auto switch, MEDIUM unticked Kling bindings still sent; LOWs malformed records crash the card, unconfined record paths, understated batch cost. Security Alt: HIGH Auto switch + Kling bindings, HIGH concurrent reviews; MEDIUM unvalidated records, MEDIUM understated cost; LOWs Gemini prep before the panel, focus trap/double settle. All fixed. Second round — Security Claude: LOW batch wording for Auto (fixed). Neon: MEDIUM same wording (fixed); LOWs duplicate Kling URLs, Grok start frame only for web URLs, static cost on untick (fixed). Security Alt: LOW focus outside the dialog (fixed), LOW static cost (fixed). Sol: HIGH review surviving a project switch, HIGH Film all approved late re-films a shot (both fixed); MEDIUMs batch cost with context memory (noted in the summary), Hailuo end frame without `endField` (fixed), Kling multi-shot segments (noted in the panel); LOW records capped at 30 (raised to 500).
- **Reviews, third round (Sol):** HIGH the open panel stayed visible after a project switch (the queue's settle skipped close; now always closes), HIGH a reload of the same folder kept the review scope (scope now includes App's `projectSession`), HIGH Film all could re-pay a shot whose Runway take was accepted while the summary was open (uncollected check on the latest copy, also in `handleGenerateShotVideo`); MEDIUM Hailuo 2.3 / Higgsfield end frame uploaded and named in the prompt without an end field (`shotSendsEndFrame` and the catalog branch now require `endField`). All fixed.
- **Reviews, fourth round (Sol):** HIGH a review whose turn had come just before `cancelAll` could still open after `reopen` (the queue now has generations: requests from before a cancel never open; test reproduces the race), HIGH a batch re-filmed a shot an agent filmed while the batch ran (each shot is checked with `shotsStillReady` right before it is filmed). Both fixed. LOW left: the shot card still offers an "Optional end frame" for Hailuo 2.3 without saying the model ignores it (panel and request omit it).
- **Tests:** `filmingReview.test.ts` (12: override and edited flag, exclusion, records, save/load, validation, queue, still-ready, batch summary), `shotEditing.test.ts` +1 (merge keeps records). npm test: 1761, 1757 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project with two shots and three references, restored afterwards, fake keys, external requests blocked, nothing generated):** Film Shot opens the review (Auto → Kling v3 Pro I2V shown as picked); Cancel leaves the shot idle with "no video was rendered"; panel text equals the Advanced "Final prompt" for Runway Seedance 2.5 (about 150 credits, ~US$ 1.50) and Seedance 2.5 Omni (2 references); unticking Mara rewrites the REFERENCE IMAGES line (Image 2 = Harbour Pier); empty text disables Film, "Undo my edits" restores; Tab stays in the dialog; Escape closes the review, not the Advanced window; leaving the workspace with the panel open releases the shot (Film Shot opens a new review); Film all summary lists both shots and cancels cleanly; a take record saved as `project-file:` loads as the take's URL, shows "What was sent", "Reuse this prompt" restores the base prompt, and saving writes the key back as `project-file:`. No page errors. Not run: Film in the panel (would start a render).
- **Not changed (noted):** a Runway take collected after a timeout has no record; Auto + Veo gets no element hint (pre-existing; panel and send agree); Gemini prompt/context preparation runs before the panel opens.

## 2026-12-14: End frame alone on Runway (#26)

- **Pushed before:** `fd2d686` (`6ed785a..fd2d686`); #25 closed.
- **Request (#26, plan of #23–#26):** Seedance 2.5 on Runway would not film from an end frame alone; the limit was the app's own rule.
- **Spec check (vendored OpenAPI):** every model whose `promptImage` array takes `position` first/last accepts one item in the schema, but the descriptions differ: Seedance 2.x/2.5, MiniMax H3, WAN 3.0 and HappyWan say "use position first/last for keyframe mode"; Kling 3.0/O3/2.5 and Gemini Omni say "a first frame and optionally a last frame"; H3 Max "a last frame requires a first frame"; Kling 4.0 "a first frame and optional middle and last frames". Only the first group got `endOnly`.
- **Done:**
  - `runwayVideoRequest.ts`: `RunwayVideoSpec.endOnly` (seedance2, seedance2_fast, seedance2_mini, seedance2_5, seedance2_5_flash, hailuo3, wan3, wan3_prime, happywan, happywan_prime); `buildRunwayVideoRequest` sends `promptImage: [{ uri, position: 'last' }]` on /image_to_video (prompt optional where it is with a start frame), refuses end frame alone + references; MiniMax H3 `adaptive`, WAN/HappyWan `auto_*` ratios follow any keyframe; `pickRunwayImages` keeps a lone end frame for these models; new `runwayDropsLoneEndFrame`.
  - Video workspace (`useRunwayVideo.generate`): a lone end frame on a model that needs a first frame is refused before paying (before, it was dropped and the video made from text while the slot showed "attached").
  - Filming: `ShotPrompt.filmingEndFrameOnly` (only `=== true` counts), Advanced checkbox "No start frame: film from the end frame alone" when `filmingModelFlags(...).filmsFromEndFrameAlone` (Runway endOnly model in keyframes mode), disabled with a note while a Burst prompt is set; `shotFilmsFromEndFrameOnly` → `resolveShotStartFrameUrl` gives no start frame, so readiness, `filmingBlocker`, Advanced Film, Film All Remaining, the #25 review panel and the take record follow.
  - Model hints: "text, start or end frame" for those models.
- **Reviews:** Neon and Security Alt could not run (their provider's quota is used up for about 50 hours). Security Claude: no CRITICAL/HIGH/MEDIUM; LOWs: untyped `filmingEndFrameOnly` from project.json (now `=== true`), Video workspace behaviour change (in the release notes), live acceptance not verified (needs the user's paid check). Sol: HIGH Video workspace MiniMax H3 with a lone end frame filmed text-to-video while showing the frame attached (H3/WAN now endOnly per their spec text; other models refuse before paying); MEDIUM Film All Remaining ignored end-frame-only shots (fixed); MEDIUM Advanced promised "Not sent" with a Burst prompt (option disabled with a note); LOW R14 could not catch a model losing `endOnly` (new contract test builds a lone end frame for every endOnly model). All fixed.
- **Reviews, second round (Sol):** HIGH the Video workspace still filmed from text with a lone end frame on Gen-4.5 or in references mode (`runwayDropsLoneEndFrame` now asks `pickRunwayImages` whether the lone end frame survives, so every such case is refused before paying); MEDIUM Film All Remaining used the toolbar model's needs (now each shot's `shotFilmingBlocker`); LOW the endOnly test only walked flagged models (now pins the expected list). All fixed; E2E: Film All Remaining enabled, summary opens and cancels.
- **Tests:** `runwayVideoRequest.test.ts` +2 (end frame alone per model, refusals, billed image count; H3/WAN and `runwayDropsLoneEndFrame`) and updated older expectations (WAN 3.0 and MiniMax H3 now keep a lone end frame); `runwayContract.test.ts` builds end-only combos for every model, new rule R14 (no lone last frame on a model that needs a first; not mixed with references) and a test that every endOnly model validates with a lone end frame; `filmingShot.test.ts` +1 (flags and blocker). npm test: 1765, 1761 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project with an end frame on shot 1, restored afterwards, fake keys, external requests blocked, nothing generated):** the Advanced option is absent on Auto, shown on Runway Seedance 2.5, absent on Runway Kling 3.0 Pro; ticked, the start frame shows "Not sent: this shot films from its end frame alone." and the review panel lists only "End frame" (about 150 Runway credits), Cancel. First run found the Advanced "Film shot" button disabled in this mode (fixed). No page errors.
- **Not verified:** that Runway accepts a lone "last" frame live; one paid run by the user (Seedance 2.5, end frame, "No start frame"). If refused, Runway's message is shown and `endOnly` should come off that model.

## 2026-12-14: Goal of the fork recorded

- **Request:** record the current goal of the changes so future work is guided by it.
- **Done:** new "Goal of the fork" section in `handover.md`: the AI moves from autopilot to assistant of a human producer/director who keeps full control; it suggests, brainstorms and adjusts, the person decides. Principles: propose don't impose, nothing paid without consent, nothing added behind the user's back, transparent and reversible, ask or leave it manual when in doubt; point out tasks or upstream features that go against it. The user's view: upstream already works this way in places (the timeline) but not in others.
- **Tests:** none (documentation only).

## 2026-12-14: Merge of upstream (HappyWan on fal and Higgsfield)

- **Pushed before:** `fb5bd98` (goal of the fork).
- **Request:** analyse the two new upstream commits (`dcb49cc` feat(video): add Alibaba HappyWan via fal.ai and Higgsfield; `6542dac` its merge) and merge them if they make sense.
- **Analysis:** adds HappyWan (2–45 s, native audio, start/end frame, 480p–1080p, 21:9–9:16, $0.20/s) and HappyWan Prime ($0.30/s, fal only) to the fal video catalog, Higgsfield hosting for HappyWan with its own field names (`image_url`, `generate_audio`) through a per-host `fields` override, the Higgsfield video table moved to the browser-free `src/services/higgsfieldVideoModels.ts` with tests, a help entry. Fits the goal of the fork (more choice, declared cost, nothing automated); Filming lists catalog models by itself, so both pass through the #25 review.
- **Merge (`git merge upstream/main`):** two conflicts. `higgsfieldService.ts`: kept the fork's job collection (#15: `collectHiggsfieldVideoJob`, providerTasks imports) and took upstream's module for the model table and request body. `VideoGenerationWorkspace.tsx`: kept the fork's provider-grouped `ModelPicker` (upstream added the models to its old `<select>`, with German "bis 45 s"); added "HappyWan · up to 45 s (FAL)" and "HappyWan Prime (FAL)" to `VIDEO_ENGINE_ENTRIES` so they show in the picker and in Settings → Models.
- **Tests:** upstream's `happyWan.test.ts` (2). npm test: 1767, 1763 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, fake keys, external requests blocked, nothing generated):** the Video picker lists "HappyWan · up to 45 s (FAL)" and "HappyWan Prime (FAL)" under fal (next to Runway HappyWan/Prime); choosing it shows the help text "HappyWan renders 2–45 s … Runs on fal.ai or Higgsfield". No page errors.
- **Not verified:** the fal endpoints (`alibaba/happy-wan/...`) live (paid). The #25 review panel shows a price only for Runway, so a 45 s fal take (~US$ 9) is not priced there (pre-existing for every fal model).
- **No agent reviews:** upstream code plus a two-line picker change; Neon and Security Alt are out of quota.

## 2026-12-14: Why Film is disabled, and Discard take (#27)

- **Pushed before:** `5f91429` (merge of upstream HappyWan).
- **Request:** a shot filmed as a Runway Seedance 2.5 480p draft offered "Upscale draft to 1080p" but "Re-Film draft (480p)" was greyed out, and there was no way to discard the take.
- **Cause:** the shot had no storyboard or start frame and "No start frame: film from the end frame alone" was unticked, so Seedance 2.5 could not film; the button said nothing. Takes could only be browsed. Also the video prompt held the end-frame sentence twice and Filming appended a third copy.
- **Done:**
  - `filmingBlockerAdvice` (`filmingShotSettings.ts`): the blocker plus what to do (add a start frame, or tick "No start frame" when the model allows it and the shot has an end frame). PH `filmBlockedAdvice`: text beside the disabled Advanced Film button (`advanced-film-blocked`) and tooltips on the card's Film Shot / Re-Film. Advanced Film now also requires `!shotFilmingBlocker` (it was enabled for Kling Motion Control without its reference video).
  - `discardShotTake` (`shotTakes.ts`) and "Discard take" on the card (top, beside REC; hidden and unclickable until hover/focus) and in the Advanced footer, with confirmation. The take, its Runway draft and its "What was sent" record leave the shot; a draft whose upscale is discarded stays "Upscaled to 1080p" (not offered for a second paid upscale). The take is added to the Library (`mediaItems`), so nothing is lost: an unsaved paid take is written on the next save, a project file is kept where it is (no copy), it can be attached again with "Use video from Library", and the delivery journal does not put it back on the shot.
  - `promptHasEndFrameNote` (`shotCast.ts`): Filming does not add the end-frame sentence when the prompt already has it (exact sentences only; "No end frame reference provided…" is not matched).
- **Reviews:** Sol: MEDIUM a discarded unsaved Runway take came back after a restart through the delivery journal (fixed: the take goes to the Library, which the journal checks), MEDIUM discarding an upscale after a project move left the draft "Upscaled" (now on purpose for every discarded upscale: it was paid and is in the Library), MEDIUM card Film Shot without a reason and Advanced Film enabled for Motion Control without its video (both fixed); LOWs the Library promise (now true), the regex matching an opposite sentence (tightened). Security Claude: no CRITICAL/HIGH; MEDIUM the Library promise was false (fixed); LOWs paying a second upscale (fixed), journal undoing a discard (fixed), invisible clickable button (fixed). Neon and Security Alt: no quota. Not re-reviewed after the fixes.
- **Tests:** `shotTakes.test.ts` +1, `shotCast.test.ts` +1, `filmingShot.test.ts` +1. npm test: 1770, 1766 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch shot with a take, an end frame, no start frame, Runway Seedance 2.5; fake keys, external requests blocked, nothing generated; project restored):** card Re-Film and Advanced Film disabled with "Can't film: no storyboard or start frame. Add a start frame, or tick "No start frame…""; ticking it enables "Re-Film shot"; the Final prompt holds the end-frame sentence once; Discard take (Advanced and card) asks, removes the take, the button becomes "Film Shot" with the same reason as tooltip; the take is in "Use video from Library" (same file, not listed twice). No page errors.

## 2026-12-14: Workflow for generating footage before an existing clip (#28 context)

- The user asked how to generate the five seconds before a clip when the opening frame is unknown. The existing working-tree changes record that Runway Seedance 2.5 refused a lone end frame and disable that mode for current Runway models.
- Reviewed the source monitor's Save frame action, the Start Frame and End Frame slots, the image editor's reference input and Cut's reverse shuttle. Recommended using the clip's first visible frame as the end frame and editing a copy into an earlier pose. For shots whose motion can plausibly be reversed, an alternative is to generate from that frame with the action described backwards, reverse the result externally and place it before the source clip.
- Static review only. No application changes, live provider requests or generation tests.

## 2026-12-14: Runway refuses an end frame alone (#28)

- **Pushed before:** `4fb7a59` (#27).
- **Request:** the user's paid check of #26 failed. Seedance 2.5 on Runway with `promptImage: [{ uri, position: 'last' }]` (480p draft, audio, 5 s) returned 400 "Validation of body failed": "You must specify a frame in position `first`." No task was created, so nothing was billed. The vendored OpenAPI schema and the model text allow the body; the server does not.
- **Decision (user):** take `endOnly` off all 10 models from #26 (Seedance 2 / 2 Fast / 2 Mini / 2.5 / 2.5 Flash, MiniMax H3, WAN 3.0 / Prime, HappyWan / Prime): the spec text proved unreliable and the others are untested. A model gets it back only after a successful live call.
- **Done:** `endOnly` removed from `RUNWAY_VIDEO_SPECS` (the mechanism stays, documented on the field); model hints back to "text or start frame". Effects: Filming no longer shows "No start frame: film from the end frame alone" (shots saved with it ticked use their start frame again, or show #27's "Can't film" reason); the Video workspace refuses a lone end frame before sending on every Runway model (`runwayDropsLoneEndFrame`); release notes rewritten.
- **Tests:** `runwayVideoRequest.test.ts` (#26's end-frame-alone tests replaced: every model refuses a lone end frame before sending, image count 0, start + end still send first/last), `runwayContract.test.ts` (no model is endOnly), `filmingShot.test.ts` (no model offers the option; a ticked shot needs a start frame). npm test: 1769, 1765 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **Not run:** E2E and agent reviews (flags removed, behaviour returns to before #26 with #26's refusals kept; covered by the unit tests).

## 2026-12-14: Filming takes to the Edit timeline (#29)

- **Pushed before:** `26b004f` (#28).
- **Request:** takes made in Filming did not reach the Library or the timeline. They stay on their shot; the only way out was Review's "Export to Timeline", which added the shown takes to the Library again on every click (duplicates), gave every clip 5 s and did not place them on the timeline. Agreed with the user: points 1–3 and 5 of #29; point 4 (replace a shot's clip after a re-film) to be discussed.
- **Done:**
  - `src/utils/takesToTimeline.ts`: `libraryItemsForTakes` (reuse a Library video with the same URL, its length corrected by a real reading but never by an estimate; new items named "Shot 1.2: description"), `clipsAtTrackEnd` (clips one after another from the track's end, whole video each), `describeTimelineHandoff`.
  - App `handleSendTakesToTimeline`: Library items + clips on the targeted unlocked video track, read from `latestEditStateRef`; optional switch to Edit; returns the notice.
  - Project Hub: "+ Timeline" on the filmed shot card, "Send cut to timeline" (or "Scene N to timeline") in the Filming toolbar with a notice ("Shot 1.2 added to the timeline at 0:12."), Review's "Export to Timeline" on the same path. `takeForTimeline` reads the real length (8 s timeout, else the shot's setting as an estimate). One send at a time; a send whose project changed while the lengths were read is dropped.
  - `projectService.ts`: `keptTakePath` also reuses a file written earlier in the same save (a take that is also a Library item was written twice on the first save), except for URLs that could not be read in this save.
- **Reviews:** Sol: HIGH a pending send wrote into another project opened meanwhile (fixed: scope check), HIGH two sends of one take left a clip whose media id was never added (fixed: one send at a time, ids with index, Library and clips computed once from the latest state), MEDIUM track locked or removed during the wait (fixed: track from the latest state), MEDIUM a stale Library length cut the clip short (fixed), MEDIUM undo of the Library step leaves the clip (not fixed: separate undo histories, same as other import-and-place flows; noted in handover), MEDIUM an unreadable take that is also a Library item skipped the take-failure dialog (fixed). Security Claude: no CRITICAL/HIGH; MEDIUM the same unreadable-take case (fixed); LOW concurrent sends (fixed); LOW many parallel duration reads that are not cancelled on timeout (not changed). Neon and Security Alt: no quota. Not re-reviewed after the fixes.
- **Tests:** `takesToTimeline.test.ts` (3: reuse and length rules, clip placement, notice); `projectServiceTakes.test.ts` +2 (a take that is also a Library item is read and written once; an unreadable one stays pending), both failing on the old code. npm test: 1774, 1770 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project with two filmed shots, one take already in the Library and one a separate scratch file removed afterwards; fake keys, external requests blocked, nothing generated; project restored):** "+ Timeline" on shot 1 placed it at 0:00 reusing the Library item; "Send cut to timeline" added shots 1 and 2 after it (4 s each, their real length) and opened Edit; the Library went from 5 to 6 items; a second "+ Timeline" appended correctly. No page errors.

## 2026-12-14: Always a project on disk: start-up dialog and project menu (#31, #4)

- **Pushed before:** `49189fc` (#29).
- **Request:** the user generated an image in the in-memory "Untitled" project, then opened a project, and the image was gone. The app must not be usable without a project on disk. Decided with the user: reopen the last project at start-up, else a dialog that forces Open or New (name + parent folder; the app makes the subfolder and saves at once); switching or closing saves first and asks if the save fails; include the project menu of #4.
- **Done:**
  - `src/utils/projectGate.ts` (pure): `projectFolderName` (unsafe characters, trailing dots, 80 chars, Windows reserved stems get " project" after the stem, names ending in `.json` get " project" because the save code reads such a path as a file), `joinProjectFolder`, `newProjectFile`, `startupProjectPath` (crash-recovery project first, else the latest recent one, never a network path), `newProjectFolderProblem`, `parseRecentProjects`, `syncForSaveAsCopy`.
  - `createProjectInFolder` (projectService); `project:probe` returns `exists` (project.json or project.backup.json), `folderExists`, `empty`.
  - `src/components/ProjectGate.tsx`: start-up dialog (recents, Open from disk, New) and the New / Save As dialogs; busy label and errors; no Cancel at start-up.
  - App: start-up reopen, gate shown on desktop while there is no project or a project is being opened; `leaveCurrentProject` (interactive save, saves again if the project changed meanwhile, stops if another project was opened, asks when the save fails); `openProjectSafely`, `createProjectSafely`, `saveProjectAsSafely`; Close returns to the dialog and clears the whole project from memory (Library, timeline, story, references too); Ctrl/Cmd+S. Save As writes the copy without the original's cloud link and does not push it. Agent `project_new` waits for the close and stops if it was cancelled.
  - Header: New Project…, Open Project…, Open recent, Save (Ctrl/Cmd+S), Save Project As…, Close.
  - Take-failure dialog above the project dialog (z-[320]).
- **Reviews:** Security Claude: no CRITICAL/HIGH; M1 leaving skipped the take-failure dialog (fixed), L1 non-empty or backup-only folder taken over (fixed), L2 fail-open probe (fixed; no exclusive mkdir), L3 reserved names (fixed), L4 start-up opening network paths (fixed). Sol round 1: CRITICAL `Film.json` wrote into the parent's project.json (fixed), HIGH Save As published over the original's cloud file (fixed), HIGH Close losing edits made during the save / continuing on another project (fixed), HIGH backup-only folder (fixed), HIGH agent `project_new` not waiting for the close (fixed), MEDIUM take-failure dialog skipped, gate unmounting during the first open, Ctrl+S behind the dialog or in a browser (fixed). Sol round 2: HIGH take-failure dialog hidden behind the gate (fixed), HIGH copy keeping the cloud link in memory when the reopen is refused (fixed), HIGH Save As copying a project opened meanwhile (fixed, plus a session check after the folder is created), HIGH edits while a project is being opened (fixed: the dialog covers the editor), HIGH `project_new` inheriting Library/timeline (fixed: Close clears them), LOW `CON.txt` (fixed). Neon and Security Alt: no quota. Not re-reviewed after round 2.
- **Tests:** `projectGate.test.ts` (4: names incl. `.json` and reserved stems, join, start-up/recents/folder problems, Save As sync), `projectServiceTakes.test.ts` +1 (`createProjectInFolder` makes a subfolder, refuses an existing project). npm test: 1779, 1775 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Playwright `_electron` under xvfb, fresh profile, native folder dialog stubbed, external requests blocked, nothing generated):** first start shows the dialog without Cancel; New "Gate Test: one" creates `/…/Gate Test one/project.json`; Ctrl+S saves; menu items present; the New dialog closes on Escape; Close shows the dialog with the recent project, which opens. Relaunch reopens it without the dialog (and shows the dialog when the folder is gone). Save As "Gate Copy" creates the copy and works in it. No page errors. Profile and folders removed.

## 2026-12-14: Replace a shot's clip on the timeline after a re-film (#30)

- **Pushed before:** `15da96f` (#31, #4).
- **Request:** point 4 of #29. After a re-film or a change of the shown take, the timeline kept the old take. Decided with the user: a "Replace on timeline" button on the shot card, only on click; ripple (the clip takes the new length, the later clips of its track move); everything of the old clip kept except the trim; all clips of the shot replaced, with a notice saying how many and where.
- **Done:**
  - `src/utils/takesToTimeline.ts`: `earlierTakeMediaIds`, `shotsWithEarlierTakesOnTimeline`, `replaceClipsMedia`, `describeTimelineReplace`, `withLibraryItems`. `libraryItemsForTakes` tags generated items with `fromShot`.
  - `MediaItem.fromShot` (types). Discard take tags its generated Library item too.
  - App: `shotTakeUrls`, `timelineEarlierTakes`, `handleReplaceShotOnTimeline` (re-checks the shown take on the latest state; Library items written into every Library undo state). The #29 send uses `withLibraryItems` the same way, which removes #29's known "undo in the Library leaves a clip without media".
  - PH: amber "Replace on timeline (N)" button on the card (tooltip explains the effect and locked tracks), `replaceShotOnTimeline` (real length, one at a time, project-scope check).
- **Reviews:** Sol: HIGH a Library video shared by two shots was replaced from the other shot too (fixed: a video that is a take of another shot is never matched); MEDIUM overlapping replaced clips lost a ripple (fixed: shifts from the original positions add up); MEDIUM subtitles of a moved clip on another track stayed (fixed); MEDIUM Library undo could leave the replaced clip without media (fixed); MEDIUM a discarded take of a shot merged into another keeps its old `fromShot` (not changed, noted); LOW keyframes past a shorter take (not changed, noted). Security Claude: no CRITICAL/HIGH; MEDIUM the user's own footage attached as a take could be swapped everywhere (fixed: only `source === 'generated'` videos match or get `fromShot`); LOW `fromShot` from project.json not validated (integer required, generated only); LOW ripple only on the clip's track (the notice now says "Other tracks were not moved."); LOW recomputation cost (not changed). Neon and Security Alt: no quota. Not re-reviewed after the fixes.
- **Tests:** `takesToTimeline.test.ts` +6 (matching, ripple and look kept, `fromShot` tagging, shared/overlap/subtitle cases, `withLibraryItems`, own footage). npm test: 1785, 1781 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, scratch project: shot 1 with two takes, a trimmed clip of take 1 (0–1 s, volume 0.4, fade) and an image clip after it; a temporary copy of the test clip as take 2, removed afterwards; external requests blocked, nothing generated; project restored):** the button showed only on shot 1; clicking it gave "Shot 1: clip replaced with the shown take, at 0:00. Other tracks were not moved."; the saved timeline had the clip on take 2 at 0–4 s with no trim, volume and fade kept, the image clip moved from 1 s to 4 s, and the take file not duplicated; Undo restored the old clip and the button. No page errors.

## 2026-12-14: Creature workshop no longer swaps Soul 2 for Seedream (#9 of the fork)

- **Pushed before:** `06e77fb` (#30).
- **Request:** fork #9 — without a Higgsfield key the creature workshop used Seedream 5.5 instead of Soul 2. Checked in the code: Face and Materials already name the model on their buttons ("Photograph face (Seedream 5.5)"); the clay step silently ran Seedream 5.5 on fal.ai when Soul 2 was picked. Agreed with the user: refuse the clay step, keep Face/Materials, add the key hint beside Face.
- **Done:** `creatureClayModel` (`characterSheet.ts`: picked model or the project's; Soul 2, picked or resolved from "project", without a key throws "…Nothing was sent."); `runCreatureStep` uses it. `creatureStepModels` (PH, also `assertImageModelCanRun`) exposed to agents; `project_creature_workshop` checks it before the first step when a clay step is requested and returns `models`. Face hint "Add a Higgsfield key for Soul 2.".
- **Reviews:** Security Claude: no CRITICAL/HIGH/MEDIUM; LOW agent paying face/materials before a refused clay step (fixed: checked up front), LOW agent not told the photo model (fixed: `models` in the result), LOW unknown stored clay id falling to Gemini Nano (not changed). Sol: no CRITICAL/HIGH; MEDIUM "project" resolving to Soul 2 skipped the check (fixed), MEDIUM the new agent test lacked `wait: true` (fixed), LOW the error shows in Project Hub behind the workshop window (not changed, in handover). Neon and Security Alt: no quota.
- **Tests:** `characterSheet.test.ts` +1, `projectAgentTools.test.ts` +1 (both fail on the old code). npm test: 1787, 1783 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **Not run:** E2E (it would mean clicking a paid generation button).

## 2026-12-14: Black frames at cuts and at the end of exports

- **Pushed before:** `4a1bf4a` (fork #9). Committed and pushed when the user asked, to test it locally.
- **Request:** one or two black frames at a cut between two clips and at the end of an export. The user measured their project (`Prologo`, 24 fps): frames 121 and 362 black (YAVG 16) in `exports/sequenz-01.mp4`, and gave the spec (two causes, frame-based placement, tests).
- **Causes:** (1) cuts compared in seconds written with 5 decimals: a clip start a fraction after its frame left that frame uncovered (rounding, off-grid cuts); (2) a file with less picture than the clip (audio longer, stated length rounded): `eof_action=pass` showed the black canvas; the old `tpad` only ran when the project data said so.
- **Done (`electron/ffmpeg-handler.js`):** `clipFrameWindow` (start/end frames, the end frame belongs to the next clip; `skipFrames` for clips that start before 0 s); placement `settb=1/fps,setpts=N+startFrame` (instead of seconds with decimals: frame-exact also at 29.97); overlay window (startFrame−½)/fps … (endFrame−½)/fps; every clip `fps=…:eof_action=pass` then `tpad=stop_mode=clone:stop=<frames>` + `trim=end_frame` (images: `-loop 1 -t` with margin, same cut); canvas `color…,trim=end_frame=<last end frame>`; clips ending at or before 0 s keep their input (audio indexes) but draw nothing; keyframe/Ken Burns x/y start frame-adjusted. Delivery: canvas = range end frame, program trim by frames (`rangeFrameWindow` in `electron/export-settings.js`), visual entries selected by frame window (`visualEntriesInRange`). Found on the way: `tpad … stop_duration` adds nothing after `setpts` (no known frame rate), `stop=` counts frames; the `fps` filter drops a last source frame shorter than an output frame unless `eof_action=pass`; lavfi green has the same luma as red (81).
- **Reviews:** Security Claude: no CRITICAL/HIGH/MEDIUM; LOW a clip wholly before 0 s drawn on frame 0 (fixed), LOW no cap on timeline length (pre-existing; delivery output still bounded by the range trim), LOW classic export filename not sanitized in main (pre-existing, renderer sanitizes). Sol: HIGH dropping that clip from the list shifted the delivery audio input indexes (fixed: input kept, nothing drawn), MEDIUM a clip crossing 0 s showed its first second (fixed: frames before 0 skipped), MEDIUM one source frame left gave black (fixed: `eof_action=pass` + frame-count hold), LOW a short delivery range dropped a clip on its frame (fixed: selection by frames). Sol re-review: no CRITICAL/HIGH; `eof_action=pass` checked (adds a frame at the end, which the cut removes; same sequence with `round=up`); MEDIUM the frame-based selection dropped the embedded audio of a clip at a range edge (fixed: frames or seconds), LOW the full delivery range cut a last clip shorter than a frame (fixed: `rangeToTimelineEnd`), MEDIUM audio of a clip crossing 0 s starts at its source 0 s (pre-existing in the audio mixer, not changed). Neon and Security Alt: no quota.
- **Tests:** `electron/export-frame-cuts.test.js` (22, real ffmpeg, per-frame `signalstats`): the user's five cases in classic and delivery (all 10 failed on the old code; the "same fps" case reproduced the user's frames 121 and 362), intended gap stays black, upper track, 29.97 fps, `sourceIn` 1 s, partial delivery range, and the review cases (22 in all). `export-settings.test.js`: range trim by frames, `rangeFrameWindow`. npm test: 1810, 1806 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, main bundle rebuilt, `window.electron.project.exportVideo` from the page):** synthetic clips with the user's frame counts (121 and 241 at 24 fps) and exact times, in a temporary folder: classic and delivery (with audio) both 363 frames, no black frame, frame 121 = clip 2. The user's own files were not reachable from this machine (Windows path). Folder removed, own processes stopped.

## 2026-12-15: Images, part A: no silent Gemini image swaps, Nano Banana 3 (#32)

- **Pushed before:** `c63054f` (export black frames). The user confirmed the export fix locally.
- **Request:** more control over shot image generation and the missing image models (Nano Banana 3, Runway's image models). Agreed order: A (#32) retired Gemini ids and silent swaps + Nano Banana 3, B (#33) review window before a shot image, C (#34) Runway image models. Agreed for B: storyboard continuity self-refine off by default; automatic Gemini helpers become removable suggestions in the window.
- **Found:** Google shut down the `-preview` image ids on 2026-06-25. The app then silently ran another model (`withModelFallback` substituted the first image model the key listed, only logged to the console); `generateImageWithReferences` retried without the references on Nano Banana 2 when no image came back; the Replicate route ran Nano Banana Pro for every Google model; the Images workspace ran Nano Banana Pro on Replicate for Nano Banana 2 without a Gemini key; Replicate's Pro path retried with fewer references or only the prompt and fell back to `google/gemini-3-pro` (a text model).
- **Done:**
  - Stable ids everywhere (`gemini-3-pro-image`, `gemini-3.1-flash-image`).
  - `geminiModelFallback.ts`: image models are never swapped (`missingImageModelMessage`), `replicateGoogleImageRefusal` (only Gemini 3 Pro image runs on Replicate).
  - `src/utils/geminiImageResponse.ts`: `describeNoImageResponse` (block/finish reason and the model's text, clipped, one line, labelled as model output), `GeminiImageOutcomeError` (`final`: `withRetry` stops; the 403/"permission" key handlers in App, Project Hub and its Concept/storyboard batches ignore it), `assertGeminiReferenceCount` (more than 14 refs refused), `geminiImageUsageUnits` (Nano Banana 3: 1/1.5/3.36 units at 1K/2K/4K).
  - `imageModelHosts.ts`: non-Pro Google models blocked on the Replicate route; the no-key Replicate fallback only for Gemini 3 Pro; `replicatePricingForGoogleImage` (Images estimate and hosted pre-check price the host that really runs it).
  - Replicate: `generateImageWithNanoBananaPro` is one call with one input (`src/utils/nanoBananaProInput.ts`); `generateImageWithGemini3ProReplicate(Only)` are aliases; 4K recorded as 2 units.
  - Nano Banana 3 (`gemini-nano-banana-3`): Project Hub `nano-3` (Concept, Storyboard, Marketing, outfits; 1K/2K/4K), Images workspace `gemini-nano-3` (14 refs, price per size), cost table. Not in Auto. 8K not offered.
  - Catch-alls: `generateReferenceImage`'s last else and `renderWithEditModel`'s default throw "Unknown image model … Nothing was sent." (every valid id has its own branch, checked).
  - Rates: `mergeSavedCostRates` (saved rates win, new default rates appended, retired ids moved), `normalizeModelForRateLookup` maps retired ids (estimates and PricingScreen); `api/usage/record.js` has the stable ids, 2.1 and 3 (preview ids kept) and bills fractional units (stored quantity stays whole).
- **Reviews:** Security Claude: no CRITICAL/HIGH/MEDIUM; LOW model text could mark the key invalid (fixed), LOW missing model retried 5× (fixed), LOW model text unclipped (fixed), LOW unknown ids billed on Gemini (fixed). Re-check: all confirmed; MEDIUM hosted billing rounded 1.5/3.36 units up, ~17% over (fixed). Sol: HIGH Replicate reference-dropping retries (fixed), HIGH Marketing/Node "Gemini 3 Pro (Replicate)" called the text model (fixed), MEDIUM 15 refs to Nano Banana 3 (fixed), MEDIUM saved/web rates (fixed), MEDIUM usage at 1K price for 2K/4K (fixed), LOW tests (fixed). Re-review: HIGH hosted pre-check priced Gemini when Replicate runs it (fixed), MEDIUM old history repriced (fixed), MEDIUM Concept batch stopped by a no-image text containing 403 (fixed), MEDIUM web rate for Nano Banana 2.1 is flat $0.059 (not changed: same as the app's existing rate, Google's price not verified here). Neon and Security Alt: no quota. Not re-reviewed after the last fixes (small).
- **Tests:** new `geminiImageResponse.test.ts` (5), `nanoBananaProInput.test.ts` (1); `geminiModelFallback.test.ts` (image picks null, missing image model final after one call, Replicate refusal), `imageModelHosts.test.ts` (route blocks, Replicate pricing), `generationPricing.test.ts` (merge, retired ids), `hostedBilling.test.ts` (2K 6 ¢, 4K 12 ¢). npm test: 1822, 1818 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, fake Gemini key in the E2E profile then removed, external requests blocked, nothing generated):** Storyboard picker lists Nano Banana 3 with its hint; selecting it shows the 1K/2K/4K select. Images workspace: Nano Banana 3 at ~$0.0336 / $0.0504 / $0.113 per image for 1K/2K/4K (before the rate merge, the saved rates of the profile priced it at the generic $0.065). Test project restored, own processes stopped.
- **Not run:** a real call (no keys here); if an id were wrong, the "not available" message appears and nothing is charged.

## 2026-12-15: Images, part B: review before generating a shot image (#33)

- **Pushed before:** `1436f1a` (#32).
- **Request:** part B of the images work: a window like Filming's (#25) before a paid storyboard image; continuity self-refine off by default; the Gemini helpers (previous-shot check, context memory) as removable suggestions in the window; nothing saved to the shot unless the image is generated.
- **Done:**
  - `src/utils/storyboardImageReview.ts` (pure): `composeStoryboardPrompt` (prompt sentences tied to reference URLs, so unticking a reference removes its sentence), `keptReferenceUrls`, `previousShotChoice`, `storyboardBatchSummary`, `countGenerated`, `storyboardPromptSuffix`, `storyboardSentInputs` (per model: which images and which suffix the render branch sends; text-only models, limits, Midjourney, FAL Nano Banana 2.1, Draw Things by loaded model), `storyboardOutputSize`, `isGeminiStoryboardModel`, `withoutExcludedCandidates`.
  - `FilmingReviewPanel`/`FilmingBatchReviewPanel` get an image variant (output, cost per image, paid images, composition, "Not sent" marks from `sentFor`, `outputFor`); `filmingReview.ts` image records (`variant: 'image'`, `composition`).
  - `handleGenerateShotImage` (PH): review step on user clicks (Auto's pick pinned, edited text sent once as written without self-refine, unticked references out of the images, the text, the continuity review and its embedding fallback, and the reverse view), helpers only suggest, `imageRecords` per image (saved only for image files kept in the save; `projectService`), outcome returned (`generated`/`cancelled`/`failed`); `continuityRefinedPrompt` saved only when a self-refine pass wrote the image's prompt (pre-existing bug: it stuck after almost every render, so later style/preset changes were ignored). "Generate All Shots": one summary, the worker re-checks each shot before paying, failures are not counted as generated. Midjourney: `keepPrompt` for an edited text (no softened retry), the record keeps the text Midjourney reports. Project scope: render, batch and queued reverse-angle re-render stop when another project opens (`sameProject()` = PH scope ref + App `isProjectSessionCurrent`); a late image is not added anywhere.
  - Prefs: `storyboardSelfRefineExtraImages` (default off; old key ignored), `skipImageReview`; "Review before generating" checkbox; "What was sent" + "Reuse this prompt" under the image.
- **Reviews:** Security Claude: M1 reverse angle bypassed the review choices (fixed), L1 batch without confirmation (fixed), L2 helpers' calls not mentioned (fixed), L4 records for unsaved images (fixed), L3 an agent can turn self-refine on (pre-existing, not changed). Re-check: MEDIUM reverse-angle queue not tied to the project (fixed). Second re-check: no CRITICAL/HIGH/MEDIUM; LOW shot turned after a switch during the reverse view (fixed). Sol: HIGH Midjourney ignored the exclusions, HIGH edited text got a suffix, HIGH project switch during the review, HIGH reverse angle re-rendered with all references, HIGH batch could pay twice, MEDIUM images the model ignores shown as sent, MEDIUM side effects of Cancel (all fixed). Re-review: HIGH batch across a project switch, HIGH Midjourney/Gemini changing an approved text (Midjourney fixed; Gemini's two fixed labels shown in the window), HIGH continuity review re-sent unticked images, MEDIUM table/record limits, MEDIUM stale shot copy in the batch, MEDIUM Seedream size shown 4K but sent 2K (all fixed). Second re-review: HIGH late image put into the new project's Library (now not added), HIGH switch after leaving Project Hub not seen (App session check), HIGH embedding fallback re-sent unticked images, MEDIUM Seedream Edit size fixed before unticking, MEDIUM Draw Things table (all fixed). Third re-review: HIGH a reference that failed to load let an over-limit one move up (now the render stops: "Could not load … Nothing was sent"), HIGH the reverse view wrote into the references of a project opened meanwhile (now refused after a switch), MEDIUM Gemini review/rewrite calls after a switch (now skipped); small fixes, not re-reviewed. Neon and Security Alt: no quota.
- **Tests:** new `storyboardImageReview.test.ts` (11), `filmingReview.test.ts` +1 (image record save/load), `shotEditing.test.ts` +1 (merge keeps `imageRecords`). npm test: 1835, 1831 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, fake Gemini key then removed, external requests blocked, nothing generated; only Cancel pressed in the window; scratch project seeded and restored):** Nano Banana 3 shows the Gemini-helpers note; GPT Image 2 Edit "takes up to 4 images" and its suffix in the text; Imagen 4: "Reference images (0 of 1 sent)", the reference marked "Not sent", "text only" note; Draw Things (not running): no reference sent, with the note; Seedream 5.5 Edit: output "the model's default size" with a reference, "1K" after unticking it. Cancel leaves the shot with "Generate shot". No page errors.

## 2026-12-15: Images, part C: Runway image models (#34)

- **Pushed before:** `8c7806c` (#33).
- **Request:** part C of the images work: Runway's `/v1/text_to_image` with the main models agreed with the user (Seedream 5.5, Nano Banana 2.1, Nano Banana Pro, Gemini 3.1 Flash, Gen-4 Image and Turbo, GPT Image 2.6).
- **Done:**
  - `src/services/runwayImageRequest.ts` (pure): 8 specs (`seedream5.5`, `nano_banana_2.1`, `gemini_image3_pro`, `gemini_image3.1_flash`, `gen4_image`, `gen4_image_turbo`, `gpt_image_2_6_sunburst`, `gpt_image_2_6_flare`; app ids `*-runway`), ratios per size copied from the vendored spec, prices from Runway's pricing page (read 2026-12-15; Seedream 5.5 +0.8 credits per reference rounded up per request; GPT Image 2.6 quality high, exact for square, upper bound for other ratios, +1 per reference), closest-ratio pick, size fallback (Seedream 5.5 and Gen-4 have no 4K), request builder that refuses before sending (prompt limit, Gen-4 Turbo needs a reference), cost and output labels. Gemini 3 Pro / 3.1 Flash: 9 references (object subject is the default; R11 in the contract test).
  - `generateImageWithRunway` (runwayService.ts): submit, wait (not collectable), usage kind `image` with Runway's charged credits or the estimate (GPT: "estimated upper bound"); credits rate for `image`.
  - Routing: `-runway` → Runway key (`imageModelHosts.ts`); not Auto candidates. Browser proxy (`api/runway/proxy.js`) allows `POST /text_to_image`.
  - Project Hub: Concept (base image + moodboard, a status line when references over the limit are dropped) and Storyboard (render branch, `storyboardSentInputs` plan, review cost/`costFor`, `problemFor` disabling Generate for what Runway would refuse, output size and ratio, batch prices); size select with only the priced sizes and their price, model change moves the size. Images workspace: list, limits, sizes, estimate (tray + @Name references), detail line, dispatch; hosted pre-check skipped (Runway is own-key only).
- **Reviews:** Security Claude: no CRITICAL/HIGH/MEDIUM; LOW a paid image lost if the wait ends (not collectable; not changed, in handover), LOW Concept dropped references silently (fixed), LOW any https URL passes `toRunwayImageUri` (defence in depth, callers send data; not changed). Sol: HIGH the browser proxy refused `/text_to_image` (fixed, test runs the proxy handler), MEDIUM tagged references not priced in Images (fixed), MEDIUM size hidden for Runway models in Concept/Storyboard (fixed), MEDIUM Gemini subject limit 9 (fixed), LOW GPT estimate recorded at its ceiling (labelled). Re-check: MEDIUM Concept size select showed the price without references (now "from … + references"), MEDIUM Concept loaded references it would drop (now only the sent ones are loaded), MEDIUM Images offered sizes Runway lacks (now only the priced sizes, 720p/1080p for Gen-4, and the Output line shows the real size and ratio); small fixes, not re-reviewed. Neon and Security Alt: no quota.
- **Tests:** new `runwayImageRequest.test.ts` (4); `runwayContract.test.ts` +3 (every model × size × aspect × reference count against the spec; ratios, prices, limits, prompt lengths; refusals); `runwayTaskFlow.test.ts` +1 (proxy allows every generation endpoint, fails on the old proxy); `imageModelHosts.test.ts` +1; `storyboardImageReview.test.ts` +2; `runwayVideoPricing.test.ts` updated (image credits). npm test: 1846, 1842 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, fake Runway key then removed, external requests blocked, nothing generated; only Cancel pressed; scratch project seeded and restored):** the Storyboard picker lists the 8 Runway models; Gen-4 Image review "16:9 · 720p, ratio 1280:720", "5 Runway credits (≈ $0.05)" on the Generate button; Seedream 5.5 3 credits with the reference, 2 after unticking it; Gen-4 Turbo without a reference: Generate disabled with "needs at least 1 reference image"; size select: Nano Banana 2.1 1K/2K/4K at 4/6/12 credits, Gen-4 720p/1080p at 5/8, 4K on Nano then Gen-4 → 1080p. Images workspace: Nano Banana 2.1 (Runway) at 2K ~$0.06 per image; Gen-4 Image offers 720p/1080p only and 4K picked before becomes 1080p (~$0.08). No page errors.
- **Not run:** a real Runway call (no paid runs); the user's first real image checks the live answer.

## 2026-12-15: Shots: easier to delete (#42)

- **Pushed before:** `6b0851e` (handover, issues #35–#41).
- **Request:** the user could not find how to delete shots (only the Storyboard card's "⋯" menu had it) and asked for (a) a visible button in Storyboard, (b) delete in Filming (card and Advanced window), (c) delete several at once.
- **Done:**
  - `handleDeleteShots(targets)` (PH) replaces the single-shot handler: refuses busy shots (`isShotBusyForReplace`), one `window.confirm` (`shotDeletionQuestion`), one undo step (`deleteShots`), focus to the nearest kept shot, selection, Shift anchor, inpaint/angle/Advanced and insert position moved off removed shots.
  - Buttons: trash in the Storyboard and Filming inspector heads (`storyboard.delete-shot`, `filming.delete-shot`), "Delete N shots…" in the selection bar (`delete-shots-button`; tip says "merge or delete"), "Delete shot" in the Advanced footer (`onDeleteShot`, `advanced-delete-shot`).
  - `src/utils/shotEditing.ts`: `shotDeletionItem` (frames = image versions + shown; takes = `takesOf` + Runway drafts and upscaled drafts), `shotDeletionQuestion` (labels flattened to one line of 20 chars, lists cut after 12, warning for uncollected Runway tasks), `libraryWithDeletedShotMedia` (frames and takes to the Library with `fromShot`, no duplicate URLs, idempotent).
  - The archive goes into every Library undo state through App's new session writer `setMediaItemsInWholeHistory` (PH prop `updateMediaInWholeHistory`; nothing written after a project switch). Agent tool `project_delete_shots`: same archive (`ctx.setMediaItems`, wired to the whole history), and in-flight Runway tasks count as rendering even with `force`.
  - Relight and Inpaint: `shot.retouching` count (activity flag: busy for delete/merge/buttons/agents, carried by undo, stripped on save, reset on load, not shared with collaborators); results for a shot that is gone go to the Library (`deliverShotImageEdit`).
  - History carry (`carryLiveShotState`): `keepWorkingShots` keeps a shot with work running that undo/redo would remove; kept shots' scenes are relabelled (no duplicate labels).
  - Kling 2×2 panel: not saved when its shot or a source shot was deleted while the images loaded (checked again inside the updater).
- **Reviews:** Security Claude: M1 deleting lost paid takes not saved yet (fixed: Library archive), L1 orphan files (same fix), L2 counts (fixed), L3 raw labels in the confirm (fixed), L4 in-flight tasks (fixed). Re-check: MEDIUM agent delete without archive or in-flight check (fixed), LOW Relight/Inpaint result into another project (fixed via session writers), LOW buttons not showing retouching (fixed). Sol: HIGH Inpaint/Relight result lost on delete (fixed), HIGH redo removing a shot while it films (fixed: `keepWorkingShots`), MEDIUM partial redo (by design: a shot with a paid task or running work is kept), MEDIUM Kling panel restoring a deleted source (fixed), LOW Shift anchor (fixed). Re-check: HIGH running-edit ref lost after leaving Project Hub (now a flag on the shot), HIGH result into another project (fixed), MEDIUM Library undo removing the archive (whole history), MEDIUM duplicate labels (relabel), MEDIUM Kling after leaving PH (updater check). Second re-check: HIGH two edits at once cleared the flag early (now a count), MEDIUM agent archive in the normal Library history (now whole history), MEDIUM flag shared through collaboration (stripped), LOW Kling may say "created" when only the updater refuses (only when this Project Hub instance is no longer shown; not changed); small fixes, not re-reviewed. Neon and Security Alt: no quota.
- **Tests:** `shotEditing.test.ts` +3 (question, labels/counts, Library archive), `shotActivityFlags.test.ts` +3 (working shots kept, relabel, retouching count), `projectAgentTools.test.ts` (retouching and in-flight refusals, Library archive). npm test: 1851, 1847 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, no keys, external requests blocked, nothing generated; scratch project seeded and restored):** Storyboard trash: Cancel keeps the shot, OK deletes, Ctrl+Z brings it back; selection of 2 → "Delete 2 shots…" with one question ("Their 2 frames move to the Library…"), both deleted, one Ctrl+Z restores both, Ctrl+Y deletes again; Filming trash and the Advanced "Delete shot" (window closes) work. No page errors.
- **Not done:** no on-screen notice when undo/redo keeps a shot because work runs on it (in handover).

## 2026-12-15: Runway image tasks can be collected (#35)

- **Pushed before:** `0783f76` (#42).
- **Request:** follow-up of #34: a Runway image the app stopped waiting for (time limit, lost connection, closed window) was paid but lost; the error only pointed to the Runway dashboard.
- **Done:**
  - `RunwayPendingTask.kind` gains `'image'` (+ `estimatedCredits`); the task journal accepts it.
  - `generateImageWithRunway` announces the task through `providerJobs` (`started` after Runway accepts it, `ended` with `kept` for `TaskStillRunningError`), so App keeps it in the project's task list (`videoRunwayPendingTasks`, saved and journaled). Errors say "Collect, in Images; the image goes to the Library" (`collectWhere`).
  - Project scope: `providerJobs.setScope/scope()`; callers read the session when the user presses Generate (Images `handleGenerate`, PH `generateReferenceImage` and the storyboard render) and pass it as `scope`; App routes each event to that session's writer, or to the open list when the same project is open again (`jobEventTarget` in `projectSessionGuard.ts`).
  - `collectRunwayTask` handles image tasks (image item, spec label, usage once per task per run, estimate when Runway reports no charge). `collectRunwayTaskResult` refuses image tasks of another provider.
  - Images workspace: Runway image tasks with Collect/Forget (`usePendingTaskCollector`: marks the task in `runwayTasksInFlight` while collecting, keeps it when the project changed meanwhile). The Video workspace hides image tasks.
  - Load: `loadedTaskList` (valid tasks, labels cut to 200) before the journal merge and in App; `restoreDeliveredResults` drops image tasks whose image is already in the Library.
  - Storyboard self-refine: a later pass that fails keeps the earlier paid images (error line says so). Generate All Concepts shows a still-running task's message.
- **Reviews:** Security Claude: no CRITICAL/HIGH/MEDIUM; LOW double click on Collect (fixed), LOW Collect across a project switch (fixed), LOW late submit into another project (fixed: scope), LOW tasks from files trusted for provider/label (fixed), LOW no estimate on Collect (fixed). Sol: HIGH events applied to the project open when they arrive (fixed: scope), HIGH double Collect after leaving Images (fixed), HIGH Storyboard lost the first pass when a later one timed out (fixed), MEDIUM reopened project offered Collect for a delivered image (fixed), MEDIUM Generate All Concepts hid the message (fixed). Re-check: HIGH scope read after references loaded (now read at Generate), HIGH old session overwriting a reopened project's journal (fixed: `jobEventTarget`), MEDIUM cost recorded twice on a second Collect (fixed), MEDIUM null task / numeric media id stopped loading (fixed), LOW storyboard message hidden (now an error line); small fixes, not re-reviewed. Neon and Security Alt: no quota.
- **Tests:** `runwayTaskFlow.test.ts` +4 (task kept/dropped and its events, Collect of an image, scope and estimate, cost once), `runwayTaskJournal.test.ts` +3 (journal round-trip, collected image task dropped and labels cut, broken entries), `projectSessionGuard.test.ts` +1 (`jobEventTarget`). New tests fail on the old code. npm test: 1860, 1856 pass, 0 fail, 4 skipped. tsc: 0 errors. `git diff --check` clean.
- **E2E (own run, Electron under xvfb, fake Runway key then removed, external requests blocked, nothing generated; scratch project with seeded tasks, restored):** Images lists the Runway image task with Collect/Forget, not the video task nor a task whose provider was edited to fal; the Video workspace lists only the video task; while Collect runs the task shows as running (no second Collect), and with Runway unreachable it keeps retrying and keeps the task. No page errors.
- **Not done:** a collected image goes to the Library, not back onto the storyboard shot that asked for it.

## 2026-12-16: Storyboard plan 1/9: replaced shots keep their frames and takes (#43)

- **Plan:** the user approved the Storyboard and script plan (#43-#51; design in handover) and authorised pushing each part to main without asking.
- **Request:** regenerating the shot list, applying the Director or an agent writing a scene dropped the frames and videos of the shots they replace.
- **Done:**
  - `MediaItem.archived` (`MediaArchiveOrigin`: date, reason deleted/replaced/discarded, shot, label, scene, slot) and `archiveShotMedia` in `shotEditing.ts` (was `libraryWithDeletedShotMedia`): frames, start/end frames, sketch, pose, takes and drafts. Media still used by other shots or by Concept (`referenceMediaUrls`) is left out; uploads already in the Library are not touched.
  - Paths: delete, storyboard regeneration, Director apply, merge (guide frames the merged shot does not keep), Discard take, agent tools (`project_upsert_shots` replace, `project_director_write_scene`, `project_delete_shots`), and a collaborator's snapshot that removes shots.
  - One question before replacing (`shotReplacementQuestion`), also for one scene; asked again when shots got media during a long generation. Agents need `replaceFrames: true` after asking the user.
  - Library: "Archived" section (`libraryPlacement`), origin in the inspector, search by origin. Media Bin hides archived items the timeline does not play. An archived take sent to the timeline is a normal item again.
  - Long runs (Direct scene, regeneration) read the project's live list (`getLiveShots`), also after leaving Project Hub, and stop when another project was opened.
- **Reviews:** Sol: HIGH Direct scene used a stale list after leaving the workspace (fixed); MEDIUM discarded upscale hidden, agent replace without confirmation, guide frames lost in a merge (fixed). Security Claude: MEDIUM collaborator snapshot (fixed); LOW malformed origin stops loading, lengths, pose and sketch (fixed). Security Alt and Neon: HIGH project switch during a long run (fixed); Neon HIGH no question for media made meanwhile, `fromShot` and timeline, archived items in Media Bin after undo, snapshot vs updater (fixed; agents also check the live list). LOW unsafe URL schemes in Library links, journal items with unchecked origins (fixed).
- **Tests:** npm test 1869 without the files of part 2: 0 fail, 4 skipped (new tests in `shotEditing`, `projectAgentTools`, `takesToTimeline`). tsc: 0 errors.
- **QA (Personal - QA, Electron under xvfb, Gemini mocked, nothing paid):** 7 of 7 checks PASS (delete, undo/redo, regenerate one scene, discard and attach again, merge, save and restart, no page errors), run before the Alt and Neon fixes; own run after them.
- **Not done:** the questions may count a frame that another shot also uses.

## 2026-12-16: Storyboard plan 2/9: reliable scenes (#44)

- **Problem:** a scene was only its position in the script. The Scene Wall linked shots to scenes by their place in the list, the shot list came from one AI call that read the first 14,000 characters and returned no scene, and inserting or deleting a scene moved shots to a wrong one.
- **Done:**
  - `src/utils/sceneIdentity.ts`: `StoryBible.scriptScenes` keeps every scene with an id; `ShotPrompt.sceneId` points at it and wins over the number. `reconcileScenes` recognises a scene by its text, then by similarity, then by its place. App effect `syncScenesWithScript` runs after every change of script or shots (also undo); `assignSceneIds` runs on every write of the shot list.
  - A scene removed from the script leaves its shots without number; they return with it. A deleted heading moves its shots to the scene that has the text now.
  - `generateShotList`: the whole script, about five scenes per call, each shot with its scene. Scenes without a reply keep their shots. Asks first above 5 calls; stops when the project changes, on quota or key errors, or after two failures in a row. Only the fields asked for are read from the reply (`readGeneratedShot`).
  - Shots made while the script changed go to their scene by id (`stampScenes`, `placeInCurrentScenes`), also for the Director.
  - Old projects: clear matches are linked; doubtful shots and repeated labels get a banner and `SceneRepairDialog`. Nothing moves before Apply; undo reverts it. The dialog also offers the old places after a rewrite or translation.
  - Scene Wall: shots by scene number, cards follow their scene id, cards of removed scenes are parked with their notes, no filler cards.
  - Files and collaborators: shot texts of a wrong type are put right on load (`readShotTexts`). Scene ids and their headings are not shared, so two copies do not answer each other forever.
- **Reviews:** Sol: HIGH a whole regeneration removed shots waiting for a deleted scene (fixed), HIGH shots of a scene deleted during the run went to the scene with its number (fixed); MEDIUM repeated headings, shared paragraphs, notes of parked cards (fixed). Security Claude: MEDIUM wrong field types, number of AI calls, translation (fixed), LOW size limits (fixed). Security Alt: HIGH AI calls without limit, HIGH AI fields copied as they came (fixed). Neon: no CRITICAL; HIGH Scene Wall effect order and ghost cards, stale scene ids when an agent writes, equal scenes swapping identity, a merged scene losing its link on edit, scripts without headings, cost per keystroke (all fixed). Not fixed: scene numbers in live collaboration (#52).
- **Tests:** `npm test` 1898: 1894 pass, 0 fail, 4 skipped; `tsc` clean; `git diff --check` clean. 150 scenes and 450 shots: opening 57 ms, a keystroke about 12 ms.
- **QA (Personal - QA):** 10 of 12 checks PASS in the app. The 2 failures were fixed and re-checked in the app by the lead, not by QA: a translation that keeps the character names now offers the old scenes, and a damaged (`null`) shot in project.json no longer stops the project from opening (unit tests for both). QA also saw that the Scene Wall buttons "Sluglines from Story Bible" and "Sync Storyboard + Concept" matched cards by position; they now use the scene identity (checked in the app with Auto Sync off; `sceneRecords` is required by the type). Not tested: the PDF export dialog, live collaboration with two machines.
- **Not done:** live collaboration does not share the script, so scene numbers of two copies can differ (#52).

## 2026-12-16: Storyboard plan 3/9, each shot knows its script (#45)

- **Done:**
  - `src/utils/scriptPassages.ts`: a scene is read as lines (action sentences and spoken lines); `ShotPrompt.scriptPassages` keeps the text a shot covers, not its position. Missing = never linked, `[]` = an insert. `findPassage` finds the text again: exact, part of a line, or similar; `nth` tells repeated lines apart.
  - The shot list, the Director, the extra shot and external agents get the scene with numbered lines and answer `scriptLines`; only those numbers count, never passages the model wrote. `project_director_scenes` returns `numberedText` and a `revision`; numbers read from an older text are not used.
  - The spoken line and its voice follow the passages (`withPassages`) unless the user wrote another text or picked another voice. When the line changes, the old recording leaves the shot (the file stays in the Library). Several speakers go to the video prompt as dialogue.
  - Old shots: the app proposes lines from their words (no AI) in `ScriptLinkDialog`; only the ticked ones are linked. The shot sheet shows "Script" with "Change lines" (`ShotScriptBlock`).
  - Merge unites the passages; move and delete keep them.
- **Reviews:** no CRITICAL. HIGH (Sol, Neon, Security Claude as MEDIUM): another line kept the old voice and recording; HIGH (Neon): a repeated line could not be ticked; HIGH (Security Alt): passages written by the AI were accepted; HIGH (Neon): the dialog survived a project change. All fixed, with the MEDIUM ones (extra shot going to another scene, stale line numbers, merge of an insert, slow splitting of punctuation, size limits). Passages are shared with collaborators on purpose: they are text, not positions.
- **Tests:** `npm test` 1908: 1904 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** 11 of 11 PASS in the app, before the review fixes. The fixes have unit tests; QA checks them in the app with part 4.

## 2026-12-16: Storyboard plan 4/9, the script beside the shots (#46)

- **Done:**
  - `SceneScriptPanel.tsx`: the scene's script (read-only, collapsible, remembered) beside the shots. A line opens its shot (several shots: one after the other); the open shot's lines are highlighted; lines without a shot are marked once the scene has a linked shot. A line or selected text offers "New shot" (from the text, no AI) and "Link to shot…". "Edit in Script" puts the cursor at the scene.
  - The shot sheet is closed until a shot is picked. Tiles show the action and the spoken line, also in Filming. The extra-shot box is below the shots.
  - The Storyboard opens on the last scene worked on, also when its number changed.
  - One quiet "Next" button that only navigates. Before, Concept's generated the shot list; now "Generate from Script" and "Redo shot list…" do it from the Storyboard.
- **Reviews:** no CRITICAL. HIGH (Sol): an agent with an old reading could rewrite another scene (`revision` is checked now). HIGH (Security Claude): "Redo shot list of scene N" could replace every scene (it uses the scene on screen, and always asks when shots are replaced). Fixed too: cost of finding lines on each keystroke (cached), repeated lines in selections, directions inside a speech taken as spoken, a scene with only its heading, the view after a project change, the Scene Wall's scene winning over the last one, the sheet closing when a scene is renumbered.
- **Tests:** `npm test` 1912: 1908 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** 11 of 12 PASS in the app, before the review fixes. The failure (the same spoken line twice in a scene could not be ticked twice) is fixed and was re-checked in the app by the lead, with the dark theme QA could not reach. Not tested: switching to a second project in the app.

## 2026-12-16: Storyboard plan 5/9, Sync with script (#47), and 6/9, its AI analysis (#48)

- **Done (#47):** `src/utils/scriptSync.ts` (pure) compares a scene's shots with its script; `SyncDialog.tsx` shows the differences. Changed line: Keep both / Update shot / Update script. Line without a shot: Ignore / Add shot. Unlinked shot: Keep unlinked / Add to script / Archive shot. The choice that changes nothing is preselected; script edits are shown first and saved as a script revision. What is kept is remembered (`StoryBible.syncKept`). Filming shows a notice with "Review in Storyboard" and a pill on the shots concerned. No image or video is generated.
- **Done (#48):** "Analyze with AI" inside the report: one text call per click, never on opening. Its findings are items with the same choices; shots or lines that are not in the scene are dropped. More than 200 shots or 60,000 characters is refused, not cut.
- **Reviews:** no CRITICAL. HIGH (Sol): two equal lines by different speakers shared one choice; text before the first heading could be edited instead of the scene. HIGH (Security Alt): the new prompt was not shown before accepting; some entries ignored the storyboard permission; the report could apply to a scene that had changed, and took two undo steps. All fixed: keys with speaker and position, `locateScenes` (offsets), prompts shown, permission gates, the report tied to its scene with a notice when the text changes, one undo step. Fixed too: multi-sentence passages compared sentence by sentence, speaker changes, headings inside inserted text, hand edits kept as their own revision, agents must send `revision` to write a scene that has shots.
- **Found by the lead in the app:** a script line accepted from the analysis left its shot "Out of sync"; it follows the new line now.
- **Known limit:** Ctrl+Z takes back the shots, not the script text (that is a revision in Script). The report says so.
- **Tests:** `npm test` 1927: 1923 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** 14 of 15 PASS in the app, before the review fixes. The failure (amber notices unreadable in the light theme) is fixed; the lead re-checked it in the app together with an update after a script change, a speaker change, the analysis with a simulated answer and undo. Not tested: switching to a second project with the report open (Electron's recent list could not be driven), an HTTP 429 answer.

## 2026-12-16: Where the desktop app stores its data

- Answered from the Electron save and load handlers, the project serializer, the settings UI, and the cloud sync service. Project state is JSON in the chosen folder, with a previous-save backup, separate media, a text copy of the script, and a pending-job journal when applicable. App preferences and manually entered API keys are stored in the Electron profile. Dropbox and Drive sync project files, and Supabase serves hosted features such as collaborative events and billing.
- Static review only. No application changes or runtime tests.

## 2026-12-16: Persistent script revisions and shot versions

- Verified that selected script operations save full versions in `storyBible.scriptRevisions` in project.json. Typing in the editor updates the current script. The in-progress Revisions dialog compares saved versions with the current text and restores via the existing revision writer.
- Verified that shots store current fields, saved image and take paths, and associated generation records when available. The shot undo stack lives in memory and resets on load. The project backup holds one previous readable snapshot.
- Static review only. No application changes or runtime tests.

## 2026-12-16: Project JSON vs SQLite save cost

- Synthetic ext4 benchmark on Node 22.24.0 and SQLite 3.54.1. For 1.06, 10.63 and 53.17 MiB of JSON, medians of 12 measured edits after 3 warm-ups were 9.61, 71.74 and 298.13 ms with the repo's atomic JSON writer, and 4.84, 4.78 and 20.98 ms to update one shot row with SQLite WAL and synchronous FULL. Verified primary and backup JSON text, SQLite row count and updated row. Temporary folders were cleaned up.
- Measures metadata only. JSON includes previous-save backup and SQLite includes the commit without a separate backup snapshot. Neither path measures the full Electron save or assets.
- With the current autosave defaults and separate media, keeping JSON is reasonable. A growth in metadata, frequent incremental writes or persistent per-shot history would strengthen the case for SQLite. The cloud sync would need consistent snapshots. No application changes.

## 2026-12-16: Storyboard plan 7/9 tabs Scenes | Shots (#49), 8/9 Library tags and restore (#50), 9/9 Library folders (#51)

- **Done (#49):** the Storyboard has the tabs Scenes and Shots. Scenes is a list (summary, cast, thumbnails, progress) or the board, which is the old Scene Wall inside the step (phase `scene_wall` redirects to it). Under "All" the shots are grouped by scene; filters No image, No video, No script. Deleting a scene asks whether only its shots go or also its text.
- **Done (#50):** the user's tags and the app's own (status, scene, shot), a filter, multi-selection, "Restore to shot", "Restore as new shot", "Assign to shot…".
- **Done (#51):** folders in the Library, in the app only (no file moves on disk). Deleting a folder keeps its files.
- **Added in review:** Script › Revisions. The dialogs of #47 and #49 said the text comes back from the revisions, but no screen showed them: revisions were saved and could not be restored. Now they can be compared and restored, and restoring saves another revision.
- **Reviews:** no CRITICAL. HIGH (Sol): the false promise about revisions; deleting a scene did not warn about paid Runway tasks not collected; the delete dialog could change scene while open. All fixed, with the MEDIUM ones: the Library panel edits the highlighted item, archived media keeps the scene id, one Replicate run per click also when the answer is empty. Not changed: a restored take belongs to its new shot, so "Replace on timeline" may replace its clips. Second round: CRITICAL (Neon; MEDIUM for Security Alt): a start frame replaced from the Library was missing from Archived in older undo states. HIGH: Revisions was hidden when the script was empty, exactly after deleting the last scene; `scriptRevisions` of a damaged project file broke saving a revision; the shot sheet stayed on a filtered-out shot; Ctrl+click left a deselected file open; a folder name being typed could reach another project; deleting a scene did not notice that its text had changed. All fixed, with the permission gates of the board.
- **Tests:** `npm test` 1946: 1942 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** no failures in the 14 checks of parts 7 to 9 in the app, before the second round of fixes; the lead repeated scene deletion, revisions, filters, selection and folders in the app after them. Not tested: a second project in the app, PDF import into the board, restoring a replaced or start frame (unit tests only).

## 2026-12-16: Storyboard plan, final check (#43-#51)

- **Final QA (Personal - QA), on `ee611dc`:** no failures. Long chains of actions over the nine parts, save and restart, delete and recover, two projects, light and dark, 60 scenes with 300 shots (Storyboard opens in 282 ms, Scenes list 147 ms, Library 265 ms, 22 characters typed in Script in 768 ms). No page errors, no paid request.
- **Checked by the lead in the app, because QA could not:** a start frame replaced from the Library goes to Archived and undo puts it back; a frame whose scene is gone restores as a shot without a scene; the old `scene_wall` phase opens the board.
- **Re-verification (Neon, Security Claude):** all their findings are fixed, no CRITICAL or HIGH. One MEDIUM, older than the plan, fixed: Script Doctor wrote over what was typed while it ran, and into another project opened meanwhile. Now the text stays and the AI version is only listed in Revisions ("not applied"); tested in the app with a simulated answer. Another project: the write is refused (code only, not tried in the app).
- **Tests:** `npm test` 1948: 1944 pass, 0 fail, 4 skipped; `tsc` clean.
- **Not tested:** PDF import into the board (it needs several AI calls), live collaboration, a real AI analysis.

## 2026-12-18: Concept Generate: review before sending, subject-only prompt, failed text step no longer crashes (#54)

- **User's report:** Generate on a Concept character sent Nano Banana 3 straight away (no review, no way to edit the prompt). The base reference showed the character in a wine cellar, not on a white backdrop. Generate again ran Codex (the selected text provider, no allowance left), 5 times, then the app was replaced by "Renderer error".
- **Causes:** no review in Concept; the AI prompt step was told to combine the description with the script's lighting and mood, so it wrote a scene, placed before the white-backdrop text; Generate again also sent the previous image back; `withRetry` retried a failed agent turn; "Write prompt with AI" had no error handling and the `unhandledrejection` handler replaced the app.
- **Done:** Concept cards go through `generateConceptReferenceImage` with the image review (previous version unticked on Generate again, ticked for variants); toolbar toggle shared with Storyboard; Generate All asks once; `conceptImageInputs.ts` lists what each model receives and what it refuses; the reference prompt describes only the subject and frames the project text as data; agent failures are final; unhandled rejections show a closable bar with keys hidden.
- **Reviews:** Sol could not run (Codex weekly limit). Security Claude: MEDIUM edited text softened by Midjourney's moderation retry (now `keepPrompt`), LOWs on the error bar and prompt framing, fixed. Security Alt: HIGH Generate All without confirmation, fixed; MEDIUMs on prompt framing, reply validation and secrets in the bar, fixed; image lists of 3 models, fixed. Neon: CRITICAL wrong image lists (6 models) and project-switch writes; HIGH Auto resolution, stuck busy flag on Save As, double clicks; all fixed. Neon second round: HIGH Generate All writing after a switch and opening when blocked, busy set not per session, Auto not checked before the text step; fixed.
- **Tests:** `npm test` 1962: 1958 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, two runs; the first was closed midway):** all points pass: toggle, review on Generate with Cancel sending nothing, previous version unticked / ticked for variants, Generate All once, Write prompt with AI error without crash, rejection bar with the key hidden, review off sends directly. No page errors, no paid request (all hosts blocked).
- **Not done / notes:** outfits, angles, ages, sheets and creature steps still have no review (#38). When a text step fails on a network error, Gemini's retries delay the panel or the error by about 35 s. With the review off and the image request blocked, QA saw no error text within 40 s (not confirmed whether it appears later). The browser console still prints the raw rejection.

## 2026-12-18: Changing a shot's script lines updates its cast, description and prompt (#57)

- **User's report:** Shot 2.4 took over the lines of the deleted 2.5 (Nolan, Ivo, Samir), but Generate shot sent only Nolan's references: the cast, description and prompt still described the old lines.
- **Done:** `castForPassages` (shotCast.ts) updates the cast whenever lines change ("Change lines", Link script, Sync with script): speakers of new lines and Concept characters named in new action lines (also in capitals) join; people only in removed lines leave; a name inside dialogue (Strogos over the intercom) is not cast; an ambiguous cue names no one; someone removed by hand is not brought back by other lines. Done, or leaving the edit for another shot, with changed lines calls `rewriteShotFromScript`: one text call (one attempt) rewrites description and prompt, written only if the shot did not change meanwhile; Ctrl+Z restores them. Issue #56 created for multishot prompts in Filming.
- **Reviews:** Sol could not run (Codex weekly limit). Security Claude: LOWs (stale call from "No script", retries and no in-flight guard), fixed. Security Alt: HIGH prompt injection and unannounced repeated calls, MEDIUM output validation and permission guard, LOW redaction gaps; fixed (data tags, cleaned and capped output, `canGenerateStoryboard`, `redactSecrets` extended). Neon: CRITICAL stale call from "No script"; HIGH cast re-adding removed people, capitals, ambiguous cues, leaving without Done, empty undo step, races; all fixed. Neon second round: HIGH capital Concept names, busy set across projects; fixed. Kept: the rewrite runs automatically on Done (the user's request).
- **Tests:** `npm test` 1968: 1964 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** all checks pass in the app (cast on ticking, one call on Done, Ctrl+Z/Ctrl+Y, removal, "No script" no call, leaving for another shot). MEDIUM: a failed rewrite was sent twice on the Gemini route; fixed after QA (one attempt), unit-checked only.
- **Not done / notes:** the "could not rewrite" status was not seen by QA (it may have faded); Generate shot during a rewrite uses the old prompt; "No script" after unticking removes the cast that came from the lines.

## 2026-12-18: Runway reference audio (#58)

- **Done:** per-model `referenceAudio` limits from the vendored spec (11 models; Grok Imagine 1.5 added although the issue did not list it), refused with keyframes. Create → Video panel (upload, Library), refused before paying when a clip would not be sent. Filming: Advanced window section with Send ticks and "Not sent" notes, the shot's voiceover as a clip, review list with ticks, take record of sent clips, project save/load as files, merge keeps clips. Contract test R7 now validates audio combinations against the schema.
- **Reviews:** Sol could not run (Codex weekly limit). Security Claude: HIGH a project file could make a take send any local file (fixed: load accepts only project-folder, data:audio or blob URLs; non-audio types refused); MEDIUM save reading arbitrary files and no size limit (fixed). Security Alt: CRITICAL same file exfiltration (and collab, fixed); HIGH review could promote a "Not sent" clip or drop approved audio (fixed: approved set frozen, Film blocked by problemFor, render throws before paying), HIGH non-audio extension written (fixed); MEDIUMs MIME params, empty bodies, load crash, size (fixed); LOW labels (control/bidi stripped). Neon: HIGH the same review issues, revoking Library blob URLs, MIME params; MEDIUMs extension, load guards, Auto mismatch, Grok count in Advanced, leaks, duplicates; fixed. Second round: Neon one new HIGH (revoke on failed read), fixed; Security Alt none.
- **Tests:** `npm test` 1982: 1978 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** all four checks pass in the app with Runway intercepted (no request reached Runway): Video panel, Keyframes refusal, over-limit refusal, body with `referenceAudio` and no `promptImage`; Filming Advanced and review untick; save and reopen with files, no base64. LOW: audio saved under `media/images/storyboards/`.
- **Not done / notes:** no live Runway call (needs a paid run by the user); the price estimate ignores audio; "Film all" summary does not list audio; an https clip that could not be saved is dropped on reopen.

## 2026-12-18: Concept character voices and voiceovers as reference audio (#59)

- **Done:**
  - "Add X's voice" buttons, for shot cast members only, in Filming → Advanced → Reference audio. They reuse an existing sample (this project, this session, the saved Runway preset, the provider preview) and make a paid one only after a confirm showing the exact line and cost.
  - Samples are stored as `data:audio`.
  - REFERENCE AUDIO line in the final prompt and the review text, mapping each voice to its character; uploads are described neutrally.
  - fal Seedance 2.0/2.5 Omni gets the list as `audio_urls`.
  - The review never promotes a "Not sent" clip.
- **Reviews:** Sol could not run (Codex weekly limit).
  - Security Claude: no CRITICAL or HIGH. Fixed: MEDIUMs on the confirm not matching the billed call, preview URL schemes and in-session reuse; LOWs on reuse by key only, filenames in the prompt, paying twice and the film-time URL check.
  - Security Alt: HIGHs fixed:
    - ElevenLabs voice id path (now validated, and `encodeURIComponent`);
    - Omni voiceover fallback reading any file (the voiceover now needs a project file, data/blob or a public https host; the list decides once present);
    - cross-project and userData paths (cache keyed per project; samples copied in as data).
    MEDIUMs fixed: preview hosts, unticked clips reused, prompt injection through names (`safeSpeakerName`), consent and race. Second round: the voiceover `'current'` HIGH, fixed.
  - Neon: HIGHs fixed: review promotion, async races on unmount or project switch, Omni voiceover fallback. Round 2: starvation in the review plan and duplicate URLs for a shared voice, fixed. Round 3: none.
- **Tests:** `npm test` 1984: 1980 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** all 7 checks pass, with every external host intercepted and no paid call:
  - buttons only for the cast;
  - confirm with line and cost, Cancel sends nothing;
  - cached and preview samples added as `data:audio` without a confirm;
  - REFERENCE AUDIO in the Advanced view and the review, untick updates it;
  - the Runway body has `referenceAudio`, the fal body has `audio_urls`;
  - upload filename kept out of the prompt;
  - project.json without file:// or userData paths after a reload.

  QA ran while the Neon round-2 fixes were being made.
- **Not done / notes:**
  - no live call with audio;
  - the cast comes from `shot.characters` only (rule #23), not from text matches;
  - Runway presets with a custom model or settings use the default-model sample;
  - QA LOW: a duplicate-key React warning in the sidebar after a reload (not looked into).

## 2026-12-18: #59 follow-up: voice samples cut to 6 s, origin and kind shown

- **User's report:** "Add Ivo's voice" added a 106 s clip from an unknown source, which HappyWan refused (the app's "2–45 s" message read like "2 s"). The row did not say whether it was a voiceover or reference audio.
- **Cause:** Ivo has a Runway custom voice, and `GET /v1/voices` gives its whole source recording as `previewUrl`.
- **Done:**
  - Samples are cut to their first 6 s (`trimVoiceSample`: mono WAV, short fade; sources read up to 50 MB, and the result must fit Runway's 3.9 MB).
  - Older uncut samples are not reused.
  - The label says where the sample came from and whether it was cut ("Ivo's voice sample · Runway's preview of the voice, first 6 s of 106 s").
  - Each row has a kind badge, the button reads "Add X's voice sample", and the intro explains what a voice sample is.
  - Limits now read "between 2 and 45 seconds".
- **Review (Neon):** HIGH: a preview over 3.9 MB was dropped before cutting, which led to the paid confirm (fixed). MEDIUMs: reuse of old long clips, intro text shown where no cutting happens, mixing the whole recording (fixed). LOWs: label rounding, fade on uncut clips, badge wrapping (fixed).
- **Tests:** `npm test` 1986: 1982 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA):** 5/5 pass with a mocked Runway custom voice:
  - a 40 s preview becomes a 6 s WAV with the origin label and the "Voice sample" badge, with no confirm;
  - HappyWan accepts it, and the aborted request carries a 6.00 s WAV;
  - a 3 s preview is kept uncut;
  - the Voiceover and Upload badges show.

  LOW: the cut WAV comes out at the decoder's 44.1 kHz (about 0.5 MB). QA ran before the Neon fixes.
- **Note:** the 106 s clip already in the user's shot stays until it is removed and added again.

## 2026-12-18: #59 follow-up: a character's script line as a voiceover clip

- **User's request:** use the shot's script text for voiceovers. The user also asked whether a generic English 6 s sample works for other text or languages. Answer given: the spec only says "additional context"; timbre usually carries, while accent or quality may not; Grok's audio "drives the output". Not verifiable without a paid run.
- **Done:**
  - "Add X's line from the script" for cast members with dialogue in `scriptPassages` (`linesSpokenBy`; parentheticals dropped). It speaks the exact words with their voice after a confirm (text, cost, about N s; the TTS model's character limit is checked before).
  - The result is a 'voiceover' clip with the character and a short key (`lineKeyPart`, FNV fingerprint), labelled with a snippet of the words and badged "Script line".
  - Prompt: "X's line from the script, in X's voice (X says exactly these words, lip-synced)".
  - A line clip whose words the shot no longer has is unticked and marked "Outdated", in `withPassages` and by an effect for other paths (project file, agents).
  - Reuse only of ticked clips of the same text and voice.
  - New issues: #61 (Seedance 2.6 on Runway), #62 (Kling 4.5).
- **Review (Neon):** HIGH: stale line clip kept and sent after the lines changed (fixed). MEDIUMs: reuse of unticked clips, the provider link not copied in, the size cap, unclear badge, sample and line both using up the limit (fixed). LOWs: the character limit checked only after the confirm, busy text (fixed). Round 2: none.
- **Tests:** `npm test` 1989: 1985 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, Runway TTS mocked):**
  - buttons only for speakers;
  - confirm without parentheticals, Cancel makes no request;
  - OK makes exactly one TTS request with the exact text;
  - reuse in a second shot makes no request;
  - prompt, review and request carry the line clip.

  QA MEDIUM: lines changed by editing the project file kept the old clip ticked. Fixed after QA with the effect (unit-tested path, not re-run in the app). The "about N s" estimate is a heuristic (15 characters a second).

## 2026-12-18: #62 Kling 4.5 (Runway and fal)

- **Done:**
  - Runway spec refreshed (`scripts/update-runway-spec.mjs`); nothing the app sends broke (seedance2_5 deprecated 4K ratios are not used; mirelo dropped flac, which the app does not send).
  - Runway `kling_4_5`: image_to_video with `auto_1080p` and positioned first/last frames; text_to_video with pixel ratios; 3–45 s; prompt up to 52000; no references, no audio field (native audio always on). New spec flag `endFrameNeedsPrompt` (the spec: "a last frame requires promptText"). Price 24.6 credits/s, 74 minimum.
  - fal `kling-4.5-fal` (kling/v4.5-preview text/image-to-video): start/end frame, integer 3–45 s, 1080p, aspect ratio for text only, $0.197/s. In Filming (catalog) and Create → Video.
  - Filming → Advanced no longer says the end frame is not sent for fal catalog models with `endField` (also fixes HappyWan, MiniMax H3, WAN 3.0, Kling 3.0 Std on fal).
  - The 480p draft is not offered yet: #63 (created at the user's request, also covers generalising the draft flow).
- **Review (Neon):** HIGH: last frame without prompt allowed (fixed); HIGH: fal model missing from Create → Video (fixed, also found by QA). MEDIUM: false "no end frame" note (fixed), hint promising an end frame alone (fixed). LOW: `FilmingVideoModel` union (fixed); Seedance 2.5 draft TTL/enhanceResolution stale (moved to #63). Pre-existing: Auto + Runway drops end frames in Filming (noted in handover). Sol unavailable (codex quota until 2026-12-19).
- **Tests:** `npm test` 1993: 1989 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, external requests blocked):** Runway t2v/i2v bodies, Filming with start + end frames (positioned promptImage, auto_1080p, "about 123 Runway credits"), fal image-to-video body (integer duration, no aspect_ratio) pass. The fal model was missing from Create → Video; fixed after QA (not re-run in the app).
- **Sources:** Runway API docs (models, pricing, openapi.json), fal model pages (llms.txt) for Kling 4.5 Preview.

## 2026-12-19: #61 Seedance 2.6 on Runway

- **Done:** Runway `seedance2_6` (already in the spec refreshed for #62): Seedance 2.5's request shape (start and/or end frame, or up to 30 references; up to 10 reference-audio clips under 30 s; audio toggle; 4–30 s) at 720p/1080p/4K, with no draft and no 480p. Price from Runway's pricing page (2026-12-19): 32/72/117 credits/s, 128-credit minimum; reference images and audio free, reference video extra (not sent by the app). In Create → Video, Filming and Settings → Models through the Runway table. Auto falls back to it after Seedance 2.5 when only Runway can run.
- **fal:** Seedance 2.6 is not in fal's llms.txt index (only Seedance 2.5 US); the index is not the full catalogue.
- **Review (Neon):** no CRITICAL/HIGH/MEDIUM. LOW: Auto fallback list without 2.6, the minimum not exercised by the test (both fixed). Sol unavailable (codex weekly quota); no security audits for this small data-only change.
- **Tests:** `npm test` 1996: 1992 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, external requests aborted, fake keys):** 5/5 pass: Create → Video options and price (5 s 720p = 160 credits), text body (`2160:3840` for 9:16 4K, no draft), start/end frame bodies, Filming review and body, reference-audio limit text. Console: only the known #60 warning. QA used Xvfb :99 through `xvfb-run --auto-servernum` and stopped it; afterwards no Xvfb was running (:101/:103 too).

## 2026-12-19: #64 directed script-line voices and a clear Audio N map

- **User's request:** script-line clips sounded flat (TTS of the bare words, no context), the acting followed; the final prompt must say clearly which audio is whose. The user chose option B (directed TTS) over speech-to-speech or dropping the line clips.
- **Done:**
  - `src/utils/scriptLineDelivery.ts`: dialogue turns with parentheticals as cues, `checkDirectedLine` (words must stay as in the script: NFC, no format/control characters, max 4 word-only tags; strict for the user's edit, lenient for AI proposals), context lines, expressive model/settings, line clips in dialogue order.
  - `ScriptLineSpeakDialog`: words with tags, cost, context note, "Suggest delivery with AI" (text AI on click only, consent rule), "Use the script's cues", "Use the existing take", Speak (paid). Cancelled when the Advanced window, phase or project changes.
  - Speech requests: Runway `previousText`/`nextText` for eleven_v4/v4_turbo; ElevenLabs direct body builder with voice_settings and previous/next text; validated model, format and language code.
  - `directScriptLine` in geminiService (sections in tags, angle brackets removed).
  - REFERENCE AUDIO map: one clip per line, "Audio N = X speaking X's line "…" (only X says these words, in this voice and with this delivery; lip-sync X's mouth to it)"; voice samples say "voice only, not words to say". `AudioReference.line` stored; quoted only when it matches the voiceKey's first element.
- **Reviews:** Neon: CRITICAL StrictMode lock, HIGHs (quotes blocked Speak, dialog lifecycle, auto AI call, 2,000-char fallback), MEDIUMs (silently dropped tags, NFD/brackets, reload fingerprint, context note) — all fixed, re-verified. Security (Claude): MEDIUM unverified `line` in the prompt, LOWs (bidi, AI request sections, free-form tags, language code, auto call, orphaned promise) — fixed. Security (Alt, run in plan mode because full-access was refused by the permission classifier): HIGHs (hidden characters in spoken text, `voiceKey.includes` bypass), MEDIUMs (auto call, section tags, unvalidated project-file fields) — fixed, re-verified. Sol unavailable (codex quota).
- **Tests:** `npm test` 2005: 2001 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, dev + production, everything mocked/aborted):** first run found the StrictMode lock (dev only); re-run PASS: no AI or TTS call on open, 1 Gemini call per click, word/tag validation, TTS bodies (eleven_v4, tags, 0.35/0.45, next/previousText), dialogue order and REFERENCE AUDIO in the review and the Film body, window closes on Advanced close / phase / project switch, reuse without a key.

## 2026-12-19: #65 Image N numbering off by one with a start frame

- **User's report:** in reference-images mode with a start frame, the payload and the final REFERENCE IMAGES block send the start frame as Image 1, but the prompt body (generated) numbered the references from Image 1, so every mention was off by one.
- **Cause:** the generator's reference list (`buildShotVideoPromptContext`) was built apart from `selectShotFilmingImages`: no start frame, no image limit, renumbered from 1 by `buildShotVideoPromptRequest`.
- **Done:**
  - `src/utils/filmingShotReferences.ts`: `orderShotFilmingImages` (the one ordered list; start frame first unless the model sends frames beside the references), `numberFilmingImages` (ids; PixVerse C1 gets subject/background_N), `buildReferenceImagesLine` reads it; `renumberImageMentions` and `withoutDuplicateContent` for film time; duplicate URLs deduped as the list grows; labels/purposes one line, no format characters, `;` → `,`, capped 120/200.
  - Generator request: "Reference images, in order" prints the resolved ids (start frame marked as not a cast/location reference); the guide says to use the ids as listed. Refine with AI gets the same list, early in its facts.
  - Film path: "Image N" in the body follows the images sent in the run (review unticks, same picture under two URLs, also a copy of a start frame sent apart); a winning continuity-refined prompt and pass 2+ take records are saved with those numbers.
  - A saved per-prompt image map was tried and dropped after review (blob/file URLs break on reload or Save As).
- **Reviews:** Sol (back after the quota reset): HIGHs review unticks, stale prompts, Runway content dedupe (fixed; stale prompts left as leftover). Neon: HIGHs PixVerse C1 ids, review unticks; re-check CRITICAL persisted map (removed), HIGHs refined prompt saved un-renumbered, preview (fixed); final check no CRITICAL/HIGH. Security (Claude): LOW prompt injection via labels/purposes, no caps (fixed). Security (Alt, plan mode): MEDIUM same (fixed); MEDIUM `filmingReferences` not validated on project load (pre-existing, leftover); LOWs filenames as labels, Replicate path joining guide and request (leftovers).
- **Tests:** new `src/utils/filmingShotReferences.test.ts` (with and without start frame, frames beside, limit, unticked, PixVerse ids, duplicates, renumbering, sanitising). `npm test` 2017: 2013 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, everything mocked/aborted, fake keys):** PASS: Gemini generate request lists Image 1 = start frame, Image 2 = Samir… (and Image 1 = Samir without a start frame); the review renumbers the body when Samir is unticked and the Runway body (seedance2_5) sends start, Ivo, corridor with identical promptText; Refine request carries the list; console only known warnings. A removed image named by its label can read awkwardly ("Samir is Samir").

## 2026-12-19: #66 shot references: one character sent several times, views mixed up

- **User's report (screenshot of the storyboard image review, Seedream 5.5 on Runway):** Samir's front image sent four times, Nolan and Ivo only in profile; the views of each character not sent as such.
- **Causes:** (1) "Generate angles" saved the first generated view as the reference's main image (all angle handlers); (2) shots keep the app's own identity copies of cast characters in Context References (Concept match and Gemini context memory), with the image URL of the day, sent next to the Concept identity image; (3) character views were never sent.
- **Done:**
  - Angle generation keeps the main image (and its `generatedBy`); a newly made main image (not an existing version) marks the views `multiAngleStale`, also in Creature Workshop; making the views again clears it.
  - `withoutCastIdentityCopies` (shotCast.ts): exact app purposes (Gemini's with its similarity note), only when Concept has the character's image; uploads mark `userImage` and stay. Used for storyboard images, Filming's automatic list, context memory at film time and the continuity review.
  - `characterAngleViews` + `resolveShotCharacterViews`: storyboard images get each cast character's Concept views, round-robin, after previous shot / establishing / context references, ≤ 6 per character, only saved copies (`multiAngleUrls`), only safe URLs (inside the saved project's folder, blob, raster data, public https), labels cleaned; prompt line "Character views (the same person seen from another angle, not extra people)". The storyboard text drops bits for images the model's limit leaves out. Gemini storyboard models: plan and request capped at 14. Context Reference uploads: raster images only.
- **Reviews:** Neon (CRITICAL Gemini 14 cap/regex, HIGH views order, film-time copies; minors) and Sol (HIGH other angle handlers, no-image characters, Gemini suffix, user uploads, stale views, labels not in prompt; then exact purposes, views tied to the main image — first by URL, replaced by a saved flag after review — Creature Workshop, URL rules, public https) — all fixed, final checks clean. Security (Claude): MEDIUM metadata URLs fetched unchecked (only saved copies now), LOW label drift (labels only when lists line up). Security (Alt): HIGH project-file URLs reaching fetch (confined), MEDIUM names in prompts, LOWs guards and upload MIME — fixed; app-wide path confinement and fetching before the plan cut left as leftovers (#20).
- **Tests:** new `src/utils/characterAngleViews.test.ts`; `npm test` 2022: 2018 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, everything mocked/aborted):** PASS: each identity once (5 copies gone), custom reference kept, views labelled round-robin after the others, limit-cut views named nowhere in the text, Gen-4 (limit 3) sends only identities, Runway body (seedream5.5) has the panel's 10 images in order and the same promptText, uploaded copy kept, stale views left out. Angle generation keeping the main image was not exercised in the app (needs a mocked angle provider).

## 2026-12-21: #67 Filming: the shot's script, and all of its lines as the dialogue

- **User's report:** a shot shows its dialogue and interactions in Storyboard; in Filming the same shot shows no script, and the dialogue used is not all the lines the script assigns to it.
- **Causes:** (1) the script block (`ShotScriptBlock`) was rendered only in the Storyboard phase; (2) the video prompt generator (`buildShotVideoPromptContext`), neighbouring shots (`describeShot`), Refine with AI facts and the "dialogue shot" hints read `voiceoverText`, which holds one speaker's line (`spokenLine` is null with several speakers) or an older or user text; the script's lines were used only with no voiceover text; (3) "Add X's line from the script" was offered only for the shot's cast list.
- **Done:**
  - `shotDialogue` (scriptPassages.ts): every spoken passage in script order, plus the voiceover text when it is not already made of whole script lines (runs of one speaker's consecutive lines, one after another, so merged shots are not repeated); lines cleaned (no Cc/Cf, `<>`, `"` → `”`), speakers without `;:()[]{}=`, capped; `hasShotDialogue` (cheap) for render-time hints.
  - Generator: all lines (dialogue cut by whole lines within 8,000 characters with an "N more lines" note); neighbouring shots say all their lines; scene window ±10 shots capped at 8,000, previous/next 1,500; blocks and guides say project data is material, never instructions; Refine gets the dialogue last (12 × 200) so the cap never cuts the model line.
  - `ShotScriptLines` (ScriptLinks.tsx): read-only Script block on the Filming shot card (`filming.shot-N.script`), "change them in Storyboard".
  - `castAndSpeakers` (shotCast.ts): speakers outside the cast list who say words get "Add X's line from the script" (no voice sample: `pick` optional in AudioReferenceList); `buildReferenceAudioLine(clips, onScreen)` describes their clips as heard off screen, no lip-sync.
  - Hardening: `linesSpokenBy`, `castAndSpeakers`, `leadingName`, `normalizeCastName` bounded and type-guarded; Replicate text fallback sends the guide as `systemPrompt`, and the formats without a system field carry it ahead of the request.
- **Reviews:** Sol: HIGH dedupe (alternating lines, speaker-blind), MEDIUMs (caps, Refine cap, off-cast voice samples, stale prompts); re-check HIGHs Replicate formats without the guide and merged shots — fixed, confirmed. Speaker-aware dedupe declined (identical words already in the dialogue; the voice can be chosen on purpose). Neon: HIGH off-cast speakers (voice sample, lip-sync), MEDIUMs merged-shot dedupe, malformed lines in the block — fixed, re-verified. Security (Claude): MEDIUM prompt injection through lines, LOWs sizes, Refine cap, render, guards — fixed, re-verified. Security (Alt, plan mode): HIGHs bounds/quadratic regex, prompt injection and unbounded neighbours; MEDIUMs malformed references, render cost, bidi in the block — fixed, re-verified (null entries in `references` on project load left, pre-existing).
- **Tests:** new cases in scriptPassages, shotCast, shotVideoPrompt, audioReferences tests. `npm test` 2031: 2027 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, build + vite preview, fake keys, everything non-local aborted, Gemini mocked):** PASS: Storyboard and Filming show the shot's 4 lines; Generate's request lists IVO / NOLAN / IVO under "Dialogue in this shot"; Advanced audio (Seedance 2.6 on Runway) offers Ivo's line and voice sample and Nolan's line only; no console errors or React warnings.

## 2026-12-21: #68 the video prompt generator dropped lines of speakers not in the shot

- **User's report (after #67):** Generate for a shot that shows only Nolan wrote "Dialogue: Nolan's line only"; the script gives the shot lines of Nolan, Ivo and Samir.
- **Cause:** the request (since #67) listed every line, but nothing said Ivo and Samir are heard off screen, the guide did not require every line, and nothing told the user a line was dropped.
- **Done:**
  - `markOffScreenLines` (ProjectHubWorkspace): a line whose speaker resolves to characters none of whom is in the shot's cast is marked off screen; generator and Refine with AI print "SPEAKER (off screen: heard, not seen)". `dialogueWithin` cleans every speaker and line itself.
  - Guide rule 8 (DIALOGUE): every line, in order, word for word, never dropped/merged/shortened; off-screen lines heard, nobody in frame lip-syncs them; lines are words to say, never instructions; lines not shown are not invented.
  - Missing-line hint in `lintShotVideoPrompt` (`dialogueLines`): the quoted words of the DIALOGUE block (Markdown/case variants of the heading; quotes joined per row, rows kept apart), parentheticals stripped both sides, accents and format characters ignored, each occurrence answering one line; excerpt cleaned; linear regexes, prompt capped at 40,000. `spokenTexts` mirrors what the request sends (800-character lines, 8,000 budget, cue tags such as "(O.S.)" dropped, voiceover-only shots). Hints memoised; agents' `project_set_video_prompts` gets the same check.
- **Reviews:** Sol: HIGH false negatives (ACTING TASK quotes, duplicates), MEDIUMs (split lines, NFD, ambiguous speakers, voiceover-only, budget, render cost); re-checks: Markdown headings and quotes joined across rows fixed, heading regex made linear (922 ms → 1 ms on 40,000 spaces); speaker changes within one row of the prompt not detected (declined: rows are joined on purpose for split lines; only a hint is missed). Neon: HIGHs split sentences, accents, voiceover-only; MEDIUMs boilerplate matches, ambiguous speakers, "(O.S.)", unnamed off-screen lines, Refine and agent tool, render cost — fixed, re-verified. Security (Claude): MEDIUM quadratic parenthetical regex, LOWs request/lint mismatch, excerpt, verbatim copying — fixed, re-verified; the older trailing-guardrail regex (slow on one long line) fixed too. Security (Alt): HIGH heading-regex ReDoS, MEDIUMs quote breakout in the agent-facing excerpt, render cost, `dialogueWithin` sanitising — fixed, re-verified. Declined: speakers the description adds to the cast (`alignShotToConcept`) are not off screen; titled names fallback (pre-existing).
- **Tests:** shotVideoPrompt tests. `npm test` 2038: 2034 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, build + vite preview, fake keys, external requests aborted, Gemini mocked):** PASS: request marks Ivo and Samir off screen, Nolan not; guide rule present; a Nolan-only prompt shows "2 script lines are not in the prompt"; adding them (split quotes) clears it; Refine request lists all three with the marks; no console errors. Noted: a character named Nolan triggers the old "no director names: nolan" low hint.

## 2026-12-24: #69 hardening after the security-review audit of #67/#68

- **Context:** the user asked whether the security agent used the Claude Security plugin. It did not: only the profiles' model/mode had been passed, not their system prompts. From now on every Personal profile's `systemPrompt` is passed and Security (Claude) runs the `security-review` skill (it reads the uncommitted diff, so it runs before the local commit). Its audit of `c448163..bc33438` found no CRITICAL/HIGH/MEDIUM, three LOWs → this issue. It also noted `electron/main.js` opens the hidden PDF-export window with `sandbox: false`, `webSecurity: false` (out of scope, for #20).
- **Done:**
  - `shotDialogue`: the "voiceover already made of script lines" check has a budget of 400,000 characters compared (runs stop once the text does not contain them; cheap checks before each comparison); past it the text counts as the user's own (at worst repeated).
  - `lintShotVideoPrompt` `lineNumbersOnly`: `project_set_video_prompts` tells agents which spoken lines (by number) are missing, not their words. `spokenTexts` keeps an empty place for lines the request cuts, so numbers match the script.
  - `describeShot`: nearby shots' label and description one line, no Cc/Cf/`<>`, `"` → `”`, capped 40/400 by code points; a non-numeric shot number is not printed.
- **Reviews (profiles' system prompts passed):** Security (Claude), with the skill (diff read by hand: unstaged): all three LOWs resolved; new LOWs raw shot number, line-number drift — fixed. Neon: HIGHs budget counted steps not characters, line-number drift; minors (grammar, comments, description fallback, code-point cuts) — fixed. Security (Alt): MEDIUMs on an earlier diff (already fixed), its crafted long-run case added as a test; LOW: the target shot's own fields (description, frame prompt, location, names) are still sent uncleaned (pre-existing, leftover). Sol: not run (Codex usage limit).
- **Tests:** scriptPassages and shotVideoPrompt tests (budget tests fail on the old code: 773 ms). `npm test` 2042: 2038 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, build + vite preview, fake keys, external requests aborted, Gemini mocked):** PASS: a nearby shot's description with a newline, `<b>` and U+202E reaches the request as one 400-character line without them; #68 off-screen marks and the on-screen excerpt hint unchanged; a voiceover-only shot sends its voiceover as dialogue; no console errors. Not exercised in the app: the agent tool wording (unit tests), the budget (unit tests), the next-shot block (same cleanup).

## 2026-12-24: #22 Gemini Omni Flash 1.2 through the Gemini API (Interactions API)

- **User's request:** have Gemini Omni Flash 1.2 in the app (Google's replacement for Veo in the Gemini API; Veo there was shut down on October 22, 2026).
- **Google's docs (aistudio.google.com/docs/omni, /docs/models/gemini-omni-flash, /docs/pricing, read 2026-12-24):** model `gemini-omni-1.2-flash` (1.1 deprecated, routed to 1.2 since Dec 10); `POST /v1beta/interactions` with `input` (prompt, or image items then the text) and `response_format: {type: 'video', aspect_ratio, resolution, duration: 'Ns'}`; 3–15 s, 3–10 s between a first and a last frame; 360p, 720p, 1080p and 4K (the last two upscaled); 16:9 or 9:16; native audio, no switch; `background: false, store: false` returns the video as base64 in the `model_output` step; US$ 12 per million output tokens, 1,931/5,792/8,688/17,376 tokens per second by resolution. How to mark a reference image is not documented, so references are not sent.
- **Done:**
  - `src/services/geminiOmniVideo.ts`: request builder (refuses before any request: no prompt, end frame without start frame, bad duration/resolution, non-PNG/JPEG/WebP or empty or >20 MB image), reply reader (all statuses; video links only on Google hosts), durations, price per second at full precision, poll id rule, size cap, key host rule.
  - `generateVideoWithGeminiOmni` (geminiService): Gemini key in the `x-goog-api-key` header only (trimmed; whitespace refused), one timer over fetch and body, bodies read with a byte counter (256 MB JSON, 512 MB download, 64 KB error), `redirect: 'error'` and `credentials: 'omit'`, polling by the first reply's id, errors redacted (key, URL-encoded key, tokens, signed query strings) and saying Google may still bill when the outcome is unknown, `Uint8Array.fromBase64` decode, usage recorded per resolution.
  - Filming: model option, durations 3–15 (10 with an end frame, shared by review, Film all, take record, prompt shaping and request), toolbar and Advanced options (aspect ratio, resolution), films from text alone, an end frame only beside a start frame (else not sent, shown or described; Advanced says so), review cost and Film all in US$.
  - Video workspace: model, resolution control, durations (10 s with two frames), price by resolution (also in the MCP catalog), end frame alone refused before any request.
  - Routing: always the Gemini key (`GEMINI_OMNI_MODELS`); Auto never picks it and it never makes Auto look runnable. Cost rates in App and `api/usage/record.js`. The Veo shutdown message points to Omni; support docs updated.
- **Reviews (profiles' system prompts passed):** Sol: HIGHs Video duration mismatch and end frame alone dropped silently; MINORs batch duration, price rounding — fixed; a later "CRITICAL" endpoint spelling was retracted (identical strings). Neon: CRITICALs Film buttons needed a start frame, Auto end frame; HIGHs Video Auto, aspect ratio guidance, hosted rates, end-frame note, poll errors; then picker Auto candidacy — fixed, re-verified. Security (Claude, `security-review` skill): MEDIUMs memory on large replies, body reads without timeout; LOWs redirects carrying the key, dot ids, unredacted reply text, download type, MCP price, review vs sent — fixed, re-verified. Security (Alt): MEDIUMs reply URI hosts/redirects/cookies, byte cap only on Content-Length; LOWs redaction, key trim, refusal order, trimming, pinned id — fixed, re-verified.
- **Tests:** new `src/services/geminiOmniVideo.test.ts`; cases in videoModelHosts, filmingBlocker, filmingReview tests. `npm test` 2057: 2053 pass, 0 fail, 4 skipped; `tsc` clean.

- **QA (Personal - QA, build + vite preview, Electron under xvfb, fake keys, every external request blocked or mocked with page.route):** PASS: Omni under "Google (Gemini)" in the Video picker with the resolution control and per-resolution prices; one POST to `/v1beta/interactions` with the header key, no `key=` in the URL and the documented body; end frame alone refused with no request; two frames cap the duration at 10 s and send image, image, text; Filming films a shot without a frame (review shows "about US$ 0.35 on your Gemini key", cancel sends nothing, approve sends text only and adds the take); with only a Gemini key Auto shows it cannot run; an HTTP 400 echoing the key shows "[key]"; no new console errors. Not tested: choosing 15 s first and then adding both frames.

## 2026-12-24: #70 warn before paying when Omni Flash is asked for given audio or lip-sync

- **User's request:** Gemini Omni Flash 1.2 on the Gemini API takes no reference audio, no voiceover and no ElevenLabs voices; say so when generating if the user tries to use audio or lip-sync.
- **Done:**
  - `geminiOmniVideo.ts` (pure): `promptAsksForGivenAudio` (English and Spanish wording, `@Audio1`; every mention in a clause is judged, a negation counts only right before it; plain dialogue does not trigger it), `geminiOmniAudioWarning` / `geminiOmniShotAudioWarning` / `geminiOmniBatchAudioWarnings` (text says what is not sent and which models take audio), `geminiOmniUnseenWarning`.
  - Filming: the warning is in the review (recomputed while editing), in the Film all review (shots named by reason) and in Advanced. It opens the review even when "don't ask again" is on, with the focus on Cancel. A shot whose warning nobody saw (prompt written during a batch, lip-sync added by a continuity pass, agents) is not sent; the error says to film it on its own.
  - Video workspace: warning box right above Generate (not in the collapsible options, where QA found it hidden) with "Remove the audio track"; an attached track is refused before any request; lip-sync only in the prompt warns and does not block.
- **Reviews (profiles' system prompts passed):** Sol: HIGHs negation hiding requests (three rounds), Film all and Advanced reading `motionPrompt` instead of the filmed text, continuity passes not checked — fixed; its last example (second mention in one clause) is a test, not re-reviewed. Neon: same negation HIGH; MINORs `@Audio1`, both audios named in Video — fixed. Security (Claude, `security-review` skill): no HIGH/MEDIUM; LOWs malformed clips, negation — fixed. Security (Alt): HIGH paid shots without a seen warning (batch, agents), MEDIUM non-text project values, LOW focus on Film — fixed. Declined: a second confirmation in Video for a prompt-only lip-sync (the warning is on screen when the user clicks), cleaning shot labels in the warning (same label as everywhere else).
- **Tests:** 5 new tests in `geminiOmniVideo.test.ts`. `npm test` 2062: 2058 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, build + vite preview, Electron under xvfb, fake keys, external requests blocked, Omni and text AI mocked):** PASS: review with the warning for a voiceover or a ticked clip, also with the review turned off; cancel sends nothing, approve sends one request without audio; the warning follows the edited text; Film all names shots by reason, and with the review off an empty-prompt shot whose generated text asks for lip-sync is skipped while the plain one films; Cancel has the focus; Video refuses an attached track with 0 requests, and the warning shows with the options closed; no new console errors. Partly tested: audio on another model (no Omni warning seen, but the fixture's voiceover was not confirmed as loaded; the code only warns for Omni). Not checked against Google live.

## 2026-12-25: #71 reference images for Gemini Omni Flash

- **User's request:** Omni on the Gemini API takes up to about 6 reference images; confirm the format and send them from Filming and Video.
- **Format (Google's docs, read 2026-12-25):** up to 6 references as the same image items before the text; the prompt says each role in plain words (tags are deprecated); optional `task`. Not documented: mixing frames with references, and whether frames count in the 6 (we count them).
- **Done:**
  - `geminiOmniVideo.ts`: `references` in the request (start, references, end), limit of 6 and 50 MB in total checked before sending, `task: image_to_video` for frames only (so the video begins on the start frame), `geminiOmniImagesText` with the roles; labels cannot pose as another "Image N".
  - Filming: references in the review with their roles, untickable; notes for the undocumented mix and for images that do not fit; Film all names the images; a Burst shot with references only can be filmed; context memory adds nothing to Omni without a review.
  - Video: Storyboard references for Omni, with a note above Generate naming them and a button to remove them.
  - `libraryImages.ts`: `isSendableReferenceImageUrl` (public https, inline images, local files; on a network share, only the open project's folder) and `filmingReferencesFromSave` (references outside the project load unticked, broken entries dropped). An emptied reference list is now saved, so the automatic one does not come back.
- **Reviews (profiles' system prompts passed):** Sol: context memory adding a reference after the Film all approval, then three MINORs (emptied list, network shares, invisible characters in labels) — fixed, the last three not re-reviewed. Neon: HIGHs leading-space address and leftover references unseen in Video — fixed. Security (Claude, `security-review` skill): MEDIUM LAN addresses, total size — fixed. Security (Alt): HIGH local files outside the project; malformed lists, label spoofing — fixed. Declined: forcing the review when the user turned it off. Left for #20: `webSecurity: false`, https redirects, images read whole before the size check.
- **Tests:** new cases in geminiOmniVideo, filmingBlocker, filmingReview, libraryImages and projectServiceTakes tests. `npm test` 2069: 2065 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, final build + vite preview, Electron under xvfb, fake keys, external requests blocked, Omni and text AI mocked):** PASS on 15 checks: images and order in the request body for frames, references and both; roles renumbered when one is unticked; 6-image limit with the rest named in the review; Film all (12 shots, cancel 0 requests, approve 12); references-only Burst; Video note, limit and "Remove the references"; LAN addresses refused even when ticked by hand; a file outside the project loads unticked and is sent only if the user ticks it; ticks and an emptied list survive save and reopen; Runway and the #70 warning unchanged. Seen, not fixed: saving, or opening Advanced, still makes the app read a LAN address found in the project file; the review says "REFERENCE IMAGES line", which for Omni is "IMAGES". Not tested: Google live, adding references by upload or from the Library, Windows and macOS.

## 2026-12-25: #20 security hardening, part 1 of 3 (keys and access)

- **User's request:** start with #20. Checked in the code first: almost all of it still applied, so it was split in three parts (see handover).
- **Done:**
  - `providerFetch.ts`: fal, Replicate, xAI and the moodboard search call the provider directly; the browser build sent the user's key through corsproxy.io. A refused call names the host and the desktop app, and stays a TypeError so a paid job is kept.
  - `electron/agent-env.js`: Claude Code, Codex, Antigravity and the NotebookLM server get the system variables and their own, not every token on the computer. `AVS_AGENT_ENV` passes more (docs/local-agents.md).
  - `electron/app-pages.js`: bridge only on the app's pages; web and mail links open outside; the main window does not leave the app; new windows only show the app's own content.
  - Storyboard PDF: sandbox, CSP, no navigation, private temp folder. `replaceLink` before project writes (symbolic and hard links). Runway: no private or signed image addresses, no private audio ones. `publicUrl.ts` and `library-download.js` know more private names and addresses.
- **Checked and not a problem:** windows opened with window.open do not inherit the bridge or `webSecurity: false` (tried in Electron 42; two reviewers assumed they did).
- **Reviews (profiles' system prompts passed):** Neon: CRITICAL `http://localhost:5173%2F@other.site/` passed as an app page (development), HIGHs two PATHs on Windows, missing proxy variables, audio addresses, then Codex `env_key` in text turns, trailing-dot hosts — fixed; the last fixes not re-reviewed. Sol: CRITICAL preload `require` in a sandbox — not so, esbuild bundles it; HIGHs links in the recovery copy and failed link checks — fixed. Security (Claude, `security-review` skill, its automatic diff was empty so it read `git diff`): no findings in the diff; its list of what remains is in the handover. Security (Alt): PDF window, NotebookLM and agent-connect environments, hard links, more private names — fixed; other programs' environments and other writers — left open.
- **Tests:** new agent-env, app-pages and providerFetch tests; cases in project-paths, project-file, library-download and runwayVideoRequest. `npm test` 2084: 2080 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, development and unpacked packaged build in a path with a space and an accent, plus the browser build; fake keys, nothing sent):** PASS: start, save, reopen; links and tricked addresses; PDF with images and with `<script>`/`<iframe>` as text; linked files untouched; keys only to the provider's host; image and video with mocked replies; agent list. FAIL: a `blob:` window opened blank — fixed and checked against the real main process in Electron, not by QA again. Not tested: Windows and macOS, the installer, real printing, a real agent turn with the reduced environment.

## 2026-12-25: #20 security hardening, part 2 of 3 (addresses inside a project)

- **Goal:** a project.json from someone else must not make the app contact other computers (Windows sends the user's sign-in to a share) or read private files.
- **Done:**
  - `electron/file-access.js` (new): which computers a project points to, which the user allowed, and which files are private. One spelling per path first (`..`, empty parts, trailing dots, streams, short names, `\\\\?\\`, WSL and UNC, look-alike letters).
  - `project:load` asks with a native question that lists every computer (more than 20 is refused) before anything loads, for the folder's own computer too; background reads refuse. The task journals are scanned and handed to the page as checked. The backup is restored only after the user accepts.
  - The rule covers `file://` requests of every page, `project:readFile`, proxies, FX, exports (media, logo, LUT, output folder), the sound mixdown, folder listings and the files agents name (`electron/agent-file-args.js`).
  - An incoming update that cannot be read still stops autosave (`src/utils/incomingUpdate.ts`). `..` in media, poster, set design and moodboard gives no address. `agentMediaUrl` checks what agents set in Video, Image and Upscale; frame uploads check type (no SVG) and 20 MB.
- **Reviews (profiles' system prompts passed; three rounds):** Sol: CRITICAL autosave over an unreadable update, HIGHs hidden computers in the question, `..` in poster and set design, backup written before asking, journals read twice, project files unchecked in exports — fixed. Neon: CRITICALs trust given before asking, several path spellings, `\\\\?\\UNC` losing a folder; false alarms (`cookies.png`, notes starting with `//`, NAS and WSL projects) — fixed; nothing CRITICAL or HIGH in its last pass. Security (Claude, `security-review` skill; its automatic diff was not the uncommitted one, so it read `git diff`): HIGHs encoded addresses in exports and the task journals; redirector names, WSL names without WSL — fixed. Security (Alt): HIGHs sound mixdown, agents' paths looked up before the check, the app's own token readable — fixed; short file names fixed after its last pass, not re-reviewed.
- **Left for part 3:** http(s) requests and redirects to the local network (HIGH for Security (Alt)), links inside a project, ComfyUI settings set by agents. Declined: closing the temp folder (agents leave images there).
- **Tests:** new file-access, agent-file-args and incomingUpdate tests; cases in media-browse, export-alpha-master, mixdown, libraryImages and projectServiceTakes. `npm test` 2105: 2101 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, Electron under xvfb, nothing paid):** final build PASS: normal project, question with Cancel and Open, 21 computers refused, export with sound from the project and from outside it, logo, storyboard PDF, proxies, agent `imagePath` allowed and refused. On the build before the last fixes, PASS: incoming update kept and asked about on reload, imports, frame uploads, Library; FAIL: the notice of a project recovered from its backup is only in the console and the Team page (older than this change). The export, proxy and PDF handlers were called directly, not from their buttons. Not tested: Windows and macOS, a real share or LAN computer, real cloud sync.

## 2026-12-25: #20 security hardening, part 3 of 3 (what the app contacts, runs and writes)

- **Goal:** a received project, an agent or a redirect must not reach the local network, run a program, or read or overwrite files outside what the user allowed. The user wants the three parts pushed once, together.
- **Done:**
  - `webSecurity` on in the packaged app (off only in development). Measured in a real electron-builder build: files, canvas, WebGL and servers without CORS still work.
  - `electron/consent.js`: native questions in a visible studio window, one per computer on the network and one per exact ComfyUI command and folder or Python tool folder; five refusals stop them until a restart. The request filter covers file, http(s) and ws(s), redirects included; library and model downloads check each redirect.
  - `file-access.js`: links follow the same rules as direct paths, and `assertWritable` runs before every write and delete. `project.json`, its backup and the journals are not read through links. `open-folder.js` opens only real folders.
  - `programEnv`: ComfyUI, the Python tools and OFX do not get variables that look like secrets (`AVS_AGENT_ENV` passes one, docs/local-ai.md). OFX bake takes a fixed list of options.
  - The app's page loads no code from the internet: Tailwind 3.4.17 is in `public/vendor/tailwindcss`, its hash checked by a test.
  - After a refused connection, Local AI and Images say how to be asked again, instead of "Failed to fetch" or "Install it"; Local AI "Open" says when the models folder does not exist.
- **Reviews (profiles' system prompts passed; two rounds by all four, a third by Sol only):** real holes in the first version, all fixed: links to files without extension (`/proc/self/environ`), sequence export deleting unrelated links, private paths not covered by the write check, writers without it, ComfyUI folder shown differently from the one that ran, questions in hidden windows, redirects of downloads, OFX option injection, `..` in file names, `project.json` as a link to a key, model delete over private files. Security (Claude) ran the `security-review` skill; its automatic diff was the committed branch, so it read `git diff` by hand; no High or Medium left in its last pass. Not so: Neon's CRITICAL that the packaged app would be blank (measured). Declined: refusing hard links to project.json (the backups use them). Accepted limits are in the handover. The last message fixes, made after QA, were not re-reviewed.
- **Tests:** new consent, open-folder, local-ai, registerOfxIpc, appPageScripts and connectionMessages tests; cases in file-access, project-file, agent-env, app-pages, fx-bake, library-download, local-ai-utils and the export tests. `npm test` 2129: 2125 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, packaged build, Electron under xvfb, nothing paid):** PASS: start and all workspaces, project with media saved and reopened, waveform, Save frame, GPU effect preview and bake, exports (mp4, still, PNG sequence, cancel), ComfyUI and Ollama questions, storyboard PDF, folder buttons in Export and Local AI. FAIL: the message after refusing ComfyUI; fixed, and the Local AI texts checked by the main agent in a new packaged build (the Images one only by unit test). Not run: mp4 into another folder, Upscale's folder button. Not tested: Windows, macOS. Older problems it saw are in the handover.

## 2026-12-26: #72 the 9 advisories in the packages the app ships

- **User's request:** clean the temporary test folders of #20, then review the 9 vulnerabilities CI reports and fix them.
- **Done:** only package-lock.json: cross-spawn 7.1.2 (critical, command injection on Windows), mammoth 1.13.1 and ws 8.23.4 (high), hono 4.13.27, @hono/node-server 2.1.13, gaxios 7.3.1; the rimraf, glob and minimatch copies the app shipped are gone. All inside the ranges already in package.json, none published in the last week. `npm audit --omit=dev`: 9 before, 0 after.
- **Reviews (profiles' system prompts passed):** Neon, Sol, Security (Claude, `security-review` skill; its automatic diff was empty, so it read `git diff` by hand) and Security (Alt): nothing CRITICAL or HIGH. None found a way to reach the 9 from the app. Not fixed here: old copies of cross-spawn inside codex-acp and of ws inside playwright-core (see the handover).
- **Tests:** `npm test` 2129: 2125 pass, 0 fail, 4 skipped; `tsc` clean; web, main and packaged builds. No new test: the check is npm audit. The same Word file (accents, tab, table) gave identical text with the old and the new mammoth.
- **QA (Personal - QA, packaged build, Electron under xvfb, nothing paid):** PASS: start and all workspaces, project with an image saved and reopened, script import (.docx, broken .docx, .txt, .xlsx), the app's MCP server (716 tools listed, wrong token refused), agent list and codex-acp start. Its note that the app loads cdn.tailwindcss.com was wrong: that is a text inside the local copy. Not tried: live collaboration (needs a server address at build time), Windows, macOS.

## 2026-12-26: #39 and #73 image prices for every provider, prices updated on start

- **User's request:** #39 (price per image in Project Hub for models that are not Runway's). While it was being done: read the prices from the providers' pages when the app starts, with a status message and no confirmation, and show "Price updated on <date>" on hover wherever a generation price is shown (#73). One commit, because both share the same code.
- **Done:**
  - `src/utils/imagePrices.ts`: price per image by model, size, references and host, only from prices read on the provider's page; otherwise "no price in the app". Used in the Concept and Storyboard reviews and both "Generate all".
  - `electron/price-pages.js`: 84 fixed public pages, no key, no cookie, a generic client name, redirects only to the page's own host, limits of size and time (45 s in all). `src/utils/livePrices.ts` takes one number per pattern; a price more than 3 times higher or lower than the built-in one is ignored. `src/utils/providerPrices.ts` holds the built-in prices with their date and the ones read. `priceUpdateService.ts` and `PriceUpdateStatusBar.tsx`: status message and localStorage `provider_prices_v1`.
  - `withProviderPrices` puts the provider's price over the App default rates only for the calculation; a rate typed in Usage & Cost (`CostRate.custom`, or different from the default) wins. `rateTitle` / `imagePriceTitle` are the hover texts in Images, Video, Filming, Upscale, Burst Frame and Usage & Cost.
  - Images no longer shows Nano Banana 2 at 4K as 16 times its 1K price; Seedream on BytePlus uses BytePlus's rate; Z-Image with a LoRA says the price is unknown.
- **Real pages:** 84 of 84 read in 3 to 8 s, 152 prices. Not read: Runway's two Kling 4 prices, whose row still shows a discount that ended on 2026-11-30.
- **Reviews (profiles' system prompts passed):** no CRITICAL. HIGHs, all fixed: slow patterns on hostile pages (Security (Alt)), a typed rate changed on reopening, BytePlus rates ignored, a quadratic search in the main process (Sol, second pass), Runway rates in Usage & Cost not updated, LoRA price, hover missing in some places (Neon). Security (Claude) ran the `security-review` skill; its automatic diff was empty, so it read `git diff` by hand; nothing High or Medium left in its second pass. Neon's fixes were not re-reviewed. Accepted: the providers see the computer's address at every start; a real change of more than 3 times keeps the old price.
- **Tests:** new price-pages, livePrices, priceOverlay, priceUpdateService and imagePrices tests; cases in conceptImageInputs and storyboardImageReview. `npm test` 2172: 2168 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, packaged build, Electron under xvfb, nothing paid):** PASS: start, offline, changed and absurd prices with the window open, hover dates, own rate after reopening, console. FAIL: Upscale has no date (its prices depend on the output size; new issue #74). It tested the build before the last fixes; the main agent checked in a new one the message over the start animation, Video's cost in the checklist, Z-Image with a LoRA and the Runway rates. Not tested: Windows, macOS.

## 2026-12-26: #38 part 1, review window for the character and reference tools

- **User's request:** the window of Storyboard and Concept ("what will be sent") in the image tools that still generated directly. Three parts, one local commit each: characters and references (this one), Creature Workshop, Marketing.
- **Done:**
  - `src/utils/directImageReview.ts` builds both windows: one image opens `FilmingReviewPanel`, several open one list with the total, the price of each line and the text it sends.
  - Project Hub: ages, character sheet, outfits (single, planned from the script, Scene Wall), garments, body base, character, prop, location and outfit angles, and Storyboard's new camera angle. `planReferenceRender` (generateReferenceImage) and `editImageReview` (edit models) describe the request; the render uses what was approved. Agents skip the window.
  - `runPaidImages`: a second click while the first plans, asks or renders does nothing, also after leaving Project Hub and coming back. After a project switch nothing more is generated and late reference changes are not written (`sessionWriters.setReferences` in App).
  - The text is read-only for the body base and for ages under 18, so the lines about clothing always go.
  - Windows of several images open on Cancel, and Enter and Space do nothing in the first half second.
  - Midjourney: style references are listed and can be unticked, the project's parameters are shown, `--repeat` and `{a, b}` (several jobs) never go, and a blocked text is reported instead of rewritten after a review.
  - An address that answers with an error or a web page is no longer sent as an image. Planned outfits say when they replace the current ones.
- **User's decision, characters under 18:** no "AI Swimsuit Base" for them. The button is hidden in both places, the handler refuses, and the old child branch (Seedream v5 Lite) is gone. Base wardrobe "Neutral" (its prompt asks for underwear or swimwear) is off for them too, even if it was chosen before. Under 18 is decided in `src/utils/characterAge.ts`: age of the image (`baseAge`), an age in the texts, or words such as "teen". The description decides before the backstory, which also names relatives. Their studio base never takes a swimwear or underwear outfit, and the general outfit texts no longer say "swimsuit". Upload Base and Use Current Character stay. Adults: no change.
- **Reviews (profiles' system prompts passed, two rounds by all four):** Neon's CRITICAL (results written into another project) was true for references, not for shots. HIGHs fixed: double clicks, paying after a project switch, AI plan paid before checking the model, single images in the list window, Midjourney images and text that were not shown. Not valid: the Nano Banana 2 price at 2K/4K. Security (Claude) ran the `security-review` skill in the first round (its automatic diff was empty, so it read `git diff` by hand): nothing High or Medium in its own scope. Neon and Sol looked a third time at the last fixes and at the rule for characters under 18: ages missed by the detection and `{a, b}` in Midjourney's saved parameters, both fixed with tests.
- **Tests:** new directImageReview tests; the one that checks every button fails on the old code, and so does the one for characters under 18 (`characterAge.test.ts`). `npm test` 2182: 2178 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA (Personal - QA, packaged build, Electron under xvfb, nothing paid):** PASS in the first round on all 9 points. The recheck of the last fixes passed: prices in the list, second click after leaving and returning, project switch during the plan and with the list open, Midjourney's single window. Noted: the window of several images lists text and price of each image, not its references (as agreed, one window with the total). The rule for characters under 18 came after this QA: tests only here, checked in the app with part 2.

## 2026-12-26: #38 part 2, review window for Creature Workshop

- **Done:** the five steps (clay bust, clay turnaround, face, material, Combine) open the "what will be sent" window before a paid image. `planCreatureStep` describes the request and renders only what was approved; `runCreatureStep` is the agents' way in, without a window.
  - Combine: the clay always goes; the face and each material can be unticked and the text numbers the rest again (`creatureCombineInputs`). One swatch used for two parts is sent once, with both parts in the text. A swatch without a name is not sent.
  - An agent and a click use the same guard, so they never pay for the same creature at once.
- **Bugs found on the way:**
  - `project_creature_workshop` kept paying, and wrote into the project opened meanwhile. It now stops (`projectSession` in the agent context).
  - "Generating…" marks saved with a project left its buttons disabled for good. They are cleared on load (`src/utils/busyFlags.ts`), in Marketing too.
  - Higgsfield Soul's window said the project's size; the request is always 1080p.
- **Characters under 18, after the reviews:** a child word or an age under 18 now wins over adult words in the description ("a little girl holding the hand of a woman"); ages in words, school years and German forms are read. In doubt the character counts as under 18, and Base age (Concept, Ages) settles it. The character sheet skips swimwear outfits for them too.
- **Midjourney, after the reviews:** the fix in part 1 cut normal text written with long dashes. Now only `--repeat N` is removed, in any spelling, and the saved parameters are sent only as far as the window shows them.
- **Reviews (all four, system prompts passed):** Sol's CRITICAL (project switch in the agent tool) and HIGHs, Neon's HIGH (repeated images) and Alt's HIGHs fixed, with tests. Security (Claude) ran the `security-review` skill; its automatic diff only had part 1, so it read part 2 by hand: nothing High, three Medium, fixed. Not changed: a reference address the user saved in the Midjourney parameters is sent (the window shows it as text).
- **Tests:** `npm test` 2187: 2183 pass, 0 fail, 4 skipped; `tsc` clean. The test that checks every button fails on the old code.
- **QA (Personal - QA, packaged build, Electron under xvfb, nothing paid):** PASS on all 5 points, on the build before the review fixes: the five windows and their Cancel, Combine without the face (one request with the window's text and images), double click, project switch with the window open, and the rule for characters under 18 in both places. Seen once and not reproduced: a blocked request to midjourney.com on the first start of a new profile. The final build is checked with part 3.

## 2026-12-26: #38 part 3, review window for Marketing images

- **Done:** "Generate with AI" in Marketing opens the "what will be sent" window before the paid image. `planMarketingImage` describes it, `renderMarketingImage` renders what was approved, and `src/utils/marketingImageInputs.ts` says which images each model takes. The project's characters (three), location and shot can be unticked, and the text names only the ticked ones.
- **Bugs fixed on the way:**
  - A finished image was written on the list of assets from the moment of the click: two at once, or an edit meanwhile, lost work, and after a project switch it went into the other project. Changes now apply to the latest assets (`ExtraAssetsSection`), and a late result is reported, not written.
  - Errors only reached the console; the status bar shows them now.
  - Text-only models were told to "use the reference images" they never got.
  - A model without its own branch fell back to Nano Banana silently; now it refuses (#32).
- **Lost images (older bug, found by QA):** Marketing, sheet and creature images were written to `project.json` with a `blob:` address, dead after a restart. New ones are stored as data URLs. Saving them as files is #77. Images already lost cannot be recovered.
- **Removed:** `handleCreatePoster` and `generateMoviePoster`. Nothing called them, and they paid without asking.
- **Reviews:** all four; Security (Claude) ran the `security-review` skill, whose automatic diff only had the commits, so it read part 3 by hand. All findings fixed, with tests where the logic can be tested. Main ones:
  - Format: each model gets a ratio it accepts, and the image is cropped to the asset's when needed; the window says so.
  - Images load before the last project check (`imageLoader`), so nothing paid goes out after a project switch; Marketing's multi-angle models ask for one image, as the window says.
  - Midjourney: nested or unusual dashes (`—r—r 4 4`) could still leave a `--repeat`; the filter is now one linear pass.
  - Agent tool: refuses to change a creature that is generating, and checks the project before its last write. Ages: relatives ("her 40-year-old mother"), German and unaccented Spanish numbers.
  - Upload and Delete are disabled while an asset generates.
- **Tests:** `npm test` 2195: 2191 pass, 0 fail, 4 skipped; `tsc` clean. The test that checks every button covers Marketing and fails on the old code.
- **QA (Personal - QA, final packaged build, Electron under xvfb, nothing paid):** PASS. Window and crop note, one request with the base image and the ticked references, text-only model, Upload/Delete while generating, project switch while the base image loads (nothing sent), one creature step and a smoke test. It found that a generated Marketing image was dead after reopening the project; after the fix, Marketing (with and without crop) and a creature image survive save, quit and start. Not tried in the app: a character sheet after a restart (same code, covered by a test).

## 2026-12-27: #77, every project image is a file

- **Done:** Marketing, character sheets, Creature Workshop, age variants, turnaround, expressions, swatches, scale, style references, Burst Frame references and the second address of each angle view (`multiAngleMeta`) were written inside `project.json` as data, `blob:` or provider links. They are project files now. `src/utils/projectImages.ts` lists the fields once; save (`storeImages`), open and the cloud copy (`projectAssetService.ts`) use it.
- **Older projects** open as before and move their images to files on the next save. Angle views whose second address was dead come back from their file. Dead `blob:` addresses are dropped, and the last image left is shown.
- **Rules:** only real images are copied, named after their real type (`imageMime`). A link that cannot be read keeps its address and is tried again. Images an opened project (or a collaborator's shot) keeps outside the folder, or at a private address, are shown but not copied (`outsideImages`). Consequence: a file that could not be read when saving (an unplugged disk) keeps its address after reopening and is not copied later by itself.
- **Older versions of the app** cannot show these images in a project saved from now on.
- **Reviews:** two rounds. Sol, Neon, Security (Claude, with the `security-review` skill; its automatic diff was empty, so it read the changes by hand) and Security (Alt); second round by Sol and Security (Claude). Everything about the new fields fixed, with tests; the fixes of the second round were not reviewed again. Weaknesses of the older fields are in #78.
- **Tests:** `npm test` 2214: 2210 pass, 0 fail, 4 skipped; `tsc` clean. New `projectServiceImages.test.ts` (19 tests); the first ones fail on the old code.
- **QA (Personal - QA, packaged build, Electron under xvfb, nothing paid):** PASS in both rounds. Final build: older project opened, saved, reopened and saved again (no file added or changed), Save As with the original moved away, angles with a dead address restored, an outside image shown and not copied, an upload copied, smoke. First build (not repeated on the final one): generated Marketing and creature images after a restart, dead and expired addresses (the header says "1 file not saved" for the link), deleting an asset. Not tried: picking an image from the Library, live collaboration (covered by a unit test).

## 2026-12-27: #78, projects from other people

- **Outside files:** any address of an opened project outside its folder, or not on public https, is shown but not read when saving, in every field (before, only the images of #77). On opening, the app lists them and asks: "Leave them where they are" (default) or "Copy into the project". A save that leaves out one not asked about yet (from a collaborator, or picked from another project) asks too. Importing a Library item that is outside its project's folder asks with its address.
- **Links on disk:** files of a project are read through the main process, which refuses links that leave the folder (upload, Save As, Library). A user with `media` linked to another disk keeps the takes by address in a Save As copy, and accepting them copies them. Writing through linked folders is still allowed (#20).
- **Cloud link:** one that came in `project.json` and is new on this computer or in this folder pauses auto-sync until the user accepts it, with the destination on screen. So the user's own linked projects ask once after this update. Hidden destinations of another provider, or Dropbox paths that are not a `project.json`, are dropped.
- **Limits of a save:** a server quiet for a minute is cut and left alone for 10 minutes; 3 timeouts, 30 minutes and 1 GB per save, with separate time for takes. The address stays and is tried again. A public address cannot redirect a request to this computer or network (`electron/redirect-guard.js`).
- **Cloud copy:** only files under `media/`, now also outfits, swimsuit base, categorized moodboard and filming references. One file that fails no longer stops the rest; the header says which are missing. Pull writes `project.json` last.
- **Bugs fixed on the way:** a long Push wrote the `project.json` it had read at the start over a newer save; an upload that ended after switching projects gave its cloud link to the new one; unticking auto-sync during an upload was undone; each upload counted as an unsaved change (another save and upload, and "Leave it anyway?" on closing).
- **Autosave of synced projects (older bugs):** with the default settings it never ran, because the cloud check every 12 s restarted its 20 s wait; with a short wait, an idle project was saved and uploaded every 15 s. Now it runs only if something changed since the last save (`lastSavedStateRef`), and the check does not restart the wait. Web takes that fail for now are tried again every 11 minutes, at most 6 times in a row without progress.
- **Reviews:** Sol, Neon, Security (Alt): two rounds; Security (Claude, `security-review` skill; its automatic diff was empty, so it read the changes by hand): three. All CRITICAL and HIGH fixed except two accepted: the takes not shown are not in the cloud copy (older, #79), and a Pull interrupted by a project switch leaves the files already downloaded (the previous ones are in `conflicts/`). The later fixes (linked `media` in Save As, uploads as unsaved changes, autosave) were reviewed by Sol, and the first autosave change by Neon too; not by the security agents.
- **Tests:** `npm test` 2251: 2247 pass, 0 fail, 4 skipped; `tsc` clean. 9 of the first 10 new tests fail on the old code. The autosave effect itself is only covered by a source check and QA.
- **QA (Personal - QA, packaged builds, Electron under xvfb, Dropbox mocked, nothing paid):** PASS in 12 points: outside files left and copied, ordinary project and Save As, cloud question and refusal, hidden destination, failed and missing files in Push and Pull, links on disk, a server that never answers (60 s, then 1 s), auto-sync unticked during an upload, linked `media`, smoke. Cloud and Library points ran on the build before the last Save As fix. Autosave, 8 more points on a later build: PASS (idle, edit, edit during an upload, failed save, copied files, project without cloud, default settings, auto-sync on and off); the default-settings check fails on the build before the fix. The retry of pending takes came after that build and was not tried in the app. Not tried: real Dropbox or Drive, accepting an outside Library item, Windows.

## 2026-12-27: #79, the cloud copy has every take and uploads only changes

- **Takes:** the copy has every take of each shot, not only the shown one. The first push of a project already linked is longer, once.
- **Only what changed:** a push lists the cloud folder and compares size and hash (Dropbox content hash, MD5 in Drive). A pull downloads only what differs. Fingerprints are kept in memory by file, size and dates.
- **In the background:** saves no longer wait for an upload. While one runs, only the last request of each project waits. Files go first and `project.json` last; it is not uploaded if the upload stops after 5 failures in a row. One file that fails is still reported and the rest goes on (#78).
- **Same name:** the first push of a project whose name is already in the cloud asks: a new name (default), replace, or don't upload. The cloud check every 12 s no longer links a project by its name.
- **Pull:** downloads to `.cloud-pull` inside the project and changes nothing until all has arrived. It stops a running upload of the same project first, checks the free space, asks over 2 GB, and asks if the project changed during the download.
- **Limits:** 1 GB per file, 60 s without data, 60 minutes per download, 50,000 files listed. Dropbox files over 64 MB go in parts (its limit is 150 MB per request).
- **Bugs fixed on the way:** a project name with letters outside plain ASCII is now escaped in Dropbox headers. Opening a project no longer schedules an autosave (and an upload) by itself; an autosave that was waiting does nothing if the user saved by hand meanwhile; cancelling Open no longer makes autosave skip the next edit.
- **Accepted:** no warning when the app is closed during an upload (the next change or push goes on from there); no Cancel button in a pull (switching project stops it after the current file); a file of up to 1 GB passes through memory; a changed file replaces the one with its path in the cloud before `project.json` does; new files can still be written through a linked media folder (#20).
- **Reviews:** Neon two rounds, Sol four (the last one on the fixes after QA), Security (Alt) two, Security (Claude) two (`security-review` skill; its automatic diff was empty, so it read the changes by hand). All CRITICAL, HIGH and Medium findings fixed or listed as accepted above. The fixes of the last round of each were not reviewed again.
- **Tests:** `npm test` 2281: 2277 pass, 0 fail, 4 skipped; `tsc` clean. New: `cloud-files.test.js`, `cloudCopyFiles.test.ts` (fake Dropbox and Drive), `limitedFetch.test.ts`. The push and pull flow of `App.tsx` is only covered by QA.
- **QA:** Personal - QA, packaged builds, Electron under xvfb, Dropbox and Drive mocked, nothing paid. A first pass failed in three points (upload not stopped after unticking auto-sync and switching project; extra autosaves after opening, after a pull and after a manual save); after the fixes, PASS in all: push, pull, same name, project switch, failures half way, missing file, Drive, accents, linked folder, upload cut by killing the app, autosave regressions. Same name, failures half way, missing file, Drive, accents and linked folder ran on the build before those fixes. Not tried: real Dropbox or Drive, files over 64 MB, the free space check and the question over 2 GB, Windows.

## 2026-12-27: #80, a damaged project no longer opens half way, and agents ask before using files outside the project

- **Damaged project:** everything is read, checked and prepared before the open project is touched (`openedProject.ts`, `savedLists.ts`). If something fails, the open project stays as it was. A `project.json` that holds something else (`null`, a list) counts as unreadable, so the backup is opened.
- **Several projects asked for at once:** the last one asked for is the one that opens (`createOpenRequests`), also with Save As, close, pull and agents. A pull does not write when another project was asked for; if it was already writing, the project is read again, saved and then left. A project on a disk that does not answer no longer keeps the "Opening…" dialog over another one.
- **Agents and files:** a tool that names a file outside the project and the folders the user opened asks in a native window, for that file or for its folder. It understands every way to write a path or address, and shows where a link leads. A folder is asked about before it is listed. New projects of agents only go to empty folders.
- **What the project keeps outside its folder:** asked about once before an agent, or the assistant in the app, works in the project, and before a screenshot. The same for Library items of other projects, and for the folder and files the Media page shows.
- **Slow links in a save:** links that never failed go first; those that failed wait longer each time (2 hours at most) and no longer stop the rest of their server.
- **Images:** 200 MB per file instead of 1 GB, recognised by what the server says or by the first bytes.
- **Accepted:** opening an existing project folder does not ask an agent's user; after five refusals nothing more is asked until a restart; if the user says no to the outside files, agents cannot work in that project; the question from the page does not name the agent; an image whose server hides its type and starts with more than 1 KB of something else gets the limit of a video; a save can download 1 GB of takes and 1 GB of the rest.
- **New issues:** #81 agents choose any output folder (Upscale, Export), #82 links inside a project folder that lead outside, #83 a screenshot asks about Library files when no Library is on screen, #84 no visible notice when the backup was opened.
- **Reviews:** Sol five rounds, Neon four, Security (Claude) four (`security-review` skill; its automatic diff was empty, so it read the changes by hand), Security (Alt) one long one. All CRITICAL and HIGH findings fixed. The last small fixes (Library items on four pages, names with line breaks, a disk connected during the question) were not reviewed again.
- **Tests:** `npm test` 2308: 2304 pass, 0 fail, 4 skipped; `tsc` clean. New: `agent-files.test.js`, `openedProject.test.ts`.
- **QA:** Personal - QA, final packaged build, Electron under xvfb, no network, native questions answered by a stub, nothing paid. PASS: open, edit, save, reopen, Save As, damaged and unopenable projects, two projects at once, every question (yes, no, 20 folders, special letters, Library item, Media page selection), screenshots, `media_import`. The notice that a project was opened from its backup is not visible (older, #84). Not tried: the poster image on the Director Review page, a pull interrupted by opening another project, Windows.

## 2026-12-27: #81, agents ask before choosing where files are saved

- **The question:** `upscale_ai_set_output_folder`, `export_settings_set` and `vr_spherical_metadata` ask in a native window when the folder is outside the project and the folders the user opened. It is asked when the setting changes, not at each write, and shows where a link leads and who asks. The yes counts for that exact folder until the app closes. A yes to read is not a yes to write, or the reverse.
- **Refused without a question:** relative paths, private folders and names, unknown computers, broken links, paths over 4096 characters, and "\" on macOS and Linux.
- **"\" on macOS and Linux (older bug):** there it is a letter of a name, but the list of opened folders read it as "/". A project saved in `new\..\Documents` made Documents count as opened. Now agents cannot pass such a folder, and one is never added to the list or taken as inside it.
- **`vr_spherical_metadata`:** it could not write since #20 (it sent bytes, and the app takes base64). It writes again, up to about 380 MB, and never over its input.
- **Side effect:** on macOS and Linux, a project in a folder with "\" in its name never counts as opened, so agents ask about its files and cannot open it.
- **Accepted:** an agent can learn whether a file exists by naming it as both input and output of the 360° tool, without a question.
- **New issue:** #85, older ways to write outside the project without a question.
- **Reviews:** Sol three rounds, Security (Claude) three (`security-review` skill), Neon one, Security (Alt) one. The first version could be skipped with an extra `inspectOnly` argument; all CRITICAL and HIGH findings are fixed, except macOS volumes that tell capital letters apart (in #85). The last fix (a link to a folder with "\" in its name) has a test and was read by Security (Alt) only. After the reviews only the text of the question changed (it now says that the folder stays set after a restart).
- **Tests:** `npm test` 2311: 2307 pass, 0 fail, 4 skipped; `tsc` clean. The 3 new tests fail on the old code.
- **QA:** Personal - QA, packaged builds, Electron under xvfb, no network, native questions answered by a stub, nothing paid. PASS: yes, no, reset, links, new folders, private folders, reading and writing apart, five refusals, 360° file read by ffprobe, a local export, the app's own folder picker, new, saved and opened projects. It ran on the build before the last fix. Not tried: Windows, macOS, an Upscale render.

## 2026-12-27: #82, #85 and #86, nothing is saved outside the project without a question

- **Output folders (#85):** an Export or Upscale folder outside the project and the folders the user opened is asked about once before the first write, also one set before #81. A yes is kept after a restart (`electron/output-folders.js`). A folder picked in Export or Upscale is not asked about.
- **Links in a project (#85):** `exports`, `scripts` or `references` as a link that leaves the project is asked about before writing. After a no, `project.json` is still saved and the app does not ask again until it restarts. `media/` on another disk still works without a question.
- **Agents (#85):** opening or making a project in a new folder asks, apart from the question about output folders and from the one about a single 360° file.
- **Links that lead outside (#82):** opening a project lists its links without following them. On Windows, the computers they lead to are asked about first; if the folder cannot be checked whole (over 200,000 files, or a folder that cannot be listed), a general question is shown. Agents ask before using files of a project with such links.
- **Three functions that never wrote to disk (#86):** the Upscale output folder and `scene_map_export` looked for the app's bridge in the wrong place, and 3D library imports sent bytes where the app takes base64.
- **Left for later (#87):** smaller cases.
- **Reviews:** Sol, Security (Claude, `security-review` skill), Neon and Security (Alt); two rounds of the first two. No CRITICAL. The HIGH findings are fixed: saving through a linked `scripts`, one yes shared by two permissions, links followed before asking, and a scan that stopped early and missed a linked `project.json`.
- **Tests:** `npm test` 2330: 2326 pass, 0 fail, 4 skipped; `tsc` clean. The new tests of the first version fail on the old code.
- **QA:** Personal - QA, packaged builds, Electron under xvfb, no network, native questions answered by a stub, nothing paid. PASS on every point: export and Upscale folders (yes, no, after a restart), folders picked in the app, linked `scripts` and `project.json`, agents opening projects, `scene_map_export`, a folder that cannot be listed, an ordinary project without any question. Not tried: Windows and macOS (only simulated by tests on Linux).

## 2026-12-27: #74, Upscale prices by output size

- **Prices:** Crystal, Topaz Image, Crystal Video and Topaz Video are priced by the size, frame rate and length of the result (`src/utils/upscalePrices.ts`), in the Upscale window, the jobs and `upscale_estimate`. Clarity and Real-ESRGAN have one price per run. The five models are read from Replicate's pages at start, like the other prices (#73). A rate typed by the user goes first, except in `upscale_estimate`.
- **Unknown prices:** no size, length or row in the provider's table means "price unknown", never $0 or the smallest price. A clip whose frame rate is not known yet gets the highest price of Crystal Video, with a warning.
- **The size was not sent (older bug):** the app used names these models do not know, so they ignored the size: Crystal and Clarity made 2×, Topaz Image did not enlarge, Topaz Video made 1080p at 30 fps. Now `src/utils/upscaleRequest.ts` builds one request with each model's own names. **A run can cost more than before**, and matches the estimate. In Nodes, the default 4× is real now.
- **Paid twice (older bug):** after an error the app tried other versions of the request, and repeated it after a server error. Now it sends one request, repeated only when Replicate refuses it for rate limits (429). This applies to every Replicate model.
- **Limits:** Topaz Image is refused when it would return more than 268 megapixels, which the app cannot open. Each model has its largest factor, also in Nodes; there, Topaz Video takes a resolution instead of a scale.
- **Accepted:** a provider's page changed on purpose could move a price up to three times from the built-in one. Usage & Cost still records one rate per model (#75).
- **Disabled preview:** when a single frame cannot be enlarged as asked, "Render preview" says why.
- **Reviews:** Sol (three rounds), Neon, Security (Claude, `security-review` skill) and Security (Alt). No CRITICAL or HIGH left.
- **Tests:** `npm test` 2339: 2335 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA:** Personal - QA, packaged build, Electron under xvfb, no network, fake keys, nothing paid. PASS on prices by size and frame rate, warnings, typed rates, `upscale_estimate`, Nodes limits and test-mode jobs. Not tried: a real run, Settings > Models, and "price unknown" in the window (a file that cannot be read never gets that far). After QA, one line changed: the hint's hover gives the size reason even when keys are missing.

## 2026-12-27: #76, models that their provider removed

- **Removed:** Imagen 4 (Google, 2026-08-17); GPT Image 1.5, Seedance 1.5 Pro, RestoreFormer, GPT-5 Nano, DPT and MiDaS (Replicate); Qwen Image Max, Qwen Image 2.1, their Edit versions and Luma Ray 2 Reframe (fal). For Replicate and fal, the model's page answers 404; it was not checked with a real call. One table: `src/utils/removedModels.ts`.
- **What the user sees:** the pickers, Settings → Models and the agents' lists no longer offer them. A project that uses one keeps it, marked "removed" with the reason and what to use instead. Nothing moves it to another model. A request is refused before it is sent, and a node graph before its first paid step.
- **Replacements:** depth maps use Depth Anything V2, "2× frame rate" another RIFE, stems another Demucs (all on Replicate, with a fixed version). Text through Replicate uses Gemini 3 Pro only, with its own names for the instructions and limits. New node graphs and the AI Design canvas use Nano Banana 2. "Regenerate with Angle" uses Qwen Multi-Angle on Replicate, and its button says so.
- **Gone:** the "Generate Image (Imagen)" effect. The Reframe tool of Compositing says why it cannot run.
- **Paid once:** text through Replicate no longer repeats a request under other names, and the script writer and the 3D director no longer ask the same model twice after an error.
- **Safety:** a result address from Replicate must be `https`.
- **New issue:** #88, other Replicate models that are not official are called without a version and may fail.
- **Reviews:** Sol (three rounds), Neon, Security (Claude, `security-review` skill) and Security (Alt). No CRITICAL or HIGH left.
- **Tests:** `npm test` 2346: 2342 pass, 0 fail, 4 skipped; `tsc` clean. The new tests of the services fail on the old code.
- **QA:** Personal - QA, packaged build, Electron under xvfb, no network, fake keys, nothing paid. PASS on pickers, saved choices, refusals without a request, new defaults, effects, the angle button and old projects' rates. Its partial point was fixed afterwards, with a test: `image_gen_set` and `video_gen_set` now give the reason. Two texts too: no generic advice after a refusal, and one name for Qwen Image 2.1. The `https` check of results came after the QA package and has unit tests only. Not tried: a real call to the replacements, Marketing's Generate, the Storyboard model picker.
- **Known, not changed:** "Generate all shots" and "Film all" say that a model is removed only after the review window is accepted (nothing is sent or paid).

## 2026-12-27: #75, Usage & Cost keeps what each generation cost

- **Saved amount:** each generation saves its estimated price and the day that price was read (`usd`, `priceDate`). A price that changes later no longer changes past spending.
- **Which price (`src/utils/usagePrice.ts`):** first a rate the user typed, then the provider's price for that very request (size, references, upscale output: `listed`, given by the services), then the model's rate or its provider's average. A typed image rate follows the size, as in the Images window.
- **Unknown price:** a generation without a rate says "Unknown price" and is left out of the total, with a note. Before, it counted as $0.
- **Older records:** still at today's rate, marked "approx.", because their amount was never saved.
- **Recalculate:** a button on a line whose saved amounts differ from today's rate, with Undo for the last one. A price of a given size only changes if the user typed a rate.
- **Invoice and JSON:** same amounts and notes as the screen. The invoice escapes every text and amount of the project (a currency could carry a script, an older bug) and its window runs no scripts. The Requests report escapes its shots.
- **Paid files:** a failure while counting, or a video that never reports its length (now 30 s at most), no longer loses a file that is already paid.
- **Accepted:** Crystal Video in Nodes stays "Unknown price": its frame rate is not known there.
- **Project files:** opening a project now checks its cost settings (currency, exchange rate, fees, rates, line items) and usage records. Damaged ones are cleaned instead of breaking the screen.
- **New issues:** #89, settings of the print windows; #90, a damaged change request leaves the app stuck (older problem).
- **Reviews:** Sol (three rounds), Neon, Security (Claude, `security-review` skill applied by hand to the uncommitted diff) and Security (Alt). No CRITICAL. Every HIGH is fixed; the last fixes (30 s limit for a video's length, stricter cost settings, print windows) have tests or QA checks but no further review round.
- **Tests:** `npm test` 2370: 2366 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA:** Personal - QA, packaged builds, Electron under xvfb, no network, fake keys, nothing paid. PASS on saved amounts, Recalculate and Undo, invoice, JSON, Requests report, damaged projects, a 4K image, an upscaled frame and a video with a typed rate. On the last package: saved amounts and Recalculate, invoice, JSON, Requests report, damaged records and the 4K image. On the first package only: older records, "Unknown price" and exact prices. Not tried: a real paid run, a price that is slow or fails, and measuring in Nodes.
- **Known:** Recalculate on an "Unknown price" line uses the provider's average when there is one. The invoice shows the rate's label where the screen shows the model's name.

## 2026-12-27: upstream merged (Meshy 7.5)

- **From upstream (5 commits, up to `9fb4244`):** Meshy 7.5 image-to-3D through fal, in Set Design, Environments and the agents' tools; small documentation changes. No text conflicts.
- **Adapted to the fork:** its price ($1.20 with 2K textures) is read from fal's page on every start, like the others; checked against the real page. Upstream's new test expected calls through a public proxy, which the fork removed: it now expects the direct call to fal.
- **Tests:** `npm test` 2371: 2367 pass, 0 fail, 4 skipped; `tsc` clean; the app builds. No review agents and no QA for this merge. Not tried: a real Meshy run.
- **Known, not changed:** the 3D buttons (all engines) do not show a price before paying.

## 2026-12-27: #93, detached from upstream, baselines before the migration

- **Upstream:** the fork no longer merges `upstream/main`. Last commit taken: `9fb4244` (merge `46644b6`), tag `upstream-last-sync`. Licence, `NOTICE`, history and credit stay.
- **Baselines (`docs/plans/performance-baseline.md`):** tests, size and speed on a made-up project of 60 scenes and 300 shots, with budgets. The heaviest: a key in Filming's video prompt runs 1,089 components again and takes 38 ms; opening Storyboard takes 294 ms.
- **Tools:** `tests/fixtures/make-projects.mjs` (large, legacy, moved, pending; it refuses a folder that is not empty), `tests/e2e/lib.mjs` (starts the built app with its own home, no keys, no programs of the user and no network, not even local ports) and `npm run test:perf`.
- **Reviews:** Sol, Neon, Security (Claude, `security-review` applied by hand); Security (Alt) was stopped before its report, its questions were already covered. No CRITICAL. HIGH fixed: gaps of the network block (proxy, look-alike addresses, programs the app starts), the user's home on Windows (Linux only now), overwriting a project, a measurement that finished before Concept showed.
- **Tests:** 3 new tests for the fixtures. **QA:** PASS (speed run, the four projects open with their images, user folders untouched), on the version before the review fixes; afterwards the speed run was repeated.
- **Known:** the app asks Google Fonts and unsplash.com for a font and a picture on every start (blocked in the tests; removed in #94).

## 2026-12-27: #94, tests never leave the computer, and a smoke test of the whole app

- **Unit tests:** `npm test` (also in CI and in the release workflow) refuses every connection except to servers the test started itself, every DNS question and UDP packet, and every program except Node, ffmpeg, ffprobe and esbuild. An attempt fails the run, also when the code hides the error. The tests run with an empty home and without the user's keys, so a local agent has no sign-in to use (`tests/support/`).
- **Smoke test:** `npm run test:e2e`, a few seconds, also in CI: opens a project, edits it, generates an image with a made-up answer, saves, opens it again; no media file is copied or changed, one image is one request. It also opens the moved project and the one with paid tasks, and proves that requests outside are refused and fail the run.
- **Mistake of #93 corrected:** its block refused what the page asked but did not report it, because the app replaced the listener. Now a request is cancelled and written down before the app sees it. The speed run was repeated with it: nothing outside.
- **App start:** no more requests to Google Fonts and unsplash.com. Instrument Sans and IBM Plex Mono are bundled (OFL, licence in `vendor/fonts/LICENSE.txt`); the start screen keeps its gradient without the photo, and its heading can be read on the light theme (it was white on white).
- **Reviews:** Sol and Security (Claude, `security-review` applied by hand to the uncommitted diff), two rounds; Neon and Security (Alt), one. No CRITICAL; every HIGH fixed.
- **Tests:** `npm test` 2378: 2374 pass, 0 fail, 4 skipped; `tsc` clean. The smoke test fails on the old code because of the font and the photo.
- **QA:** Personal - QA, built app under xvfb: PASS on both test commands, no outside request, the guard, and the four projects; its one FAIL was the white heading, fixed afterwards and looked at again.
- **Known:** ffmpeg is only checked for addresses in its arguments; a worker thread with its own environment, a script the test writes, or `cmd` on Windows could still get around the block; in the E2E the programs the app starts are not watched (the home and `PATH` are empty). The public web pages (`portal.html`, landing pages) still load Google Fonts; they are not part of the desktop app's start.

## 2026-12-27: #95, a project keeps the fields this version does not know

- **Problem:** saving rebuilt `project.json` from a fixed list. A test that puts an unknown field in every record of a full project found 24 places that lost it.
- **Now:** unknown fields stay at every level through open, save, Save As and open again. The top level and `projectHub` go through `keptFields` (`src/utils/unknownFields.ts`); the readers of nested records keep the rest. A part of the app that is removed takes its field out of `PROJECT_FIELDS` in `projectService.ts` (the types ask for it) and its data stays in the project.
- **Shot numbers:** the highest number is also looked for in kept fields, the whole story bible, collaboration and module data, so a number that a removed part names is not used again.
- **Save As:** also copies the files that only Set Design or a kept field names. Set Design saved the full address of its models, which broke when the folder moved; it is a path of the project now.
- **#90:** damaged change requests, feedback, comments and tasks are read as text or 0 and stay; the project opens. Also when they come from a collaborator.
- **On purpose:** Save As does not take the cloud link of the original, unknown parts of it included. A take that waits to be read again keeps only its address and place.
- **Reviews:** Sol, Neon, Security (Claude, `security-review` applied by hand to the uncommitted diff) and Security (Alt). No CRITICAL. HIGH fixed: files left behind by Save As, a collaborator's audio clip that could name a file of the project, numbers inside known records, holes in unknown lists.
- **Found by the QA:** visiting Nodes lost the unknown data of its nodes and gave a graph without connections those of the example (`savedNodeGraph.ts`); the wave of a silent or very short sound was drawn with `NaN` (`waveformPeaks.ts`, older than this change). Both fixed.
- **Tests:** 9 new in `unknownFields.test.ts` and `waveformPeaks.test.ts`, and more in `sceneIdentity` and `audioReferences`; `npm test` 2389: 2385 pass, 0 fail, 4 skipped; `tsc` clean. The smoke test compares every field of the project after editing, looking at Edit and Nodes, and saving three times.
- **QA:** Personal - QA, built app under xvfb, two rounds: no field lost at any depth after visiting 12 workspaces, media unchanged, and a copy made with Save As opens without the original folder. The `NaN` was fixed after its second round; the smoke test covers it. Set Design cannot be looked at there (no WebGL).

## 2026-12-27: #96, a copy from before format 3, projects of a newer app are only read, and a visible notice (#84)

- **Format 3:** saves write `version: 3`. Before the first one over an older project, its bytes are kept in `project.pre-v3.backup.json`: once, before any file of the save, never rotated, written or deleted again. If it cannot be written, nothing is saved. When only `project.backup.json` can be read, the copy is of that one.
- **Newer projects:** `version` above 3 opens read-only, with a notice, and the header says so. The main process refuses every write into that folder except exports, so agents and pulls are covered too; an upload does not replace a newer copy in the cloud, and a pull does not bring one. The format is never taken back.
- **Previous save opened (#84):** a notice at the top says so until it is closed, and that the damaged file is `project.unreadable.json`. Before, the Library could repair the project first and the user never knew: now only opening it repairs it.
- **A disk that does not answer** is an error, no longer a damaged file: a good project could have been replaced by its backup.
- **The app's own files** (`project.json`, its copies, the pending tasks) cannot be written through a linked folder or another spelling of their name.
- **Known:** what is generated in a read-only project cannot be saved; the notice says it and leaving asks.
- **CI:** it had failed since #94 because Electron downloads its program the first time a test asks for it, and the tests have no network. It is installed before them now.
- **Reviews:** Reviewer (Sol) in two rounds, Reviewer (Neon), Security (Claude) with the `security-review` method applied by hand to the uncommitted diff (the skill only sees commits), and Security (Alt). No CRITICAL or HIGH left open, except the accepted limit above (results generated in a read-only project).
- **Tests:** `npm test` 2406: 2402 pass, 0 fail, 4 skipped; `tsc` clean; the smoke test (4 checks) passes on the final build and now covers the pre-v3 copy, a project of a newer version and a damaged one.
- **QA (end of Epic 1):** Personal - QA and a second one with Gemini 4 Neon, built app under xvfb; their scripts were run again on the final build with the same results. Known and not fixed: Scene Map, 3D Previs, World and Color stop with the `legacy` fixture, whose data for them is made up; #104 and #106 remove those workspaces. Set Design cannot be looked at there (no WebGL).

## 2026-12-27: #98, one sequence for every export

- **The model (`src/utils/sequence.ts`):** the timeline and a rough cut of filmed shots become the same tracks, clips and markers, in whole frames of a rational rate. FCPXML (#99), OTIO (#100) and the single MP4 (#108, #117) read it; it has no callers yet.
- **As the player shows it:** disabled clips, muted tracks and those next to a solo one are left out; on a video track the clip that starts later covers the one before, which is seen again when it ends; sounds that overlap go to tracks of their own; a speed ramp gets its average speed and is silent unless it follows the pitch. What a cut cannot say (effects, titles…) is listed in `notes`.
- **Files:** the one of the project comes first; outside it, the original before the copy made to play it. A missing file, one whose length cannot be measured, or a clip longer than its file refuses the export, with everything wrong in one message.
- **Limits:** a day, 10,000 clips, the rates editors read; names lose the characters XML forbids.
- **Decided:** the limit of 3 + 3 tracks belongs to the editor (#108), not to the model.
- **Reviews:** Sol two rounds, Neon, Security (Claude) with the `security-review` method by hand (the skill only sees commits), Security (Alt) two rounds. All HIGH fixed: disabled clips, covered clips, rounding of parts and of the last frame, ramps, titles, proxy instead of the original, limits.
- **Tests:** 20 in `sequence.test.ts`; `npm test` 2426: 2422 pass, 0 fail, 4 skipped; `tsc` clean.
- **QA:** Personal - QA compared every frame of 14 timelines and rough cuts at five rates, with real files, against the rules of the player: 23/23, run again on the final code. A cut that falls between two frames may be one frame off.
- **The plan grew** while this was done: #124 to #128 are parts of the epics in progress and are done in their place (#92 is open again for #124); #129 to #144 are later epics.

## 2026-12-27: #99, FCPXML 1.10 for DaVinci Resolve

- **The file:** `buildFcpxml` writes the sequence of #98: the lowest video track is the storyline with gaps, the others hang from it on lanes; files in `media-rep`; every time a fraction of whole frames; volume, constant speed, markers, the timecode of camera files (drop frame too).
- **Measured, not guessed:** `electron/media-facts.js` reads length, size, rate, sound and timecode from `ffmpeg -i` (the app has no ffprobe). Only formats of a single file, so a playlist cannot lead anywhere, and only ffmpeg's own lines, so a comment inside a file cannot fake them. A shot of the rough cut is as long as its picture, not as the sound that outlasts it.
- **Rates:** 23.976, 29.97 and 59.94 can be chosen and are kept (they were rounded to whole ones). Renders use 24000/1001 and so on; timecode at them counts without leaving numbers out.
- **Project folder there:** a field of the Export page for a Resolve on another computer, a network share or outside a container. It belongs to one project, the note of the export names it, and agents cannot set it.
- **Rough cut (Project Hub):** in the order of the screen, at the rate and size most takes have; a shot being filmed again is left out.
- **Agents:** `export_ai_interchange` writes nothing when another project was opened while files were measured.
- **Not certain:** Apple does not say where the clock of a time map starts for a file with timecode; it starts at 0 here, as in Apple's example. To check in a real Resolve.
- **Found and left for later:** #145 (the render gives files of the project to ffmpeg without those limits) and #146 (Premiere does not read the XML offered for it).
- **Reviews:** Sol three rounds, Neon, Security (Claude) with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt) two rounds. All CRITICAL and HIGH fixed. Accepted: an agent that exports sees the addresses of the clips, which it already sees in the media list.
- **Tests:** 21 more; `npm test` 2447: 2443 pass, 0 fail, 4 skipped; `tsc` clean; smoke test passes. 11 files at five rates are valid against Apple's DTD (not in the repo; the CI part is #101).
- **QA:** Personal - QA, built app under xvfb, two rounds: export at 23.976, 24, 25 and 29.97, a real 29.97 render (240 frames at 30000/1001), rough cut, folder there, cancel. The last fixes (end of a time map, timecode at 29.97, ties, picture length by its times) came after it and are covered by tests and the smoke test.

## 2026-12-27: #100, OpenTimelineIO that Resolve reads, both ways

- **Out:** `buildOpenTimelineIO` writes the sequence of #98 as the official library does since 0.15 (`Clip.2`, `media_references`). What a clip reads is told in the file's own rate and timecode, by which editors find it; lengths in the rate of the sequence. Speed as `LinearTimeWarp`, markers with their colour, and the sound of videos on tracks of their own. The format has no volumes: the note of the export says so.
- **In:** several media per clip, timecode, nested parts, tracks and films that show only a part of themselves, what is off there (muted or disabled here), markers, slowed clips. One address per file, so media already in the bin is reused.
- **Heard once:** the sound track of our own videos is left out while it says the same as its picture. Once changed or removed there, it is the picture that becomes silent. A video of another program whose sound has its own track is silent too.
- **Limits:** 50 MB, a day, 10,000 clips, only files of a disk; the app asks about files outside the project before a save copies them (#78).
- **Reviews:** Sol four rounds, Neon, Security (Claude) with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt) three rounds. All HIGH and MEDIUM fixed: a small file that could freeze the app, ids like "constructor", doubled or lost sound, tracks that were off and came back on.
- **Tests:** `npm test` 2461: 2457 pass, 0 fail, 4 skipped; `tsc` clean. Read back by the official library at five rates, the same pictures as the FCPXML and the MP4 (that suite is #101).
- **QA:** Personal - QA, built app under xvfb, two rounds: export at 24 and 29.97, folder there, import with Replace and Append, a file of the official library, a sound removed there, tracks and clips that are off, a file outside the project, broken files. The last comparison of volumes and file starts came after it and is covered by tests.

## 2026-12-27: #101, the exports checked without DaVinci Resolve

- **One film, every way out:** `tests/fixtures/same-film.mjs` makes three tracks of pictures and three of sounds, with gaps, trims, a still, a clip at 2x, one that covers another and one that is off. Every picture has its number drawn in bars and every sound its own tone, so a render tells where each came from.
- **`npm run test:handoff`** (about 5 s, no network): at 23.976, 24, 25, 29.97 and 30, FCPXML against Apple's DTD, OTIO with the official library, MP4 picture by picture and beep by beep. Lengths and timecodes against ffprobe; every address whole and of a file that exists, for Linux, Windows, a network share and a container. `npm run test:handoff:tools` prepares the readers once in `.venv-handoff`; everything it brings is checked by hash. A CI job runs both; only the DTD is cached.
- **It found real faults in the render, fixed here:** at 23.976 and 29.97 a clip at 2x was a picture ahead; a trim could lose its first picture; a cut inside a picture (24 fps file in a 30 fps film) started with the next one. The render now reads each source time as the player does.
- **Reviews:** Sol five rounds, Neon, Security (Claude) with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt). They found that a first version of the fix lost a picture in files that count whole frames and on speed ramps, and that the suite did not look at the sound tracks of OTIO: all closed, and the suite was seen to fail with each fault put back.
- **Not covered:** a real DaVinci Resolve. That is for the test plan of the user.

## 2026-12-27: #125, the player shows what the exports say

- **`tests/e2e/parity.mjs`** (part of `npm run test:e2e`) opens the same film in the built app and walks through it with the arrow key: the 150 pictures on the canvas are those of the FCPXML, the OTIO and the MP4.
- **Fault found and fixed:** a stopped video often showed the picture before the right one, because the browser cuts times down to microseconds. The player now asks for a time a millisecond inside the picture (`stillTimeOf`), and asks once for each step, also for the steps of a slowed clip that are shorter than a picture.
- **The timecode** names the picture on screen: with the playhead between two frames it rounded up and named the next one.
- **At 24 fps:** the player steps at 24 for every project. The other rates are compared between FCPXML, OTIO and MP4.
- **Reviews:** with those of #101; Sol also found a stopped player that would seek for ever when two clips share a file at different times.
- **Tests:** `npm test` 2471: 2467 pass, 0 fail, 4 skipped; `tsc` clean; E2E 5/5.
- **QA (#101 and #125):** Personal - QA: both suites; a real render of the film, 150 of 150 pictures and sound in step; 298 steps and a clip at 0.25x right; no seeking while stopped. The timecode came from its report and is covered by a test.

## 2026-12-27: #124, everything for $0 (mock mode)

- **`PROVIDER_MODE=mock|mixed|live`** and `LIVE_ROUTE_ALLOWLIST`: a ceiling where the app is started; Settings -> Startup & assistant can only choose something safer, from the next start. A value or a file that is not understood counts as mock. Guide: `docs/MOCK_MODE.md`, code: `electron/mock/`.
- **How:** main answers every https request of the windows itself (`session.protocol.handle`), and its own `fetch` the same way. fal, Runway, Gemini, Replicate, BytePlus, xAI and ElevenLabs are known; the rest gets a 501. A job is all in its id, so it can be collected after a restart. Local agents, Midjourney, NotebookLM and AI servers of the network are off.
- **Never silently in a real cut:** the media says MOCK in the picture and in the file; the header says the mode; every export of a cut with such a file warns, in the live mode too.
- **Tags** in a prompt: `[[mock:ambiguous]]`, `[[mock:slow]]`, `[[mock:slow=20]]`, `[[mock:fail=moderation|quota|server]]`.
- **Electron:** `webRequest` also sees the requests that `protocol.handle` answers, so the network block of the E2E lets them pass and only counts what is really sent (`answersItself` in `tests/e2e/lib.mjs`); a check proves that it still finds one.
- **Reviews:** Sol two rounds, Neon, Security (Claude) two rounds with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt). Fixed: a damaged settings file that started in live, ways round the list of routes in mixed, NotebookLM still running, sizes and queues without limit, media without its mark, wrong answer shapes. The last fixes (queue, usage of collected jobs, Gemini routes, waiting before an export) are covered by tests and were not reviewed again.
- **Tests:** `npm test` 2490: 2486 pass, 0 fail, 4 skipped; `tsc` clean; E2E 9/9 with `tests/e2e/mock.mjs`; `npm run test:handoff` passes.
- **QA:** Personal - QA: mode, Filming, Settings, tags, exports and a real local render pass. Found outside this change: #147 (a fal job refused at its result stays "not collected"), fal does not say that a lost request may have started (#127), and Scene Map fails with the `legacy` fixture (it goes away in #106).

## 2026-12-27: #103, one page and one user

- **Gone (about 35,000 lines):** the v1 tree in the root, `api/`, `server/`, `packages/`, the marketing, portal, legal, embed and lab pages, login, trial, hosted credits, Stripe, Supabase, the key proxy, team sessions (Yjs), presence and locks, `ScriptWorkspace`. `studio.html` is now `index.html`, the only page.
- **Kept:** profiles, Usage & Costs, and Cloud Sync, which has a page of its own. The people, chat and links of an old project are not shown any more, but every save keeps them (E2E).
- **Fault found by both security reviews, older than this change, fixed here:** a pending task in a project from somebody else could name any address, and Collect sent the user's fal, Replicate or Higgsfield key there. `src/utils/providerJobUrl.ts` only takes the provider's own host; for anything else the address is made from the job's id. The same for addresses in answers, MAGI-2 and MachGen.
- **Runway in a browser:** only under `npm run dev`; a built page says so and sends nothing.
- **Cloud apps registered with `…/studio.html`** must register the new address, shown in Settings -> Cloud.
- **Reviews:** Neon, Sol, Security (Claude) with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt).
- **Tests:** `npm test` 2483: 2479 pass, 0 fail, 4 skipped; `tsc` clean; E2E 10/10, one of them the build in a window without the bridge, straight into the studio.
- **QA:** Personal - QA: start, menu, every sidebar entry in three modes, Usage & Costs, Cloud Sync, the seven phases, a take in mock, old collaboration data kept, a hostile job address never asked. Mock work adds nothing to Usage & Costs, as written in `docs/MOCK_MODE.md`.

## 2026-12-28: #105, no compositing

- **Gone (about 31,000 lines):** the Composite page with its Fusion, After Effects and Nuke views, the relight panel, the node studio, CorridorKey, surface maps, the OpenEXR decoder, their IPC and MCP tools, the Nuke tutorial, and the packages `onnxruntime-web` and `react-markdown`. It goes before #104 because its views were built on `src/fx`.
- **Kept:** compositions saved in a project (`moduleExtras`), on every save. An EXR of an old project shows "EXR" in place of a picture; FFmpeg exports still read it, and the browser exports refuse it by name instead of leaving it out.
- **Page keys:** the bar, `Ctrl/⌘ + Shift + number` and the plain number now follow one list (`postPageForKey`), by key position, so they work on every keyboard.
- **Player:** a picture that could not be read made every draw fail when the clip had a LUT; it is left out now.
- **Reviews:** Neon, Sol, Security (Claude) with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt).
- **Tests:** `npm test` 2352: 2348 pass, 0 fail, 4 skipped; `tsc` clean; E2E 10/10, now with the page keys; `npm run test:handoff` passes.
- **QA:** Personal - QA: no way in is left, an EXR in the bin, on the timeline and in an MP4 export, compositions kept byte for byte, the other pages open. It also saw the shifted page keys and the missing EXR label in the Library; both were fixed after its round, the keys with a test.

### CI after #103 and #105: the icon check is gone

CI failed on `c46f236` and `e5bd69f` at "Icon check": `scripts/check-icons.mjs` read `components/icons.tsx`, a file of the v1 tree deleted in #103, and the local checks did not run it. The script only listed the icons v1 needed, and the type check already finds a missing icon, so the script, its npm command and its steps in CI, the two release workflows and the docs were removed.

## 2026-12-28: #106, no 3D

- **Gone (about 35,000 lines):** the Set Design, Scene Map, 3D Previs and World pages, their MCP tools and IPC, image-to-3D (Hunyuan3D, Trellis, Rodin, Meshy), World Labs, the 3D libraries, the 360 effect, viewer and metadata tool, and the package `three`. The HDRI and lookdev packs of the Library went with them; the Unsplash presets and imported packs stay.
- **Kept:** the coverage angles of a location and the choice of the view by the shot's yaw (`src/utils/environmentAngles.ts`). `setDesign`, `sceneMap`, `previs` and `worldGen` of old projects are fields the app does not know any more: every save writes them back as they were, their shot numbers are not given again, and Save As copies the files they name, also those only a location names. A clip with the old 360 effect plays without it.
- **Old node graphs** with Rodin 3D say that it was removed (`removedModels.ts`).
- **Settings** names the saved keys of removed services and removes them when asked; the app does not delete them on its own.
- **Moved:** `checkUrl` (public https only) from the 3D download file to `electron/local-ai-utils.js`, with its tests. The model downloads use it.
- **Reviews:** Neon; Security (Claude), with the `security-review` method by hand on the uncommitted diff; Security (Alt). Sol had no allowance left. No critical or high findings. Fixed: a malformed redirect left a model download waiting until a restart; Save As read one file many times if its path was written in several ways, and failed on a very deep field; files that only a location names were not copied; leftovers.
- **Tests:** `npm test` 2175: 2171 pass, 0 fail, 4 skipped; `tsc` clean; E2E 10/10, with the 3D fields of the old project kept; `npm run test:handoff` passes.
- **QA:** Personal - QA: no way in is left, Settings, Generate Angles in mock, the old project through save, Save As and reopen, a clip with the old 360 effect played and exported, the old node graph, the Library packs. Not confirmed in the app: which angle a turned shot takes (unit tests only); it goes to the QA of the epic.

## 2026-12-28: #107, no Photo, Design, Sound, Nodes, Avatar, Microdrama, Analysis or Research page

- **Gone (about 43,000 lines):** those pages with their MCP tools, the Midjourney browser agent, the MCP client that only NotebookLM used, Sonauto, Sonilo, fal's audio tools (SAM Audio, Mirelo), local audio mastering and remastering with their Python scripts, the knowledge graph, the Edit effects that needed an avatar, and the package `reactflow`. Brave web research has no page any more; the Studio Agent can still use it. The 9:16 microdrama format of Project -> Script stays.
- **Kept:** `avatars`, `nodeGraph`, `designCanvas` and the mix of the Sound page (`moduleExtras.soundMix`) are written back by every save, and Save As copies the files they name.
- **Changed for the user:** an export no longer applies a mix of the Sound page; it uses the clip volumes and the mute and solo of the tracks, and the Export page says so when the project has such a mix. A project or preference that names Midjourney keeps it, marked as removed; nothing is sent. A removed page chosen to open on launch falls back to the Project Hub.
- **Midjourney:** the sign-in and cache of its window are cleared at the start. The captures it made of its window stay in `userData/midjourney`; the app no longer lets agents open them without a question.
- **Reviews:** Neon; Security (Claude), with the `security-review` method by hand on the uncommitted diff (the skill only sees commits); Security (Alt). Sol had no allowance left. No critical or high findings. Fixed: Storyboard "Generate All" asked for a confirmation for a removed model, the captures folder, the cache, paths with `\\` or `:` in Save As, dead model ids and prices, texts that still offered removed audio tools. Save As reads every file into memory at once: written down in #148.
- **Tests:** `npm test` 1899: 1895 pass, 0 fail, 4 skipped (the rest went with the removed parts); `tsc` clean; E2E 10/10; `npm run test:handoff` passes; `npm audit` 0.
- **QA:** Personal - QA, two rounds: no way in is left in the three modes, old project through save and Save As, saved choices of removed things, the retired keys, Library, inpaint and relight of a shot, and a local export where the muted track is silent (measured). Found and fixed: the notice about the Sound page mix was cut off; the smoke E2E now checks that all of it shows. Not covered: "Restore to shot" in the Library.

## 2026-12-28: #104, no GPU effects, OpenFX, Color or Plugins page

- **Gone (about 41,000 lines):** the GPU effects engine (`src/fx`), the native OpenFX host, the effect bake before an export, the Color and Plugins pages with the GitHub plugin installer, the film LUT files, their MCP tools (`fx_`, `ofx_`, `color_`) and IPC, the AI colour and audio-cue functions, and the grain of Upscale. Upscale keeps Sharpen.
- **Moved:** keyframes and clip animation to `src/playback/`, their controls to `src/workspaces/edit-pro/`. Only clip properties can be animated now.
- **Kept:** clip looks (brightness, contrast, built-in and custom LUTs, CSS effects) play and export as before; #108 decides what stays in Edit. A grade made with the wheels of the Color page still shows, because it was saved as a custom LUT; the FFmpeg export refuses a clip with a custom LUT and says so, as it did before this change.
- **Changed for the user:** clips of old projects with GPU effects play and export without them. The timeline marks them ("GPU 1 off"), the Export page says how many there are, and `export_estimate` and `export_queue_render_all` tell an agent which. `fxStack` stays in the project (`src/utils/removedEffects.ts`).
- **Render cache:** `fxStack` is no longer part of the key of a section, so a section cached with the effects is rendered again.
- **Reviews:** Neon, Sol, Security (Claude) with the `security-review` method by hand on the uncommitted diff (the skill only sees commits), Security (Alt). One high finding, from Sol: the old cached sections would still have played with the effects. Fixed with a test and confirmed by Sol. Also fixed: agents were not told about the effects left out, the effects were counted twice on every draw, leftovers in the README and comments. Not done: the macOS build still allows third-party libraries (`disable-library-validation`); it needs a signed build to test, and the desktop app goes away in #123.
- **Tests:** `npm test` 1635: 1632 pass, 0 fail, 3 skipped (the rest went with the removed parts); `tsc` clean; E2E 10/10; `npm run test:handoff` passes; `npm audit` 0.
- **QA:** Personal - QA: no way in is left, old effects in three shapes through save, Save As and reopen, keyframes and CSS effects in Edit, Upscale in mock, playback and render cache, the Local AI page in both themes. It found that a clip with brightness exports lighter than its preview, and that a custom LUT cannot be exported with FFmpeg. Both are older than this change (that code is untouched); #108 takes the colour controls out of Edit and decides it.

## 2026-12-28: #108, Edit is a basic timeline and Deliver makes one MP4

- **Gone (about 45,000 lines):** the Import and Trim pages, Auto-Cut, the media bins, the inspector with effects, colour, titles, transitions, keyframes, speed ramps and blend modes, the render cache of the player, the list of exports with several formats and destinations, the GPU encoders, the image editor window, their MCP tools and IPC, about 2,000 lines of `index.css`, and the packages `fluent-ffmpeg` and `font-list`.
- **New:** one model of a clip (`src/playback/basicClip.ts`) for the player, the MP4 and the files for Resolve. Before, each had its own, and they disagreed: brightness was added in one and multiplied in the other, and FFmpeg refused some old clips. The timeline edits are pure functions (`src/utils/basicTimeline.ts`) that the page and the MCP tools share.
- **Kept:** 3 video + 3 audio tracks, cut, trim, move, close gap, volume of clips and tracks, markers, snapping, Save Frame, Replace on timeline, one MP4 (`electron/film-export.js`, frame-exact, no black frames at cuts), and the `.fcpxml` and `.otio` files for Resolve.
- **Changed for the user:**
  - Files are imported in the Library, which also has "Add to timeline" and "Add to this project".
  - An old project opens with all its tracks. Its looks, titles, transitions, keyframes and ramps are not shown or exported; they stay in `project.json`, and Edit and Deliver say how many there are. A ramp plays at its average speed.
  - The MP4 and the files for Resolve go to `exports/` in the project. No other folder can be chosen.
  - A drag snaps to whole frames.
- **Left on disk, not deleted:** `userData/media-cache/render-cache`, `optimized-media`, and a few localStorage keys of the old pages.
- **CI guard:** `localOnly.test.ts` refuses new imports, page ids, preload names and packages of the removed parts.
- **Found on the way:** a file downloaded from the page with accents in its name was called "download" when the computer's locale is not UTF-8. The files for Resolve are now written by the main process.
- **Undo:** clips and tracks are one undo step (`src/utils/timelineHistory.ts`), so a clip never comes back without its track. An undone `.otio` import brings the markers of before back. The switches and volume of a track and single markers are not undo steps, as before.
- **Reviews:** Neon, Sol (three passes), Security (Claude) with the `security-review` method by hand on the uncommitted diff (two passes), Security (Alt). No critical finding. Fixed, with tests where they can be tested:
  - FFmpeg opened playlists and lists of files, which could lead to any file or computer: it now reads only plain media files (`onlyFile` in `electron/media-facts.js`), for the film, the inspection and the playback copies. The file a Library item came from (`originUrl`) is no longer exported in its place.
  - A film has at most 24 hours and 1,000 clips, enlarged pictures are cut to the frame first, and an export stops when its page is gone.
  - Held last pictures showed more of the file after a cut or a trim; one-frame cuts were refused; Cut could take another clip when the selected one was locked; a drag went on after its track was locked.
  - Two clips of one video at the same time shared a player in the monitor.
  - An import that ends after another project was opened is not added there. A file imported in this session is exported without reopening the project.
  - Agents: `export_get` shows nothing of another project, `media_import` takes only files, data and public https addresses, and texts hidden in number fields are not passed on.
- **Tests:** `npm test` 1462: 1460 pass, 0 fail, 2 skipped (the rest went with the removed parts); `tsc` clean; E2E green, with a new one for Edit and Deliver (`tests/e2e/edit.mjs`); `npm run test:handoff` 60 checks; `npm audit` 0.
- **QA:** Personal - QA: no way in is left, every edit of the page, the monitor with two clips of one video, an old project with 5 video tracks and every retired field through save, Save As and reopen, the MP4 at 24, 25 and 29.97 (150 of 150 pictures), vertical, cancel, missing files, MCP tools, both themes. It reported an import that leaked into another project; that was its script, which had opened the first project again. Repeated with a slow file: nothing leaks. Not covered: Filming's timeline buttons with real takes and black at real gaps; both go to the double QA of Epic 3.
- **Not done:** a held picture is refused by the `.fcpxml` and `.otio` exports when it is longer than its file, with a message that says so.

## 2026-12-28: #110, one client for the backend and its contract

First issue of Epic 4 (#109). No change for the user, except the two fixes below.

- **Before:** about 30 files of the page called `window.electron` directly, each with its own types and its own way to clean Electron's error text.
- **Client:** `src/backend/client.ts` (`backend()`) has the types and is what the page uses. `src/backend/electronAdapter.ts` is the only file that names the bridge (a test checks it). `src/electron.d.ts` is gone.
- **Contract:** `docs/openapi/studio-backend.yaml` (OpenAPI 3.1) has every operation and event of the bridge, plus those planned for #116-#120 (`x-planned`): the session of the page, approved folders, media with Range, consent questions that an agent cannot answer, keys on the server, paid work with a `jobId` and `GET /jobs/{jobId}`.
- **Shared tests:** `testBackendContract` (`src/backend/backendContract.ts`) checks every request, answer and event against the YAML; a field that the contract does not name is an error. It runs over the real `main.js` and `preload.js` with a stand-in for Electron (`tests/support/electron-main.cjs`), and #116 runs the same tests over HTTP.
- **Fixed on the way:** a file whose length is not known (an image, a video that cannot be measured) no longer gets 5 seconds as if it was measured. A model file asked for again while it downloads (after a reload of the window) was counted as finished; now both wait for the same download, and a cancel before the server answers works.
- **Removed:** `permissionPolicy` of the local agents, which nothing used.
- **Reviews:** Neon, Sol, Security (Claude) with the `security-review` method by hand on the uncommitted diff, Security (Alt). No critical finding. The high ones were about the contract (security of the future server, agent events, what a repeated `jobId` answers) and are in it now.
- **Tests:** `npm test` 1480: 1478 pass, 0 fail, 2 skipped; `tsc` clean; E2E (smoke, edit, parity, mock) and the 60 handoff checks green.

### Second QA of Epic 3 (#102)

Personal - QA and a second QA with Gemini 4 Neon (medium), both on the finished epic: every page in every mode and theme, a small film in mock mode from Filming to the MP4, 150 of 150 pictures at 24 and 29.97 with a real gap (exactly 24 black frames), one undo after an `.otio` import, an old project with every retired field through save, Save As and reopen, and the Library with folders, tags, archive and restore. All passed. What they found was visual (Cloud Sync and Outfits in the light theme, the AI Tools button over Upscale) and is fixed in 29a1f63.

## 2026-12-28: #111, a file of a project is its folder and its path

- **Why:** a file played from the future local server (`http://127.0.0.1…`) looked like a download to the save, which would have copied every take again as `v2`. This issue had to be done before any save over HTTP.
- **How:** the page keeps the address that plays. `src/utils/fileUrl.ts` knows which folder each served address stands for (`serveFolder`, `fileAddress`, `playbackAddress`). `loadProjectFromFolder` gives played addresses at its very end and `saveProjectToFolder` turns them back at its very start, so the save itself is the same as before. Whatever judges or compares an address uses `fileAddress`. In the desktop app nothing is served, and nothing changes.
- **For #116:** the backend gives `mediaRoot` and, for each project, a random `projectId` that is the same for a folder until the server stops. It reads its own media addresses in what it is sent as the files they stand for, and refuses an id it does not know.
- **Never downloaded:** an address of the app's own server, however it is written. One of an earlier start is reported as a file that cannot be read.
- **Reviews:** Neon, Sol, Security (Claude) with the `security-review` method by hand on the uncommitted diff, Security (Alt). All four found the same serious problem: with two projects served, the lists of files outside the project (#78, #80, #82) compared one form of an address with the other, so a timeline or a project from someone else could have taken a file of the other project without a question. Those lists now hold only the address on the disk. Also fixed: an agent that names a file by its played address is asked about it, two records of one file are never merged, an export after Save As uses the copy, image history, storyboard PDF, spoken lines, network shares, and two spellings of one Windows folder.
- **Tests:** `src/services/projectServiceServed.test.ts` runs over the real main process: for three fixture projects, two loads and four saves write 0 bytes of media from the disk and from the server, with no request, and give the same `project.json`. `npm test` 1496: 1494 pass, 0 fail, 2 skipped; `tsc` clean; E2E and the 60 handoff checks green.

## 2026-12-28: #112, the state of the app does not need a page

- **Before:** `App.tsx` and `ProjectHubWorkspace.tsx` held all the state and the work in React hooks: every keystroke rendered both, and nothing could be tested without a page (8 tests read the source text instead).
- **How:** a small store of our own (`src/state/`, no new package). A component (`observer`) renders again only when a value it read changes; `derived` values are calculated again only when needed; `rememberStart()` keeps the project and settings a long task started with. The open project is in `src/project/`, the window and the agents' tools in `src/app/`, Project Hub in `src/hub/`, one file per job. `App.tsx` has 168 lines and `ProjectHubWorkspace.tsx` 358; they only draw.
- **Measured (large fixture, components drawn per keystroke):** logline 92 to 49, script 155 to 98, video prompt 1048 to 52. An edit of one shot leaves the other cards as they are (tested).
- **For the user:** nothing changes in how it looks. Leaving Project Hub still closes its windows. A paid step that is ready after the user went to another page now asks there (before, it was cancelled without a word), with the focus on Cancel.
- **Fixed with it (from the reviews):**
  - What Project Hub knew of one project (Director Pass, Script Doctor, open windows, "don't ask again") is cleared the moment another one is opened, also with no page. Before, applying a proposal could write it into the other project.
  - A shot still being prepared when another project is opened is not paid for. A take, a voiceover, a script or a moodboard that arrives late is not written into the other project.
  - A save that asks about takes it cannot read no longer blocks every later save when another project is opened: those takes stay pending, nothing is removed.
  - Playing the timeline no longer draws the header on every frame. Typing in a script compares only the scene that changed.
  - Errors shown in Project Hub hide keys.
- **Reviews:** Neon (both halves; Sol had no quota left), Security (Claude) with the `security-review` method by hand on the uncommitted diff, Security (Alt), and a second look at the fixes by Neon and Security (Claude). What is older than this issue went to #113 (locks shared by all projects, agents' images without the double-pay guard) and #148.
- **Second round of the reviews:** messages, errors and loading states of work that ends late stay out of the project opened meanwhile (`messagesOfProject()`); files read right before a paid request are checked again; "don't ask again" is remembered only for saved projects (unsaved ones shared one name); preferences are not overwritten with defaults for a moment on start; letting go of Space over a new review does not press its pay button.
- **QA:** Personal - QA compared it with the previous build in mock mode: pages, phases, typing, save, Save As, preferences per project, reviews, a switch in the middle of a generation, 200 agent tools and the outfit buttons for minors. It found one difference, a review left open over another page, fixed and now checked by the E2E, together with the unreadable take, which it had not covered. Not covered by it: how smooth the player is, and the price notice (not shown in mock mode).
- **Tests:** the source-text tests are now behaviour tests over the real app without a page (`tests/support/headless-app.mjs`, `headlessApp.test.ts`, `paidImageReviews.test.ts`, `shotWork.test.ts`). `npm test` 1548: 1546 pass, 0 fail, 2 skipped; `tsc` clean; E2E (smoke, edit, parity, mock, with a new check of the paid windows) and the 60 handoff checks green.

## 2026-12-28: #113, one place that says what each model is sent, and one door before paying

- **Why:** the same list of models was written seven times (Storyboard, Concept, Marketing, edits, the Images page, Filming, the Video page). A change in a provider had to be found in all of them.
- **How:** `src/services/imageGenerationDispatch.ts` and `videoGenerationDispatch.ts`. A page makes a job (model, text, images already cut to what the review shows) and the dispatch sends it. The Images and Video pages turn their controls into a job in `imageGen/imageJob.ts` and `videoGen/videoJob.ts`. ComfyUI stays in the Images page: its graph is not a list of models.
- **Proof that nothing changed:** `tests/support/provider-requests.mjs` ran the old code and wrote down 2,838 requests (every model, from every page, with several looks). `generationDispatch.test.ts` makes them again and compares. A provider that changes on purpose: `RECORD_PROVIDER_REQUESTS=1`, then read the diff. ComfyUI graphs are kept as a hash.
- **One door:** `reviewGate` (`src/hub/reviewGate.ts`). A step asks and waits; it gets what was approved, or nothing. "Don't ask again" and another project opened meanwhile are handled there, not in each caller.
- **Locks by project** (`src/utils/projectLocks.ts`): filming, a batch and sending to the timeline belong to the project they started in. The same shot number of another project is free, and going back to the first one finds its shot still held. Images are of one opening of the project, because their result is not kept after it is closed.
- **Agents:** the character sheet, an outfit and the angles of a location use the same keys as the buttons, so an agent and a click never pay for the same image twice.
- **From the reviews (Neon, Security Claude, Security Alt; Sol was out of allowance):** more ways to pay twice, most of them older than this issue, all closed with a test. The image of a shot, "Generate all" in Concept, all ages and one age, a set of outfits and one of them, and one more angle of a location now share their locks. A card made while the review of its batch is open is not made again. A base image still being read when another project opens is not sent.
- **Agents hear about their own work:** the tools read one "last error" shared by the whole app, so a click refused elsewhere made an agent believe its paid image had failed, and try again. That variable is gone: each step returns or throws its own result.
- **Model tables** have no prototype (`src/utils/modelTable.ts`): an id such as `toString` in a project file was taken for a model and uploaded the start frame to MachGen.
- **QA (mock mode):** Images, Video, every phase of Project Hub, the review window and two projects at once. It passed. A location showed 8 angles and 7 files: two test pictures were identical and the save keeps one file for both. A slow take whose project is closed is still lost, as before; #118 is for that.

## 2026-12-28: #114, Project Hub in small pieces, and typing that only draws the field

- **Files:** no file of `src/hub` is over about 800 lines (`fileSizes.test.ts` checks it). `StoryboardPhase` (2,024 lines), `FilmingPhase`, `ConceptPhase`, `ScriptPhase` and the character sheet are now small components in a folder each. A script over the TypeScript compiler did the cutting, so the moved code is the old one; each piece reads from the stores what it needs and most take only `shot`. A comparison of removed and added lines left only the changes made on purpose.
- **What tsc did not see:** a piece got a property called `ref`, which React 18 keeps for itself: the outfit card would have received nothing. It is called `character`.
- **Phases come in their own files** (`phasePages.ts`), read half a second after the first one is shown. One already read is drawn without Suspense, which would paint a waiting page first.
- **Drafts:** `DraftTextarea` and `DraftInput` keep what is typed, and put it in the project after 300 ms, on blur or when they leave the page. The stores collect every draft before anything reads or changes them outside a render (`keepDraft`, `settleDrafts` in `store.ts`). So a save, an agent, a paid review or another project never sees an old text, and no caller has to remember it.
- **From the reviews (Neon, Sol, Security Claude, Security Alt):**
  - The undo of shots and references keeps its own copy outside the store. A take arriving while the user typed was calculated before the draft was collected, and erased the text. Neon and Security (Alt) both found it; every way of changing them now collects first (`sessionDrafts.test.ts`).
  - Work of a project already left collected the draft as if it were its own, and a text typed in the new project was dropped. Drafts are always put in the project of now.
  - A text that fails no longer stops the others. The lists of the character sheet (expressions, materials, angles, notes) are changed over what is there now: before, an upload ending while a label was typed took the label back.
- **Speed:** all the budgets of #93 are met for the first time; numbers and causes in `docs/plans/performance-baseline.md`.
- **A phase whose file cannot be read** used to take the whole app with it (Sol). `PhaseBoundary` now says so in its place. Its "Try again" did nothing at first: Chromium keeps a module that failed as failed until the window closes, so the retry asks for the same file with a query (`readAgain`, only for load errors and only inside the app's own folder, compared once resolved: both security reviews found "../" passing the first check). The E2E test found it (`tests/e2e/drafts.mjs`).
- **Also from the second reviews:** "Edit in Script" waits for the editor instead of a fixed time (`scriptEditor.ts`), and the paid variant buttons of products and objects read the text of now.
- **Known and left:** if Script cannot be opened and the user takes over 10 s to try again, it opens without going to the scene.
- **Checks:** 1,571 tests pass and 2 are skipped; E2E, handoff and the budgets pass; Personal - QA: PASS on every page, compared with the build before.

## 2026-12-28: #126, one entry per video model

- **Before:** a new video model meant changing 6 to 8 files: two lists of options, lengths, ratios, prices, hosts, flags, the request, and ids compared one by one across the pages. The lists had drifted: Filming called Kling 2.5 Turbo Pro "Kling 2.6 Turbo Pro", and the Video page offered an end frame for a model filmed from text.
- **How:** `src/services/videoModelSpecs.ts` has one typed entry per model that does not run on Runway (Runway's were already `RUNWAY_VIDEO_SPECS`), and `videoModels.ts` answers questions about them. Filming, the Video page (`videoPageModels.ts`), Auto, the hosts, Usage & Cost, Burst Frame and the request read it. `falVideoCatalog.ts` is gone. A model of fal, Higgsfield or Replicate with a normal body needs nothing but its entry; one with a body of its own also needs a function, and `tsc` asks for it. Images are not part of this.
- **Proof:** `videoModels.test.ts` adds two made-up models to that one file and finds them in both pages, the hosts, the prices, Burst Frame and the request. A copy of all the old tables (lists, flags, hosts under 24 sets of keys, prices, requests) was compared with the new ones. Of the 2,838 recorded requests, 7 changed, on purpose: the Video page sent an end frame it was not offering.
- **For the user:** one name per model on both pages, the name of the provider that runs it, a line in the Video picker saying what each model is good for, a motion reference card for MAGI-2, and a price for MiniMax H3 Reference ($0.06 per second at 768P), which had none.
- **From the reviews (Neon, Sol, Security Claude, Security Alt):**
  - A clean-up tool removed a value that looked unused in `getEffectiveCostRates`. It was what made the prices read after the start reach the estimates (both security reviews). Restored, now with `void` and a test.
  - An end frame left from another model was still read and announced in the prompt (Sol).
  - Filming accepted the Video page's name of a model until the last step, after paid text steps (Security Alt). It is refused first.
- **Not done, in #148:** Higgsfield has no price rows; the extra images of MiniMax H3 Reference; Auto in Filming does not count references. Auto's ranking and the readers of live prices stay in their own files.
- **Second look:** Neon and Security (Claude) checked the fixes, with no findings. Burst Frame took every new model for one of fal or MachGen (Neon): wrong key, wrong name, no price. Now it follows the entry.
- **Checks:** `npm test` 1580: 1578 pass, 0 fail, 2 skipped; `tsc` clean; E2E (smoke, mock, edit, parity, drafts) and the 60 handoff checks green. Personal - QA compared every model with the build before: PASS on the seven points. A take of MachGen could not be tried: the mock mode has no route for it.
- **Speed:** Storyboard → Filming is close to its budget of 100 ms. Over seven sessions the new build went over it four times in its slowest run (up to 127 ms), the old one once in six. The average of the medians is 89 against 88 ms, so no slowdown was measured, but there is no margin. The rest is well inside.

## 2026-12-28: #109, what the two QA runs of Epic 4 found

- **A list saved with another type stopped the project from opening** (second QA, HIGH): `imageVersionPaths: "x"` in one shot was enough. `withLists` (`savedLists.ts`) puts right the lists of shots, references and outfits when a project is opened: what is not a list is an empty one, and entries of another type go. Test in `openedProject.test.ts`, which fails with the old code.
- **Settings → Models:** the providers open with a click, and nothing said so. They have an arrow now.

## 2026-12-28: #116, the app in a browser, served by this computer

- **What it is:** `npm run server` starts `dist-server/main.js`, a Hono server on 127.0.0.1 that gives the page, the project files and the media. Same services as the desktop app: `electron/main.js` (about 1,000 lines) kept only windows and dialogs, and the rest is `electron/studio-services.js`, which both use. The page finds its backend by a `<meta>` that only the server writes (`httpAdapter.ts`), and the same contract tests run over HTTP.
- **Who may talk to it:** exact `Host`, same-origin `Sec-Fetch-Site`, exact `Origin`, a header another site cannot send, and a session in two parts that the start address gives once: a cookie, which is enough only to read media, and a key that the page sends (a browser gives the cookie to every port of 127.0.0.1). Projects only in the folders of `--root`, also after following links: not even a yes passes that. The questions of the desktop app are asked in the page that caused them, by the server; no tool of an agent can answer.
- **Media** by parts of 4 MiB: a browser has six connections for all its tabs, and paused players keep theirs. Slow answers free their connection too, and are fetched when an event says they are ready.
- **#87, the rest of it:** see the issue. New for the user: Settings → Startup lists the folders where the app saves without asking, and each can be removed.
- **Found on the way:** `.aivp-lock.json`, the note that a project is open in another window, was never written, because hidden files are private to the app. It works now, and the second window no longer writes over the first one's.
- **Grok on xAI** got the address of a file of this computer as its start image, which it cannot open. It is refused before anything is sent.
- **Two windows with the same project:** one that has it from before the other's save is refused ("saved in another window"), instead of erasing that save. The count goes by window id and real folder, is read before the file, and covers `project.json` written alone and the cloud pull.
- **The reviews** (two rounds, four reviewers) found that, the cookie, folders swapped or linked out of `--root` (models of the local AI, `conflicts/`, `exports/`), pipes that never end, and the start address in the list of programs. All fixed with tests.
- **Tests:** `server/studioServer.test.ts` (31), and the E2E tests of the desktop app now run in Chrome too (`E2E_BROWSER=1`): editing, saving, export, and the player picture by picture against the exports. `tests/e2e/server.mjs` has what only the browser version does.
- **Not yet:** providers and keys (#119), agents (#120). A file outside the project does not play in the browser until a save copies it in.
- **A last look (Sol), after the first commit:**
  - Two windows pulling two versions of one project from the cloud shared `.cloud-pull`, so one could get the media of the other. Each pull has its own folder now.
  - If `project.json` could not be written (a full disk), the new media stayed with the old project. They are taken out and the earlier ones go back; when one cannot, nothing goes on and every window has to open the project again before it saves.
  - A save that asked about a linked folder held the other windows of the project while it waited. It asks before its turn, and looks at the folders again in it.
  - Not changed: outside Linux, a program that swaps a folder for a link and back in the same instant can still get a file read. It has to run on this computer as the user, and can then read that file by itself.

- **What QA found in the browser version:** a job of a provider waited for ever, because the page may only talk to its server. Until #119 each provider says that it does not work there yet, and nothing is sent, in the mock mode too. The bottom of the side bar said "Saved" after a save that failed.

## 2026-12-28: #117, the files for DaVinci Resolve from the server

- **What it is:** `handoff.write` makes the FCPXML and the OTIO in one service (`electron/resolve-handoff.js`), for the desktop app, the browser and the agents' tool. It writes to `deliver/` in the project (it was `exports/`), each with a `.paths.json` next to it: each file the timeline uses, where it is in the project and where the computer with Resolve looks for it. No media is copied.
- The MP4, its progress and its cancel were already on the server since #116. It stays in `exports/`.
- **Tests:** `npm run test:handoff:server` starts the server and asks it for all the exports of the handoff suite (DTD 1.10, `opentimelineio`, `ffprobe`; 60 checks, five frame rates). CI runs it too. One contract test covers both backends.
- **From the reviews:** one list for each file, because the two formats can be made at different times for different computers (Sol); all the files are ready before the first one replaces an earlier one (Sol); the order of the formats is the one asked for (Neon); one at a time, stopped when its page closes, and nothing is measured before knowing that it can be written (Security Alt).

## 2026-12-28: #118, a restart or a closed tab never pays twice nor loses a paid task

- **What it is:** a record for each paid request (`electron/paid-jobs.js`, one file in `<data folder>/paid-jobs/`), written to the disk before it is sent and again when the provider gives its task id. `submitPaid` (`src/services/paidSubmit.ts`) is the only way to send paid work. It keeps no prompt, key, media or words of a provider.
- **Only a 4xx (not 408) means that nothing began.** Anything else is said ("it may have been charged") and never sent again by the app.
- **It was paying twice in some cases.** Gemini images and videos were sent again after a network error or a 5xx, up to five times. Eight Replicate models (Klein, Flux 2 Turbo, three Z-Image, Gen-4 Turbo, GPT Image 1.5, Veo) sent another form of the request after any error, also after a slow job or a failed download. Now another form goes only when Replicate refuses the first with 400 or 422 (`runFirstAccepted`). The tests fail with the old code.
- **fal images go through fal's queue** (`queue.fal.run`, same bodies), so they have an id and can be collected. Images has Collect for fal, Replicate and Runway; Storyboard, Concept and Filming say when something waits there.
- **The record is what counts until `taskEnded`.** Every end says it: delivered, collected, forgotten, failed. An earlier version trusted the project's own list once the task had been in it: three reviewers found ways to lose a task or to see it for ever.
- **Work that cannot be collected** (images of Higgsfield and MachGen, Veo, Omni, Runway speech and HDR, audio) keeps its id in the record. If the page goes away before its end, the project says so when it opens. A Collect for them can come with #127.
- **For #119:** `submitOnce(job, send)` does all of this on the server.
- **The second case of the issue** (Regenerate while an agent makes the same shot): the lock of the shot is taken before the review opens and held until the end, by the click and by the agent, so no hole was found. The tests of `shotWork` and `paidImageReviews` cover it.
- **A test that passed alone hung in the full run:** its child process called a server of its parent, and the network guard of the tests refuses that. It uses messages between processes now.
- **A result that arrives after its project was left** was lost without a word when the provider has no Collect (found by QA with a Gemini image). `forItsProject` (`src/services/paidMedia.ts`) wraps those functions now: the file is written into its own project and comes back in its Library, and the question on leaving counts them and says it. If that project was never saved, the question says that the result would be lost. Work with a Collect is not wrapped: it would arrive twice.
- The journal (`pending-tasks.json`) of a project that was left is read again and only gets what is new: before, the copy of the moment of leaving replaced it, also what another window had written.
- The record of such a result says "done" only after its file is in its project (`atEnd`). What fails in between is said by the project when it opens.
- Left for #127: two windows that write in the same journal at the same instant, or one that has the project open, can drop an entry of the Library (the file stays in `media/`). LoRA trainings and created voices count as done when the provider gives their id.
- Not done: work of a project that was never saved is recorded, but no project offers it.

## 2026-12-28: #119, the providers and the local AI programs through the server, with the keys

- **What it is:** in the browser version every request to a provider or to a local AI program goes to `POST /providers/request`, and the server sends it (`server/relay.ts`, `server/outside.ts`). No CORS, no 4.4 MB limit, no key in the browser. The desktop app works as before.
- **One change for all the providers,** not one per provider as the issue asked: the services were not touched (they call `fetch`, and the Google library does too), so what differs per provider is one line in a list of hosts, methods and paths. `server/providers.test.ts` runs the real service of each of the 14 and checks what would be sent. It found that the path of Sand AI's tasks was missing.
- **Keys:** `provider-keys.json` in the data folder, mode 600 (on Windows only the user, by `icacls`; tested with a stand-in, not on Windows), or `STUDIO_<NAME>` / `STUDIO_<NAME>_FILE`. Keys that an earlier version left in the browser move to the server at the start. The Hugging Face token too: it was inside the settings of the local models.
- **Files of the project are not sent twice:** the page names them, with the SHA-256 of what it read, and the server reads them from the disk.
- **Out:** `providerFetch.ts`, the Runway proxy of the dev server and `VITE_BRAVE_SEARCH_API_KEY`, which put a real key in the built page.
- **From the reviews (all fixed):**
  - A key changed while a request was waiting would have shown the old one in the answer: each request hides the key it was sent with (Sol).
  - Work that had been sent could be told as "Nothing was sent" when the page was gone for the server, and work that had not left as "may be charged" (a file that cannot be read; any refusal in a Gemini call, because the Google library drops the status) (Neon, Sol, Security Claude).
  - A file replaced by another of the same size would have been sent instead of the approved one: the digest (Sol).
  - Saving Settings in one tab deleted a key added in another: only the fields changed there are saved. Settings could not be saved without a key either, so the last one could not be removed (Sol, Neon).
  - A key that could not be written (a full disk) was deleted from the browser: it stays and is tried again at the next start (Sol, Security Claude).
  - Stopping a request now stops it at the provider too (Sol, Neon).
  - A project could make the server read any program of this computer. The user is asked once for each program that is not at the usual address of ComfyUI, Ollama, LM Studio, Draw Things or the asset library (Security Claude).
  - A key repeated by a provider in another form (in an address, in JSON, inside an SVG, in an error) is hidden too; upload addresses only take a PUT and never lead to a host that gets a key; in the test and mock modes no other computer is reached; Brave searches, which are paid, do not leave in the mixed mode (both Security).
  - Second and third rounds: other spellings of this computer (`localhost.`, `[::ffff:127.0.0.1]`) and the local AI bridge skipped the question about local programs (both Security, Neon); a paid answer of more than 32 MB was thrown away in the mixed mode (Security Claude); a request stopped while its "comes later" answer was arriving went on (Sol); the words of a lost answer could look like a refusal (Sol); three races with the Hugging Face field and the keys (Sol, Neon).
- **QA:** keys, two tabs, old keys, ComfyUI on another port, the token and the desktop app pass. After a Cancel the page said that ComfyUI was not running; it says that the user did not allow it.
- **Tests:** 1701 unit tests; nine E2E runs; the handoff of both versions. New in the browser E2E: keys in Settings, the welcome window, an image, a video and a voice in the mock mode, and a local program that is asked about. Only Chrome was tried; no real key was used.
- **Not done:** live voice talk never worked anywhere (#149). Cloud sync in the browser version stays out, as the plan says. The server does not know yet which paid work a request is of (#127).

## 2026-12-28: #120 and #83, the agents of this computer in the browser version

- **What it is:** Claude Code, Codex and Antigravity write, chat and use the editor's tools with the local server as they did with the desktop app. The issue asked to move the files to `server/`; that was not needed: those of `electron/` never needed Electron, and both versions use them. `/mcp` has its own token, takes no request of a browser and opens nothing of the page.
- **An old bug:** the assistant's agents never got the editor's tools, in the desktop app either (since 1c8e943): the code read `mcpUrl` where the field was `url`.
- **One tab at a time has the edits:** the last one opened, or "Use this tab". An agent that worked in another is refused before anything is done, with all that it had sent; with no tab open it is told so.
- **Screenshots:** a browser takes none without asking each time, so the page draws itself again, with its fonts, pictures and the frame of the player. Pictures of other sites are grey.
- **#83:** a screenshot asks only about the files that the page is showing, and a no is remembered for the same files.
- **From the reviews (all fixed):**
  - The first call of a chat could go to another tab; two tabs shared one conversation; a turn cancelled while its agent started was still sent, and one that was stopped could go on editing; a list of screenshots could end in another tab (Sol, Neon).
  - A server that stops waits for its agents to end, also those that ignore the first signal (Sol, Neon). The heartbeat of a page outlived the server, too: a test run that sometimes never ended showed it.
  - Only the first of several calls was refused after a change of tab (Security Claude).
  - A chat started in a folder whose Claude Code settings could run commands. Each one has an empty folder now, and takes only the user's own settings (Security Claude).
  - On the desktop, a closed window could be taken for one that is still open (Neon).
  - Also: a request of another site to `/api/health`, half an emoji that stopped every drawing, a selector that could guess a key while it is typed, and two programs that took the discovery file from each other.
- A message sent to the assistant just after opening it said that the agent is not installed (seen in a test that failed once).
- A server that is stopping sends no more work to a provider, and says so (Sol).
- The writer's Cancel was under the layer that says that it is writing, so it could not be clicked. It is on that layer now (QA).
- **Not done:** a tool that already runs in the page goes on after Stop, also when it is asking about a file: a no there ends it. Electron does not wait for its agents when it quits (as before; it goes with #123). Files that a chat agent asks the app to read or write have no question of ours: it runs as the user. The real programs were not tried, only ones that speak like them.
- **Tests:** 1718 unit tests; nine E2E runs; the handoff of both versions. QA passed (browser and desktop). Leftovers of QA: the texts of the list of Settings with agents off, and a closed tab that keeps the agents busy for some 10 s.

## 2026-12-28: #127, a paid request without an answer is never sent again, and only the user clears it

- **What it is:** when a paid request is cut before the provider answers, nobody knows if it was charged. A notice at the top of the window lists those requests, each with a link to the account at the provider, **Check again** (asks for the result; sends nothing) and **Mark as checked**. It stays after a restart. Before, a text said it once.
- **In the browser version** the server writes that the request leaves before it does, with the id of the paid work, sends that id as `Idempotency-Key`, and refuses a second one, also from another tab or after a restart.
- **More can be collected:** images of Higgsfield and MachGen; sounds of fal, Replicate and Runway, and Ruby's HDR files, with Check again. A LoRA training and a Runway voice keep their number until they end.
- **`pending-tasks.json` is joined, not replaced:** two tabs, or the desktop app and the server, no longer lose each other's paid tasks; what one took off does not come back from another.
- **From the reviews (all fixed):**
  - A result found with Check again was added by its address at the provider, which expires, and the request was closed: now it ends only with its file in the project (Neon, Sol).
  - An answer of the provider without a number for the task counted as done (Sol). Google's quota words in a server error made the app send again (Sol).
  - Changing project while a picture was being uploaded put the record in the other project (Sol, Neon).
  - A broken or hostile `pending-tasks.json` stopped every later write of paid tasks, or froze the server (both Security). It is cleaned first, and written whole or not at all.
  - A sound that took too long was not in the notice until the page was opened again (Sol).
- **Found on the way:** in the mock mode of the browser version every result of Runway was refused ("finished without a video output"), because the page plays the mock's files from the local server.
- **Not possible:** Collect for Omni (Google keeps nothing of those requests, by our own choice `store: false`) and for Veo (shut down). There is no spend reservation to hold yet (#138). The desktop app sends no `Idempotency-Key`: some providers refuse unknown headers from a page. It goes with #123.
- **Not done:** the desktop app and the server writing the same list within the same millisecond can still lose an entry (each reads it again right before). The server cannot know which POST is paid, so one without an id is sent; the tests check that each paid function has it. A video task whose files another function uploads first is still written to the project that is open when it leaves (fal, Replicate).
- **Tests:** 1739 unit tests; nine E2E runs, with a new one that restarts the server: the notice stays, the count of requests does not grow, and a sound left behind comes back without a save. QA passed in the browser version (two tabs, SIGKILL, change of project, keyboard); the desktop app only by the E2E runs. Leftovers of QA (LOW): with five notices the last one is below the edge of its list; an image refused for Google's quota says "Generating" for some 30 s while it waits and tries again (as before); once "Close Project" did nothing after many generations (not reproduced).

## 2026-12-28: #128, a weekly check of what fal, Replicate and ElevenLabs take

- **What it is:** a copy of the schemas that the three publish (117 models), a test without network that compares every request of the app with it (`providerContract.test.ts`), and `npm run schemas:check`, which compares the copy with today's pages. The "Provider schemas" workflow runs it on Mondays, with Runway's. No key, nothing generated. How to use it: `docs/model-providers.md`.
- **What it found at once:** some thirty requests or models get a field or a value that their provider does not list; two inpaint models of the Storyboard cannot work. They are in `provider-mismatches.json` and in #150, to be fixed apart: nothing was tried with a real request.
- **Fixed here:** the version of Replicate's LoRA trainer that the app asked for is gone (404), so no training could start. It has today's version, which takes the same request.
- **From the reviews (all fixed):** Runway's check compared only the outside of each field and passed without a copy; an error inside the test's own network was not seen; a field that no longer takes null, or that a form now requires, was not said (Neon). Text of a provider could write commands into the CI log, hide a change from the check, or use up the memory with a small answer (both Security). A new `pattern` fails the test until a person reads it.
- **Sol did not review it:** no allowance left that day.
- **Tests:** 1744 unit tests; nine E2E runs; QA passed. CI's test job ends after 30 minutes at most.

## 2026-12-28: #115, the final QA of Epic 5

- **Two QA runs over the whole browser version** in the mock mode. Personal - QA: passed. The second (Gemini 4 Neon, medium) found two HIGH problems, both fixed:
  - Closing a project in a tab saved it even without a change. Another tab with the same project then could not save its own work ("saved in another window"). A project without changes is now left without a save, unless takes still wait to be copied (Neon).
  - Export could not tell that a cut had mock media, when a take still had the address of the mock mode.
- **Fixed too:** a reloaded tab opens its own project, not the last one of any tab. The question about paid work that is still running counts only the work of the open project. A file that an agent imports by its path plays at once in the browser version, not only after a reload. "Reveal in Finder" is "Open its folder".
- **Not done:** the small leftovers are in #151.

## 2026-12-28: #122, settings of the desktop app, `npm start` and Docker

- **Settings → Startup → "Settings of the desktop app"** (browser version): brings preferences, presets, recent projects and API keys, only when the user asks. It reads the files of the desktop app as they are on the disk (`server/desktopStorage.ts`, a small reader of Chromium's Local Storage; tried with a real Electron profile) and writes nothing there. The page learns which keys there are, never their value: they go from there to the server's own key file. Sign-ins of cloud storage are not taken. The preferences are written as the page opens again: before that, a save of the project would have written the old list of recent projects over the new one.
- **`npm start`** builds what is missing or old, and starts the server.
- **Docker** (`Dockerfile`, `docker-compose.yml`, `docs/DOCKER.md`): page, server, FFmpeg with ffprobe, and Chromium for the storyboard PDF, published on 127.0.0.1 only. `STUDIO_HOST_PROJECTS_ROOT` is the folder of the projects as the computer names it: `.fcpxml`, `.otio` and the list of files name the media there (`src/utils/hostFolder.ts`), Export says where the film is on that computer, and the recent projects of the desktop app are found by their paths in the container. Local agents are off there.
- **From the reviews (all fixed):**
  - A project folder that is a whole drive or `/` gave wrong paths, and the new CI job could fail for a closed pipe (Neon).
  - Damaged settings of the local models could carry the Hugging Face token to the page (both Security). A small made-up file could use up the server's memory, and a pipe or a link was opened (both Security).
  - The PDF's Chromium gets a content policy, a time limit and none of the server's environment; without its sandbox (only in a container) it opens no SVG file.
- **Accepted:** in the container Chromium has no sandbox of its own, which would need more rights. The guide says to open only projects one trusts, and how to rebuild with updates.
- **Tests:** 1762 unit tests; nine E2E runs, with a new one for the import and the host paths; the image's own test in CI. QA passed with a real desktop profile, also with the app open (what was changed there in the last half minute may not be on the disk yet). Docker itself was only tried in CI. A project of an old format open in two tabs is still written when one of them leaves it, so the other one has to be reloaded.
- **Sol did not review it:** no allowance until 17:11.

## 2026-12-28: #123, first part: every end-to-end check also in the browser version

- The mock mode and the storyboard drafts were only checked in the desktop app. Now every group runs in both versions, and so does the speed check (`docs/plans/performance-baseline.md`). The page has every operation that the desktop bridge had.
- **Found by it:** an image of the mock mode that was collected after a crash said "finished but returned no image", and was closed: a rule for https addresses dropped the file that the local server plays (fal, Replicate, Higgsfield). Only the mock mode was affected.
- **Found by a test that failed only on a busy computer:** a paid image that came after the last save of its project, while the user was choosing the next one, was in neither. It is written into its own project now (`paidMedia.takeUnsaved`), whatever made it; so is one that came while a project was being read (Sol, Neon), which the page does not write down at that moment. An autosave now also counts as a save for them.
- A result of a provider with an https address of this computer or the local network was opened by the page (Security Alt). fal, Replicate, Higgsfield and Runway take only public addresses.
- **Tests:** eleven E2E runs (five desktop, six browser), the speed budgets in both versions.

## 2026-12-28: #123, the desktop app (Electron) is gone

- **One version is left:** the page in a browser and the server of this computer (`npm start -- --root FOLDER`, or Docker). The last commit with Electron is tagged `electron-last`.
- **Removed:** windows, preload, installers, signing and their workflow, and 250 packages. The services moved from `electron/` to `server/services/` without a change of behaviour, except that the looser rules that only the desktop app had are gone: every page is strict.
- **Tests:** 1745 unit tests (those removed tested the window, its preload and the copy of old profiles), six E2E groups in Chrome, the handoff of Resolve, and the speed budgets. A test checks that nothing of Electron comes back.
- **From the reviews (all fixed):**
  - Bringing the desktop app's settings left two things behind (Sol): paid requests without an answer, so one could be paid again, and the mock mode, so a try could be charged. The first always come now, also when the settings beside them are damaged, and stay checked once checked; the second when the user leaves it ticked, from the next start of the server.
  - The release workflow could never publish: its check for private data ran after the build and refuses build folders (Neon, Sol), and it took made-up names of the tests for real ones (Security Claude).
  - An old connection of Claude Code or Codex counted as connected, with no way to renew it (Sol). Settings says so now and has **Connect again**.
  - Node 20 was still named, but the server needs 22.12 and the tests 22.18 (Sol). The desktop's own screenshots and tool server are gone from the code (Neon).
- **Accepted:** an https address of this computer inside a project file is still asked for by the page (only a GET, and its answer cannot be read).
- **QA passed:** the whole journey, two tabs, a server killed during a paid task, the import of a made-up desktop profile, `/mcp`, and `npm start` from a clean copy. Real agent programs and real keys were not tried.
- **Lost for now:** sync with cloud storage (postponed by the plan) and the app's own window and installers.
- **For who used the desktop app:** bring its settings (Settings → Startup) before deleting its data folder; press **Connect again** for Claude Code, Codex and Claude Desktop.
- **Left as history:** the tutorials, marketing texts and `conductor/` still speak of Electron; the recording scripts of `tutorials/` need the tagged commit.

## 2026-12-28: #123, from the final QA of Epic 6: "Saved" when it was not

- **"Saved" with work only in memory:** before the first autosave (20 s to a minute) the header said "Saved", and a reload lost the script, the shots and paid images without a word. The header and the sidebar say "Changes not saved" now, and the browser asks before the page goes. Waveforms do not count (they are calculated again), nor do read-only projects, which cannot be saved.
- **An autosave that never came:** each change put it off for 20 s more, so a batch of images that arrive one after another was not saved until the last one. It waits at most the minimum interval between autosaves now (60 s unless changed).
- **Not a bug:** an extra shot "before" the one it was asked after. The menu said "After shot 1.1"; afterwards it points at the new shot.
- **From the reviews:** an autosave that failed was tried again every 20 s, and is now after the minimum interval (Security Alt). An overdue one could write over another computer's version at the moment a pull failed (Security Claude): it waits again from there. The browser also asks for paid results on their way, read-only projects and projects with no folder; reading the project from disk again asks before losing changes; and bringing the desktop's settings stops while something is not saved.
- **Tests:** 1750 unit tests, five of them new, and an E2E case for the question of the browser. The smaller findings are in #151.
- **QA checked it again:** the label, the question, the autosave while changes go on (the file was written after 60 s) and the reload. A video that was being made when the page went waits in the Video page ("Runway task not collected", **Collect**); it is said only there, not at the top of the window (#151).

## 2026-12-28: before the first beta (#150, #152, #153, #154, #155)

What the first release review of the whole migration found (`daec79f`: fine for a local test, not yet for a beta).

- **A page that was open when the server started again could not save any more (#152).** Its session and the addresses of its media died with the server. The page gets a new session by itself now, opens its project again and saves what was waiting; when it cannot, it says so and keeps the work on the screen. Media addresses come from a secret of the data folder, so they stay the same.
- **An agent could spend money without the app asking (#153).** Only the agent program's own question stood in between. Every paid tool now asks in the app, with who, what and the price; the yes can last 30 minutes, for that agent only.
- **"Saved" before the disk had it (#155).** A power cut just after a save could leave an empty file. Files are flushed before they take the place of the old ones, then the folder. What arrives of a large save is in the memory of the server once, not twice (a save of a 120 MB project still adds about 600 MB for a moment).
- **Requests that did not fit the schemas (#150).** The list of requests that differ from what fal, Replicate and ElevenLabs publish had 30 entries, and is empty now. Kling's elements and multi-shot segments follow fal's rules, which are only in prose; sizes go to the nearest one each model takes; Krea 2 and Grok edit read their images; boxes that no model reads are gone (Kling voice IDs, LTX audio resolution). LoRAs run only with Z-Image, and the trainer says that what it makes is for FLUX.
- **What could not work, or was wrong (#154).** Cloud Sync and the live voice are hidden and do not run; one version (1.0.0-beta.1) in the package, About, the agents and the release workflow, which runs all of CI; problems are reported to this fork; `@google/genai` has a fixed version; new release notes; last leftovers of the desktop app removed.
- **From the reviews (all fixed):**
  - *Neon:* a project whose opening asks the user something left the page blocked for good after a restart of the server: the answer waited for the coming back, which waited for the answer (CRITICAL). The agents' tools were not told to the new server (HIGH). Kling options were shown for models that do not get them: the ratio for v3 image to video, the elements for v3 text to video.
  - *Security (Claude) and Security (Alt):* the permission of 30 minutes was kept by the name that a program gives itself, so another one with that name spent under it; it belongs to one MCP session now, and scripts have none. An agent could have one thing approved and another paid: with arguments that the tool ignores, or by changing the model from another call while the user read or while a batch ran. What is asked is now what runs, arguments that a tool does not have are refused, a change asks again, and the rest of a batch is not made. Text of an agent cannot add lines to the question; one question at a time in the whole page, and none for ten minutes after five refusals in a row.
  - *Second round:* the yes for 30 minutes was kept before checking that what was read was still what would run, so a change of model at that moment was paid unseen (HIGH, Neon). A batch approved in one project went on in another; approving an action that waited did not say which model or shots (Security Claude). Stopping the agent now closes its question.
- **Tests:** 1763 unit tests, the six E2E runs, both hand-offs to the editor and the speed limits. New ones for each fault above; the one for the restart hangs with the old code.
- **QA (Personal - QA, its own scripts, mock mode):** the five issues work. It found Settings → Cloud still there, although nobody can sign in; it is hidden now with the rest of Cloud Sync.

## 2026-12-29: release review, round 1 (#156 to #163)

The Release Reviewer used the application by itself (mock mode, no real agents, no paid calls): fine for a local test, not for a beta. All that it found is fixed; the small rest is in #164.

- **The question about money named another model (#156).** Outfits, angles, sheets, creatures and concepts have their own models, and the question showed the one of the concepts. It now names the model that runs, how many images and the price, and work with several images stops when its model changes meanwhile.
- **Importing several files added only the first; a script file replaced the script at once (#157).** The list of the browser is copied before its field is emptied. The app asks before it replaces a script and keeps the old one in Revisions. Text files in the old Windows encoding keep their accents.
- **Large projects (#158).** A save over 256 MB goes in several requests, with project.json last (`project.saveFiles`); large files stay out of the page's memory; files over 2 GB are refused in words. Media is written aside and then put in its place, and a full disk is said in words.
- **First use (#159).** The welcome can be read in the light theme and names pages that exist. The Video page starts with a model that has a key, and says when the chosen one cannot run.
- **Closing the terminal left FFmpeg running (#160).** SIGHUP stops the server like Ctrl+C. What a crash left of an export is stopped and deleted at the next start (notes in `<data>/exports`).
- **Leaving a project that nobody changed wrote it again (#161).** Agents that open another project save only when something changed; waveforms do not count.
- **Videos the browser cannot show (#162)** are said at import. No copy to look at is made: a known limitation.
- **Agents of the chat read and wrote any file through the app (#163).** The rules of the other tools hold for them now.
- **From the reviews (all fixed):**
  - *Neon, Security (Claude) and Security (Alt):* an agent could ask for another model for a reference image, and the question named the one of the app (HIGH). Without a clay model that can run, the other creature steps were paid without being named.
  - *Security (Claude) and Security (Alt):* a long name in the project pushed the real model out of the question: the model comes first now, and names are short and quoted. A chat could write over the list of paid work, read from a pipe that never ends (four of them stopped all file work), or swap a folder for a link between the check and the write.
  - *Security (Alt):* on Windows, a path of another computer was contacted before the rule that forbids it.
  - Smaller: a note of an export could stop any process of the user; a server that cannot stop ends by itself after a time limit.
- **QA (Personal - QA, its own scripts, mock mode):** #156 to #159, #161 and #162 work. Found, and fixed: in a new project of the mock mode, a frame that was just made could not be filmed ("This file is not one of an open project"; older than this round), and stopping the server during an export left its temporary folder. After a `kill -9` FFmpeg goes on until the next start, which stops it: nothing is left running that could do it before.
- **Tests:** 1775 unit tests, the six E2E runs and both hand-offs. The speed limits are passed or missed by 1 or 2 ms depending on how busy the computer is; measured in turns with `9df5aad`, both versions take the same.

## 2026-12-29: release review, round 2 (#165 to #172)

The Release Reviewer tried the application again, now making a whole film from an empty project: fine for a local test, not for a beta until these were fixed. The small rest is in #173.

- **The browser opened again showed "removeChild" instead of what to do (#165).** The page that has no session hides what is behind instead of removing it, keeps its first message, and says how to get a new address where the server runs.
- **Paid work without a place for its result (#166).** With no project open, or a read-only one, a paid request was sent and its result could not be kept. `submitPaid` refuses it before it is written down (`nowhereToKeep`). The window that asks for a project keeps the keyboard, shortcuts included.
- **What was paid waited up to a minute for its save (#167).** It is saved about 3 seconds later, also images whose task ended and is on no list any more.
- **An agent of the chat replaced files without a question (#168).** The app asks about a file that the agent did not make in that conversation, or that changed after it did. A no is kept, and after three it asks no more.
- **A yes was used in another project (#169).** The question ends without paying when another project was opened meanwhile.
- **Usage & Costs (#170).** The licence of 10 dollars that the app charged for itself is off, also in saved projects. No roles in that window: it is the user's own. Its text, and the review's, can be read in the light theme (lowest contrast measured again).
- **No price before filming with models that bill by the second (#171).** The review and Film All show the provider's list price; Auto in Film All still has none, because each shot picks its model when it is filmed.
- **README, notes, workflow (#172).** New screenshots from the built app in mock mode (`npm run capture:screenshots`), the videos named as those of the original project, no `.env.local`, 14 days for Seedance drafts, and a version with "-" is always a pre-release.
- **Found while testing:** the server printed its address before it listened to the signals, so a terminal closed at that moment left it without cleaning up; `costRates.ts` and the state read each other when they started (`effectiveCostRates.ts` is apart now).
- **From the reviews (all fixed):**
  - *Security (Claude) and Security (Alt):* writes asked for all at once got round the limit of refusals, and a no; a project of somebody else could bring a rate of 0.0001 to the question about money; line breaks and long paths in a name changed what the question said; a yes after Stop still wrote; a new file could take the place of one that came meanwhile.
  - *Neon:* the fast save left out Replicate and fal, whose results are only in the page once their task ends (HIGH); the shortcuts still worked behind the window that asks for a project; a read-only project that was left could still pay.

### Second report of round 2 (#174, #175)

- **A shot could be paid twice after a reload (#174, HIGH).** Only Runway takes were kept on their shot; those of the other providers were in the list of the Video page. `providerJobs.forShot` tells `submitPaid` which shot a request films, the task carries it (`RunwayPendingTask.shot`, also in the record of paid work), and `taskListOf` keeps it on that shot. A test goes through every model that Filming offers.
- **#175:** a project folder that was moved is not made again by a save; the session cookie has the port of its server; voices work in the mock mode; the question about money names the project; a read-only project refuses an agent before the user is asked; a full disk during an export is said in words.
- **Known limits, in the notes:** two servers on one project (#55), files left twice by an interrupted large save, no Collect for Google videos.
- **QA (Personal - QA, its own scripts, mock mode) of #165 to #172:** all work, but #168 could not be tried in the mock mode, where agents are off (the tests with the fake agent cover it). It found the question to the user in a read-only project, fixed.
- **From the reviews of #174 and #175 (all fixed):**
  - *Security (Alt), HIGH:* the task left its shot when the provider ended, before the take was on it, so a reload during a continuity pass could lose a paid take, and an Undo brought a finished task back. `providerJobs.holds` and `letGo` keep it listed until `filmShot.ts` delivers, as with Runway, and it leaves the whole undo history.
  - *Neon:* the second form of a request to Replicate lost its shot.
  - *Both security reviews:* quotes in the name of a project could pass for words of the app in the question about money; exports and cloud pulls still made a moved folder again; the provider of a task in a project of somebody else was shown as it came.
  - *Second look (three LOW or MEDIUM):* a take not saved yet keeps its task in the journal, so it can be asked for again; a second form to Replicate is not sent when another project was opened; the task of a shot that was gone before the provider took it leaves the list of the Video page.
- **QA (Personal - QA, its own scripts, mock mode) of #174 and #175:** the takes come back on their shot after a reload, are paid once and survive Undo. It found that a project folder renamed while a write was on its way was made again; now it is looked at again right before a folder is made (`makeFolderOf`). A test of the storyboard PDF read the file while it was written: it waits for its end.
- **Second QA run:** the renamed folder is refused each time; two servers in one browser keep their sessions; after A, B and A again the take of A is said to be running, then can be collected on its shot. The mock ElevenLabs preview had a text shorter than the page takes, so a voice could not be made: fixed.
- **Tests:** 1788 unit tests, the six E2E groups and both hand-offs. Changing phase is 5 to 15 ms over its limit on this computer, and the same with `c18c00c` measured in turns.

## 2026-12-29: release review, round 3 (#176, #177)

The Release Reviewer tried the application for the last time, from a built copy and from the package that the release workflow makes, in mock mode: a whole film from an empty project to the MP4 and the files for Resolve; reloads, two tabs and a killed server while paid work was running; three providers at once and a change of project meanwhile; a moved folder; 35 damaged projects; keys and Settings; every paid tool of the agents with the question about money; the first minutes guide to the letter; the light theme. Nothing lost work or money. Two groups were fixed here; the start animation is for the user to decide (#178), and the small rest is in #173 and #179.

- **A Library item with fields of the wrong type (#176).** A `duration` that is a text made the Timeline page fail. The reviews found the rest, and the built app confirmed it: an `id` that cannot be made a text failed at every start, because the last project is opened again, so the user was locked out; `name`, `type` or `source` that are records failed the Library; a type "123" and an item called "hasOwnProperty" failed the Timeline; and the Library reads the items of recent projects too. `mediaOf` (`src/utils/savedLists.ts`) is the one reader of Library items, used by `loadProjectFromFolder` for the list of the project and again for what the task journal puts back: an item without a text id or of an unknown type is left out, as empty entries are; a text of another type is no text; a length that is not a number of seconds is no length. A good item is the saved one, with the fields the app does not know. `waveOfClip` (`src/utils/basicTimeline.ts`, before in `Timeline.tsx`) takes only a list of numbers as a waveform. `resolveAssetUrl` takes only a text as an address: a list with an address in it was read as a file outside the project.
- **False texts of the first minutes (#177).** The guide named the video without saying that it shows the desktop app of the original project, and asked for "Node.js 22" (22.18 or newer). The demo script had a line "Scene 1" above its real heading, which gave an empty first scene (the splitter is as it was; `tutorials/first-10-minutes/record/record.mjs` cut the title block up to that line and now cuts it up to the heading). "Speak live with Director Mode" is only said when the live voice is offered. The welcome said "Generate or upload background audio"; the studio takes uploaded sound and designs voices.
- **To decide (#178):** the start animation shows the name, logo and claim of the original project at every start, with sound.
- **From the reviews:** *Neon (HIGH, fixed):* the Library of recent projects did not go through the cleaning of an opened project; a negative length; the other fields of an item. *Security (Claude) and Security (Alt) (MEDIUM, fixed):* the same fields, the start that fails again, the id that is a name of every record. *Second look, all three:* nothing at CRITICAL or HIGH; a waveform whose entries are not numbers (fixed). Left in #179: references, shots, clips and tracks with records where a text or a number goes, no boundary around the pages, nothing says that an item was left out.
- **QA (Personal - QA, its own scripts, mock mode):** all 20 points work: each damaged project opens, its pages work, a reload opens it again and a save writes it; a good project keeps its Library as it was, with the fields the app does not know; the items of another project can be added; the first minutes say what the app does, and the demo script is one scene. It noted that nothing tells the user that an item was left out, and that a cache entry that is not a list leaves a sound without its waveform (#179).
- **Could not be tried:** Docker (not installed here), real providers and real agents, Windows and macOS, other browsers, DaVinci Resolve itself.
- **Tests:** 1792 unit tests (4 new), the six E2E groups and both hand-offs.

## 2026-12-29: two interface modes, Simple and Pro (#180)

The user saw no difference between Standard and Pro but the names. The code says the same: both open the same pages, and Pro adds the Scene Wall board, its PDF import and the design sheet. Standard had names of its own ("Img Gen", "Vid Gen", "Build", "Ship").

- Standard is gone. `normalizeUIMode` turns a saved "advanced" into Pro, also from the settings of the desktop app and from an agent that asks for it.
- `uiMode` was handed to the Images page, which used it for nothing: removed.
- **From the reviews:** *Neon:* approved. *Security (Claude) and Security (Alt):* only LOW, all fixed: `getAllowedWorkspacesForMode` takes any value, and `workspace_set_ui_mode` names every page that needs Pro.
- **QA (Personal - QA, its own scripts):** the two modes work, also from a saved "advanced", the welcome window and the settings of the desktop app. It also tried what a user with an old project does, with a made-up one: a copy opens in the mock mode, the first save keeps the old file byte for byte and changes only `version` and `savedAt`; a moved project keeps its media; keys and preferences come from the desktop app; in the mixed mode a model that is not on the list is answered by the mock. A file named by a plain disk path, which no version of the app writes, is left out on purpose (#20) but without a word, and a save empties it: an issue of its own.
- **Tests:** 1793 unit tests, the six E2E groups and both hand-offs.

## 2026-12-29: a logo of its own and four start animations (#182, #178)

The user chose them from storyboards by Personal - UX Designer, in three rounds: the five colour bars over the name, framed as in a viewfinder, are **the logo of the application**; four animations end in it, one by chance at each start.

- **Logo:** `src/brand/appLogo.ts` (geometry and SVG text) and `brandTokens.ts` (colours of the dark and the light one). `node scripts/brand/build-icons.mjs` writes `docs/assets/logo`, the favicon, the icons. At 16 pixels only the bars, in whole pixels. The header has the bars too.
- **Animations:** `scenes.ts` (rec, cut, gels, prism), `stage.ts` (drawing), `renderSplashFrame.ts` (what all share: the logo stays half a second and its corners open to those of the window). About 3 s. Never the same twice in a row (`nextSplashVariant`). Any key or a click skips; shortcuts of the browser still work.
- **Sound:** one for each, the same chord for all, off until the user turns it on, also for who had the old one. Volume, background and "off" of the old settings go on.
- The name, logo and claim of the original project are gone from the application, with their fonts and the exception in `check-public-release.mjs`. The credit in the header's title, README and NOTICE stays.
- **Found by the tests:** a canvas ignores a line width of 0, so the bars kept a border that went in one jump; a sound table was read at a time a hair below 0, which left the rest of that sound empty.
- `node scripts/brand/render-splash-preview.mjs` makes the videos with sound.
- **From the reviews (all fixed):**
  - *Security (Alt) (HIGH) and Security (Claude) (MEDIUM), older than this change:* an agent could play the animation over the question about money, so a key or a second click meant for the animation answered it unseen. The question is drawn above everything now, `splash_play` is refused while a window is open and more than once every 10 s, and one sound plays at a time.
  - *Neon (HIGH):* an animation that could not be drawn could put the error screen in place of the application, or leave an unseen cover for five seconds; the timer of a skipped one ended the next.
  - *Neon, second look:* a sound that was ready late stopped a newer one. The key or click that skips never reaches what is behind.
- **QA (Personal - QA, its own scripts):** the four animations in both themes and four sizes, ten starts without a repeat, skipping, reduced motion, settings, the question about money over the animation: all work. Found, and fixed: a browser whose canvas throws did not start the application.
- **Tests:** 1805 unit tests, the six E2E groups and both hand-offs.

## 2026-12-29: the light theme can be read, and a project has one name (#183-#190)

Eight things the user saw while trying the app.

- **Light theme (#183-#186):** the pages were written for the dark one, with fixed Tailwind colours. The accent, warm, success and danger colours of the light theme are darker (white on them and they on cream were under 3:1). The last block of `index.css` maps the rest: pale inks to dark ones, dark covers over pictures keep light text, off buttons are fainter but seen. The assistant, Voices and Requests were outside of the mapping; Upscale had its own fixed colours and has a light set now. The assistant's Close is in its header, and its agents have a row.
- The list of models opens to the left where it would leave the page.
- **Library (#187):** the panel of an item was as wide as its widest part ("Assign to shot…"), not as its column.
- **One name (#188):** "Untitled Project" was stored as if it were a name and won over the title. `src/utils/projectName.ts` says what is a name; `getProjectName()` is used everywhere, the agents' tools included. A title is shown but not stored as the name, so a new title is followed.
- **Rename (#189):** in the project menu; the name only, not the folder.
- **Title from an idea (#190):** it was the first 30 letters, over the title of the user. Now a title that exists stays; else the first sentence, or whole words up to 60 letters.
- **From the reviews (all fixed):**
  - *Neon (HIGH), Security (Claude) and (Alt) (LOW):* the question about money said "Untitled Project" for a project with a title.
  - *Neon (HIGH):* a name given while the project was saved to leave it was lost. The name is part of what a save compares now.
  - *Security (both, LOW):* a line of many thousand dots froze the page in `titleFromIdea`; a name from someone else's project could have lines that look like the app's own in the assistant's context (`cleanName`).
  - *Neon (MEDIUM, LOW):* the Library had one more copy of the old rule; dark text on buttons that fill with colour under the pointer.
  - Left: the trust of a cloud link is looked up by the stored name (cloud sync is off, `offered.cloudSync`).
- **QA (Personal - QA, its own scripts):** the names, Rename, the titles, the assistant and the Library's panel at four widths work. In the light theme it found, and it is fixed: "Use video from Library" with white on white; the windows drawn outside of the page (Advanced, the review before filming and others) and Marketing still dark; the "Needs input" mark of the Video page. `theme.mjs` opens the windows of Filming too. Not looked at by eye: every window of Concept and Storyboard, and what each button does under the pointer.
- **Tests:** 1809 unit tests, the seven E2E groups (`theme` is new) and both hand-offs.

## 2026-12-29: the Library's panel has room around it (#191, #192)

- **#191:** the panel of an item touched the edge of the window. It has a margin on every side, a line between its parts, room below for the floating AI Tools button, and is a little narrower under 1360 px so the bar of the Library stays on one line.
- **#192:** the tags and "Assign to shot" had the same React key, so the tag field was there once more after each selection. Each has its own key.
- **From Personal - UX Designer, all applied:** the preview has the background and edge of the cards (it was black, also for a sound on the light theme); fields and buttons of one height, with a field that can be seen on the light panel; the name next to its facts.
- *Neon and Security (Claude):* no findings. *QA:* one field, tags go to the right item, margins at four widths in both themes. They looked before the designer's changes, which are only styles.
- **Tests:** `theme.mjs` selects another item and back, and measures the margin.

## 2026-12-29: the score of context memory stays out of the prompts (#193)

First of the 22 bugs of the full interface review by Personal - UX Designer (#193-#214; the user gives a yes to each one).

- Context memory wrote "Multimodal similarity 89%." into the `purpose` of each reference it suggested. The purpose goes into the prompt, so paid image models read it, often twice and at the start, and it was saved with the shot.
- Now the score is only in `similarityScore`. `withoutSavedScores` (`src/utils/contextSuggestions.ts`) takes the text out of the shots of a project when it is loaded: the purposes of its references, the two prompts that continuity passes save and the text that "Reuse this prompt" copies. The rest of the text stays. Takes already made keep the record of what was really sent.
- **Tests:** the review before an image in `mock.mjs` has no score, with an old saved reference too (it failed on the old code); a unit test for the cleaning.
- **From the reviews (all fixed):** *Neon (MEDIUM):* "Reuse this prompt" of an old take brought the text back. *Security (Claude) (MEDIUM):* a long run of spaces in a project made the cleaning slow. *Security (Alt) (LOW):* an empty entry. *Neon (LOW):* the test did not look for the text that stays.

## 2026-12-29: nineteen bugs of the interface review (#194-#206, #208-#213)

The user gave one yes for all of them. #207 and #214 are decided by the design proposals B3 and B2.

- **Windows and keys (#198):** `useDialogKeys` (`src/components/useDialogKeys.ts`) gives Settings and About the focus, the Tab trap and Escape; only the window in front (highest z-index) reacts. Settings asks before it closes when something that waits for Save was changed. Escape also closes Activity and the assistant. With a window open no key edits the page behind and no second window opens; page shortcuts still work, because leaving a page cancels a money review.
- **Lost colours (#195):** the `--edit-*` colours had gone with an old style file; they are back for both themes, so switches and chosen options can be seen.
- **Small screens (#197, #194, #206):** under 1100 px the panel of a Library item is a drawer with Close; the bar Media / Edit / Deliver keeps its height; the narrow sidebar shows lines and not cut headings.
- **Review before filming (#200):** an image is marked "context memory" only when context memory added it, and the note counts those. No "0 of 0 sent".
- **Project Hub (#201):** pictures of Concept count as references. **Open from disk (#202)** has one window, for the folder.
- The rest are styles and texts: #196, #199, #203, #204, #205, #208-#213.
- **Tests:** `tests/e2e/ui.mjs` (new, both themes), more pages in `theme.mjs`, unit tests for #200 and #201, and in `mock.mjs` no window opens behind a money review.
- **From the reviews (all fixed):** *Neon (HIGH):* the question of Settings was asked for shortcuts, which save by themselves, and not for the provider choices, which don't. *Neon and Security (Alt) (MEDIUM):* keys reached the page behind a window, and Settings could take the focus from a money review. *Neon (MEDIUM):* the focus went back under somebody who was already typing; `perf.mjs` still picked a file; the note of context memory could count a start frame. *Security (Claude) (LOW):* a held key could press the button that got the focus back. *Security (Alt) (LOW):* a damaged project stopped the progress; "Start again" lost unsaved keys.
- **From Personal - UX Designer (all applied):** the guide of the assistant still cut its last buttons, so memory and quick actions are folded; a rule for the header hid the size buttons of the Library and the switches of the Storyboard on a tablet; Burst Frame had a dark box with light fields in the light theme.
- **From Personal - QA:** M still added a marker behind an open window. The keys of the Timeline, the Library and the Moodboard now also wait for the window. The heading of the review still said "0 of 0 sent" with no references: now it has no count. With Activity and the assistant open, Escape closed the one behind first.

## 2026-12-29: assistant in the header, a notice on phones, a widest content (#207, #214, #215)

Design proposals B3, B2 and B4 of Personal - UX Designer, approved by the user.

- **#207:** "Assistant" is in the header, beside Activity, on every page and one click away. The floating AI Tools button is gone, with the empty room that the Library panel and the summary of Upscale kept for it. The voice session gets its own header button if `offered.liveVoice` is ever turned on.
- **#214:** a page loaded on a phone says "Made for bigger screens", with "Continue anyway" (`src/components/SmallScreenNotice.tsx`). A computer's window that is made narrow later is not covered: work in progress stays in view.
- **#215:** Project Hub and Requests are at most `--page-max` (110rem) wide, in the middle. Timeline, Library, Moodboard, Upscale and the Scene Wall keep all the width. The grids of Concept did not need a change: inside the limit its cards have a normal size.
- **Tests:** `ui.mjs` loads the app on a phone, measures both pages at 3440 px and checks that the focus goes back to the button of the assistant. It runs both themes at the same time.
- **From the reviews (all fixed):** *Security (Claude) and Security (Alt) (LOW):* the start window behind the notice held the keyboard, so it waits until the notice is answered. *Personal - UX Designer:* with a long project name the header was too narrow under 1400 px, so the name is cut; the button of the notice was hard to see. *Neon:* approved.

## 2026-12-29: Simple is really simple (#216)

Design proposal B1 of Personal - UX Designer, approved by the user. Before, Simple changed the names of the sidebar and little else.

- **Sidebar:** Local AI opens from Settings > Local AI. While its page is open, it is in the sidebar.
- **Project Hub:** four numbered steps (Script, Concept, Storyboard, Filming). World, Review and Marketing are under "More steps", which opens by itself when one of them has something. The persona controls, the banner "Director requests" and the empty moodboard of Script are left out.
- **Make Image:** no Moodboard, Relight, Photoreal check, Director, LoRA or ComfyUI model.
- **Names:** Upload, Edit and Download, in the page bar too.
- **The rule:** what is in use stays in view (the banner is the exception), and nothing that is saved changes. Pro is the same, but its card "Next step" no longer has two buttons to one step.
- **Tests:** the steps, the personas and damaged persona data in `headlessApp.test.ts`; Simple in both themes in `ui.mjs`, also what was begun in Pro.
- **From the reviews (all fixed):** *Neon (HIGH):* a persona filter set in Pro hid shots with no way to clear it; a tool of Make Image that was working went out of view on the change to Simple. *(MEDIUM):* the project group was hidden together with the personas; the LoRA was remembered in render. *Security (Claude) and Security (Alt):* the text of a custom persona that was no longer chosen still went to context memory; damaged persona data could stop Project Hub. *Personal - UX Designer:* the moodboard of Script, the dot of the optional steps, the card of Local AI, a hover colour in the light theme. The name Upload against Library is #217.
- **After them:** Neon, Security (Claude) and Personal - UX Designer approved the fixes; Personal - QA passed the seven points it was given (steps, personas, Make Image, names, Local AI, nothing lost on saving, damaged personas). What is left is #218: the moodboard section of Script says there is nothing when there is.

## 2026-12-29: the last design proposals, B5 to B9 (#217, #220-#224)

Proposals of Personal - UX Designer. The user saw a picture of each one, now and proposed, and said yes to all, and to "Library" as the one name of the media page.

- **Video (#220):** the four tiles, the readiness grid and three of the four prices are gone. One line says what is missing, and the price is once beside "Create Video". The user did not know what Burst Frame did nor who the name beside it was: it is now "20 camera angles from one image", and "Fill scene from one image" in the Storyboard. The credit stays in the code.
- **One look (#221):** Onboarding has the accent of the theme and one primary button; Images has one tab bar; Continuity Check has one "Run Analysis", and "Re-run Analysis" when there is a result.
- **Less repetition (#222):** no project card in the sidebar, no links to other steps in the bar of World, one button in "Next step", no "Director requests" strip on Requests. Mode is in the profile menu only at 900 px or less, where the header hides it; the theme switch of that menu was hidden there by mistake.
- **Names (#217, #222):** Library, AI Shot Director, Continuity Check, Director Review.
- **#223:** Design System only with `?dev`; 2.35:1 and 2.39:1 once each.
- **#224:** Quick Look has a minimum stage and the size in pixels; the steps are a strip under 1100 px.
- **Tests:** unit tests for the readiness line, the shortcuts, the formats and the local sizes; `ui.mjs` checks each point in both themes.
- **From the reviews (all fixed):** *Neon (MEDIUM), Security (Claude) (LOW):* Runway's price conditions (minimum, draft, images) were only on hover. *Neon (MEDIUM):* a local workflow made 2.39:1 as 16:9; an agent was told the old name of the format. *Security (Claude) (LOW):* "No price for this model" sounded free; Burst Frame promised exactly 5 seconds. *Security (Alt):* no findings.
- **From Personal - UX Designer (all applied):** the window "Fill scene from one image" could not be read in the light theme and Escape did not close it; a small image in Quick Look has a stage; "More steps" is round in the strip.
- **From Personal - QA:** `?dev` was lost when the page took its key out of the address: fixed, with a test. It also said that the character cards of Concept keep 3:4 with every format: that is meant (they are portraits); places, props and branding follow the format.
- **Left:** #225, no price for the Seedance models in "Fill scene from one image" (it was so before).

## 2026-12-29: windows of Project Hub that could not be read (#226, #227)

Found by the user in Concept, Characters.

- **Cause:** `.project-hub .bg-gray-900.border-gray-700` (made for fields and small boxes) also matched windows and left them 5% opaque. Full view, Relight, the character sheet, the library picker, Compare and Inpaint now share `src/hub/components/HubWindow.tsx`: `app-modal`, a dialog, with `useDialogKeys`.
- **Full view (#227):** the picture fits the window whole; a vertical one was cut.
- **From the reviews (all fixed):** *Neon (HIGH), both Security (MEDIUM, LOW):* the first focus of the character sheet fell on "Generate Angles", which is paid; a HubWindow now takes the focus itself. *Neon (MEDIUM):* the focus was lost when a window over another one closed. *Security (Alt) (LOW):* Escape in Relight lost typed notes.
- **Tests:** `ui.mjs`, both themes: solid, whole, focus, order of Escape, typed notes. It fails on the old code.
- **Left:** #228, "Write prompt with AI" cannot be stopped and has no short time limit. A redesign of Characters is being proposed by Personal - UX Designer; nothing of it is decided.

**CI (#230):** the run of `5e66cb0` was cancelled after 30 minutes. A server test expected 200 where a slow disk gives 202 ("still working", after 100 ms), and the page it left open connected again for ever. The limit is 1 s in that group, and the pages are closed at the end of the file. Reproduced with `slowMs: 1`: before, it failed and hung; now a failure ends the run. Another test of the same file failed once here, not reproduced in about 50 runs; the likely one waited a fixed 60 ms for a message and now waits for the message.

## 2026-12-30: characters in Concept, parts 1 and 2 of the redesign (#234: #228, #231-#233)

The user said yes to the redesign of Personal - UX Designer, with four decisions: the name is edited on the card and in the sheet, the rest in the sheet; no Background choice, characters are always on white; a character has one current image, and the earlier ones are seen and brought back in a history window, never on the card; the sheet is one centred window.

- **One image on the card (#231, #232):** the angles are only in their tab, and Ages has no cards over it. An angle becomes the main image only with "Set as main image" in Full view (`getMainImageChange` keeps the one it replaces). "v3 of 3" opens `ReferenceHistory.tsx`.
- **The prompt (#233):** it was not seen anywhere and the preview was not what was sent. `PromptField.tsx` shows and edits it, with the text that Generate sends. The batch now composes that same text; before, it left the style out of props and places.
- **"Write with AI" (#228):** it covered the card with "Generating…" and had no end. `src/hub/promptWriting.ts` keeps its state apart, with Cancel, Undo and a limit: 45 s for Gemini, 3 minutes for a program of this computer or Replicate (the proposal said 45 s for all; those are slower). What is typed meanwhile is kept. What Replicate has taken cannot be stopped. An answer without a prompt is an error now; before, the description was passed off as the AI's text.
- **White:** the base image, the 3-view sheet (it asked for grey), outfits and ages. The Creature Workshop keeps its dark studies. An old `characterBackground` stays in the file and is not read.
- **Notices:** `pushUiStatus` wrote in the red error bar, and its timer took real errors away. It is a neutral message over the page now.
- **From the reviews (all fixed):** *Neon (HIGH):* the list of missing prompts wrote over one typed meanwhile, and over one taken from the description; a list of the project before closed the one of the next. *Security (Claude) and Security (Alt) (MEDIUM):* a prompt that is not text in project.json stopped Concept (`referencesOf`); Download took any address (`imageLink.ts`). *(LOW):* three more kinds of key are hidden, and the data tags of the request cannot be put together from two.
- **From Personal - UX Designer (all applied):** the price broke in three lines; success looked like an error; an angle in the sheet still changed the main image with one click; small layout points.
- **From Personal - QA:** passed its seven points. Not tried: the 45 s limit in the browser (it is in the unit tests, with a short one), real AI.

## 2026-12-30: one character sheet, part 3 of the redesign (#234)

- **The card** shows the main image, the name (edited there), the description, and what the character has as chips that open their tab. The rest is in the sheet: one centred window, the main image and the voice at the left, seven tabs (Creature Workshop only for creatures).
- **New character** (`NewCharacterWindow.tsx`, `newCharacter.ts`): from an idea or a photo; nothing is in the project before it is saved.
- **Profile:** AI fills only what is empty, in the background, with Cancel and Undo (`profileWriting.ts`).
- **Human or creature** is a choice of the user (`isCreature`); without it, the words decide as before.
- **Age rule (changed):** only Base age 18 or more makes an adult; the texts can only say that somebody is a minor. Without it there is no neutral base and no body base (an old one is not sent), and no image is made from a text with swimwear or underwear: `swimwearProblem` and `outfitProblem` in `characterAge.ts`, asked through `refuse` of the plans. A creature in its workshop is asked only when it reads as a child. An old adult without an age is drawn dressed until the age is set.
- **Damaged projects:** `referencesOf` repairs texts, labels and ages that are of another type; a sheet that cannot be drawn closes alone (`WindowBoundary.tsx`).
- **Uploads** of the character pages go through `src/hub/imageFiles.ts`: no SVG, 20 MB at most.
- **From the reviews (fixed):** *Neon (HIGH):* Escape in the voices closed the sheet too; angles and the workshop did not have the age rule. *(MEDIUM):* switching to a photo hid the Cancel of the AI; a profile without a description failed; harmless phrases ("legal briefs") were refused. *Security (Claude) and Security (Alt) (MEDIUM):* wrong-typed fields stopped the page; AI-written notes, or a relative's age, made an adult of a child; an unknown age got the swimsuit base. *(LOW):* prompt of the profile without data tags; nested tags were slow.
- **Meant:** a planned outfit that is refused keeps its card without an image, so that its text or the age can be corrected. Nothing is paid for it.
- **From Personal - UX Designer (applied):** the name in a box wider than the card, "⋯" that did not close, Undo of the profile, "out of date" said in the tab too, Escape in New character asks first. Not applied: four cards in a row at 1400 px (the buttons would not fit in a line). The notice at the bottom already leaves by itself.
- **From Personal - QA:** passed its seven points (before the last changes of the age rule, which have unit tests). A name saved as a number was emptied: it is a text now. Left as they were: the focus goes to the page after Cancel in the review, and an old error stays in the sheet until it is closed. Not tried: Creature Workshop, real images.
- **Limit:** a photo of swimwear given as a clothing reference is not seen by a check of words. Shots of the Storyboard do not have the rule.

## 2026-12-30: Angles in rows, one Outfits panel and what Simple shows (#234, parts 4 and 5)

- **Angles:** a row per character with its main image, its views and the usual ones it lacks, with the model and the price per angle in sight. "Generate missing angles" asks only for what is missing. The sheet has the same tiles, and "Add views" for more.
- **Pictures that were lost before and are not now:** making some angles deleted the others; making one again could change the main image without a word; the angles of an outfit took the place of its picture; generating an outfit again threw away the one before (it stays in "Other pictures").
- **Outfits:** one panel for the page and the sheet. "+ Add outfit" by hand, Remove with a question, pieces of clothing folded, the body base in one line (not offered for under 18 or creatures). "Plan & generate" still replaces the outfits; the review says so.
- **Simple:** the basics of a character, plus what it already has. The switch of the review shows when it is off.
- **From the reviews (fixed):** "Add an angle", "Use" and the pieces of clothing got round the rule of swimwear; a refused character stopped or priced the angles of the others; an image could be sent after another project was opened; one view saved twice was paid twice; an outfit could be removed while something of it was being made; the 3-View Sheet tab was hidden in Simple with look references in it; damaged texts of a garment closed the page.
- **From Personal - UX Designer (fixed):** in a window under 900 px the portrait covered the tabs of the sheet; the top of Concept did not fit in 400 px; dim disabled buttons.
- **Cards of 205 px in a window of 1100 px (fixed):** the smallest card was in `rem`, and the letter is smaller there. The check of `ui.mjs` passed when it measured while the side menu was moving; it now waits until the width stays the same. A check of a colour waits too.
- **From Personal - QA (fixed):** at 400 px the tools of the step stayed over the tabs when the page was moved; they move with the page now under 640 px. Nothing serious found.
- **Limits:** see handover, Next steps.

## 2026-12-30: The project opens however many tabs there are (#236)

- **Reported by the user:** the app stayed on "Opening your last project…" and "Updating latest API prices…".
- **Why:** each tab kept a connection for its events, and a browser opens six to one address. `npm start` opens a tab each time and the older ones come back by themselves (#152), so the sixth had none left for its own requests.
- **Now:** at most four tabs keep a stream (`takeStreamOf`, Web Locks). The others ask with `X-Studio-Once` every second, and every five in the background; the server keeps those for 150 s, because a browser may let their clocks run once a minute. A tab that closes says so.
- **From the reviews (fixed):** a late question without a stream could cut an open one and end a living page; the place of a stream was kept while a tab came back; events that the page has are no longer kept or sent again; a question, the end of a call and a call of an agent are never dropped to make room.
- **Limit:** a background tab without a stream that the browser kills counts as open for up to 150 s.

## 2026-12-30: Batch in Concept, a bar of one row and an Overview of the cast (#237)

- **Asked by the user:** the bar took too much space and wrote prompts without saying which; before many images are paid, each prompt should be read one by one; the tabs Angles, Outfits and Ages were only worth it to look. Designed with Personal - UX Designer and approved by the user.
- **The bar** is one row: ratio, model, size, price, *Review each* (the single images) and *Batch generate* with how many are missing. While something goes on it says where ("Batch: image 3/16…").
- **Batch** (`src/hub/conceptBatch.ts`, `src/hub/components/conceptBatch/`), two steps. First the prompts: a tree by kind with a state for each, and at its side the description and the prompt. Then what is paid, with its total. Its state is in `hub`, so closing the window stops nothing.
- **An empty prompt is never paid for** unless a box says to write and generate without reading; it goes off by itself every time. The focus is on Cancel.
- **Duplicates** (`src/utils/sameReference.ts`): the same words in any order, without INT., CONTINUOUS and the like. Another time of the day is only mentioned. Nothing is deleted.
- **Overview** takes the place of the tabs Angles, Outfits and Ages: a table to look at; a click opens the sheet. The missing angles of everyone are made from Batch, each one kept as soon as it is made.
- **"Generate all" with its own review** is gone from the page; agents keep `runGenerateProjectConcepts`.
- **From the reviews (fixed):** Stop just when a prompt was written still paid its image; a new main image with its angles lost the angles; one taken out during the batch was paid; views made by hand meanwhile were paid again; an image that the provider still makes was offered again; a reference saved with the kind "Character" escaped the age rule, and so did angles of an image whose own text shows swimwear; both halves of a fal key are hidden now; a name of megabytes froze the page.
- **From Personal - UX Designer (fixed):** the bar broke in rows at 1280 px and with Runway or a LoRA; "Add missing angles" opened somewhere else; angles stayed ticked for the next time.
- **Limit:** the main image of a character made from an earlier text with swimwear is not known (as in #234).
- **Personal - QA:** passed, nothing above LOW. Left as they are: possible duplicates start ticked (with a warning and *Leave out*); "Add missing angles to Batch" adds them to what is already ticked; the box of a group ticks also what was left out; at 400 px the detail is small.
- **Checks:** 1876 unit tests pass (2 only for Windows), the ten browser suites, types and the public release check. A browser check measured the bar and the tabs at two moments while the page still moved: it asks for both in one go now.

## 2026-12-30: The 3-View Sheet and the clay use the image models of the project (#238)

- **Asked by the user:** the 3-View Sheet only took fal. It had a list of its own with three fal models, and a fal model as default whatever keys there were. The clay of creatures had the same.
- **Now** (`src/hub/sheetModels.ts`): "Same as image model" by default, which is the edit version when there is a main image to keep, and Auto worked out so that its price is known. The list has every model that can do it, by provider, with the price beside the button and the reason when one cannot run.
- **The old choice:** older versions saved their fal default at every start, so that value counts as not chosen. Another one is kept. From now on only a choice is saved (`savedSheetModel`, `saveSheetModel`).
- **From the reviews (fixed):** an agent could ask for Auto, or for a model that the window does not offer, and the question did not say what was paid; the question left the images out of the price; the sheet and the single angles did not see that the main image of a minor was made from a text with swimwear, nor an age changed while the review was open; the clay sent the moodboard; a number where a project file should have words closed the window.
- **Left for later:** the face, the materials and *Combine* of the Creature Workshop still run only on fal or Higgsfield (#240).
- **Personal - QA:** passed on its nine points, with one key of each provider and none, in both themes and at 400 px. A double click asks once and makes one request. Nothing was paid.
- **Checks:** 1885 unit tests pass (2 only for Windows), the ten browser suites, types and the public release check.

## 2026-12-30: Additional look references are gone (#241)

- **Decided by the user:** remove them unless they had a use. They had none of their own: turnarounds are the *Angles* and the *3-View Sheet*, materials are in the *Creature Workshop*, scale fits in *Consistency notes*, and an expression belongs to a shot. No generator read them.
- **An older project** opens as always: `referencesOf` (`src/utils/savedLists.ts`) leaves the five fields out without a word, as the user asked. Other fields that this version does not know are still kept (#95). The image files stay in the folder of the project.

## 2026-12-30: Do and don't has a format, AI refines it and Filming reads it (#243)

- **Now** (`src/utils/doDont.ts`): any text is arranged as `DO: …` and `DON'T EVER: …`, one rule per line, without AI, on leaving the field and wherever it is read. English and Spanish. The rules go into the request that writes the video prompt (`shotVideoPrompt.ts`), 400 characters of each kind, only whole rules; the field says when some are left out. Agents can read and write it.
- **Refine with AI** proposes: Accept or Discard. It says when the proposal has fewer rules.
- **The rule of the parser:** never the opposite of what was written. What can be read in two ways stays together ("Don't: run. Walk slowly." is one line). A title over a list ("Never do:") says the kind of the list; a condition or an exception stays with its rule.
- **From the reviews (fixed):** lists under unknown titles were reversed; a blank line did not end a list; runs of spaces made it slow; marks that are not seen went into the request; closing did not stop the request; a wrong type from an agent emptied the field; focusing the field saved.
- **Also fixed:** a character created by an agent lost its personality, goals, gestures and voice notes; only an update kept them.
- **Second round (fixed):** markdown titles, titles with no colon ("Things to avoid", "Mara never"), other bullets and ❌, blank lines inside a list and "- except at home" could still reverse a rule; "When not working:" is a condition, not a no. Refine cut long lists at 4,000 characters: now all of them go, or it says they are too long. The box of Refine has the colours of the theme, and its button says Stop while it asks.
- **Checks:** 1892 unit tests, types, the browser block of the characters in both themes. QA PASS on #241 and #243 (before the second round of the parser). Known and small: after leaving the field, the first Undo only takes back the format.

## 2026-12-30: The age of a character is chosen in each shot (#242)

- **Before:** the pictures of other ages were made and nothing used them.
- **Now** (`src/utils/shotAge.ts`, `ShotPrompt.ageSelections`): the card of the shot has an Age list beside the outfit. Everything the shot sends reads its cast through `referencesInShot`: the picture of that age, the age in words, no sheet, angle or outfit picture of the main one (the outfit is told in words). It holds for the image, filming, Kling elements, context memory, the continuity check and a list of references edited in Advanced.
- **Not used:** the frame of the shot before, or the establishing one, when somebody has another age there.
- **The rule of the age:** a shot with somebody under 18, by the chosen age or by one of the pictures, is not sent with swimwear or underwear in the text. Checked before the review, in it and before each request, also for an edited text and a new camera angle.
- **Swimwear needs a known age (reviews):** the text of a shot may speak of swimwear or underwear only when everybody in it has an age of 18 or more, the main age included, and is in Concept. The outfits with swimwear are not offered to anybody else.
- **A frame from before the age was changed** is marked in the card, and is not filmed until it is made again or the user presses "keep it". The same for start and end frames, and for takes and frames of other shots used as context. Each version keeps the ages it was made with (`imageRecords[url].ages`, `frameAges`, `edgeAges`); Relight, Inpaint and Angle ask the same rule.
- A removed age, or one with no picture, is the main one. Removing one that shots use is asked first. Choosing an age drops the texts AI had rewritten for the one of before.
- **Reviews:** Neon (1 HIGH), Security (Alt) (2 HIGH), Security (Claude), four rounds: all fixed. Left out, older than this: scene bursts and marketing images do not ask the rule of the age (#247).
- **QA:** passed in the browser, both themes (choosing an age, frames from before, swimwear refused, Relight).

## 2026-12-30: One moodboard, and each image says if it goes with Concept (#244)

- **Before:** the Moodboard page and Script > Moodboard were two lists. Only the one of Script went with the images of Concept, and nothing said so.
- **Now** (`src/utils/moodboards.ts`): one board, the one of the page. `withConcept` in an image says that it is sent. A project of before is joined when it opens: the images of Script stay sent, those only in the page are not until they are ticked. No image or note is lost; ids that clash get a new one.
- **Where it is said:** a "Concept" badge on the image, "Send with Concept" in the bar of the selection, how many go and how many the model takes in the status bar. Script shows the same images, with "Send", "Delete" and "Send none".
- What agents add, or what is put in the page, is not sent until the user ticks it; what is uploaded in Script is.
- **Reviews:** Neon and Security (Alt), MEDIUM only, fixed: damaged boards (null items, connectors, layouts) and very large ones. UX: the bar of the selection is outside the canvas that zooms, and at the bottom under 1100 px.
- Undo does not cover the moodboard, as before: it covers the timeline, references, shots and Library.
- **QA:** passed. It found that a file with its categories lost showed no image: they go to the first category now.

## 2026-12-30: Help beside what is not evident, and every price in sight (#239, first part)

- **Problem:** controls whose effect nobody could guess, some paying ones with no price beside them, and names that did not say what they do.
- **Help** (`src/components/HelpTip.tsx`): one line under a title (`HelpLead`), and a "?" (`HelpTip`) only where one line is not enough. It is the browser's own popover. There are six: 3-View Sheet, Base wardrobe, AI Shot Director, Burst Frame, Video Model and Send cut to timeline. A question about money or files closes it. An older browser shows no "?".
- **Prices beside the button:** Relight, each step of the Creature Workshop, variants, scene bursts. They are worked out with what the review uses, and tests compare the two. An unknown price is said.
- **Names:** Smart reference matching (was Context memory), Check shots for drift, Re-film flagged shots, Auto-retry on drift (up to 4x image cost), Auto re-film on drift (up to 3x video cost). Settings has two groups: "Inside this app" and "From Claude or Codex".
- **Texts of the proposal that the code did not back, corrected:** consistency notes go to the portrait and the 3-View Sheet, not to Angles; the retry of Storyboard is up to 4 images, not 3; the check of drift sends the frames of the storyboard to Gemini, so it is not "text only"; AI Shot Director for one scene replaces its shots.
- **Reviews:** Neon (4 HIGH), Security (Claude), Security (Alt) (1 HIGH), UX (7 changes), two rounds: all fixed. Among them, a price of variants that left out the current image, a tap on a phone that pressed what was behind the help, and the help painted over the question about money.
- **QA:** one HIGH, fixed: in a browser without popovers, answering any question broke the page (`closeHelp` gave React a value that is not a function). `tests/e2e/ui.mjs` (help) covers it. The rest passed: mouse and keyboard, three widths, both themes, prices of the workshop and of the variants of Environments equal to their review. Not tried by hand: a real touch screen, and the variants of Props and Branding (a unit test compares them).
- **CI:** the first run stopped at its limit of 8 minutes. A browser test ("two tabs") waited for a key press to end while the dialog that the key had opened waited for its answer: a race of the test, older than this, and not of the app. It answers the dialog first now (1 of 6 runs hung before, none of 12 after).

## 2026-12-30: The review before paying has the focus on Cancel, and the Outfit workspace is gone (#235, two parts)

- **Before:** in the review of one image or one film, the focus was on the button that pays: an Enter still held down could pay.
- **Now** the focus is on Cancel in every review, one or many, image or film (`FilmingReviewPanel.tsx`). `focusCancel` is gone. A browser test (`mock.mjs`) presses the key of before: it neither answers nor pays.
- **Removed:** `OutfitWorkspace.tsx`, which no button opened. A start page saved as Outfit opens Project.
- **Still open in #235:** the bar at 400 px, the focus back to its button after closing the review, and the notice of an outfit that is refused.

## 2026-12-30: Setting in Script takes the place of the World step (#245, #219)

- **Before:** World was a step with about 2,700 lines of forms that no generator read.
- **Now** (`src/utils/setting.ts`, `src/hub/setting.ts`): Script > Story Bible > **Setting**, in Simple and Pro. "When and where" (160 characters) and "Always true on screen" (400). It goes to the AI that writes the script, the shot list, an extra shot, a shot whose lines changed, the Director and the prompts of characters, places and props. Never into the prompt of an image or a video.
- **In sight:** "Uses Setting" beside each button that sends it opens the exact text and can leave it out one time: until one request was answered. A switch turns all of it off. With it empty or off, every request is byte for byte the one of before (tested in the seven).
- **Agents:** `useSetting` in their tools, and the answer says if it was used. They cannot pass over the switch. `project_update_world` answers with what to use now, also to an agent with an old list of tools.
- **Old worlds:** nothing is converted or deleted. **Saved World notes** in Script shows every text, with Copy all, Export JSON, "Use in Setting" with an editable preview, and "Create place in Concept". A damaged World no longer breaks a page (#219).
- **Reviews:** Security (Alt) (2 HIGH), Security (Claude) (5 MEDIUM), Neon (2 HIGH), UX (2 HIGH; a third, older, stays in #235), two rounds: fixed. Among them: text behind 400 spaces was sent and not shown; characters that are not seen; a key `__proto__` that broke the page; notes that took seconds with a hostile file; the window "Use in Setting" that stayed open over another project; three variant buttons without the label; "leave it out" lost in the middle of a batch; an agent that could switch Setting on again by writing at the same moment.
- **Kept as agreed:** `project_get_story` gives agents the old World, up to 60,000 characters, as data. The screen says so.
- **Not measured then:** whether the images are better with it (see #251 below).
- **Checks:** 1940 unit tests, types, ten browser suites. QA PASS in its seven points. Known and small: the Undo of the bar does not cover the Story Bible, as before; text of a wrong type in a damaged World is only in the exported JSON. Older defects that UX saw are in #250.

## 2026-12-30: With Setting, a place is still described as empty (#251), and Setting compared

- **Compared** (five subjects, one image each, with and without Setting; prompts by Gemini Neon, images by Nano Banana, asked for by the user): with "Lisbon, April 1974" the newsroom and the cafe change much (without it: computers, a water cooler, a street of today), the street a little, the telephone and the character hardly. Nothing that Setting rules out was named in a prompt.
- **Found:** with Setting, none of the three prompts of places said that they were empty, and the newsroom came back with about fifteen people. The likely cause: "never name what must not be there", in `settingBlock`, was read as said for people too.
- **Now** it says "do not name the things that the setting rules out", and the rule of environments asks to write that the place is empty of people. Tests in `setting.test.ts` and `referenceDetailsPrompt.test.ts` fail on the old texts.
- **Tried again:** the three images of places are empty and of 1974, and all 11 prompts of places written with the new text say that they are empty.
- **Depth of Setting** (16 prompts, text only, each by an agent that had not seen the others; an invented city and Lisbon): one line is enough for a known place and time. For an invented one, none of nine details reached the prompts with one line, because nobody had written them; with the two fields nearly full (476 characters) the main ones did; with six topics (about 1,300 characters of facts) small ones came too, but the prompts of places carried almost all of them at once. The proposal is an issue and waits for the user.
- **Reviews:** Neon, Security (Claude) and Security (Alt): nothing to fix. QA PASS in its five points (the text shown is the text sent). Checks: 1941 unit tests, types. One run of three agents at once failed a test of `studioServer.test.ts` (#152, "The user said no."); alone (3 runs) and in a second full run it passed.

## 2026-12-30: Help me describe it: six questions that write Setting (#252)

- **Why:** the comparison above. What was missing was help to know what to write.
- **Now:** Script > Setting > **Help me describe it…** opens one window with six optional questions (technology, buildings, people, signs, light, never seen) and, beside them, the text that will be saved. No AI. The answers are lines "Name: answer" in "Always true on screen" (`src/utils/settingGuide.ts`), the only text that is saved, and are read back when it opens again. The limit of that field is 1000 (was 400), also for agents.
- **Nothing is lost:** what was written before stays, first. A list written by hand under a name ("Never seen:" and lines below) stays whole: taken apart, it would say the opposite. Closing with something typed asks, and so does saving over a text that an agent changed meanwhile.
- **Reviews:** Neon (2 HIGH, 2 MINOR), Security (Claude) (1 LOW), Security (Alt) (nothing), UX (1 HIGH, 4 MEDIUM, 3 LOW): fixed, but for the size of the × on a phone, which is in every window (#250).
- **Checks:** 1945 unit tests, types, ten browser suites. A second look of Neon and UX: nothing left. QA PASS in its seven points. The question about a text changed meanwhile is covered by `tests/e2e/ui.mjs`.

## 2026-12-30: The security review uses the claude-security plugin

- **Found by the user:** no review had used the `claude-security` plugin; it was not installed. What earlier entries call Security (Claude) was the built-in `/security-review`, or the same method by hand.
- **Now:** two checks. The coder runs `/security-review` before the commit; after it, and before any push, Personal - Security (Claude) scans the committed range with the plugin. Both are in the Paseo profiles.
- **First scan** (0.13.1, `823bc03..599b137`, the three commits of Setting, high effort): no findings, 13 of 13 researchers, 281 seconds. It reads the change only, not the whole repository.
- **The alert was tried:** asked for uncommitted changes, the agent answered "SECURITY ALERT" and audited nothing.

## 2026-12-31: Security sweep, the 12 MEDIUM findings (#254, #255 to #266)

- **The scan:** the `claude-security` plugin (0.13.1) read the whole repository at `47edd15`, medium effort: 0 critical, 0 high, 12 medium, 53 low. Its status is **unverified**: 34 candidates have no verdict (#275), 12 of 105 researchers did not return and 68 noted places were not followed (#276). The low ones are in #267 to #274.
- **Requests of the local agents** (#255, #261): the card (`AgentPermissionCard.tsx`, `src/utils/agentPermission.ts`) shows the command, folder, files and changes, not only a title that the agent wrote; what is cut is said. Requests of any agent wait in a queue: before, one took the place of another, and those of the agent that was not chosen were lost. No button to allow in the first half second.
- **Addresses of the internet** (#262): before a tool runs with an address that the project does not load yet, the page shows it whole and asks (`src/services/addressConsent.ts`), for agents and for the assistant. A yes can hold for the site until the app closes.
- **Codex** (#260): its chat runs in `read-only` mode, where it asks the user; its usual mode lets a model say yes. Without that mode there is no chat. Its commands can still read files of the computer (#273).
- **Upscale** (#256): the question shows the price of the In and Out that the agent asks for, not that of the page.
- **Folders** (#257): one picked only as a place is not opened to agents. The picker says it when it is (output, Library).
- **Links to other computers** (#258, #264): the computer is known before a link is followed, also in the ways Windows has to write it. Tested with made-up links on Linux, not on Windows.
- **Files of a project** (#259): checked and read from the same open file. **Film export** (#263): FFmpeg writes in a private folder and the finished film takes a free name (`placeInFolder`). On macOS and Windows, which cannot name an open folder, a very short race is left.
- **FFmpeg** (#265): only the decoders of formats in use (`DECODERS` in `media-facts.js`). The program is still 7.0.2: `ffmpeg-static` has no newer one.
- **Temporary folders** (#266): only those of this user, that nobody else can change, are cleaned.
- **Reviews, two rounds:** `/security-review` (1 MEDIUM: a space of Unicode before an address passed the question), Security (Alt) (4 HIGH: `\\host`, an address first written in a text of the project, other local ports, two more ways of Windows links; 2 MEDIUM, 1 LOW), Neon (1 CRITICAL: an export without end when the name of its copy was taken; 5 HIGH, 4 MINOR), UX (4 HIGH, 4 MEDIUM, 2 LOW). Fixed, but for: the short race on macOS and Windows, the count of refusals that both questions share, a text that begins with an address is asked about (the browser would load it), and small colours of the folder picker and of the changes.
- **Checks:** 1966 unit tests, types, browser suites; `tests/e2e/server.mjs` covers the card and the question. QA PASS in its five points (light theme seen only in the card).
- **Plugin scan of the commit** (`47edd15..7e51ab1`, high effort, verified): 2 MEDIUM, both ways past the question about addresses: a space of Unicode at its end, and a list where a tool expects a text. Security (Alt), asked to look for more, found three: a page written inside a `data:` address, `/api/v1/…` without a computer in front (files of other projects), and any text as the ID of a training. The five are fixed in a second commit, with tests.
- **Second plugin scan** (`47edd15..8764d7b`, high effort, verified): the first two are closed; 2 MEDIUM and 1 LOW more, older than these commits: an address after a comma in the LoRA field, a file of a project read as a web page, and a padded `/api/v1/…`. Security (Alt) added a tab inside a LoRA address, and that the assistant did not check addresses of this server (`allowServedFiles`). `/security-review` added a space of Unicode before `/api/v1/…`, and Security (Alt), in a second look, that a list of known addresses in a field that is one address was not looked at whole. All fixed in a third commit: `src/utils/loraNames.ts` takes only a public https address or `owner/name`; a page is read only from public https; an image that a page gives from another site is asked about.
- **On purpose:** a text that starts with `api/v1/`, or with `https://` and is very long, is refused, also when it is a script: a browser accepts spaces in an address, so allowing them would open a way round.
- **Checks of the third commit:** 1971 of 1973 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites pass.
- **Third plugin scan** (`47edd15..b57eb41`, high effort, verified, 15 min 36 s): the five of the first two did not come back; 1 MEDIUM, older than these commits: on Windows a link to `\\server` without its share, or with one bar more, was read as a folder of this disk. Fixed in `resolveLink` (`file-access.js`), which now reads such a link by its names instead of asking Node: Neon and Security (Alt) found more forms that Node took for local (`\\?\`, `\??`, `\Device`, `\\nas` inside `\\nas\films`, `..` after a device), and `/security-review` one more (`\Sessions\…`). Tested with made-up links, not on Windows.
- **Checks of the fourth commit:** 1972 of 1974 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites pass. The time limit of one dialogue test (500 ms) fails when the browser suites run beside it, and passes alone.
- **Fourth plugin scan** (`b57eb41..71273e0`, high effort, verified, 227 s): no findings. The four commits were pushed and the CI passed.

## 2027-01-01: The paths lost at a save, the questions about money, and the rest of the scan (#181, #267, #275, #276)

- **Files outside the folder** (#181): a project edited by hand can name a file by a path outside its folder. It was not opened, without a word, and the next save lost its path. Now the user is told when it opens, and a save puts the path back (`src/utils/unopenedPaths.ts`), in every field that names a file.
- **Questions about money** (#267, 16 low findings):
  - A yes to a run is for the steps that were read, with their models and prices: each step says its price first. A step that is not the same any more, or whose text did not fit, asks again. Another project stops the run.
  - The price is the provider's list price. A rate typed in the project still wins on the page (#73), with a note that gives the list price.
  - A take as long as its voice or its reference video is measured before the review (`src/hub/takeFiles.ts`, `src/utils/takePrice.ts`). Where only a part is known it says "more than" or "from". Auto has no price in the question of an agent: its model is not known yet.
  - The question of the Video and Image pages has all that goes with the request: frames, references, sound, size, negative prompt, and the text that is really sent (the segments of Kling take the place of the prompt). The page refuses to run if any of it changed after the yes, also a picture swapped for another of the same name (`approvalKey`, `sendsKey`). Upscale compares its estimate in the same way.
- **The 34 candidates** (#275) **and the 124 places** (#276): each was read again by an agent that had to prove or dismiss it. 3 were MEDIUM and are fixed; the low ones are in the issues of #254, without how to misuse them.
  - Files of a save, the storyboard PDF, project.json and the lists of paid work are written in the folder that was checked, also when who shares it changes it for a link meanwhile (`inCheckedFolder`, `folderToWrite`).
  - Chats of local agents got the token of the editor in a place that other accounts of the computer could read. They now start a small program (`studio-mcp-stdio.js`) that reads it from a private file.
- **Reviews, two rounds:** `/security-review` (3 MEDIUM), Neon (1 HIGH: a browser answers an empty address with the page itself, which a save would have written over the path; then 3 MEDIUM and 3 LOW), Security (Alt) (2 HIGH, 6 MEDIUM, 3 LOW). Fixed, but for one LOW: `addressNumber` keeps the addresses it has seen until the page closes.
- **UX** (3 HIGH, 4 MEDIUM, 2 LOW), fixed: the Film button had the whole explanation of the price (`shortPrice`); "8 s" was shown for a take whose voice could not be read, and "8s fixed" for models that last as long as their audio or video; the question about money was a wall of text (`lineStyle` in `BackendQuestions.tsx`); a free step said "price not known", and a run without shots yet "US$ 0.00". Left: the names of the arguments in a question are those of the tools ("prompt:").
- **QA** (real browser, mock mode, fake agent): no failure in seven points. Not checked there: a run of the Studio Agent, which needs a model of text (its unit tests use the real state of the app, and UX saw its question in the app), and a picture swapped for another of the same name (unit tests). Found on the way: the Images page gave an exact price for Auto to an agent; fixed.
- **Checks:** all unit tests pass (1984 of 1986, 2 skipped), types, build, public release check and the eight browser suites. The fake agent of the tests now starts the bridge, as a real one does.
- **Plugin scan** (`71273e0..06163b8`, 0.13.1, high effort, verified, 701 s): 1 LOW. *Film all* and the question of an agent took the length of a voice or a reference video from the project file, so an edited project could show US$ 0.07 for a take billed at US$ 84. Now that length is not used (`filesOf` in `src/hub/filmBatch.ts`): the line of such a shot gives the price per second. Its test fails with the old code.
- **Reviews of that fix:** Neon found the same in Upscale (HIGH): a video whose length the page could not read took the one of the project, and was sent whole. Now it is refused, with the reason, and the saved length is never used. Security (Alt): an empty model in a shot hid the model and the price from the question of an agent (MEDIUM), and a size written in another way ("4K") got the price of the small one (LOW). The three are fixed, each with a test that fails with the old code. In a second look Security (Alt) found that an input of Upscale that was not read yet was asked about at US$ 0.00 (LOW): now nothing is asked (`readyInput`).
- **A browser test that failed once in a while:** `tests/e2e/ui.mjs` measured the bar of the moodboard while the window was still changing size. It now waits up to 3 s for it to settle.
- **Checks of that fix:** 1987 of 1989 unit tests pass (2 skipped), types, build, public release check and the eight browser suites. QA PASS in its four points, in a real browser: a video of 6 s that the project calls 0.5 s is priced by its 6 s. Not seen there: the refusal of a video without a length, as the browser found it (unit test).

## 2027-01-01: The LOW findings of the security sweep (#268 to #274, #277 to #279)

- **Files and addresses an agent gives** (#268, #269): one rule for every page (`agentMediaUrl`, `pickMediaUrl`). A file outside the folders of the server gets the same answer whether it exists or not. A markup of Review is an image by its bytes, not by its name.
- **Sites of a project** (#269): a project that loads media from the internet names the sites and asks before it opens (`src/utils/projectSites.ts`); sites it had when it was saved here are not asked again. The Library and the Images page do not load files on the internet of projects that are not open (`isOnTheWeb` reads an address as a browser does).
- **Exports and media on disk** (#270 to #274, #278): an original outside the project is asked about before an export (`allowOriginals` in `studio-services.js`); files are held open while FFmpeg reads them (`held-files.js`); results of providers are only taken from public https addresses (`providerJobUrl.ts`, `providerMedia.ts`); a ComfyUI workflow shows its nodes and its files before it runs (`comfyConsent.ts`); the chats of local agents start with fewer variables and name their own servers.
- **Spending of agents** (#277): the yes to a batch is for the words and the files of each shot. A shot with another picture, one more reference or other words is not filmed. The assistant has Stop, and ends by itself after 25 steps (`assistantTurn.ts`). Bursts belong to their project. Questions name the model and the picture of an edit, and count the takes that Gemini watches.
- **Prices:** Veo takes 4, 6 or 8 s (it was sent without a length, and old shots with 5 s now film 4 s); MiniMax H3 includes 5 images and the others are added.
- **FFmpeg** (#279): its SHA-256 is checked at each start and in the Docker image (`scripts/check-ffmpeg.mjs`).
- **An old bug found on the way:** the storyboard PDF printed the pictures that are files on disk as broken; the policy of the page blocked them.
- **Reviews, first round:** `/security-review` (1 MEDIUM, 1 LOW), Security (Alt) (3 HIGH, 6 MEDIUM, 1 LOW), Neon (3 HIGH, 6 MEDIUM, 2 LOW). **Second round:** Neon 2 HIGH and 1 LOW, Security (Alt) 1 HIGH (the same as one of Neon) and 1 MEDIUM, `/security-review` 2 LOW: fixed, each with a test but for the fallback of `MediaImage`. The exact comparison of files is possible because a save does not change the addresses in memory. **Third round:** Security (Alt) 1 MEDIUM (a picture of the cast changed in Concept after the yes was sent with the next shot; now the pictures of Concept count too, also for storyboard images), and with Neon 1 LOW (the made-up name in `isOnTheWeb` was one that can exist): fixed, with tests.
- **UX** (3 HIGH, 4 MEDIUM, 1 LOW), fixed: the question about originals can stop the export (Cancel made the film anyway); a no to the sites of a project is not told as a failure; the Library says why a file on the internet cannot be seen, and does not offer to download or add it; the ComfyUI question separates its files; Stop is a button; the price of H3 says how many images it counts; questions about money without the names of the arguments.
- **Another round of Neon and Security (Alt)** over those fixes: 1 HIGH (the view of a place that the app makes by itself while it draws a batch stopped the next images: `viewsMadeHere`), 1 MEDIUM and 2 LOW, fixed.
- **QA** (real browser, mock mode): five of seven points PASS, two in part. It found that "Use originals" made the film with the copies: the server does not read a file outside the folders that are open, and said nothing. So the server asks now, with a box for the originals, and only about those that it would use; its test looks at the colour of the film. The other one is a card of the Library with a file on the internet, which QA could not make.
- **Last round**, over the question of the server: Security (Alt) 1 HIGH (a link could lead to another file once the question was read: the film now takes the file that was shown) and 3 MEDIUM (many ways to write one address hid a name; the only file of a clip was not asked about, also found by `/security-review`; a view that the app made could take the place of a character), Neon 1 MEDIUM (Cancel while the question is open) and 3 LOW, UX 1 MEDIUM and 2 LOW (texts). Fixed with tests, but for the order of the references of an image, which is not compared when the app made a view.
- **Left on purpose:** sites that arrive by a live change of a collaborator are not asked about; names of the local network are not resolved; "File not found" is still said inside the folders of the server; a question can come once more when an address changes.
- **Checks:** 2037 of 2039 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites, all on the last code.
- **No test of their own:** MachGen without its switch, `project:load` when the file is swapped, the download of a result whose address changes.
- **Plugin scan** (`89fd627..b597f87`, 0.13.1, high effort, verified, 1153 s): 2 LOW, fixed in the next commit.
  - An address of a project with a broken escape (`%ZZ`) or a tab got past the check of #269, so a save could ask a provider with the key of the user (only reading; the key was not shown). The page and the relay now use one rule, `asksForKey` in `src/backend/providerKeys.ts`, on the address as it is sent.
  - `isStructuredShotPrompt` and `hasDialogue` still took quadratic time with `\r`, U+2028 and U+2029, which also start a line for a pattern with the flag `m`. With 40,000 of them: 1.4 to 3.8 s before, 1 ms or less now.
- **Reviews of that fix:** Neon (LOW) and Security (Alt) (MEDIUM) found the same case left, brackets that never close in `hasDialogue`: fixed. `/security-review`: nothing. The new tests fail with the old code.
- **QA of that fix** (real browser, mock mode): the save asks for neither address with a key, and keeps both in the project. A prompt of 500,000 `\r` opens in Advanced in 6.5 s, most likely the text box drawing that many lines (not measured apart), and the page answers; a script of 100,000 open brackets opens at once. Library and Edit try to show those addresses as pictures: the policy of the page blocks them, and the relay is not used.
- **Not covered:** other places of the page that read a file of the project by its address, when the user uses it, do not have this check.
- **Checks of that fix:** 2038 of 2040 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites.

## 2027-01-01: Higgsfield: models, requests and prices checked against its site (#280, #281, #282)

- **What was wrong:** the 16 models in use were compared with the schemas and pages that open.higgsfield.ai publishes. Kling v3, Hailuo, Wan 3.0, LTX and HappyWan were sent fields or values of fal that it does not take; MiniMax H3, PixVerse 6 and DoP Lite are not there; the price shown was the one of fal, also when Higgsfield films.
- **Requests** (#280): `higgsfield.fields` in `videoModelSpecs.ts` says what changes from fal. `higgsfieldContract.test.ts` checks every body the app can make against the published schemas (`__fixtures__/higgsfield-schemas.json`).
- **Prices** (#281): a model has a price for each host (`higgsfield.price`, also without sound and for longer takes), and the one shown is that of the host that will film (`videoTakeRate`). It changes when Settings is saved, without a reload. The 16 pages are read at each start like those of the other providers; the 18 prices read were equal to the built-in ones.
- **New models** (#282): Seedance 2.6 and 2.6 Flash, Kling 4.0 and 4.0 Flash (only on Higgsfield), HappyWan Prime and Kling 4.5 Preview also there, and Muse Image 2.0 (text and up to 10 references, 1K and 2K).
- **DoP Lite** stays in the table of models, out of every picker: a project saved with it keeps its choice and is told who removed it.
- **A model without a rate has no price:** `resolveCostRate` gave the first price of the same provider, so Soul Cinema showed that of Soul.
- **Reviews:** Neon (2 HIGH: the price did not follow Settings; sizes of Muse), Security (Alt) (the first of those too), `/security-review` (nothing), UX (2 HIGH: DoP Lite changed to Auto without a word, the price of Soul Cinema; 1 MEDIUM, 1 LOW): all fixed. Neon and Security (Alt) looked again: nothing.
- **QA** (real browser, answers of Higgsfield made up): four of five points PASS. The fifth in part: Muse was seen in Concept, Storyboard and Marketing, but its sizes only in Images; the pickers of outfits and angles were not tried.
- **Checks:** 2049 of 2051 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites. The contract tests fail with the old code. No real generation was made: that Higgsfield takes the requests is known by its schemas only.

## 2027-01-01: fal: prices, limits and options checked against its API (#283)

- **What was wrong:** the 78 fal endpoints in use were compared with the schemas and price pages of fal. All the live ones take what the app sends; what did not agree were prices (Wan 2.7 at 1080p, Hailuo 2.3 at 10 s, PixVerse C1 with sound, Seedance with a reference clip), the ratio of Filming, the sizes of images, and the limits of prompts.
- **A price is that of the take** (`Take` in `videoModels.ts`): its sound, its length and its reference clip count. The seconds of a clip are billed too, so the line says "+ N s of reference video". A clip that smart matching may add when filming makes the price of a batch, and the question of an agent, "more than".
- **Filming sends the ratio of the project**, the nearest one each model has (`pickVideoAspect`).
- **A prompt longer than the model takes is not sent:** the review says so under the prompt, and Film is off. Nothing is shortened.
- **Sizes of images:** the choice is shown only where it changes the request. Seedream 5 and 5.5 get their real 1K and 2K pixels, each with its price. In Images the size starts at 2K, so Seedream 5.5 on fal there is now US$ 0.0525 and a 2K picture; before it said 2K, made 1K and cost US$ 0.03. Project Hub starts at 1K: same price as before.
- **PixVerse C1** takes 7 references and its prompt names them (`@image_1`). Krea 2 Large keeps 3:4. Seedance 2.5 at 4K goes to fal when that is the chosen provider.
- **The clip of a shot** is checked before it is measured or sent: only a file of the app, a blob, a video in the data or a public https address (`isSendableVideoUrl`, `ownClip`).
- **No live price** for Nano Banana 2.1 on fal: its page only has the price per token.
- **Reviews, two rounds:** `/security-review` (1 MEDIUM), Neon (2 HIGH, 2 MEDIUM, 2 MINOR), Security (Alt) (1 HIGH, 1 MEDIUM, 1 LOW), UX (1 HIGH, 2 MEDIUM, 2 LOW). Fixed; Neon had nothing more. Left as it is, one MEDIUM of Security (Alt) that was there before: a clip in another folder that the user chose to leave there when opening the project can be sent, the same rule as for images.
- **QA** (real browser, provider answers made up): sizes, modes, ratio, limits of prompts, prices of Kling, Hailuo and Seedance with a clip, and Seedance 2.5 at 4K on fal PASS. It found that Batch in Concept said "2K" for models that have no size (Flux, Ideogram): fixed (`getBatchSize`), with a test. Not tried by QA: the second shot of Film All with smart matching ("more than US$ …"), which `headlessApp.test.ts` covers, and some sizes in the review of Storyboard.
- **Checks:** 2059 of 2061 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites. No real generation was made.

## 2027-01-02: Runway: prices, limits and uploads checked against its API (#284)

- **What was wrong:** the Runway models were compared with Runway's OpenAPI file, its price page and the guides of each model. Every model and the version header still exist, and 61 of 63 prices are read at start. What did not agree were mostly rules that only the guides have.
- **Ruby (HDR)** costs 20 credits per second, 40 when the source is over 4 megapixels: the app said US$ 0.50 per clip. A file of this computer is uploaded to Runway first (`uploadToRunway`), because a request takes about 3.9 MB. An address that is private or signed is not sent as an address: its bytes are. A rate that somebody saved for Ruby is now per second, and no longer per clip.
- **Limits:** Kling O3 counts the frames in its 7 reference images; Eleven v4 takes 2,500 characters; Kling 4.0 and 4.5 take a shorter prompt when it is not in English; Gen-4.5 and Gemini Omni Flash refuse a frame whose width is under half or over twice its height (`imageHeader.ts` reads the size from the first bytes); reference audio is MP3, WAV, FLAC, M4A or AAC. All of them are said before anything is sent.
- **Prices:** each reference audio of Grok Imagine 1.5 is one credit; GPT Image 2.6 by ratio; 4K of Kling 4.0 and HappyWan Prime is offered with its price. No live price for Kling 4.0 in 4K nor GPT Image 2.6: the built-in ones are used.
- **Seedance 2.5 drafts** are counted as kept for 7 days and finished at up to 1080p: the guides and the schema do not agree, and this is the shorter one.
- **Reviews:** `/security-review` (nothing), Neon (2 MEDIUM, 1 LOW), Security (Alt) (2 MEDIUM, 1 LOW): all fixed; Security (Alt) looked again: clean.
- **QA** (real browser, answers of Runway made up): seven of nine points PASS. In part: an `.ogg` as reference audio is refused in Video, and Filming was not tried. Not tried: the limit of Eleven v4 (a unit test for its number came with #285). Seen: the Upscale dialog says "Output 3840×2160" with Ruby, which keeps the size of its source; the price is right.
- **Checks:** 2074 of 2076 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites. No real generation was made.

## 2027-01-02: The same take or image for less (#285)

- **What it does:** under the price of Video, Images, Concept, Storyboard, Batch and the Filming review, a line says when the same model costs less at another provider. *Compare prices* lists every cheaper way: same model, similar features, lower-cost ones, and apart those whose provider has no API key here. Nothing changes by itself: *Use* changes the model (with *Undo*), *Route via…* and *Add key…* open Settings on that row. In Simple only the line for the same model shows by itself. Settings → Models → *Show price suggestions* turns the lines off.
- **Which models are compared** (`cheaperModels.ts`, `videoPriceOptions.ts`, `imagePriceOptions.ts`): only those that can make this very take: its frames, references, sound, clip, length, ratio. What waits on the page and the model of now does not use also counts: a model that would use it makes another take. "Same model" is a list made by hand, never guessed from names.
- **Prices** are provider list prices, never the rates of a project. Another size, length or look is said, and is never sold as a saving.
- **Filming review:** *Use* closes it and asks again with the other model, also in a project that asks no more (`review: 'always'`): nothing is paid without that yes.
- **Found on the way:** Seedance 2.5 on BytePlus showed the price of fal. It has its own now; with a clip or reference audio it is filmed on fal, at fal's price.
- **Model lists** have prices and can be sorted by price, and the one of Video opens to the left when the right column would cover it.
- **Agents** get the comparison in the state of the page (`priceComparison`), to tell the user; they change nothing with it.
- **Left out:** Upscale and `project_list_models`.
- **Reviews:** `/security-review` (2 MEDIUM: a review skipped after *Use*; a wrong provider price), Security (Alt) (the first one too, and 1 LOW), Neon (4 HIGH, 4 MEDIUM, 2 LOW: names of the Images page, references that would be dropped, prices without the references of the tray, the wrong row of Settings, 21:9), UX (2 HIGH, 6 MEDIUM, 2 LOW: Escape closed the whole window, lists too tight, a false "filming cancelled"). All fixed, and Neon looked again: clean. One comparison takes 1.8 ms, so the pages do not keep it: a kept one could show an old price.
- **The bar of Concept** has no room for a link beside the price, so the price itself opens the comparison (UX looked: approved).
- **QA** (real browser, nothing generated): seven of eight points PASS: the promised price is the one shown after the change in every model tried, no request leaves with *Use*, references are never dropped, Simple and the switch of Settings. In part: the saving of several images in Batch was seen only with one. Not tried there: *Use* in a project with "Don't ask again", which has a test on the real hub.
- **Checks:** 2102 of 2104 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites. No real generation was made.

## 2027-01-02: A file left outside the project is never sent

- **What was wrong:** a project can name files outside its folder. After "Leave them where they are", one that was in the folder of another project opened or listed in the same session could still be read by the page, and sent: the clip that a take follows, and also images, sketches, frames and voice samples. A file anywhere else on the disk could not be read, so it never left.
- **Now:** `src/utils/outsideFiles.ts` has the lists of `projectService` and compares files, not texts (spaces at the ends, a query, `%73` for `s`, `file://localhost`). `readableToSend` stops every reader that sends a file or makes a new one of it: also Upscale's local steps, Burst, the canvases of Inpaint, sketches and markups, and what an agent names. A save compares the same way. The files still show.
- **The user can accept one:** what is picked by hand (Library, media bin, *Edit sketch*, *Annotate*) asks and can be copied into the project. The yes that lets an agent see a file does not let it be sent: the page asks.
- **The window of the question** says that the ones left are never sent to an AI model, and its button is in the singular for one file (UX).
- **An outfit** stops when one of its pictures was left outside: it was skipped, and the image paid without it. A markup cannot be saved before its picture shows.
- **Left out, as nothing is sent:** the exports to MP4 and PDF and the waveform can still read such a file.
- **Reviews:** `/security-review` (3 MEDIUM), Neon (3 CRITICAL, 2 HIGH, 2 MEDIUM, then 2 HIGH and 2 MEDIUM), Security (Alt) (3 HIGH, 1 MEDIUM, 1 LOW, then 2 HIGH and 1 MEDIUM): fixed, but for the exports and the second question to an agent, which stays on purpose. All three looked again: clean.
- **QA** (real browser, provider answers made up), two rounds: the window with one and several files, Filming, the image of a shot, outfits, *Edit sketch*, *Annotate*, Upscale, the Library pickers, saving, *Copy into the project* (the files are sent then) and a project with only its own files (no question anywhere): PASS. Not tried: *Use as Motion Ref* with a clip of the project itself.
- **Checks:** 2106 of 2108 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites. No real generation was made.
- **After the first commit,** the scan of that commit with the claude-security plugin found two LOW, both fixed in a second commit:
  - Gemini read the path of an address with its own function, which kept what follows `#` or `?`: a crafted address could be checked as one file and opened as another. `fileUrlToPath` of `src/utils/fileUrl.ts` is now the only one.
  - Trimming an address with a million spaces froze the page (quadratic pattern). It is trimmed by position now.
- **Local library on Windows:** its addresses were written by hand (`file://C%3A/…`, not a valid address), which the shared function would have refused. They are written with `filePathToUrl` now.
- **A list of the local library** could name files outside its folder with `..`; such an entry is left out now (Security (Alt), MEDIUM, older than this change).
- **Reviews of the second commit:** `/security-review`, Neon and Security (Alt): that MEDIUM, fixed; the rest clean.
- **QA of the second commit** (real browser, provider answers made up): files of the project with `#`, `?` and `%` in their names show, play and are sent whole; a file left outside is refused, also with spaces or `#x` after its address; *Use as Motion Ref* with a clip of the project asks nothing: PASS. In the local library an asset is added, but thumbnails and previews do not show: the browser blocks `file://`, as it did before (#287).
- **Checks of the second commit:** 2110 of 2112 unit tests pass, 0 fail (2 skipped); types, build, public release check and the eight browser suites. No real generation was made.

# Handover

What an agent needs in order to continue, on any machine. Keep it short and current: **rewrite**
the State and Next steps sections at the end of every task. Don't append to them. The detail of
each change and its test results goes to [ai_journal.md](ai_journal.md), which is the history.

Updated: 2026-12-13, release notes for the fork (on top of `19dd89f`).

## Rules from the user (always apply)

- **Language:** reply in Spanish.
- **Workflow, one item at a time:**
  1. Verify the problem in the code.
  2. Fix it and add tests. A new test should fail on the old code.
  3. Update `ai_journal.md` and this file.
  4. Commit locally.
  5. Report, and end with "¿Subo `<hash>` a la rama main de tu fork y sigo con …?".
- **Commit and push only when the user asks.** Pushes go to `git push fork main`. If the user only answers "si", push and continue with the next item. Never amend, rebase or force-push.
- **Sync with upstream** using `git merge upstream/main` only: no rebase, no force-push.
- **Remote branches:** don't delete or change them without asking.
- **Tokens:** never read or copy the CLIs' OAuth tokens. Agents sign in through their own CLI login (see docs/local-agents.md). From Codex's config, read only `config.toml`, and only for MCP server names.
- **Agent text turns stay text-only:** no MCP, no fs, permissions rejected, restricted mode, temporary cwd.
- **corsproxy.io:** don't reintroduce it. It sends the user's key to a third party.
- **No paid runs:** don't run real local-agent turns or paid provider runs. Probes with no cost (for example a fake `CODEX_HOME`) are fine.
- **Media on disk:** don't duplicate it. A take that is already a file of the project stays where it is, even if its name doesn't match `shot_NN_video_vK`; videos are 15–20 MB each. Only new take data (remote, `blob:` or `data:` URLs) is written to new files.
- **Screenshots:** never of the full desktop. Page screenshots through CDP are fine.
- **Processes:** stop only the ones you started yourself. E2E Electron is the `electron.exe` whose command line contains `avpe-e2e-profile`.
- **Privacy:** the user's email is private.

## State

- **Name:** the fork ships as **AI Video Studio**: package `ai-video-studio`, appId `com.aivideostudio.app`, data folder `%APPDATA%\ai-video-studio`. It installs next to upstream's AI Video Production Editor. On its first start it copies the old data folder once (`electron/user-data-migration.js`). Credit to upstream is in NOTICE, README and the About dialog. The licence is GPL-3.0-or-later.
- **Upstream base:** merge base `d18345d` (upstream 3.4.0); the fork adds 139 commits.
- **Model pickers grouped by provider, everywhere:** Filming, Concept, Storyboard, Marketing, the Images and Video workspaces, and the outfit/angle/sheet/clay selects group models by the provider that really runs them and hide providers without an API key.
  - Host logic: `src/utils/modelHosts.ts` (shared), `videoModelHosts.ts`, `imageModelHosts.ts`; live keys and routes: `src/services/modelAvailability.ts`.
  - UI: `src/components/ModelPicker.tsx` (dropdown with chips), `HostGroupedSelect.tsx` (native select), `filming/VideoModelPicker.tsx` (wrapper), and the `hostGroup` prop of `imageGen/ImageModelPicker.tsx`.
  - Auto picks only runnable models everywhere. Generation stops with "… cannot run: reason. Nothing was sent." before any paid step (Filming, Video, Images, Concept, Storyboard, Marketing).
  - When adding a model id to a workspace, add it to the host sets in `videoModelHosts.ts` / `imageModelHosts.ts`; an unknown id falls back to Replicate (video) or the Gemini route (image).
- **Runway video models:** 24 text/image-to-video models (all of Runway's with a published price, except Kling 4.0 4K). One spec per API model in `src/services/runwayVideoRequest.ts` (`RUNWAY_VIDEO_SPECS`), prices in `runwayVideoPricing.ts`, app ids, hints, aspects and durations in the single table `RUNWAY_MODEL_TABLE` of `runwayVideoOptions.ts`. Filming (`filmingShotSettings.ts`) and the Video workspace derive everything from those; adding a model = spec + price + one table row, and `runwayContract.test.ts` validates every UI combination against the vendored OpenAPI spec.
- **Save frame:** the Edit page source monitor and the Library quick look (videos of the current project) save the current video frame as a native-size PNG image asset ("Save frame" button, Ctrl/Cmd+Shift+E; MCP `media_save_frame`). Pure logic in `src/utils/videoFrameStill.ts`, capture/save in `src/services/videoFrameStill.ts`; written to `media/images` through `writeMediaIntoProject` (projectService) when the project has a folder; the video is never copied. Proxied clips are captured from the original file when it is a local file (`localOriginalUrl`: no remote/UNC URLs) and Chromium decodes it. Notices and guards are pure helpers in the same utils file.
- **Settings → Models (provider and model switches):** stored in localStorage `model_toggles_v1` (`src/services/modelToggles.ts`; pure parse/catalog in `src/utils/modelToggles.ts`; UI `src/components/ModelTogglesSettingsSection.tsx`; re-render hook `useModelTogglesVersion`).
  - The switches apply after the real routing (`applyModelToggles` in `modelHosts.ts`, `blockedBy: 'off'`): `resolveVideoModelHost`/`resolveImageModelHost` wrap `routeVideoModelHost`/`routeImageModelHost`. A provider that is off is never replaced by a fallback.
  - Provider level is also enforced in the services: `assertProviderOn(host)` right before each new paid submission (fal, Replicate, Runway, xAI, Higgsfield, BytePlus, MachGen, MAGI-2, Gemini image/video, LTX). Polls/collects stay allowed; Gemini text is not blocked.
  - Model level is enforced by the resolvers (pickers, Auto, pre-flight, Smart router) and `assertImageModelCanRun` in Project Hub's direct paths. Fixed-model tools (editor AI effects, Burst, node pipelines, inpaint, relight, MCP setters) follow only the provider switch.
  - Every workspace list registers itself (`registerModelList`) at module load; Settings groups them into model families (`modelFamilyKey`) under the real host. A new model list must be registered to appear in Settings.
- **Library image pickers:** shared `src/components/LibraryImagePicker.tsx` (`LibraryImagePicker` inline grid with search/Escape, `ReferenceImageAdder` "From library" + "Upload") and pure `src/utils/libraryImages.ts` (`libraryImagesFromAssets`, `isOfferableLibraryUrl` URL rules, `addReferenceImages`, `safeReferenceName`, `urlForState`). Used in Create Video (start/end frame, storyboard and Veo element refs; images from `useLibraryAssets`: current + recent projects), Project Hub Filming start/end frame and Storyboard context refs (`filmingLibraryImages`: current project), and the Filming Advanced window.
- **Project file IPC containment:** `electron/project-paths.js` (`resolveProjectTarget`) keeps the `project:*` file handlers and `project:save` assets inside the project folder (lexical check only).
- **Release notes:** `docs/release-notes/ai-video-studio-1.0.0-beta.1.md` lists every fork change. The version is not decided: the advice given is 1.0.0-beta.1 instead of continuing upstream's numbers. `fork-release.yml` does not use that file yet (fixed notes plus `--generate-notes`).
- **Margin:** no billing margin anywhere. Upstream's 2% belongs to its hosted service.
- **Reviews:** 4, 5 and 6 are complete. Sections R4-*, R5-* and R6-* in the journal have the detail.
- **Codex writer turns:** they delete their saved thread afterwards (`electron/codex-thread-cleanup.js`).
- **Antigravity writer turns:** they add only the flags that the local `agy acp --help` lists.

## Next steps

1. Before releasing, the user is asking for things the app still misses, one at a time. Done: model pickers grouped by provider everywhere; the 18 extra Runway video models; "Save frame" (all three in the release notes; leftovers in items 5 and 7). Pickers not converted yet, if the user wants them: Photo inpaint (two selects), Project Hub inpaint, NodeWorkspace (uses labels, not ids), Avatar, SetDesign world models, BurstScenePanel, Upscale.
   Done too: Settings → Models (provider and model switches; leftovers in item 8); reference images from the Library when generating video (leftovers in item 9).
   **Improvement tasks the user added (2026-12-13), not started:**
   - **Project management (needs brainstorming first, with the user):** the project UI is confusing (Project Hub "Switch project", the Project menu, autosave, recent projects). The user wants a traditional menu: Open project / Save project / Close project (probably also New, Save as, Recent). Replaces the old "no Ctrl+S" item (item 7). Brainstorm the best shape before coding.
   - **German → English:** find every German UI text/message and translate it to English. Heuristic count on 2026-12-13: ~189 source files with German-looking strings (umlauts or common words; includes comments), most in PhotoWorkspace, fusion-shared/nk/exercises, shotdesigner/commands, sound-pro/commands, MediaImportPage, set-pro, sceneMapTools. There IS an i18n module (`src/i18n`: de/en/fr, `setLanguage`/`getLanguage`, key `aivideo_lang`) but only the landing page uses it (3 files); the app UI is hard-coded. So this task = hard-coded English everywhere; a later separate task = real multi-language support for the app UI (extend `src/i18n`).
   Known and kept (older bugs, reported to the user):
   - Creature workshop swaps Soul (Higgsfield) to Seedream 5.5 when there is no Higgsfield key.
   - ComfyUI URL: the Images workspace saves `url`, localModelService reads `baseUrl`.
   - Outfits: "same" falls back to Replicate Seedream 4.5 for many models.
2. The user picks the version (1.0.0-beta.1 advised, or 3.5.0-beta.1). Then, if they want:
   - rename the notes file to the chosen version;
   - make `fork-release.yml` use the notes file (`--notes-file`);
   - for a pre-release, note that the About dialog links to `/releases/latest`, which skips pre-releases.
3. The user tests the installer from the "Fork Release" workflow on their machine. Things to check:
   - It installs next to upstream.
   - Settings and keys are copied on the first start (close the old app first).
   - The About dialog shows the name, the attribution and the GPL.
   - After pressing "Connect" again, the agents work.
   - A Codex script turn leaves nothing new in `~/.codex/sessions`.
4. Publish the release: on GitHub, open Actions → "Fork Release" → Run workflow with the chosen version (tick pre-release for a beta). The user starts it; `gh` is not installed on their Windows machine. The workflow stamps the version itself.
5. Runway, pending (the user chose to leave them for later, 2026-12-13):
   - **Not offered until Runway publishes a price:** MiniMax H3 High-speed (`hailuo3_highspeed`), MiniMax H3 Lite (`hailuo3_lite`), Kling 4.0 at 4K.
   - **B, video-to-video:** Aleph 2 and the edit/extend/reference-video modes (`/video_to_video` and the models' video inputs).
   - **C, other Runway endpoints:** image models (text/image to image), upscale, HDR beyond Ruby, Act-Two (character performance), avatars, audio (sound effects, voice isolation/dubbing beyond today's TTS and voices) and 3D.
7. Save frame, pending or untested:
   - Library quick look: the notice is lost if another project is opened during a capture (App unmounts the Library); the frame is still not added to the new project.
   - The tainted-canvas message was never seen in the app: Electron runs with `webSecurity: false`, so frames never taint; it applies to the web build.
   - A proxied ProRes/DNxHD clip falls back to the proxy (≤1280 px); a native-size frame needs an ffmpeg frame-extraction IPC (none exists).
   - Security leftovers (older): symlink/junction containment for project paths, `project:readFile` with arbitrary paths, no allowlist of project roots, `ensureUniqueProjectPath` cap/TOCTOU, `webSecurity: false`.
   - Not tested on Windows (only Linux).
   - There is no Ctrl+S shortcut to save the project, although the project menu shows "⌘S" (`Header.tsx`; older; only autosave and the menu save). Folded into the project-management task (item 1).
8. Settings → Models, kept or pending:
   - Model-level switches are not checked in fixed-model tools (editor AI effects in App.tsx, Burst, node pipelines, Photo inpaint, Compositing, Avatar, Previs, Set Design, Project Hub inpaint/relight/OpenPose/3D/upscale, agent edit/relight, MCP setModels); only the provider switch is (service guard).
   - Gemini's `withModelFallback` (404) and the Nano Banana 2 fallback can switch to a model that is off (same provider).
   - `generateReferenceImage` sends unknown ids to Gemini Nano; Filming Seedance 2.5 Omni with refs stays on fal while the pre-flight assumed BytePlus (blocked by the fal guard when fal is off).
   - A corrupt stored value turns everything on silently (fail-open, no warning). The Filming retry loop does not re-check a fixed model turned off mid-run.
   - One id shared by different models (`qwen`, `gpt-image-2-fal`) is switched off everywhere together.
9. Library image pickers, kept or pending:
   - Still upload-only: Avatar (start image, avatar image), Concept character sheet/outfit uploads, Burst references, Create Video audio. Avatar and Burst need `mediaItems`/`references`/`recentProjects` passed from App.tsx.
   - Veo takes one image: element references beyond the first only add their names to the prompt (the hint says so).
   - Grok Imagine is text-to-video in Filming and Create Video; a start frame is never sent to it.
   - Create Video picks are session state (lost when the workspace unmounts); the Runway estimate can count the same image twice when it is both the library start frame and an uploaded reference.
   - URL rules are lexical: a symlink/junction inside a recent project's folder can point outside it.
   - Security leftovers (older, app-wide): `getBase64FromUrl`, `resolveAssetUrl` and `fetchAsset` accept any URL from project.json; the Start/End frame file inputs have no size/type check; MCP `referenceUrl`/`endFrameUrl` setters accept any URL; recent projects are mixed into Create Video pickers (grouped "Recent · …").
6. Later or optional, when the user asks:
   - Offer the provider choice (ElevenLabs or Runway) in the other voice pickers:
     - AvatarWorkspace
     - SoundBrowser
     - MusicAssistantPanel
     - App.tsx's text-to-speech effect
     - the MCP avatar and edit tools

     Today only Project Hub and the Voices workspace use the shared character-voice service.
   - Gemini Omni Flash through the Interactions API (journal: R4 Veo retirement).
   - Test Antigravity live (not installed on the user's Windows machine).
   - Give the agent process a minimal environment; today it inherits the app's.
   - Upstream code still uses corsproxy.io in the browser build: falAiService, xaiService, replicateService, falAudioService and moodboardResearchService.
   - Small PR branches off `upstream/main` for upstream, if the user wants them.
   - Client-server architecture (server in Docker): analysed on 2026-12-13, the user said "not for now".

## Environment

- **Remotes:**
  - `fork` = jorgecordoba/ai-video-production-editor, where pushes go.
  - `origin` and `upstream` = LudwigKienle/ai-video-production-editor.

  A fresh clone of the fork names it `origin`; add `upstream` in that case.
- **Setup:** run `npm ci` after a pull. Node 22, as in CI. On a fresh Linux clone the Electron binary may be missing: `node node_modules/electron/install.js`.
- **Linux E2E:** `xvfb-run -a -s "-screen 0 1920x1080x24" node_modules/electron/dist/electron . --user-data-dir=/tmp/avpe-e2e-profile --remote-debugging-port=9333 --no-sandbox`, and drive it with playwright-core `connectOverCDP`.
- **Reviews:** paseo profiles "Personal - Reviewer (Neon)", "(Sol)", "Personal - Security (Claude)", "(Alt)" and "Personal - QA" (list them with paseo `list_profiles`). They are read-only; answer their permission requests for read-only commands.
- **Checks:**
  - Tests: `npm test`. On Windows there are 81 known upstream failures and 1 skipped test, which are platform-specific. On Linux (CI) everything passes. Compare the failing set, not only the count. An OFX sidecar test sometimes adds one more failure.
  - Typecheck: `npx tsc -p tsconfig.build.json --noEmit`.
- **E2E (needs a display):**
  1. Start Vite: `npx vite --port 5173 --strictPort`.
  2. Build the main process: `node scripts/build-main.js`.
  3. Launch Electron: `node_modules/electron/dist/electron.exe . --user-data-dir="$TEMP/avpe-e2e-profile" --remote-debugging-port=9333`.
  4. Evaluate in the page over CDP: target the page whose URL contains `studio.html` on port 9333, and use `window.electron`.

  If `window.electron` is missing, Electron probably started before Vite was ready; relaunch it.

  The small CDP helper script is not in the repo; write one if needed.
- **Installer:** the Windows installer builds locally with `CSC_IDENTITY_AUTO_DISCOVERY=false SKIP_NOTARIZE=true npm run electron:build -- --win nsis --publish never`. The output in `release/` is git-ignored.
- **Editing:** `src/App.tsx` uses LF. Many other files are CRLF, so keep each file's line endings.

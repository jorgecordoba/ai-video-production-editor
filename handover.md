# Handover

What an agent needs in order to continue, on any machine. Keep it short and current: **rewrite**
the State and Next steps sections at the end of every task. Don't append to them. The detail of
each change and its test results goes to [ai_journal.md](ai_journal.md), which is the history.

Updated: 2026-12-14, #29 (Filming takes to the Edit timeline).

## Goal of the fork (decided by the user, 2026-12-14)

Turn the AI from an autopilot into an assistant for a human producer or director who keeps full
control. The AI helps the person decide: it suggests, brainstorms, proposes adjustments and
estimates cost, but the person approves every decision that changes their work or spends money.
Upstream already does this in places (the timeline, for example) and not in others; the fork's
changes close that gap. Use it to judge every task:

- **Propose, don't impose:** AI output arrives as a suggestion (Accept / Discard, edit before use), never as a silent rewrite of the user's text, cast, frames or settings.
- **Nothing paid without consent:** show what will be sent and its cost before paying; extra paid passes (self-refine, retries) are off by default or asked for.
- **Nothing added behind the user's back:** send only what the shot or project asks for, and show it so it can be unticked.
- **Transparent and reversible:** record what was sent and why; keep the user's original; allow undo.
- **When in doubt, ask or leave it manual:** prefer a visible option over an automatic behaviour.

When a task or an upstream feature runs against this goal, point it out to the user.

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
- **Tasks live in GitHub issues** (decided 2026-12-13): pending work is tracked as issues on `jorgecordoba/ai-video-production-editor` (labels: bug, enhancement, ui, i18n, models, runway, release, security). The journal stays as the detailed history; each entry cites its issue (#N) and commits that finish one say "Fixes #N". New pending items become issues, not handover lists. The repo is public: nothing private in issues.

## State

- **Name:** the fork ships as **AI Video Studio**: package `ai-video-studio`, appId `com.aivideostudio.app`, data folder `%APPDATA%\ai-video-studio`. It installs next to upstream's AI Video Production Editor. On its first start it copies the old data folder once (`electron/user-data-migration.js`). Credit to upstream is in NOTICE, README and the About dialog. The licence is GPL-3.0-or-later.
- **Upstream base:** last merge of `upstream/main` at `6542dac` (2026-12-14: HappyWan on fal/Higgsfield, `src/services/higgsfieldVideoModels.ts`). Upstream's Video workspace still has its old `<select>`; ours uses `VIDEO_ENGINE_ENTRIES` + `ModelPicker`, so a model upstream adds there must be added to `VIDEO_ENGINE_ENTRIES` by hand when merging.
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
- **Library image pickers:** shared `src/components/LibraryImagePicker.tsx` (`LibraryImagePicker`: floating modal in a portal, z-[210], search, groups, `multi`/`selectedUrls`/`remaining`, capture-phase Escape and key isolation, focus trap and restore; `ReferenceImageAdder` "From library" + "Upload") and pure `src/utils/libraryImages.ts` (`libraryImagesFromAssets`, `isOfferableLibraryUrl` URL rules, `addReferenceImages`, `safeReferenceName`, `urlForState`). Used in Create Video (start/end frame, storyboard and Veo element refs; images from `useLibraryAssets`: current + recent projects), Project Hub Filming start/end frame and Storyboard context refs (`filmingLibraryImages`: current project), and the Filming Advanced window.
- **UI language:** English everywhere, hard-coded (#5). German stays only in `src/i18n/de.ts` (landing page), the legal pages (agb, datenschutz, widerruf, imprint lines), `docs/` and `tutorials/`, keyword/regex lists that match German user input, German test inputs and `describeCamera().de`. Old German values still accepted: Photo layer names, blend modes (MCP), storyboard note `Kameraplan:`, Nuke exercise `BG_Neu`, MCP `timeline_mode_switch`/`timeline_layout_set`/`sound_list_commands` German values. Automation ids kept their German slugs (AE menus `MENU_SLUGS`, Set Pro `HEADER_MENU_LABELS`, light preset `aid`). New UI text must be English. To find stray German, list the words in string literals that are missing from `/usr/share/dict/american-english` (umlaut-only searches miss most of it).
- **Shot cast rule (#23):** a shot sends a character (image, wardrobe, name, continuity anchor) only when the character is in its cast: `alignShotToConcept(shot, references).characters` (the cast list resolved against Concept, plus names in the shot's own text). Pure rules in `src/utils/shotCast.ts` (whole-word names, exact-first lookup, `withoutOffCastCharacters`, `castFitsShot`); Gemini context picks in `src/utils/contextSuggestions.ts` (minimum score only). Film-time and storyboard auto context picks are not saved to the shot. Filming does not write the composed prompt back into `motionPrompt`; stale "Continuity anchors" sentences are stripped (`stripContinuityAnchorClauses`). Hand-added characters join the cast (`addedToCast` = the character's name on the context ref); Remove undoes that. Kling bindings of an edited Advanced list follow the image URL (`referenceForImageUrl`), not the label. New code that sends references must go through these helpers.
- **Shot prompts (#24):** `shot.prompt` = "Frame prompt (storyboard image)", `motionPrompt` = "Video prompt" (the user's text; never rewritten by filming, Generate's post-processing or the camera preset). Film time composes base (`burstPrompt || filmingContinuityRefinedPrompt || motionPrompt`, anchors stripped) with `composeShotFilmingPrompt` and sends exactly that as pass 1 (= Final prompt preview; film-time anchors and Gemini refs appear in the #25 review). Refine with AI: `PromptRefiner` component + `refineShotPrompt` + pure builders in `shotVideoPrompt.ts`; proposals apply only on Accept.
- **Review before filming (#25):** user clicks pass `review: true` to `handleGenerateShotVideo` (Film Shot, Re-Film, Advanced Film, Burst Film); Film all / Re-Film drift queue pass it to `filmShotsInTurn` (one summary, `filmingBatchSummary`). Agents and the shots inside a batch never open a panel. Pure logic in `src/utils/filmingReview.ts` (request/decision types, `reviewPromptOverride`, `withoutExcluded`, take records with save/load rekeying and validation, `createReviewQueue`: one review at a time, cancelled on unmount); UI in `src/components/filming/FilmingReviewPanel.tsx` (panel, batch panel, `TakeSentDetails`). In the handler, `sentImagesFor(model)` / `sentMotionReferencesFor(model)` / `finalTextFor` describe what each model branch sends and feed both the panel and `shot.takeRecords`; an approved review freezes Auto's model (`approvedModel`), drops unticked references from the labelled images and Kling bindings (`klingBound`), and an edited text is sent once without self-refine. New render branches must keep `sentImagesFor` in step. Prefs: `skipFilmingReview`, `filmingSelfRefineExtraTakes` (default off) in `project_hub_ui_prefs_v1`. Costs only for Runway (`estimateRunwayCost` + `runwayInputImageCount`).
- **End frame alone (#26/#28):** `RunwayVideoSpec.endOnly` gates lone end-frame requests (`buildRunwayVideoRequest`, `pickRunwayImages`, `runwayDropsLoneEndFrame`) and the Filming Advanced option "No start frame" (`filmsFromEndFrameAlone`, `filmingEndFrameOnly`, `shotFilmsFromEndFrameOnly`). No model has it (#28): Runway refused Seedance 2.5 live ("You must specify a frame in position `first`") although the schema allows it; set it on a model only after a successful live call (`runwayContract.test.ts` pins the empty list). The Video workspace refuses a lone end frame before sending. For footage before an existing clip, save the first visible frame and use it as the end frame with an edited earlier pose, or use it as the start frame and reverse the generated footage when the motion allows.
- **Disabled Film and discarded takes (#27):** a disabled Film / Re-Film says why (`filmingBlockerAdvice` in `filmingShotSettings.ts`; `filmBlockedAdvice` in PH: Advanced footer text, card tooltips); Advanced Film also requires `!shotFilmingBlocker`. "Discard take" (card and Advanced) runs `discardShotTake` (`shotTakes.ts`: take, its draft and take record leave the shot; an upscaled draft stays upscaled so it is not paid again) and adds the take to the Library (`mediaItems`), so it is saved, can be attached again and the delivery journal does not restore it. `promptHasEndFrameNote` (`shotCast.ts`) stops the end-frame note being added twice.
- **Filming → Edit timeline (#29):** "+ Timeline" on a filmed shot card (stays in Filming) and "Send cut to timeline" / "Scene N to timeline" in the Filming toolbar (opens Edit); Review's "Export to Timeline" uses the same path (old `onRoughCutReady` only as fallback). PH `takeForTimeline` reads the real length (`getVideoDuration`, 8 s timeout; else the shot's duration setting, marked `durationIsEstimate`), one send at a time, dropped if the project changed meanwhile (`filmingReviewScope`). App `handleSendTakesToTimeline` reads `latestEditStateRef` (state as of the last render), reuses a Library video with the same URL (`libraryItemsForTakes` in `src/utils/takesToTimeline.ts`) and appends clips at the end of the targeted unlocked video track (`clipsAtTrackEnd`). Each send appends (sending twice puts the cut twice on the timeline). Save: `keptTakePath` also reuses a file written earlier in the same save, except for URLs that could not be read (`unreadableUrls`), so a take that is also a Library item is written once and an unreadable one keeps the take-failure path. The Library items it adds are written into every Library undo state (`withLibraryItems` via `setMediaItemsInWholeHistory`), so undoing in the Library never leaves a clip without its video.
- **Replace on timeline (#30):** a filmed shot card shows "Replace on timeline (N)" while the timeline plays an earlier take of that shot; only on click. `src/utils/takesToTimeline.ts`: `earlierTakeMediaIds` (Library videos with `source === 'generated'` whose URL is a take of the shot, or tagged `MediaItem.fromShot` when sent with "+ Timeline" or discarded; never the shown take, never a video that is a take of another shot, never the user's own footage), `shotsWithEarlierTakesOnTimeline` (App memo `timelineEarlierTakes`, passed to PH), `replaceClipsMedia` (every matching clip on unlocked tracks: same place and look, trim reset to the whole take, speed ramp dropped, transition capped; ripple only on the clip's own track, computed from the original positions so overlapping replacements add up; subtitles made from a moved clip move with it), `describeTimelineReplace`. App `handleReplaceShotOnTimeline` re-checks the shown take on the latest state; timeline undo reverts it. Known: other tracks (music, titles) do not move; keyframes past a shorter take stay in the data but are not reached; a discarded take of a shot merged into another keeps its old `fromShot`.
- **Always a project on disk (#31, #4):** on the desktop app the editor is not used without a project folder. Start-up reopens the crash-interrupted project, else the most recent one (never a network path, `startupProjectPath`); otherwise, or when that fails, the start-up dialog (`src/components/ProjectGate.tsx`, z-[300]) offers recent projects, Open from disk, and New (name + parent folder: `createProjectInFolder` in projectService makes the subfolder and an empty project.json at once). Project menu (Header): New…, Open…, Open recent, Save (Ctrl/Cmd+S), Save As… (same dialog, `mode="saveAs"`), Close (back to the dialog). Leaving a project (`leaveCurrentProject`) saves it first with the interactive save, saves again if it changed meanwhile, stops if another project was opened meanwhile, and asks when the save fails. Pure rules in `src/utils/projectGate.ts`: folder names (unsafe characters, Windows reserved names and names ending in `.json` get " project", 80 chars), `newProjectFolderProblem` (refuses a folder with a project, a backup-only project or any files; `project:probe` returns `exists`, `folderExists`, `empty`), `syncForSaveAsCopy` (a Save As copy is not linked to the original's cloud files). The browser build has no gate. The agent tool `project_new` without a folder leaves the app at the dialog.
- **Creature workshop models (#9 of the fork):** the clay step runs the model picked (or the project's for "project"); Soul 2 without a Higgsfield key is refused with "Soul 2 needs a Higgsfield key…", never swapped (`creatureClayModel` in `src/utils/characterSheet.ts`). Face and Materials use Soul 2 with a Higgsfield key, else Seedream 5.5, and their buttons say which. The agent tool `project_creature_workshop` calls `creatureStepModels` before the first step (clay refusal and Settings → Models switches checked up front when a clay step is requested) and returns `models`.
- **Export frame placement (black frames at cuts):** `buildTimelineCommand` (`electron/ffmpeg-handler.js`) places every visual clip in whole output frames (`clipFrameWindow`: round(start·fps) … round(end·fps), the end frame belongs to the next clip): `settb=1/fps,setpts=N+startFrame`, overlay window between (startFrame−½)/fps and (endFrame−½)/fps, and every clip held on its last picture and cut to its frame count (`tpad=stop_mode=clone` + `trim=end_frame`). The canvas is `trim=end_frame` of the last end frame (delivery: the range's end frame); the delivery range trim is by frames (`rangeFrameWindow` in `electron/export-settings.js`). Real-ffmpeg tests in `electron/export-frame-cuts.test.js`. Don't use `enable='between(n,…)'` (left 120 frames of the second clip black in the user's test). The Electron main bundle (`dist-electron/main.js`, `node scripts/build-main.js`) must be rebuilt to try main-process changes in the app.
- **Project file IPC containment:** `electron/project-paths.js` (`resolveProjectTarget`) keeps the `project:*` file handlers and `project:save` assets inside the project folder (lexical check only).
- **Release notes:** `docs/release-notes/ai-video-studio-1.0.0-beta.1.md` lists every fork change. The version is not decided: the advice given is 1.0.0-beta.1 instead of continuing upstream's numbers. `fork-release.yml` does not use that file yet (fixed notes plus `--generate-notes`).
- **Margin:** no billing margin anywhere. Upstream's 2% belongs to its hosted service.
- **Reviews:** 4, 5 and 6 are complete. Sections R4-*, R5-* and R6-* in the journal have the detail.
- **Codex writer turns:** they delete their saved thread afterwards (`electron/codex-thread-cleanup.js`).
- **Antigravity writer turns:** they add only the flags that the local `agy acp --help` lists.

## Next steps

Pending work is in the GitHub issues of the fork (`gh issue list -R jorgecordoba/ai-video-production-editor`). As of 2026-12-14:

- **Filming control (plan `~/.claude/plans/witty-cooking-bonbon.md`, user's order):** #23–#28 done (#26's end-frame-alone mode removed again by #28 after Runway's live refusal). #25 leftovers: a Runway take collected after a timeout has no "What was sent" record; the shot card offers an end frame for Hailuo 2.3, which ignores it; Auto + Veo gets no element hint (pre-existing, panel and send agree).
- **Projects and timeline:** #4, #31 (start-up dialog, project menu) and #30 (replace on timeline) done.
- **Language:** #6 multi-language app UI (#5, English everywhere, is done).
- **Models and pickers:** #7 pickers not grouped by provider, #8 Library picker for the remaining upload-only slots, #18 Settings → Models leftovers, #19 Library picker leftovers, #22 Gemini Omni Flash.
- **Bugs (older):** #10 ComfyUI `url`/`baseUrl`, #11 Outfits "same" fallback (#9 done). #9 leftover: a refused creature step shows its error in Project Hub, behind the workshop window.
- **Release:** #12 choose version + notes file in the workflow, #13 test the installer on Windows and publish.
- **Runway:** #14 models without a price, #15 video-to-video, #16 other endpoints.
- **Other:** #17 Save frame leftovers, #20 security hardening (app-wide), #21 voice provider choice in other pickers.
- Not an issue: client-server architecture (server in Docker) was analysed on 2026-12-13; the user said "not for now".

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

# AI Video Studio 1.0.0-beta.1

AI Video Studio is an independent fork of
[AI Video Production Editor](https://github.com/LudwigKienle/ai-video-production-editor) by Ludwig
Maximillian Kienle, licensed under GPL-3.0-or-later. It is not the official release.

This first beta is based on upstream **3.4.0** (`d18345d`, 2026-12-08). It contains everything in
that version, plus the changes listed below (139 commits, 2026-12-07 to 2026-12-13).

## Installing

- Installers are published on the fork's releases page: Windows (NSIS), Linux (AppImage) and,
  when built, macOS (universal DMG). They are **not signed**:
  - On Windows, SmartScreen asks for confirmation: choose "More info", then "Run anyway".
  - On macOS, the first time, right-click the app and choose Open.
- AI Video Studio is its own app: name "AI Video Studio", appId `com.aivideostudio.app`, data
  folder `%APPDATA%\ai-video-studio`. It installs **next to** AI Video Production Editor and does
  not replace it.
- **Coming from AI Video Production Editor:** close the old app before starting AI Video Studio for
  the first time. On that first start, it copies your settings and API keys from the old app's
  data folder once (caches are skipped). The old folder is left as it was. Projects are folders on
  disk and open in both apps.
- **Agents:** if you connected Claude Code or Codex to the studio from the old app, press
  "Connect" again in Settings. The old connection still starts the old app's executable.

## What's new

### Runway video models
- New Runway models in the Video workspace and in Filming: **Gen-4.5, Seedance 2.5, Kling 4.0,
  MiniMax H3, WAN 3.0 and WAN Prime**.
- Also every other Runway text/image-to-video model with a published price: **Gemini Omni Flash
  1.2; Kling 4.0 Flash, Kling 3.0 Standard/Pro/4K, Kling O3 Standard/Pro/4K and Kling 2.5 Turbo
  Pro; Seedance 2.0, 2.0 Fast, 2.0 Mini and 2.5 Flash; MiniMax H3 Max; HappyWan and HappyWan
  Prime; Grok Imagine 1.5 and 1.5 Lite**. Each one offers only its own resolutions, durations,
  aspect ratios, audio switch and image inputs (end frame, reference images; Kling O3 takes
  references only with a start frame). Kling 3.0's estimate uses the higher rate when audio is on.
- Requests are built from Runway's official API spec. Offline contract tests check them against
  that spec.
- Each model shows only the resolutions, durations and options it supports: audio for WAN and
  Seedance, and the Seedance draft.
- **Keyframes or reference images:** Seedance 2.5, MiniMax H3 and WAN take either first/last
  frames or reference images, so you choose one per shot. Kling 4.0 takes both, up to 10 images.
  Gen-4.5 takes a start frame.
- Cost estimates use Runway's credit prices for each model and resolution, including Seedance's
  80-credit minimum, MiniMax H3's charge per image and input images in the Video workspace. The
  resolution shown is the one that is sent and billed.
- The credits Runway actually charged for each task are recorded, including for failed and
  cancelled tasks.
- Runway error messages name the operation that failed.

### Filming
- **Takes to the Edit timeline:** "+ Timeline" on a filmed shot and "Send cut to timeline" in
  the toolbar put the shown takes on the timeline at their real length, reusing their Library
  item. After a re-film, "Replace on timeline" swaps the shot's earlier take on the timeline for
  the shown one: same place, effects and transitions, the trim reset, and the later clips of that
  track moved to fit. Only when you click it; Undo reverts it. Your own uploaded footage is never
  swapped.
- **Advanced window** for each shot, opened from a button below "Film Shot". Everything is
  prefilled and can be changed for that shot only:
  - model, duration and model options;
  - prompt, motion prompt and camera preset;
  - start and end frame;
  - labelled reference images (cast, outfit, location view, props) that you can replace, add or
    turn off;
  - voiceover.

  A read-only **Final prompt** shows exactly what will be sent. A badge on the shot card shows
  when a shot uses a model other than the project's.
- **Runway in Filming**, with a toolbar panel for the project defaults: aspect, resolution,
  keyframes or references, audio and draft.
- **Seedance drafts:** film a 480p draft, then "Upscale to 1080p" turns it into a new 1080p take
  (Runway allows this for 7 days). A draft that was already upscaled, even in an earlier session,
  is not offered again.
- Seedance Omni, MiniMax H3 and PixVerse now receive the shot's labelled concept references.
- **Video model picker grouped by provider.** Models are grouped by the provider that actually
  runs them, with a filter chip for each provider. Providers without an API key are hidden, and
  the footer says which. A chosen model whose key is missing stays visible with the reason. The
  per-shot Advanced window uses the same grouping.
- Auto only picks models that can run with your keys. Filming stops before any paid step when the
  chosen model cannot run.
- **Use a video from the Library as a take:** "Use video from Library…" lists the Library videos
  with hover previews. It warns when the aspect ratio does not match.
- New layout in three bands: Principal Photography, a full-width shot grid (at most 4 rows,
  scrolls inside) and a full-width shot panel. The Project page now uses the whole window width.
- "Film all" uses each shot's own model, reports the shots it skipped or that failed, and stops
  on Cancel.
- "Generate Angles" for a character works from the base image only. It no longer adds a style or
  description.
- **Only the shot's cast is sent.** A shot sends a character's image, wardrobe or name only when
  that character is in the shot's cast: the cast list, or the character's name in the shot's own
  text ("Mara opens the door"). Description words and tags no longer pull a character in.
  - Gemini context memory only suggests matches above its minimum score. It no longer keeps the
    best two regardless of score. Its film-time and storyboard picks are used for that take or
    frame only; only its button saves them to the shot.
  - Earlier takes and the scene's establishing frame are used as continuity anchors only when
    everyone in them is in this shot's cast.
  - Saved context references naming a character outside the cast are skipped when filming, when
    generating the storyboard frame and in the continuity review.
  - Adding a character to a shot by hand (Storyboard "+ Character" or a Concept character image
    from "+ From library") also adds them to the cast. Removing that reference takes them out again.
  - The Advanced window's reference list decides: unticked references are not sent, also on Kling,
    and Gemini adds no extra images to an edited list.
  - Names match by whole words: "Anna" is not "Annabel" or "Anna Maria", and "Al" is not in
    "Hallway".
- **Filming no longer rewrites the shot's video prompt.** The prompt the model gets (camera move,
  style, continuity anchors, per-model shaping) is built at film time. It is not saved over your
  text: not by filming, not by Generate, not by the camera preset. An old "Continuity anchors: …"
  sentence that earlier versions saved is ignored.
- **Clear prompt fields.** "Frame prompt (storyboard image)" generates the storyboard still;
  "Video prompt" is what the video model reads. Each has a line of help. Generate now also reads
  the frame prompt and the shot's real cast when it writes the video prompt.
- **Refine with AI** on both prompts (shot card and Advanced window): say what should change
  ("slower, handheld, no dialogue") and Gemini proposes a new text. Nothing changes until you press
  Accept; Discard drops it. If you edit the prompt while it is being refined or generated, your
  text wins.
- **Prompt hints** under the video prompt list the prompt guide's checks (final frame, mood words,
  camera brands, timing).
- A continuity-rewritten prompt is now sent exactly as the Final prompt preview shows it.
- **Review before filming.** Film Shot, Re-Film and the Advanced window's Film open a review first:
  the model (also the one Auto picked), the exact text the model reads, the frames, every reference
  image with a checkbox, the duration, the paid takes and the Runway cost. You can edit the text for
  this take (sent exactly as written), untick references (they leave the request and the text's
  REFERENCE IMAGES line), or cancel. "Film all" shows one summary of all shots. "Don't ask again for
  this project" and the toolbar switch "Review before filming" turn it off and on.
- **Continuity self-refine is off by default.** When on, the review shows the extra paid takes it
  may film.
- **What was sent.** Each filmed take keeps the text, model and images it was filmed with; the shot
  card shows it under the video prompt, with "Copy sent text" and "Reuse this prompt". It is saved
  with the project.
- **An end frame needs a start frame on Runway.** In the Video workspace an end frame without a
  start frame used to be dropped silently (the video was made from text while the frame showed as
  attached); now such a request is refused before anything is sent. Filming from an end frame alone
  is not offered: Runway refused it for Seedance 2.5 ("You must specify a frame in position
  `first`"), although its published schema allows it.

### Voices
- **Character voices from ElevenLabs or Runway.** The new voice picker:
  - lists your voices for each provider, with search and playback;
  - lists Runway's 49 preset voices. Hearing a preset costs one Runway credit, so the app asks
    first and keeps the sample for reuse;
  - has "Try a line" with a cost hint;
  - sets the model and voice settings.
- A **project voice** is used when a character has none. Voiceovers use the character's voice,
  then the project voice, then the ElevenLabs default.
- **Make Voice workspace** ("Voices" in Create):
  - create a voice from a description, with previews before you create it;
  - clone a voice from a recording (consent required);
  - rename or delete your own voices;
  - assign a voice to a character or to the project.

  When a voice is deleted, the characters that used it fall back as described above.
- A voice creation that gets no answer from Runway no longer invites a second, paid one.

### Local agents: Claude Code, Codex and Antigravity
- **AI Writer:** write the script with **Claude Code, Codex or Antigravity**, signed in through
  each tool's own login (desktop app only).
- **Text steps** (analyze script, director, shot prompts, scene breakdown, auto cut, and others)
  can run on Claude Code, Codex or Antigravity instead of Gemini. Steps that need images, video,
  audio or function calling still need Gemini or a local model, and the app says so. At most two
  agent turns run at a time.
- **Agent activity window:** a floating window shows what each text step and AI Writer turn is
  doing. It keeps the last 50 turns and lets you pick one.
- Agent text turns are **text-only**:
  - they run in a temporary empty folder, with no MCP servers or tools;
  - permission requests are rejected and the agent is put in a restricted (read-only) mode;
  - an agent that offers no restricted mode is not used;
  - Codex runs without web search, turns off your MCP servers by name, and deletes the session
    it saved;
  - Antigravity gets the text-only flags that your `agy` version supports.
- Turns stop when the agent goes quiet and can be cancelled. Turns cut off by the model are
  errors. Reloading the app cancels its turns, and quitting stops agents as a process group
  before removing temporary folders.
- Claude Code installed with npm on Windows (`claude.cmd`) starts again. Claude Code and Codex
  are now found on Windows.

### Storyboard and shot editing
- **Delete, move and merge shots.** Merging keeps the shown take and moves the notes and links of
  the merged shots to the one you keep.
- **Deleting shots is easy to find:** a trash button on the selected shot in Storyboard and
  Filming, "Delete shot" in the Filming Advanced window, and "Delete N shots…" for a selection
  (Ctrl/⌘ or Shift + click). It asks first, says what goes with the shots and warns about paid
  Runway tasks not collected; one Ctrl+Z brings them all back. Their frames and takes move to the
  Library (also when an agent deletes), so nothing paid is lost. A shot that is rendering,
  filming, retouching (Relight, Inpaint) or waiting for Runway cannot be deleted, and undo/redo
  never removes a shot while work runs on it.
- **Shot numbers are stable and never reused**, including by agents, the director, burst,
  regeneration, the SDK embed and collaboration. A number that is still referenced elsewhere is
  not given out again. Agents can no longer create numbers such as 2.5 or 5000.
- Undo works for shot edits.
- "Insert" for extra shots: at the start of a scene or after any shot of the open scene.
- **The scene's script beside its shots:** click a line to open its shot, or a shot to see its
  lines. Lines without a shot are marked; click one, or select text, to make a shot of it or link
  it to one. The script is edited only in Script ("Edit in Script" opens it at that scene).
- **Sync with script:** a report of where a scene's shots and its script differ. For each
  difference you choose: keep it, update the shot, update the script, add a shot or archive one.
  Nothing changes until you apply, and no image or video is generated. Filming tells you which
  shots to review. "Analyze with AI" adds suggestions only when you ask.
- **Scenes and Shots tabs:** all scenes as a list or a board (the former Scene Wall), with cast,
  thumbnails and progress. Shots of all scenes are grouped by scene and can be filtered (no image,
  no video, no script). Deleting a scene asks whether its text leaves the script too.
- **Script revisions:** Script › Revisions shows the saved versions, what each one changes, and
  restores it.
- **Library:** your own tags, automatic tags (status, scene, shot), a filter, selection of several
  files, and folders (inside the app; no file moves on disk). An archived image or video can go
  back to its shot, to a new shot or to another one.
- The Storyboard opens on the scene you last worked on. Shot cards show the action and the spoken
  line. "Next" only goes to the next step; "Redo shot list…" makes a new list and asks first.
- Shot actions are now below the frame.
- A storyboard run for some scenes keeps the Scene Wall links of the other scenes. Long runs
  write into the current shot list, so your edits made meanwhile are kept.
- Regenerating the storyboard or applying the director keeps shots that are filming or have a
  paid task pending.

### Paid work is not lost
- **Collect later:** when the app stops waiting for a paid job (time out, closed app, failed
  status check), the job is kept and can be collected later. This works for Runway, fal,
  Higgsfield, BytePlus Seedance, MachGen, xAI Grok, MAGI-2, Replicate and LTX HDR.
  - **Runway images** too: a Runway image the app stopped waiting for is listed in the Images
    workspace with Collect, which puts it in the Library (also after reopening the project). A
    self-refine pass in Storyboard that does not finish keeps the images already made.
  - Pending tasks are written to the project folder (`pending-tasks.json`) as soon as the
    provider accepts them, even with autosave off, so they survive a crash. A project that was
    never saved has no folder yet, so this starts with its first save.
  - Opening a project shows how many takes are pending.
- Status checks that fail for a temporary reason are retried. Errors that cannot recover stop
  the wait.
- **No paying twice:**
  - a shot whose take has not been collected yet cannot be filmed again;
  - "Re-Film" cannot start a second render of a shot that is being filmed;
  - a Seedance draft cannot be enhanced twice;
  - you are warned before deleting a shot that holds a paid task.
- **Undo does not remove paid results:**
  - a Runway result that arrived stays;
  - generated media are kept in every undo state;
  - pending tasks stay out of undo and redo;
  - undoing past a shot's creation keeps the shot while it holds a paid task;
  - undoing a merge gives a pending task back to its own shot only.
- A paid result that cannot be copied into the project is kept, not discarded.
- A take that was delivered but not saved yet survives a close or crash.
- Work started in a project that was then replaced no longer lands in the open project.

### Images
- **Nano Banana 3** (Google, paid Gemini key) in Concept, Storyboard, Marketing, outfits and the
  Images workspace, with 1K/2K/4K output and its price per size.
- **No more silent model swaps.** Google retired the preview ids of Nano Banana 2 and Gemini 3 Pro
  Image; the app now uses their stable ids. When a Google image model is not available, returns no
  image or cannot run on the chosen route, the app says why and sends nothing else. It used to
  run another model, retry without your references, or run Nano Banana Pro on Replicate instead.
- More than 14 reference images are refused with a message instead of being sent.
- **Runway image models** on your Runway key: Seedream 5.5, Nano Banana 2.1, Nano Banana Pro,
  Gemini 3.1 Flash Image, Gen-4 Image, Gen-4 Image Turbo and GPT Image 2.6 (Sunburst and Flare),
  in Concept, Storyboard and the Images workspace. The review before a storyboard image shows
  Runway's list price (with what references add), the size and ratio really requested, and stops
  what Runway would refuse (text too long for Gen-4, Gen-4 Turbo without a reference).
- **Review before a storyboard image.** Generate on a shot opens "What will be sent": the model
  (Auto's pick, kept for the whole render), the final text (editable, for this image only), every
  reference image with where it comes from and a tick to leave it out, the sketch or pose map, the
  output and how many paid images it may cost. Gemini's helpers (use the previous shot, context
  memory) appear there as suggestions; nothing they decide is saved unless you generate.
  "Generate all" shows one summary. "Don't ask again" per project, and a "Review before
  generating" switch to turn it back on.
- Storyboard continuity self-refine (extra paid images) is off until you switch it on.
- Each storyboard image keeps what was sent and the model that really ran ("What was sent for
  the shown image", with "Reuse this prompt"). "Generate all" no longer counts failed shots.
- A storyboard image no longer leaves a stored prompt behind that made later changes to the
  style or presets ignored.
- The review marks images a model will not receive (over its limit, or a text-only model), and
  unticked images stay out of the continuity check and the automatic reverse view too. An edited
  text is never rewritten (Midjourney reports a block instead of softening it).
- Opening another project stops a storyboard render or "Generate all" before the next paid step;
  an image that still finishes is not added to the project you opened (a status line says so).

### Export
- **No more black frames at cuts or at the end.** Clips are placed on whole output frames, and a
  clip whose file has less picture than its length on the timeline (audio longer than the
  picture, a rounded length) holds its last picture instead of showing black. Both the classic
  export and the Export page.

### Saving and projects
- **You always work inside a project on disk.** The app reopens your last project at start-up.
  When there is none, a dialog asks you to open a project or create one (a name and a folder; the
  app makes a subfolder and saves at once), so nothing you make is left in an unsaved, untitled
  project.
- **Project menu:** New Project…, Open Project…, Open recent, Save (Ctrl/Cmd+S), Save Project As…
  and Close. Switching or closing saves the open project first and asks if the save fails. A
  "Save As" copy is not linked to the original's cloud sync.
- One save runs at a time. "Save As" switches to the new folder only when it succeeds, and the
  project reopens from there.
- **Project files are never rewritten in place.** A failed write leaves the previous file and a
  backup.
- Saving into another project's folder asks first.
- Every take is saved as its own file, and one take can never overwrite another's file.
- Takes that are already files of the project stay where they are, so videos are not
  duplicated. Only new take data (remote, `blob:` or `data:` URLs) is written to new files.
- Take files deleted outside the app are written again.
- An unreadable frame, reference or media file no longer aborts the save. The header shows
  "N file(s) not saved", and those files are retried on the next save.
- Storyboard frames and filming references are saved as project files. Base64 data and runtime
  flags are kept out of `project.json`.
- A cleared frame, sketch, voiceover or reference stays cleared after reload.
- Fixed:
  - projects at a drive root;
  - paths with a trailing slash;
  - drive-letter case;
  - `#` and `?` in file names.
- Project file reads, writes and deletes are refused outside the project folder.
- Upstream projects keep their shown take when you re-film, upscale, step through takes, or
  choose or remove a take.

### Save frame
- **Save the current video frame as a project image.** Use the "Save frame" button or
  Ctrl/Cmd+Shift+E in the Edit page source monitor or in the Library's quick look of a video. The frame is saved as a full-size PNG named
  `<clip>_frame_<timecode>.png` in the project's `media/images` folder, and a notice confirms it.
  The video is not copied.
- The image is in the Library like any other, ready as a start frame, end frame or reference.
- For a clip with a playback proxy, the frame is taken from the original file when the app can
  read it.
- Agents can do the same with the MCP tool `media_save_frame`.

### Settings → Models
- **Turn providers off.** Each provider (fal, Runway, Replicate, Google, Higgsfield, xAI, MachGen,
  BytePlus, LTX, Sand AI, WaveSpeedAI, Midjourney, Local) has a switch. A provider that is off gets
  no new request at all, even with an API key, and its models leave every model picker and Auto.
  Work already sent is still collected. With Google off, script and assistant text keep working.
- **Turn single models off.** Models are listed under the provider that really runs them, one row
  per model (its T2V/I2V/edit variants and other names together), with search, "All on/All off"
  and "Turn everything on". Example: only Seedance on Runway and only Kling on fal.
- Pickers show "N models turned off in Settings → Models"; a selected model that is off shows
  "⚠ off" and generation stops before anything is sent. The Smart router skips models that are off.

### Reference images from the Library
- **Pick reference images from the Library, not only from a file.** Create Video: "From library"
  under Start Frame and End Frame, and "From library" / "Upload" (several files at once) for
  Storyboard References and Veo Element References. Project: "Library" for a Filming shot's Start
  and End Frame and "+ From library" for a Storyboard shot's context references. The picker is a
  large floating window with big thumbnails, grouped (this project first, then recent projects in
  Create Video), with search; for reference lists several images can be added in one go (added ones
  are marked, the list limit is respected). Escape, a click outside or Done closes it.
- Lists stop at what the model really sends (PixVerse 4 images and the Seedance collage 9,
  counting the start frame); a repeated image is not added twice; uploads take images up to 20 MB.
- Images of recent projects are offered only when they are files inside that project's folder.
- Fixed: Create Video crashed as soon as a storyboard reference was added.
- Create Video: Generation readiness, the Generate button and the cost are now at the top of the
  right column, above Latest results, instead of a bar pinned to the bottom of the form.
- Filming: a shot's start and end frames are shown whole and large (up to 360 px tall) in the
  aspect ratio the shot is filmed in, instead of a thin cropped strip.

### Library
- **Archived:** frames and videos of shots you delete, replace or discard are kept in Library ›
  Archived, with the shot and scene they come from. Regenerating the shot list, applying the Director
  or an agent rewriting a scene no longer loses them, and you are asked first.
- **Every shot shows its script:** the action and the dialogue it covers are in the shot sheet, and the spoken line fills
  its voiceover. For shots you already have, the app proposes the lines and you accept them.
- **Shots follow their scene:** insert, delete, move or rename a scene in the script and every shot
  keeps its scene, frames and videos. Shots of a scene you delete wait without a number and return
  with it. The shot list is now written scene by scene from the whole script (long scripts ask
  first, with the number of AI calls), and a scene the AI misses keeps its shots. In older projects,
  shots that look like they are in the wrong scene are proposed for review, never moved by themselves.
- "Import media" button and drag and drop into the Library. They use the same import as the Edit
  media bin.

### Costs
- **No billing margin.** Upstream adds 2% to every cost for its hosted service with managed keys.
  With your own keys nobody charges it, so estimates now show the provider's price. Saved rates
  that still equal upstream's defaults are corrected. Rates you edited are kept.
- Runway and MachGen usage on your own key is no longer charged to the hosted balance.

### App

- **Every model picker is grouped by provider**, like Filming's: Concept, Storyboard, Marketing,
  the Images and Video workspaces, and the outfit, angle, character-sheet and clay selects. Only
  providers with an API key are listed; a chosen model that cannot run stays visible with the
  reason. Auto everywhere picks only models that can run, and generation stops with "Nothing was
  sent" before any paid step when the chosen model cannot run.
- Fixes found on the way:
  - Images workspace, Auto: the model Auto picked now really runs. Before, Seedream 5.5 ran as
    5.0 Pro, GPT Image 2.6 as 2.5, and MachGen and Higgsfield got the wrong model.
  - Storyboard: Flux 1.1 Pro and Z-Turbo run on Replicate instead of falling through to Gemini,
    and Auto's pick drives the Gemini model.
  - Video workspace, Auto: picks text-to-video when there is no start frame, and never Motion
    Control.
  - Marketing: Qwen Image Max Edit (FAL) now runs on fal, not Replicate.
- **Only one copy of the app runs at a time.** A second launch focuses the open window. This
  fixes settings and keys that seemed lost when several copies ran.
- After a native alert or confirm dialog on Windows, text fields work again.
- An occasional ResizeObserver warning no longer replaces the whole app with an error screen.
- The About dialog shows the name, the attribution to upstream and the GPL notice, and links to
  this fork's releases.
- **The app is in English everywhere.** Upstream mixed German into labels, messages, tooltips,
  error texts, AI prompts and MCP tool descriptions (Photo, Sound, Fusion/Nuke/After Effects, Set
  Design, Scene Map, Export, Media import, Library). All of it is now English, and numbers show a
  decimal point (fields still accept a comma). The legal pages stay German. Multi-language
  support is a later step.

## Behaviour changes
- Creature workshop: Soul 2 picked for the clay without a Higgsfield key is refused ("Soul 2
  needs a Higgsfield key…") instead of running Seedream 5.5 on fal.ai without saying so. The face
  step shows "Add a Higgsfield key for Soul 2." when that key is missing. Agents get the refusal
  before any paid step.
- The desktop app no longer starts with an empty in-memory project: it reopens the last project
  or shows the open/create dialog, and the editor is not usable until a project is open.
- **Veo through the Gemini API** stops before sending anything. Google shut down the Veo 3.1
  preview models in the Gemini API on 2026-10-22. Auto no longer picks Veo there. Veo still works
  when "Run Google models via" is set to Replicate.
- The Voice Changer option left unset now counts as on, matching its checkbox.
- Names the app creates are English now: new Photo layers "Layer N" / "… copy", Media bins
  "Bin N", compositions "Composition N", Sound buses Dialogue/Music/Effects/Ambience/Reverb,
  Scene Map exports `-shot-list`, `-floor-plan`, `-scene-map`, and the storyboard camera note
  starts with "Scene Map:". Existing projects keep their old names; the app still recognises the
  German ones (layer numbering, the old storyboard note, the Nuke keying exercise's `BG_Neu`).
- MCP: the tool markers are `[COSTS CREDITS]` and `[DELETES]`. `timeline_mode_switch`,
  `timeline_layout_set` and `sound_list_commands` take English values and still accept the German
  ones.

## Known limitations
- The installers are unsigned.
- Antigravity has not been tested with a real `agy` install.
- The Seedance 480p draft rate (20 credits/s) is an assumption, not a published price.
- Kling 4.0 4K and HDR are not offered, because Runway lists no price for them.
- Runway voice samples over 5 MB are not supported yet; they would need Runway's upload API.
- Voice creation is not available in the browser build.
- The ElevenLabs/Runway voice choice exists only in Project Hub and the Voices workspace. The
  other voice pickers (Avatar, Sound, Music, text-to-speech, MCP tools) still use ElevenLabs.
- Save frame on a clip whose original file the app cannot play (for example ProRes) uses the
  playback proxy, at most 1280 px wide. The notice says so.
- Settings → Models: tools that always use one fixed model (editor AI effects, Storyboard Burst,
  node pipelines, inpaint, relight) follow only the provider switch, not the single-model switches.
  If the stored switches are unreadable, everything is on.
- Gemini Omni Flash, the replacement for Veo in the Gemini API, is not supported yet.

## For developers
- Fork CI (`.github/workflows/ci.yml`) runs on Ubuntu with Node 22: type check, tests, icon check
  and web build, plus a report-only `npm audit`. Test failures are shown as annotations.
- One-click release (`.github/workflows/fork-release.yml`), started from the Actions tab with a
  version number. It runs the checks, builds the installers and creates the tag and release.
- Offline Runway contract tests against the vendored OpenAPI spec.
- `AI.md`, `handover.md` and `ai_journal.md` let any AI agent continue the work: the user's
  rules, the current state, and the history of every change with its tests.
- Most fork code lives in new files, so `git merge upstream/main` stays simple.

## Credits
Based on AI Video Production Editor by Ludwig Maximillian Kienle. See NOTICE and README.
GPL-3.0-or-later.

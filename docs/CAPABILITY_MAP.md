# Capability Map

AI Video Production Editor is more than a prompt UI. This page maps the public
source code to the production capabilities that are already present in the
desktop app.

Use it as a quick orientation guide before opening the larger workspaces.

If you are new to the repository, read [First 10 Minutes](FIRST_10_MINUTES.md)
first, then come back here when you want code pointers.

## Core Production Loop

| Capability | What it does | Main code areas |
| --- | --- | --- |
| Project Hub | Central script-to-filming workspace for story, references, Director, storyboard, filming, review, and marketing phases. | `src/hub/` |
| Studio Agent tasks | Builds resumable multi-step production runs such as script, concepts, Director pass, storyboard images, and storyboard videos. | `src/services/studioAgentTaskService.ts`, `src/components/StudioAgentStrip.tsx`, `src/hooks/useStudioAgentRuntime.ts` |
| Director pass | Converts script or scene material into a Director treatment and shot plan. | `src/services/geminiService.ts`, `src/hub/`, `src/workspaces/ImageGenerationWorkspace.tsx` |
| Scene Wall | Organizes larger scripts into scene-level planning blocks. | `src/workspaces/SceneWallWorkspace.tsx`, `src/hub/` |
| Storyboard and filming | Generates storyboard images and video shots from approved project context. | `src/hub/`, `src/services/studioAutomationService.ts` |
| Review and requests | Converts review feedback into actionable shot tasks and director requests. | `src/workspaces/ReviewWorkspace.tsx`, `src/workspaces/RequestsWorkspace.tsx` |

## Continuity and Production Memory

| Capability | What it does | Main code areas |
| --- | --- | --- |
| Creative DNA | Keeps director mode, pacing, camera behavior, edit rhythm, lighting intent, and scene/shot overrides consistent. | `src/services/creativeDnaService.ts`, `src/types.ts` |
| Shot context composer | Builds shot context from concepts, world references, and project material. | `src/utils/shotContextComposer.ts` |
| Gemini continuity review | Reviews rendered shots, scores alignment, detects drift, and creates review summaries. | `src/services/geminiEmbeddingService.ts`, `src/types.ts` |
| Continuity refinement | Refines storyboard and filming prompts when continuity issues are detected. | `src/services/geminiService.ts` |
| Usage ledger | Tracks generation usage and cost-related production metadata. | `src/utils/usageTracker.ts`, `src/utils/generationPricing.ts`, `src/types.ts` |

## Model and Provider Layer

| Capability | What it does | Main code areas |
| --- | --- | --- |
| Smart model routing | Scores model candidates by quality, speed, cost, and balanced intent. | `src/utils/smartModelRouter.ts` |
| FAL provider integration | Supports image/video model calls through FAL-style APIs. | `src/services/falAiService.ts` |
| Gemini provider integration | Powers script analysis, Director work, image/text reasoning, continuity and critique flows. | `src/services/geminiService.ts`, `src/services/googleModelProvider.ts` |
| Replicate, xAI, ElevenLabs, LTX | Provider-specific adapters for image, video, audio, and related generation tasks. | `src/services/replicateService.ts`, `src/services/xaiService.ts`, `src/services/elevenLabsService.ts`, `src/services/ltxService.ts` |

## Workspace Surface

| Workspace | Purpose |
| --- | --- |
| Library | Import, find and reuse media of this project and others. |
| Script | Draft, inspect, and prepare story material. |
| Project Hub | Run the main production pipeline from story to rendered shots. |
| Moodboard, Outfit | Build visual references and production looks. |
| Image Generation, Video Generation | Generate stills and video clips with provider adapters. |
| Scene Wall | Plan scenes and reels. |
| Edit | Cut the film on three video and three audio tracks. |
| Review, Requests | Run QA, collect feedback, and track director requests. |
| Export | One MP4 of the timeline, or its files for DaVinci Resolve. |

## Export and Handoff

| Capability | What it does | Main code areas |
| --- | --- | --- |
| OpenTimelineIO-style export/import | Timeline interchange helpers. | `src/utils/openTimelineIOExport.ts`, `src/utils/openTimelineIOImport.ts` |
| FCPXML export | Export helper for Final Cut Pro-style workflows. | `src/utils/fcpxmlExport.ts` |
| MP4 export | The whole timeline in one file, by whole frames. | `electron/film-export.js`, `src/playback/basicClip.ts` |

## Contributor Entry Points

| If you want to help with... | Start here |
| --- | --- |
| A provider/model adapter | `src/services`, then open or create a `provider-api` issue. |
| The script-to-filming flow | `src/hub/` and `src/services/studioAgentTaskService.ts`. |
| An image or video model | `src/services/imageGenerationDispatch.ts` or `src/services/videoGenerationDispatch.ts`: the one place that says what each model is sent, for every page. |
| Continuity and review | `src/services/geminiEmbeddingService.ts`, `src/workspaces/ReviewWorkspace.tsx`. |
| Export and post-production | `src/workspaces/ExportWorkspace.tsx`, `src/utils/*Export.ts`, `electron/film-export.js`. |
| Docs and onboarding | `README.md`, `docs/ui-production-workflow-guide.md`, `examples/demo-project`. |

## How to Verify Locally

```bash
npm install
npm run electron:dev
```

For source quality checks:

```bash
npm test
npm run build:web
npm run check:public-release
```

Some provider workflows require your own API keys and may change when external
model APIs change.

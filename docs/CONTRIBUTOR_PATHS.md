# Contributor Paths

AI Video Production Editor has a large surface area. This page helps new
contributors pick a useful path without needing to understand the whole app on
day one.

## Path 1: Documentation and Onboarding

Good for writers, technical artists, and early users.

Start here:

- `README.md`
- `docs/FIRST_10_MINUTES.md`
- `docs/ui-production-workflow-guide.md`
- `examples/demo-project`

Useful contributions:

- add screenshots for a workflow,
- document one provider setup path,
- write a Windows or macOS troubleshooting note,
- turn a repeated question into a short guide,
- improve the demo project walkthrough.

Validation:

```bash
npm run check:public-release
```

## Path 2: Provider and Model Adapters

Good for developers who understand API integrations.

Start here:

- `src/services`
- `src/utils/smartModelRouter.ts`
- `src/utils/generationPricing.ts`
- relevant generation workspace in `src/workspaces`

Useful contributions:

- repair a provider request after an API change,
- improve an error message for missing API keys or quota failures,
- add pricing metadata when public pricing is stable,
- add one model option to an existing provider service,
- add tests for request mapping logic where no live API call is needed.

Validation:

```bash
npm run build:web
npm test
```

## Path 3: Script-to-Filming Workflow

Good for AI filmmakers, directors, and product-minded contributors.

Start here:

- `src/hub/`
- `src/services/studioAgentTaskService.ts`
- `src/services/studioAutomationService.ts`
- `src/components/StudioAgentStrip.tsx`

Useful contributions:

- improve one step in the project run queue,
- make a blocked state clearer,
- document one end-to-end workflow,
- add a small fixture or demo project note,
- improve the handoff between Director, storyboard, filming, and review.

Validation:

```bash
npm run build:web
```

## Path 4: Continuity and Review

Good for people interested in production QA, story consistency, and AI video
quality control.

Start here:

- `src/services/geminiEmbeddingService.ts`
- `src/services/geminiService.ts`
- `src/workspaces/ReviewWorkspace.tsx`
- `src/workspaces/RequestsWorkspace.tsx`
- `src/types.ts`

Useful contributions:

- improve review summaries,
- add testable continuity scoring helpers,
- clarify re-film queue notes,
- document continuity anchors in demo projects,
- improve review task ergonomics.

Validation:

```bash
npm test
npm run build:web
```

## Path 5: Export, Editing, and Post

Good for editors, colorists, and post-production developers.

Start here:

- `src/workspaces/ExportWorkspace.tsx`
- `src/utils/openTimelineIOExport.ts`
- `src/utils/openTimelineIOImport.ts`
- `src/utils/fcpxmlExport.ts`
- `src/utils/basicTimeline.ts`
- `electron/film-export.js`

Useful contributions:

- improve export docs,
- add tests for import/export helpers,
- document NLE handoff expectations,
- make relink warnings clearer,
- improve naming and versioning behavior.

Validation:

```bash
npm test
npm run build:web
```

## A Strong First Pull Request

A strong first PR usually:

- changes one focused thing,
- includes before/after screenshots for UI work,
- explains which provider or workflow was tested,
- avoids generated private media and secrets,
- names the checks that passed.

If the change touches a provider API, link the provider documentation used.

## Where The App's State Lives

Since #112 the state, the project and the agents' tools work without any page on the screen:

| Folder | What it has |
|---|---|
| `server/` | The same app in a browser, served by this computer (`server/README.md`). What it does with projects is `electron/studio-services.js`, shared with the desktop app: a new operation goes there, and in `docs/openapi/studio-backend.yaml`. |
| `src/state/` | The store: `createStore`, `derived` (a value worked out from stores) and `observer` (a component that renders again only when something it read changed). |
| `src/project/session.ts` | The open project: story, references, shots, library and timeline, with their undo. |
| `src/project/lifecycle/` | Opening, saving, autosave, cloud copies and what happens when another project replaces the open one. |
| `src/app/` | The rest of the window: navigation, settings, the agents' tools (`agentTools.ts`) and the paid-work record. |
| `src/services/imageGenerationDispatch.ts`, `videoGenerationDispatch.ts` | What each model is sent. No page has its own list; `generationDispatch.test.ts` compares every request with the recorded one. |
| `src/services/videoModelSpecs.ts` | One entry per video model that does not run on Runway. A new model is one entry: see [Video models](model-providers.md#video-models-srcservicesvideomodelspecsts). |
| `src/hub/` | Project Hub: one file per job (`shotImage.ts`, `filmShot.ts`, `outfits.ts`…) and its pages in `pages/`. |

- **Reading state:** `store.get()` in a render or at the start of an action, `store.now()` for the value of this moment after waiting for something.
- **Work that waits** (`await`) starts with `rememberStart()`. What it calls after the wait goes inside `asStarted(...)`, so it uses the settings and the project it started with, not those of a project opened meanwhile.
- **Text fields** of Project Hub are `DraftTextarea` or `DraftInput` (`src/hub/components/DraftField.tsx`). The stores collect what is being typed before anybody reads or changes them; state kept outside a store calls `settleDrafts()` first.
- **Tests without a page:** `tests/support/headless-app.mjs` runs the real modules over projects kept in memory. See `src/app/headlessApp.test.ts`.

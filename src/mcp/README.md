# MCP tool modules ("ai-video-studio")

Every new feature is reachable from the local MCP server. A feature adds one
module file; App.tsx publishes all modules automatically.

```
src/mcp/
  toolModules.ts      types, registerStudioToolModule, collectStudioTools, arg helpers
  liveCommands.ts     registerLiveCommand / invokeLiveCommand for UI-local state
  mcpHarness.ts       test harness: real registerStudioTools bridge + fake window.electron
  modules/<area>Tools.ts       one module per area (fx, timeline, export, color, …)
  modules/<area>Tools.test.ts  at least one test that calls the tools over the bridge
```

## Areas

Modules exist for: timeline, cut, playback, edit panels, effect controls, fx,
color and colour AI, photo and photo AI (selection, paint, generative fill,
Shot-Matcher), image and video generation, live generation, storyboard and
Burst Frame, review and analysis, avatars, sound and sound media, Fusion /
After Effects views and AI compositing, node graphs, set design and its 3D
library, set design animation (`setdesign_anim_*`: keyframes, F-curve
interpolation and handles, easing, playhead and playback), scene map, previs, world, upscale, media, export, workspace and
splash. `studio_screenshot` captures any page, several pages, a single UI
element or a region, so an agent can check its own changes.

## Files of this computer

Before a tool runs, `electron/studio-mcp-server.js` looks for files named anywhere in its arguments. One
outside the project and the folders the user opened asks them first (`createFileConsent` in
`electron/consent.js`), so a tool does not need its own question. One that lists a folder calls `allowAgentFolder` first, and one that takes a Library item calls `allowLibraryItem` once it has found it. The call waits for the answer.

A tool that writes where the agent says must be in `OUTPUT_ARGS` (`electron/agent-file-args.js`): the user is
asked about that folder, apart from the files the agent may read. A project folder (`project_open`, `project_new`)
and a single file (`vr_spherical_metadata`) have questions of their own: a yes to one is not a yes to another.

## Writing a module

```ts
import { registerStudioToolModule, findClip, str } from '../toolModules.ts';

registerStudioToolModule({
  id: 'export',
  label: 'Export',
  tools: [
    {
      name: 'export_queue_add',            // snake_case, area prefix
      description: 'Add a render job …',    // what it does, units, ids to pass
      writes: true,                         // changes project data
      parameters: { type: 'object', properties: { preset: { type: 'string' } }, required: ['preset'] },
      handler: async (args, ctx) => ({ jobId: '…' }),
    },
  ],
});
```

- Read state with `ctx.getState()` (clips, tracks, media, playhead, selection,
  `extras` for markers/soundMix/comps …) and change it only through `ctx.actions`.
- State that lives inside a page component: register live commands while the
  page is mounted (`useEffect(() => registerLiveCommands({ 'export.queue.add': … }), [])`)
  and call `invokeLiveCommand('export.queue.add', args, { openWorkspace: () => ctx.actions.setActiveWorkspace('EXPORT'), workspace: 'EXPORT' })`
  from the tool handler.
- Return plain JSON. Throwing is fine: the tool replies `{ ok: false, message }`.
- Test: `createTestContext()` + `createMcpHarness(ctx)` from `mcpHarness.ts`, then
  `await mcp.call('export_queue_add', { … })`. Imports in tests use `.ts` extensions.

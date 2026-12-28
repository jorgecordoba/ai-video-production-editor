# MCP tool modules ("ai-video-studio")

Every new feature is reachable from the local MCP server. A feature adds one
module file; src/app/agentTools.ts publishes all modules automatically.

```
src/mcp/
  toolModules.ts      types, registerStudioToolModule, collectStudioTools, arg helpers
  liveCommands.ts     registerLiveCommand / invokeLiveCommand for UI-local state
  mcpHarness.ts       test harness: real registerStudioTools bridge + fake desktop bridge
  modules/<area>Tools.ts       one module per area (timeline, export, media, …)
  modules/<area>Tools.test.ts  at least one test that calls the tools over the bridge
```

## Areas

Modules exist for: timeline, image and video generation, live generation, storyboard and
Burst Frame, review, upscale, media, export, workspace and
splash. `studio_screenshot` captures any page, several pages, a single UI
element or a region, so an agent can check its own changes.

## Files of this computer

Before a tool runs, `server/services/studio-mcp-server.js` looks for files named anywhere in its arguments. One
outside the project and the folders the user opened asks them first (`createFileConsent` in
`server/services/consent.js`), so a tool does not need its own question. One that takes a Library item calls `allowLibraryItem` once it has found it. The call waits for the answer.

A tool that costs credits is asked about before it runs (`paidGuard.ts`, #153): the user sees who asks, what it makes and the price that its
`quote` gives, in "Spend money on this?". Nothing is sent when the answer is no, or when there is nobody to answer. The user can allow one agent for 30 minutes.

A tool that writes where the agent says must be in `OUTPUT_ARGS` (`server/services/agent-file-args.js`): the user is
asked about that folder, apart from the files the agent may read. A project folder (`project_open`, `project_new`)
has a question of its own: a yes to one is not a yes to the other.

## Writing a module

```ts
import { registerStudioToolModule, str } from '../toolModules.ts';

registerStudioToolModule({
  id: 'export',
  label: 'Export',
  tools: [
    {
      name: 'export_resolve_file',         // snake_case, area prefix
      description: 'Make a file for DaVinci …', // what it does, units, ids to pass
      writes: true,                         // changes project data
      parameters: { type: 'object', properties: { format: { type: 'string' } }, required: ['format'] },
      handler: async (args, ctx) => ({ path: '…' }),
    },
  ],
});
```

- Read state with `ctx.getState()` (clips, tracks, media, playhead, selection,
  `extras` for markers …) and change it only through `ctx.actions`.
- State that lives inside a page component: register live commands while the
  page is mounted (`useEffect(() => registerLiveCommands({ 'upscale.queue.add': … }), [])`)
  and call `invokeLiveCommand('upscale.queue.add', args, { openWorkspace: () => ctx.actions.setActiveWorkspace('UPSCALE'), workspace: 'UPSCALE' })`
  from the tool handler.
- Return plain JSON. Throwing is fine: the tool replies `{ ok: false, message }`.
- Test: `createTestContext()` + `createMcpHarness(ctx)` from `mcpHarness.ts`, then
  `await mcp.call('export_resolve_file', { … })`. Imports in tests use `.ts` extensions.

import './connections.ts';
import type { ProjectAgentState } from '../services/projectAgentTools';
import type { StudioState, StudioToolContext, ToolCaller } from '../mcp/toolModules';
import type { NamingTemplate, ReviewData, ShotPrompt, StoryBible } from '../types';
import { normalizeUIMode } from '../config/uiModes';
import type { FunctionDeclaration } from '@google/genai';
import { createProjectAgentExecutor, describeAgentTool, loadImageAsJpeg, PROJECT_AGENT_TOOL_DECLARATIONS } from '../services/projectAgentTools';
import { filesLeftOutside, mayLeadOutside } from '../services/projectService';
import { allowAssistantFiles, allowOutsideFiles, allowServedFiles, registerStudioTools } from '../services/localAgentsService';
import { allowAddresses } from '../services/addressConsent.ts';
import { allowComfyWorkflows } from '../services/comfyConsent.ts';
import { tidyClip } from '../utils/basicTimeline';
import { normalizeMarkers } from '../utils/markers';
import { fileAddress } from '../utils/fileUrl.ts';
import { useEffect } from 'react';
import { startTask } from '../services/taskCenter';
import { addressesShown, drawScreen, findOnScreen, listOnScreen } from './screen.ts';
import { onStudioConnectActivity } from '../services/studioConnectService';
import { collectStudioTools, subscribeStudioToolModules } from '../mcp/toolModules';
import { mediaAddressesIn } from '../mcp/storedFiles';
import {
    changeTracks,
    getHighestShotNumber,
    getProjectSession,
    getSequenceMarkers,
    getTimelineClips,
    getTimelineTracks,
    INITIAL_BIBLE,
    projectStore,
    resetReferences,
    setMediaItems,
    setMediaItemsInWholeHistory,
    setReferencesWithHistory,
    setSequenceMarkers,
    setShotPrompts,
    setShotPromptsWithHistory,
    setStoryBible,
    setTimelineClips,
    setTimelineTracks,
} from '../project/session.ts';
import {
    app,
    setActiveWorkspace,
    setMcpExtras,
    setMcpModuleRevision,
    setNamingTemplates,
    setPlayheadPosition,
    setProjectHubRequestedPhase,
    setReviewData,
    setSelectedClipId,
    setUiMode,
} from './appState.ts';
import { projectAutomation } from '../hub/automation.ts';
import { saveProjectAt } from '../project/lifecycle/save.ts';
import { closeAfterLeaving, handleLoadProject, needsSaveBeforeLeaving, openRequestsRef, saveBeforeLeaving } from '../project/lifecycle/open.ts';
import { nextPaint } from './appConfig.ts';
import { getAllowedWorkspaces, getIsDirector, getProjectName } from './access.ts';
import { getMediaById } from './timelineActions.ts';
import { importMediaByUrl } from './library.ts';
import { derived, latest } from '../state/store.ts';
import { getAssistantTools } from './assistantTools.ts';
import { assistantExplicitAgentIntentRef } from './studioAgent.ts';
import { aiToolExecutor } from './assistantActions.ts';
import { askBeforePaidTool, askToPayFor } from './agentPayments.ts';
import { observer } from '../state/observer.ts';

// MCP tool modules (src/mcp/modules/*Tools.ts) register themselves on import and are
// published to the "ai-video-studio" MCP server next to the assistant tools.
import.meta.glob('../mcp/modules/*Tools.ts', { eager: true });

// External agents (Claude Code, Codex, Claude Desktop, REST scripts) reach the editor through
// server/services/studio-mcp-server.js, in both versions. The registry stays published while the app runs; executors read
// the latest state through refs, so changes land in the open project and autosave.
export const projectAgentStateRef = {
    get current(): ProjectAgentState | null {
        const { storyBible, references, shotPrompts } = projectStore.now();
        const { projectPath, projectHubActivePhase, activeWorkspace } = app.now();
        return {
        storyBible,
        references,
        shotPrompts,
        projectPath,
        projectName: latest(getProjectName),
        activePhase: projectHubActivePhase,
        activeWorkspace,
    };
    },
};

export const projectAgentExecutor = createProjectAgentExecutor({
    getState: () => projectAgentStateRef.current as ProjectAgentState,
    setStoryBible: (update) => setStoryBible(update),
    setReferences: (update) => setReferencesWithHistory(update),
    setShotPrompts: (update) => setShotPromptsWithHistory(update),
    // In every Library undo state, like Project Hub's delete: undo must not take the archive back (#42 review).
    setMediaItems: (update) => setMediaItemsInWholeHistory(update),
    highestShotNumber: getHighestShotNumber,
    openPhase: async (phase) => {
        setActiveWorkspace('PROJECT');
        setProjectHubRequestedPhase(phase);
        await nextPaint();
    },
    automation: async () => projectAutomation, // needs no page
    settle: async () => { await nextPaint(); await nextPaint(); },
    projectSession: () => {
        const session = getProjectSession();
        return () => session === getProjectSession();
    },
    saveProject: async (folderPath, name) => {
        const result = await saveProjectAt(folderPath, { name, throwOnError: true });
        if (!result) throw new Error('The project was not saved.');
        return result;
    },
    saveProjectAs: async (folderPath, name) => {
        const result = await saveProjectAt(folderPath, { name, throwOnError: true, asNew: true });
        if (!result) throw new Error('The project was not saved.');
        return result;
    },
    openProject: (folderPath) => openRequestsRef.current.during(async (request) => {
        if (projectAgentStateRef.current?.projectPath && needsSaveBeforeLeaving()) await saveBeforeLeaving({ throwOnError: true });
        await handleLoadProject(folderPath, false, { request });
        for (let attempt = 0; attempt < 40 && projectAgentStateRef.current?.projectPath !== folderPath; attempt += 1) await nextPaint();
        if (projectAgentStateRef.current?.projectPath !== folderPath) throw new Error(`Could not open ${folderPath}.`);
    }),
    newProject: () => openRequestsRef.current.during(async (request) => {
        // Save the open project first (closing cancels the autosave timer), then start empty.
        if (projectAgentStateRef.current?.projectPath && needsSaveBeforeLeaving()) await saveBeforeLeaving({ throwOnError: true });
        // The close may be cancelled (running paid work, a failed save): then nothing is cleared.
        if (!(await closeAfterLeaving(request))) throw new Error('The open project was not closed (the user kept it open).');
        setStoryBible(INITIAL_BIBLE);
        resetReferences([]);
        await nextPaint();
        await nextPaint();
    }),
    loadImage: async (url, maxSize) => {
        if (mayLeadOutside(url)) await allowAssistantFiles({ url });
        return loadImageAsJpeg(url, maxSize);
    },
});

/** Every tool an agent can call, with what it runs. Each asks about files outside the project before it runs. */
export const buildStudioTools = () => {
    const assistantTools = getAssistantTools();
    const executor: Record<string, Function> = {};
    for (const tool of assistantTools) {
        const name = tool.name || '';
        executor[name] = async (given: Record<string, unknown>, meta?: ToolCaller) => {
            const args = await askBeforePaidTool(name, given, meta);
            // Asking Claude or Codex to drive the studio is the explicit request the Studio Agent waits for.
            if (meta?.source && name.startsWith('studioAgent')) assistantExplicitAgentIntentRef.current = true;
            return (aiToolExecutor as Record<string, Function>)[name]?.(args);
        };
    }
    for (const [name, run] of Object.entries(projectAgentExecutor)) {
        executor[name] = async (args: Record<string, unknown>, meta?: ToolCaller) => (run as Function)(await askBeforePaidTool(name, args, meta));
    }
    const moduleTools = collectStudioTools(() => mcpContextRef.current, askToPayFor);
    for (const [name, run] of Object.entries(moduleTools.executor)) {
        // Let state written by the previous tool call commit before the next one reads it.
        executor[name] = async (args: Record<string, unknown>, meta?: ToolCaller) => { await nextPaint(); return run(args, meta); };
    }
    // The MCP server calls it for its own tools about the screen, and right before it takes a picture, for the questions below.
    executor.studio_screenshot = async ({ find, list, draw }: { find?: Parameters<typeof findOnScreen>[0]; list?: Parameters<typeof listOnScreen>[0]; draw?: Parameters<typeof drawScreen>[0] } = {}) => (
        find ? { found: findOnScreen(find) } : list ? listOnScreen(list) : draw ? drawScreen(draw) : { ok: true });
    const declarations = [...assistantTools, ...PROJECT_AGENT_TOOL_DECLARATIONS, ...moduleTools.declarations] as FunctionDeclaration[];
    const parameters = new Map(declarations.map((tool) => [tool.name, tool.parameters]));
    for (const [name, run] of Object.entries(executor)) {
        executor[name] = async (args: Record<string, unknown>, meta?: ToolCaller) => {
            await allowServedFiles(args);
            await allowAddresses(args, meta?.client || 'An agent', () => projectStore.now(), parameters.get(name));
            await allowComfyWorkflows(args, meta?.client || 'An agent');
            // Again after an answer: another project may have been opened while the user decided.
            for (let asked = ''; ;) {
                const named = mcpStateRef.current ? mediaAddressesIn(args, mcpStateRef.current).filter(mayLeadOutside) : [];
                // Items of other projects have ids with "recent-". The screen has only those that a page is showing (#83).
                const withLibrary = name !== 'studio_screenshot' && /library|recent-/i.test(`${name} ${JSON.stringify(args ?? {})}`);
                if (name === 'studio_screenshot') named.push(...addressesShown().filter(mayLeadOutside));
                // Leaving the project shows nothing of it.
                const outside = name === 'project_open' || name === 'project_new' ? named : [...new Set([...filesLeftOutside({ withLibrary }), ...named.map(fileAddress)])];
                if (!outside.length || outside.join('\n') === asked) break;
                asked = outside.join('\n');
                await allowOutsideFiles(outside);
            }
            return run(args, meta);
        };
    }
    return { declarations, executor };
};

export const AgentTools = observer(function AgentTools() {
    const { mcpModuleRevision } = app.get();
    const studioToolSignature = getStudioToolSignature();
    // Show what an external agent is doing in the Activity center while it works ("Claude Code · Writing shots").
    useEffect(() => {
        const running = new Map<string, ReturnType<typeof startTask>>();
        const unsubscribe = onStudioConnectActivity((event) => {
            if (!event.callId) return;
            if (event.phase === 'start') {
                running.set(event.callId, startTask({ label: `${event.client || 'Agent'} · ${describeAgentTool(event.tool)}`, kind: 'agent', provider: event.client || 'agent', message: 'Working…' }));
                return;
            }
            const task = running.get(event.callId);
            running.delete(event.callId);
            if (!task) return;
            if (event.ok) task.complete();
            else task.fail(new Error(event.error || 'Failed'));
        });
        return () => {
            unsubscribe();
            for (const task of running.values()) task.complete();
        };
    }, []);

    useEffect(() => subscribeStudioToolModules(() => setMcpModuleRevision((value) => value + 1)), []);

    useEffect(() => {
        const { declarations, executor } = buildStudioTools();
        return registerStudioTools(declarations, executor);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [studioToolSignature, mcpModuleRevision]);
    return null;
});

// ---- MCP tool context: latest project state + write actions for src/mcp tool modules.
export const mcpStateRef = {
    get current(): StudioState | null {
        const { activeWorkspace, playheadPosition, selectedClipId, projectPath, mcpExtras, reviewData, namingTemplates, uiMode } = app.now();
        const { mediaItems, storyBible, references, shotPrompts } = projectStore.now();
        const timelineClips = latest(getTimelineClips);
        const timelineTracks = latest(getTimelineTracks);
        const sequenceMarkers = latest(getSequenceMarkers);
        const isDirector = latest(getIsDirector);
        const allowedWorkspaces = latest(getAllowedWorkspaces);
        return {
        activeWorkspace,
        timelineClips,
        timelineTracks,
        mediaItems,
        playheadPosition,
        selectedClipId,
        projectPath,
        projectName: latest(getProjectName),
        // Keys: src/mcp/projectExtras.ts (project fields) + module data in mcpExtras.
        extras: {
            ...mcpExtras,
            markers: sequenceMarkers,
            storyBible,
            references,
            shotPrompts,
            reviewData,
            namingTemplates,
            uiMode,
            isDirector,
            allowedWorkspaces,
            lastShotNumber: getHighestShotNumber(),
        },
    };
    },
};

export const mcpNormalizeRef = {
    get current() {
        const mediaById = getMediaById();
        return (clip) => tidyClip(clip, mediaById);
    },
};

export const mcpContextRef: { current: StudioToolContext } = { current: {
    getState: () => mcpStateRef.current as StudioState,
    actions: {
        setActiveWorkspace: (workspace) => setActiveWorkspace(workspace),
        updateClip: (clip) => setTimelineClips((prev) => prev.map((entry) => (entry.id === clip.id ? mcpNormalizeRef.current(clip) : entry))),
        // Only what the tool changed: a clip of an old project stays as it was saved.
        setTimelineClips: (clips) => {
            const before = new Set(mcpStateRef.current!.timelineClips);
            setTimelineClips(clips.map((clip) => (before.has(clip) ? clip : mcpNormalizeRef.current(clip))));
        },
        setTimelineTracks: (tracks) => {
            const now = mcpStateRef.current!.timelineTracks;
            if (tracks.length !== now.length || tracks.some((track, index) => track.id !== now[index].id)) setTimelineTracks(tracks);
            else changeTracks((track) => tracks.find((entry) => entry.id === track.id) ?? track);
        },
        importMedia: (url) => importMediaByUrl(url),
        addMediaItem: (item) => setMediaItems((prev) => (prev.some((entry) => entry.id === item.id) ? prev : [...prev, item])),
        setPlayhead: (seconds) => setPlayheadPosition(Math.max(0, seconds)),
        selectClip: (clipId) => setSelectedClipId(clipId),
        setExtra: (key, value) => {



            switch (key) {
                case 'markers': setSequenceMarkers(normalizeMarkers(value)); break;
                case 'storyBible': setStoryBible(value as StoryBible); break;
                case 'shotPrompts': setShotPrompts(value as ShotPrompt[]); break;
                case 'reviewData': setReviewData(value as ReviewData); break;
                case 'namingTemplates': setNamingTemplates(value as NamingTemplate[]); break;
                case 'uiMode': setUiMode(normalizeUIMode(value)); break;
                default: setMcpExtras((prev) => ({ ...prev, [key]: value }));
            }
        },
    },
} };

export const getStudioToolSignature = derived(() => getAssistantTools().map((tool) => tool.name).join('|'));

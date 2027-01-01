import type { ScriptLength, StudioAgentCapabilityId, Workspace } from '../types';
import { getNextStudioAgentTaskStep } from '../services/studioAgentTaskService';
import { UI_MODE_META } from '../config/uiModes';
import { MOST_TRACKS } from '../utils/basicTimeline';
import { boardOf, imagesOf } from '../utils/moodboards.ts';
import { extractFramesFromVideoUrl, isLikelyVideoUrl, resolveImageFromWebUrl, searchWikimediaCommonsImages } from '../services/moodboardResearchService';
import { allowAddresses } from '../services/addressConsent.ts';
import { app, setActiveWorkspace, setIsSnappingEnabled, setShowSettings, setStudioAgentAssistantControlActive } from './appState.ts';
import {
    approveStudioAgentAction,
    assistantExplicitAgentIntentRef,
    getActiveStudioAgentTask,
    getActiveStudioAgentTaskSummary,
    rejectStudioAgentAction,
    resumeStudioAgentTaskQueue,
    runStudioAgentProjectWorkflow,
    studioAgent,
} from './studioAgent.ts';
import {
    addMoodboardResearchItems,
    apiProviderLinks,
    getAssistantImageTarget,
    normalizeStudioAgentResult,
    resolveAssistantImageUrl,
} from './assistantContext.ts';
import { canAccessWorkspace } from './access.ts';
import { getTimelineClips, projectStore } from '../project/session.ts';
import { handleLoadProject } from '../project/lifecycle/open.ts';
import { addTimelineTrack, splitAtPlayhead } from './timelineActions.ts';
import { isProjectHubPhase } from './appConfig.ts';
import { WORLD_IS_GONE } from '../utils/worldNotes.ts';

/** The picture that was in the question of the payment (agentPayments.ts). */
type AgreedPicture = NonNullable<ReturnType<typeof resolveAssistantImageUrl>>;

export const getStudioAgentStatusPayload = () => {
    const {
        startupPreferences,
        studioAgentAssistantControlActive,
        studioAgentYieldedToManualControl,
        studioAgentApprovalBundle,
        selectedClipId,
    } = app.get();
    const studioAgentState = studioAgent.getState();
    const activeStudioAgentTask = getActiveStudioAgentTask();
    const activeStudioAgentTaskSummary = getActiveStudioAgentTaskSummary();
    const assistantImageTarget = getAssistantImageTarget();
    return ({
    success: true,
    mode: startupPreferences.studioAgentMode,
    activation: studioAgentAssistantControlActive ? 'assistant-active' : 'idle',
    approvalMode: startupPreferences.studioAgentApprovalMode,
    yieldedToManualControl: studioAgentYieldedToManualControl,
    status: studioAgentState.status,
    capabilityId: studioAgentState.capabilityId || null,
    capabilityTitle: studioAgentState.capabilityTitle || null,
    detail: studioAgentState.detail,
    pendingApproval: studioAgentState.pendingApproval || null,
    activeTask: activeStudioAgentTask
        ? {
            id: activeStudioAgentTask.id,
            title: activeStudioAgentTask.title,
            status: activeStudioAgentTask.status,
            summary: activeStudioAgentTaskSummary,
            nextStep: getNextStudioAgentTaskStep(activeStudioAgentTask)?.title || null,
            steps: activeStudioAgentTask.steps.map((step) => ({
                id: step.id,
                title: step.title,
                status: step.status,
                detail: step.detail || null,
            })),
        }
        : null,
    approvalBundle: studioAgentApprovalBundle || null,
    selectedClipId,
    selectedImageTarget: assistantImageTarget,
    message: [
        `Studio Agent mode: ${startupPreferences.studioAgentMode}.`,
        `Activation: ${studioAgentAssistantControlActive ? 'assistant-active' : 'idle'}.`,
        `Approval mode: ${startupPreferences.studioAgentApprovalMode}.`,
        studioAgentYieldedToManualControl ? 'The agent yielded to manual navigation.' : null,
        `Studio Agent is ${studioAgentState.status}.`,
        studioAgentState.capabilityTitle ? `Current capability: ${studioAgentState.capabilityTitle}.` : null,
        `Detail: ${studioAgentState.detail}`,
        studioAgentState.pendingApproval
            ? `Pending approval: ${studioAgentState.pendingApproval.reason}`
            : 'Pending approval: none.',
        activeStudioAgentTask
            ? `Run queue: ${activeStudioAgentTask.title} is ${activeStudioAgentTask.status}. ${activeStudioAgentTaskSummary}`
            : 'Run queue: none.',
        studioAgentApprovalBundle
            ? `Approval bundle: active for ${studioAgentApprovalBundle.title}.`
            : 'Approval bundle: none.',
        `Selected clip: ${selectedClipId || 'none'}.`,
        `Image target: ${assistantImageTarget?.label || 'none'}.`,
    ].filter(Boolean).join(' '),
});
};

export const runStudioAgentCapability = async (
    capabilityId: StudioAgentCapabilityId,
    input: Record<string, unknown>,
) => {
    const { startupPreferences, studioAgentYieldedToManualControl } = app.get();
    if (startupPreferences.studioAgentMode !== 'agent') {
        return {
            success: false,
            capabilityId,
            message: 'Studio Agent is in manual mode. Switch Agent Mode on in settings to let the assistant drive the workflow.',
        };
    }
    if (studioAgentYieldedToManualControl) {
        return {
            success: false,
            capabilityId,
            message: 'Studio Agent yielded to manual navigation. Send a new assistant request to resume agent control.',
        };
    }
    if (!assistantExplicitAgentIntentRef.current) {
        return {
            success: false,
            capabilityId,
            message: 'Studio Agent execution is blocked until you explicitly ask the assistant to use the agent.',
        };
    }
    setStudioAgentAssistantControlActive(true);
    return normalizeStudioAgentResult(
        capabilityId,
        await studioAgent.execute(capabilityId, input),
    );
};

export const aiToolExecutor = {
    getStudioAgentStatus: () => getStudioAgentStatusPayload(),
    studioAgentRunProjectWorkflow: async ({
        prompt,
        length,
        mode,
        conceptLimit,
        storyboardLimit,
        includeVideos,
        videoLimit,
        __isApproved,
    }: {
        __isApproved?: (capabilityId: StudioAgentCapabilityId, input: Record<string, unknown>) => boolean;
        prompt?: string;
        length?: ScriptLength;
        mode?: 'fast' | 'slow';
        conceptLimit?: number;
        storyboardLimit?: number;
        includeVideos?: boolean;
        videoLimit?: number;
    }) => {
        const result = await runStudioAgentProjectWorkflow({
            prompt: typeof prompt === 'string' && prompt.trim() ? prompt.trim() : undefined,
            length,
            mode,
            conceptLimit: typeof conceptLimit === 'number' && Number.isFinite(conceptLimit)
                ? conceptLimit
                : undefined,
            storyboardLimit: typeof storyboardLimit === 'number' && Number.isFinite(storyboardLimit)
                ? storyboardLimit
                : undefined,
            includeVideos: includeVideos === true,
            videoLimit: typeof videoLimit === 'number' && Number.isFinite(videoLimit)
                ? videoLimit
                : undefined,
        }, __isApproved);
        return {
            success: result.success,
            needsApproval: result.needsApproval,
            taskId: result.taskId,
            message: result.message,
        };
    },
    studioAgentResumeTaskQueue: async ({ __isApproved }: { __isApproved?: (capabilityId: StudioAgentCapabilityId, input: Record<string, unknown>) => boolean } = {}) => {
        const result = await resumeStudioAgentTaskQueue({ initiatedByAssistant: true, isApproved: __isApproved });
        return {
            success: result.success,
            needsApproval: result.needsApproval,
            taskId: result.taskId,
            message: result.message,
        };
    },
    studioAgentWriteProjectScript: async ({
        prompt,
        length,
        mode,
        useSetting,
    }: {
        prompt?: string;
        length?: ScriptLength;
        mode?: 'fast' | 'slow';
        useSetting?: boolean;
    }) => {
        const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : '';
        if (!trimmedPrompt) {
            return { success: false, message: 'Script prompt is required.' };
        }
        const result = await runStudioAgentCapability('write_project_script', {
            prompt: trimmedPrompt,
            length,
            mode,
            useSetting,
        });
        return {
            ...result,
            message: `Project Hub > Script: ${result.message}`,
        };
    },
    studioAgentImproveProjectScript: async ({
        instruction,
        targetScore,
        maxPasses,
    }: {
        instruction?: string;
        targetScore?: number;
        maxPasses?: number;
    }) => {
        const result = await runStudioAgentCapability('improve_project_script', {
            instruction: typeof instruction === 'string' && instruction.trim()
                ? instruction.trim()
                : undefined,
            targetScore: typeof targetScore === 'number' && Number.isFinite(targetScore)
                ? targetScore
                : undefined,
            maxPasses: typeof maxPasses === 'number' && Number.isFinite(maxPasses)
                ? maxPasses
                : undefined,
        });
        return {
            ...result,
            message: `Project Hub > Script: ${result.message}`,
        };
    },
    studioAgentNavigateWorkspace: async ({ workspace }: { workspace?: Workspace }) => {
        if (!workspace) {
            return { success: false, message: 'Workspace not specified.' };
        }
        if (!canAccessWorkspace(workspace)) {
            const modeLabel = UI_MODE_META[app.get().uiMode].label;
            return { success: false, message: `${workspace} is not available in ${modeLabel} mode.` };
        }
        return runStudioAgentCapability('navigate_workspace', { workspace });
    },
    studioAgentSetProjectPhase: async ({ phase }: { phase?: string }) => {
        if (phase === 'worldbuilding') {
            const opened = await runStudioAgentCapability('set_project_phase', { phase: 'script' });
            return { ...opened, message: `Opened Script. ${WORLD_IS_GONE}` };
        }
        if (!phase || !isProjectHubPhase(phase)) {
            return { success: false, message: 'Invalid project phase.' };
        }
        return runStudioAgentCapability('set_project_phase', { phase });
    },
    studioAgentRunDirectorPass: async ({ useSetting }: { useSetting?: boolean } = {}) => runStudioAgentCapability('run_director_pass', { useSetting }),
    studioAgentGenerateProjectConcepts: async ({ limit, useSetting }: { limit?: number; useSetting?: boolean }) => runStudioAgentCapability(
        'generate_project_concepts',
        { useSetting, ...(typeof limit === 'number' && Number.isFinite(limit) ? { limit: Math.max(1, Math.floor(limit)) } : {}) },
    ),
    studioAgentApplyDirectorTreatment: async () => runStudioAgentCapability('apply_director_treatment', {}),
    studioAgentGenerateEnvironmentAngles: async ({ environmentName }: { environmentName?: string }) => runStudioAgentCapability(
        'generate_environment_angles',
        environmentName ? { environmentName } : {},
    ),
    studioAgentGenerateStoryboardImages: async ({ limit }: { limit?: number }) => runStudioAgentCapability(
        'generate_storyboard_images',
        typeof limit === 'number' && Number.isFinite(limit) ? { limit: Math.max(1, Math.floor(limit)) } : {},
    ),
    studioAgentGenerateStoryboardVideos: async ({ limit }: { limit?: number }) => runStudioAgentCapability(
        'generate_storyboard_videos',
        typeof limit === 'number' && Number.isFinite(limit) ? { limit: Math.max(1, Math.floor(limit)) } : {},
    ),
    studioAgentSelectTimelineClip: async ({ clipId }: { clipId?: string }) => {
        const resolvedClipId = typeof clipId === 'string' && clipId.trim()
            ? clipId.trim()
            : app.get().selectedClipId;
        if (!resolvedClipId) {
            return { success: false, message: 'No clip selected. Pass a clipId or select a clip first.' };
        }
        if (!getTimelineClips().some((clip) => clip.id === resolvedClipId)) {
            return { success: false, message: `Clip ${resolvedClipId} was not found.` };
        }
        return runStudioAgentCapability('select_timeline_clip', { clipId: resolvedClipId });
    },
    studioAgentResearchWeb: async ({ query, kind }: { query?: string; kind?: 'web' | 'news' | 'image' }) => {
        const trimmedQuery = typeof query === 'string' ? query.trim() : '';
        if (!trimmedQuery) {
            return { success: false, message: 'Research query is required.' };
        }
        return runStudioAgentCapability('research_web', { query: trimmedQuery, kind });
    },
    studioAgentAnalyzeImage: async ({ imageUrl, objective, __picture }: { imageUrl?: string; objective?: string; __picture?: AgreedPicture }) => {
        const target = __picture ?? resolveAssistantImageUrl(imageUrl);
        if (!target?.imageUrl) {
            return {
                success: false,
                message: 'No image target available. Select an image clip, open a storyboard shot with an image, or pass imageUrl.',
            };
        }
        const result = await runStudioAgentCapability('analyze_image_asset', {
            imageUrl: target.imageUrl,
            objective,
        });
        return {
            ...result,
            message: `${target.label}: ${result.message}`,
        };
    },
    studioAgentEditImage: async ({
        imageUrl,
        prompt,
        referenceImageUrl,
        __picture,
    }: {
        imageUrl?: string;
        prompt?: string;
        referenceImageUrl?: string;
        __picture?: AgreedPicture;
    }) => {
        const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : '';
        if (!trimmedPrompt) {
            return { success: false, message: 'Edit prompt is required.' };
        }
        const target = __picture ?? resolveAssistantImageUrl(imageUrl);
        if (!target?.imageUrl) {
            return {
                success: false,
                message: 'No image target available. Select an image clip, open a storyboard shot with an image, or pass imageUrl.',
            };
        }
        const result = await runStudioAgentCapability('edit_image_asset', {
            imageUrl: target.imageUrl,
            prompt: trimmedPrompt,
            referenceImageUrl: typeof referenceImageUrl === 'string' && referenceImageUrl.trim()
                ? resolveAssistantImageUrl(referenceImageUrl)!.imageUrl
                : undefined,
        });
        return {
            ...result,
            message: `${target.label}: ${result.message}`,
        };
    },
    studioAgentRelightImage: async ({ imageUrl, prompt, __picture }: { imageUrl?: string; prompt?: string; __picture?: AgreedPicture }) => {
        const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : '';
        if (!trimmedPrompt) {
            return { success: false, message: 'Relight prompt is required.' };
        }
        const target = __picture ?? resolveAssistantImageUrl(imageUrl);
        if (!target?.imageUrl) {
            return {
                success: false,
                message: 'No image target available. Select an image clip, open a storyboard shot with an image, or pass imageUrl.',
            };
        }
        const result = await runStudioAgentCapability('relight_image_asset', {
            imageUrl: target.imageUrl,
            prompt: trimmedPrompt,
        });
        return {
            ...result,
            message: `${target.label}: ${result.message}`,
        };
    },
    approveStudioAgentAction: async () => approveStudioAgentAction(),
    rejectStudioAgentAction: ({ reason }: { reason?: string }) => {
        return rejectStudioAgentAction(reason);
    },
    navigateWorkspace: ({ workspace }: { workspace?: Workspace }) => {
        if (!workspace) {
            return { success: false, message: 'Workspace not specified.' };
        }
        if (!canAccessWorkspace(workspace)) {
            const modeLabel = UI_MODE_META[app.get().uiMode].label;
            return { success: false, message: `${workspace} is not available in ${modeLabel} mode.` };
        }
        setActiveWorkspace(workspace);
        return { success: true, message: `Opened ${workspace} workspace.` };
    },
    openSettings: () => {
        setShowSettings(true);
        return { success: true, message: 'Settings opened.' };
    },
    openProjectPicker: async () => {
        await handleLoadProject();
        return { success: true, message: 'Project picker opened.' };
    },
    toggleSnapping: () => {
        setIsSnappingEnabled(prev => !prev);
        return { success: true, message: 'Snapping toggled.' };
    },
    splitClipAtPlayhead: () => {
        if (!app.get().selectedClipId) {
            return { success: false, message: 'No clip selected.' };
        }
        return splitAtPlayhead(app.get().selectedClipId)
            ? { success: true, message: 'Clip split at playhead.' }
            : { success: false, message: 'The playhead is not inside the clip, or its track is locked.' };
    },
    addTrack: ({ type }: { type?: 'video' | 'audio' }) => {
        if (type !== 'video' && type !== 'audio') {
            return { success: false, message: 'Invalid track type.' };
        }
        if (!addTimelineTrack(type)) return { success: false, message: `The timeline has ${MOST_TRACKS} ${type} tracks already.` };
        return { success: true, message: `${type === 'video' ? 'Video' : 'Audio'} track added.` };
    },
    researchMoodboardFrames: async ({
        query,
        sourceUrls,
        categoryId,
        maxResults,
        extractFrames,
        framesPerVideo,
    }: {
        query?: string;
        sourceUrls?: string[];
        categoryId?: string;
        maxResults?: number;
        extractFrames?: boolean;
        framesPerVideo?: number;
    }) => {
        const trimmedQuery = (query || '').trim();
        const urls = Array.isArray(sourceUrls)
            ? Array.from(new Set(sourceUrls.map((value) => String(value || '').trim()).filter(Boolean)))
            : [];
        const shouldExtractFrames = extractFrames !== false;
        const maxImportCount = Math.min(24, Math.max(1, Math.round(maxResults || 8)));
        const perVideoFrames = Math.min(6, Math.max(1, Math.round(framesPerVideo || 3)));

        if (!trimmedQuery && urls.length === 0) {
            return { success: false, message: 'Provide a query or at least one source URL.' };
        }

        const collected: Array<{
            url: string;
            title?: string;
            sourceUrl?: string;
            sourceLabel?: string;
            sourceType?: 'search' | 'web' | 'video_frame';
            query?: string;
        }> = [];
        const notes: string[] = [];

        if (trimmedQuery) {
            try {
                const results = await searchWikimediaCommonsImages(trimmedQuery, maxImportCount);
                collected.push(...results.map((item) => ({
                    url: item.url,
                    title: item.title,
                    sourceUrl: item.sourcePageUrl || item.url,
                    sourceLabel: item.sourceLabel,
                    sourceType: 'search' as const,
                    query: trimmedQuery,
                })));
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Image search failed.';
                notes.push(`Search failed: ${message}`);
            }
        }

        for (const sourceUrl of urls) {
            try {
                if (shouldExtractFrames && isLikelyVideoUrl(sourceUrl)) {
                    const frames = await extractFramesFromVideoUrl(sourceUrl, perVideoFrames);
                    collected.push(...frames.map((frame) => ({
                        url: frame.url,
                        title: frame.title,
                        sourceUrl: sourceUrl,
                        sourceLabel: frame.sourceLabel,
                        sourceType: 'video_frame' as const,
                    })));
                    continue;
                }
                const resolved = await resolveImageFromWebUrl(sourceUrl);
                if (!resolved) {
                    notes.push(`No image found at: ${sourceUrl}`);
                    continue;
                }
                // The page chose it: on another site, the user has not seen that address (#262).
                if (new URL(resolved.url).origin !== new URL(sourceUrl).origin) await allowAddresses({ url: resolved.url }, 'The page you allowed', () => projectStore.now());
                collected.push({
                    url: resolved.url,
                    title: resolved.title,
                    sourceUrl: resolved.sourcePageUrl || sourceUrl,
                    sourceLabel: resolved.sourceLabel,
                    sourceType: 'web',
                });
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Import failed.';
                notes.push(`${sourceUrl}: ${message}`);
            }
        }

        const uniqueByUrl = Array.from(new Map(collected.map((item) => [item.url, item])).values());
        const toImport = uniqueByUrl.slice(0, maxImportCount);
        const added = addMoodboardResearchItems(toImport, categoryId);

        const canOpenMoodboard = canAccessWorkspace('MOODBOARD');
        if (added > 0 && canOpenMoodboard) {
            setActiveWorkspace('MOODBOARD');
        }

        if (added === 0) {
            return {
                success: false,
                message: notes.length > 0 ? `No assets imported. ${notes.join(' | ')}` : 'No assets imported.',
            };
        }

        const noteSummary = notes.length > 0 ? ` Notes: ${notes.slice(0, 3).join(' | ')}` : '';
        return {
            success: true,
            message: canOpenMoodboard
                ? `Imported ${added} moodboard research image(s) to ${categoryId || 'uncategorized'} and opened Moodboard.${noteSummary}`
                : `Imported ${added} moodboard research image(s) to ${categoryId || 'uncategorized'}.${noteSummary}`,
            added,
            notes,
        };
    },
    getApiSetupStatus: () => {
        const status = {
            gemini: Boolean(localStorage.getItem('gemini_api_key')),
            replicate: Boolean(localStorage.getItem('replicate_api_key')),
            fal: Boolean(localStorage.getItem('fal_api_key')),
            ltx: Boolean(localStorage.getItem('ltx_api_key')),
            xai: Boolean(localStorage.getItem('xai_api_key')),
            elevenlabs: Boolean(localStorage.getItem('elevenlabs_api_key')),
            machgen: Boolean(localStorage.getItem('machgen_api_key')),
            unsplash: Boolean(localStorage.getItem('unsplash_access_key')),
        };
        return {
            success: true,
            status,
            links: apiProviderLinks,
            message: `API setup status loaded. Connected: ${Object.entries(status).filter(([, ok]) => ok).map(([name]) => name).join(', ') || 'none'}.`,
        };
    },
    openApiProviderWebsite: ({ provider }: { provider?: keyof typeof apiProviderLinks }) => {
        if (!provider || !apiProviderLinks[provider]) {
            return { success: false, message: 'Unknown provider.' };
        }
        const url = apiProviderLinks[provider];
        window.open(url, '_blank', 'noopener,noreferrer');
        return { success: true, message: `Opened ${provider} API setup page.` };
    },
    runSetupCheck: () => {
        const status = {
            keys: {
                gemini: Boolean(localStorage.getItem('gemini_api_key')),
                replicate: Boolean(localStorage.getItem('replicate_api_key')),
                fal: Boolean(localStorage.getItem('fal_api_key')),
                ltx: Boolean(localStorage.getItem('ltx_api_key')),
                xai: Boolean(localStorage.getItem('xai_api_key')),
                elevenlabs: Boolean(localStorage.getItem('elevenlabs_api_key')),
                machgen: Boolean(localStorage.getItem('machgen_api_key')),
                unsplash: Boolean(localStorage.getItem('unsplash_access_key')),
            },
            moodboard: imagesOf(boardOf(projectStore.get().storyBible)).length > 0,
            storyboard: projectStore.get().shotPrompts.length >= 3 || projectStore.get().shotPrompts.some((shot) => Boolean(shot.imageUrl)),
            firstVideo: projectStore.get().shotPrompts.some((shot) => Boolean(shot.videoUrl)),
        };
        const connectedProviders = Object.entries(status.keys)
            .filter(([, connected]) => connected)
            .map(([provider]) => provider);
        const missingProviders = Object.entries(status.keys)
            .filter(([, connected]) => !connected)
            .map(([provider]) => provider as keyof typeof apiProviderLinks);

        const lines: string[] = [];
        lines.push(`Connected providers: ${connectedProviders.length > 0 ? connectedProviders.join(', ') : 'none'}.`);
        lines.push(`Moodboard: ${status.moodboard ? 'ok' : 'missing references'}.`);
        lines.push(`Storyboard: ${status.storyboard ? 'ok' : 'missing first shots'}.`);
        lines.push(`First video: ${status.firstVideo ? 'ok' : 'not rendered yet'}.`);

        if (!status.moodboard) {
            lines.push('Next step: collect references in Moodboard or run assistant moodboard research.');
        }
        if (!status.storyboard) {
            lines.push('Next step: generate first storyboard shots in Project Hub > Storyboard.');
        }
        if (!status.firstVideo) {
            lines.push('Next step: render one shot in Project Hub > Filming.');
        }

        const links = missingProviders.slice(0, 4).map((provider) => ({
            uri: apiProviderLinks[provider],
            title: `${provider} API key page`,
        }));

        if (missingProviders.length > 0) {
            lines.push(`Missing API keys: ${missingProviders.join(', ')}.`);
        }

        return {
            success: true,
            status,
            message: lines.join('\n'),
            links,
        };
    },
};

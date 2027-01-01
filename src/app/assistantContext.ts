import { mediaOfUrl } from '../utils/fileUrl.ts';
import { agentMediaUrl } from '../utils/libraryImages.ts';
import type { StudioAgentCapabilityId, Workspace } from '../types';
import { boardOf, changeBoard, imagesOf } from '../utils/moodboards.ts';
import { app, setAssistantPrefill, setIsAssistantVisible, setStudioAgentYieldedToManualControl } from './appState.ts';
import { getTimelineClips, projectStore, setStoryBible } from '../project/session.ts';
import { derived } from '../state/store.ts';
import { cleanName } from '../utils/projectName.ts';
import { assistantExplicitAgentIntentRef, getActiveStudioAgentTask, getActiveStudioAgentTaskSummary, studioAgent } from './studioAgent.ts';
import { getAllowedWorkspaces, getProjectName } from './access.ts';

export const handleAskAssistant = (text: string) => {
    setAssistantPrefill({ text, nonce: Date.now() });
    setIsAssistantVisible(true);
};

export const addMoodboardResearchItems = (
    items: Array<{
        url: string;
        title?: string;
        sourceUrl?: string;
        sourceLabel?: string;
        sourceType?: 'upload' | 'search' | 'web' | 'video_frame' | 'library';
        query?: string;
    }>,
    categoryId?: string
) => {
    let added = 0;
    const requestedCategoryId = (categoryId || '').trim();
    setStoryBible((prev) => {
        const categorized = boardOf(prev);
        const fallbackCategoryId = categorized.categories.some((cat) => cat.id === 'uncategorized')
            ? 'uncategorized'
            : (categorized.categories[0]?.id || 'uncategorized');
        const resolvedCategoryId = requestedCategoryId && categorized.categories.some((cat) => cat.id === requestedCategoryId)
            ? requestedCategoryId
            : fallbackCategoryId;
        const now = new Date().toISOString();
        const batchToken = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
        const nextItems = (items || [])
            .filter((item) => typeof item.url === 'string' && item.url.trim().length > 0)
            .map((item, index) => ({
                id: `mood-research-${batchToken}-${index}`,
                url: item.url.trim(),
                label: (item.title || 'Research image').trim(),
                categoryId: resolvedCategoryId,
                createdAt: now,
                sourceUrl: item.sourceUrl || item.url,
                sourceLabel: item.sourceLabel,
                sourceType: item.sourceType || 'web',
                query: item.query,
            }));
        added = nextItems.length;
        if (nextItems.length === 0) return prev;
        return changeBoard(prev, (board) => ({ ...board, items: [...board.items, ...nextItems] }));
    });
    return added;
};

export const getSelectedTimelineClip = derived(() => {
    const { selectedClipId } = app.get();
    const timelineClips = getTimelineClips();
    return timelineClips.find((clip) => clip.id === selectedClipId) || null;
});

export const getSelectedTimelineMedia = derived(() =>
        {
    const { mediaItems } = projectStore.get();
    const selectedTimelineClip = getSelectedTimelineClip();
    return selectedTimelineClip
            ? mediaItems.find((item) => item.id === selectedTimelineClip.mediaId) || null
            : null;
});

export const getActiveStoryboardShot = derived(() =>
        {
    const { projectHubActiveShotNumber } = app.get();
    const { shotPrompts } = projectStore.get();
    return typeof projectHubActiveShotNumber === 'number'
            ? shotPrompts.find((shot) => shot.shot === projectHubActiveShotNumber) || null
            : null;
});

export const getAssistantImageTarget = derived(() => {
    const selectedTimelineMedia = getSelectedTimelineMedia();
    const activeStoryboardShot = getActiveStoryboardShot();
    if (selectedTimelineMedia?.type === 'image' && selectedTimelineMedia.url) {
        return {
            imageUrl: selectedTimelineMedia.url,
            label: `selected timeline image "${selectedTimelineMedia.name}"`,
        };
    }

    const storyboardImageUrl =
        activeStoryboardShot?.imageUrl ||
        activeStoryboardShot?.startFrameUrl ||
        activeStoryboardShot?.endFrameUrl ||
        activeStoryboardShot?.sketchUrl;

    if (storyboardImageUrl) {
        return {
            imageUrl: storyboardImageUrl,
            label: `active storyboard shot ${activeStoryboardShot?.shot}`,
        };
    }

    return null;
});

export const normalizeStudioAgentResult = (
    capabilityId: StudioAgentCapabilityId,
    result: unknown,
) => {
    const payload = typeof result === 'object' && result !== null
        ? result as { ok?: boolean; needsApproval?: boolean; detail?: string }
        : {};
    const detail = typeof payload.detail === 'string'
        ? payload.detail
        : 'Studio Agent action finished.';

    if (payload.needsApproval) {
        return {
            success: false,
            needsApproval: true,
            capabilityId,
            message: detail,
        };
    }

    return {
        success: payload.ok !== false,
        capabilityId,
        message: detail,
    };
};

export const resolveAssistantImageUrl = (requestedImageUrl?: string) => {
    const assistantImageTarget = getAssistantImageTarget();
    const trimmed = typeof requestedImageUrl === 'string' ? requestedImageUrl.trim() : '';
    if (trimmed) {
        const { mediaItems } = projectStore.now();
        return {
            imageUrl: mediaItems.some((item) => item.url === trimmed) ? trimmed : agentMediaUrl(trimmed, app.now().projectPath)!,
            label: mediaOfUrl(trimmed).name,
        };
    }
    return assistantImageTarget;
};

export const handleAssistantTurnStart = (message: string) => {
    const normalized = message.toLowerCase();
    assistantExplicitAgentIntentRef.current =
        /\bagent\b/.test(normalized) ||
        /studio\s+agent/.test(normalized) ||
        /via\s+agent/.test(normalized) ||
        /über\s+agent/.test(normalized) ||
        /mit\s+agent/.test(normalized) ||
        /autonom/.test(normalized);
    setStudioAgentYieldedToManualControl(false);
};

/** One line each, and nothing that ends the block they go in: names come from the project, which can be of someone else (#273). */
const contextLine = (line: string) => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/[<>]/g, ' ').slice(0, 400);

export const getAssistantContext = derived(() => {
    const { storyBible, mediaItems, references, shotPrompts } = projectStore.get();
    const {
        activeWorkspace,
        selectedClipId,
        playheadPosition,
        startupPreferences,
        studioAgentAssistantControlActive,
        studioAgentYieldedToManualControl,
        studioAgentApprovalBundle,
    } = app.get();
    const timelineClips = getTimelineClips();
    const selectedTimelineMedia = getSelectedTimelineMedia();
    const assistantImageTarget = getAssistantImageTarget();
    const studioAgentState = studioAgent.getState();
    const activeStudioAgentTask = getActiveStudioAgentTask();
    const activeStudioAgentTaskSummary = getActiveStudioAgentTaskSummary();
    const moodboardCount =
        imagesOf(boardOf(storyBible)).length;
    const projectLabel = getProjectName();
    return [
        `Active workspace: ${activeWorkspace}`,
        `Project: ${projectLabel}`,
        `Timeline clips: ${timelineClips.length}`,
        `Media assets: ${mediaItems.length}`,
        `References: ${references.length}`,
        `Storyboard shots: ${shotPrompts.length}`,
        `Moodboard images: ${moodboardCount}`,
        `Selected clip: ${selectedClipId || 'none'}`,
        `Selected clip media: ${selectedTimelineMedia ? `${cleanName(selectedTimelineMedia.name)} (${selectedTimelineMedia.type})` : 'none'}`,
        `Assistant image target: ${assistantImageTarget?.label || 'none'}`,
        `Playhead: ${playheadPosition.toFixed(2)}s`,
        `Studio agent mode: ${startupPreferences.studioAgentMode}`,
        `Studio agent activation: ${studioAgentAssistantControlActive ? 'assistant-active' : 'idle'}`,
        `Studio agent approvals: ${startupPreferences.studioAgentApprovalMode}`,
        `Studio agent manual override: ${studioAgentYieldedToManualControl ? 'yielded' : 'clear'}`,
        `Studio agent explicit intent: ${assistantExplicitAgentIntentRef.current ? 'granted' : 'not-granted'}`,
        `Studio agent status: ${studioAgentState.status}${studioAgentState.capabilityTitle ? ` (${studioAgentState.capabilityTitle})` : ''}`,
        `Studio agent detail: ${studioAgentState.detail}`,
        `Studio agent approval: ${studioAgentState.pendingApproval?.reason || 'none'}`,
        `Studio agent run queue: ${activeStudioAgentTask ? `${activeStudioAgentTask.title} (${activeStudioAgentTask.status})` : 'none'}`,
        `Studio agent run summary: ${activeStudioAgentTaskSummary || 'none'}`,
        `Studio agent approval bundle: ${studioAgentApprovalBundle ? `${studioAgentApprovalBundle.title} active` : 'none'}`,
    ].map(contextLine).join('\n');
});

export const getAssistantWorkspaceEnum = derived<Workspace[]>(() => getAllowedWorkspaces());

export const apiProviderLinks = {
    gemini: 'https://aistudio.google.com/app/apikey',
    replicate: 'https://replicate.com/account/api-tokens',
    fal: 'https://fal.ai/dashboard/api-keys',
    ltx: 'https://console.ltx.video',
    xai: 'https://console.x.ai/',
    elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
    machgen: 'https://www.machgen.ai/profile/api-keys',
    unsplash: 'https://unsplash.com/developers',
} as const;

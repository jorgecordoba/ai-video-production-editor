import { offered } from '../config/offered.ts';
import type { MediaItem, ScriptLength, StudioAgentActor, StudioAgentCapabilityId, StudioAgentSnapshot, StudioAgentTask, Workspace } from '../types';
import { findCreativeDNASceneOverride, resolveCreativeDNAProfile } from '../services/creativeDnaService';
import { createStudioAgentRuntime } from './studioAgentRuntime';
import { searchBrave } from '../services/braveSearchService';
import { analyzeImageAsset, resolveLookAgentSource, runLookAgentTool } from '../services/lookAgentService';
import {
    buildStudioAgentProjectRunTask,
    getNextStudioAgentTaskStep,
    patchStudioAgentTask,
    patchStudioAgentTaskStep,
    summarizeStudioAgentTask,
} from '../services/studioAgentTaskService';
import { derived } from '../state/store.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getProjectSession, getTimelineClips, getTimelineTracks, projectStore, setMediaItems, setShotPrompts } from '../project/session.ts';
import { getActiveProfile, getProjectName } from './access.ts';
import {
    app,
    setActiveWorkspace,
    setLatestAgentActivity,
    setProjectHubRequestedPhase,
    setSelectedClipId,
    setStudioAgentActiveTaskId,
    setStudioAgentApprovalBundle,
    setStudioAgentAssistantControlActive,
    setStudioAgentTasks,
    setStudioAgentYieldedToManualControl,
} from './appState.ts';
import { showProjectHub } from './projectAutomation.ts';
import { BACKGROUND_SAFE_STUDIO_AGENT_CAPABILITIES, BACKGROUND_SAFE_STUDIO_AGENT_STATUSES, isProjectHubPhase, nextPaint } from './appConfig.ts';

export type StudioAgentTaskRunResult = {
    success: boolean;
    message: string;
    taskId?: string;
    needsApproval?: boolean;
};

/** What a step would run with now, for the yes that covers several steps (agentPayments.ts, which needs this file first). */
export const describeStepRef: { current: ((capabilityId: StudioAgentCapabilityId, input: Record<string, unknown>) => string | null) | null } = { current: null };

export const studioAgentRunningTaskIdRef: { current: string | null } = { current: null };

export const getResolvedCreativeDNA = derived(() => {
    const { storyBible } = projectStore.get();
    return resolveCreativeDNAProfile({ storyBible });
});

export const resolveCreativeDNAForImageUrl = (imageUrl: string) => {
    const { shotPrompts, storyBible } = projectStore.get();
    const resolvedCreativeDNA = getResolvedCreativeDNA();
    const matchedShot = shotPrompts.find((shot) =>
        [
            shot.imageUrl,
            shot.sketchUrl,
            shot.startFrameUrl,
            shot.endFrameUrl,
            shot.openPoseReferenceUrl,
            shot.openPoseSourceUrl,
        ].includes(imageUrl),
    );

    if (!matchedShot) {
        return resolvedCreativeDNA;
    }

    const sceneOverride = findCreativeDNASceneOverride(storyBible, {
        sceneNumber: matchedShot.sceneNumber,
        sceneSlugline: matchedShot.sceneSlugline,
    });

    return resolveCreativeDNAProfile({
        storyBible,
        sceneOverride,
        shotOverride: matchedShot.creativeDNAOverride || null,
    });
};

export const sessionIdRef = { current: `session-${Date.now()}-${Math.random().toString(16).slice(2)}` };

/** Who the in-app agent acts for: the person at this computer. */
export const getAgentActor = derived<StudioAgentActor>(() => {
    const activeProfile = getActiveProfile();
    return ({
    id: 'local',
    name: activeProfile?.name?.trim() || 'Local Studio',
    sessionId: sessionIdRef.current,
});
});

export const assistantExplicitAgentIntentRef = { current: false };

export const getStudioSnapshot = derived<StudioAgentSnapshot>(() => {
    const { activeWorkspace, projectHubActivePhase, selectedClipId, reviewData, projectSync } = app.get();
    const { shotPrompts, references } = projectStore.get();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    const resolvedCreativeDNA = getResolvedCreativeDNA();
    return ({
    projectName: getProjectName(),
    activeWorkspace,
    activeProjectPhase: projectHubActivePhase,
    selectedClipId,
    timelineClipCount: timelineClips.length,
    timelineTrackCount: timelineTracks.length,
    storyboardShotCount: shotPrompts.length,
    referencesCount: references.length,
    draftReady: shotPrompts.some((shot) => Boolean(shot.imageUrl || shot.videoUrl)),
    creativeDNA: resolvedCreativeDNA,
    reviewCommentCount:
        reviewData.comments.length +
        (reviewData.directorFeedback?.length || 0) +
        (reviewData.changeRequests?.length || 0),
    cloudSync: {
        provider: (offered.cloudSync && projectSync.provider) || null,
        autoSync: projectSync.autoSync !== false,
    },
});
});

export const studioAgent = createStudioAgentRuntime({
    getSnapshot: () => getStudioSnapshot(),
    getActor: () => getAgentActor(),
    isEnabled: () => app.get().startupPreferences.studioAgentMode === 'agent',
    getApprovalMode: () => app.get().startupPreferences.studioAgentApprovalMode,
    onNavigateWorkspace: async (workspace) => {
        setActiveWorkspace(workspace);
        await nextPaint();
    },
    onSetProjectPhase: async (phase) => {
        if (isProjectHubPhase(phase)) {
            setProjectHubRequestedPhase(phase);
            await showProjectHub(phase);
            for (let attempt = 0; attempt < 12; attempt += 1) {
                if (app.now().projectHubActivePhase === phase) {
                    break;
                }
                await nextPaint();
            }
        }
    },
    onSelectTimelineClip: async (clipId) => {
        setSelectedClipId(clipId || null);
        await nextPaint();
    },
    onWriteProjectScript: async ({ prompt, length, mode, useSetting }) => {
        setProjectHubRequestedPhase('script');
        const bindings = await showProjectHub('script');
        return bindings.writeProjectScript({
            prompt,
            length,
            mode,
            useSetting,
        });
    },
    onImproveProjectScript: async ({ instruction, targetScore, maxPasses }) => {
        setProjectHubRequestedPhase('script');
        const bindings = await showProjectHub('script');
        return bindings.improveProjectScript({
            instruction,
            targetScore,
            maxPasses,
        });
    },
    onGenerateProjectConcepts: async ({ limit, useSetting }) => {
        setProjectHubRequestedPhase('concept');
        const bindings = await showProjectHub('concept');
        return bindings.generateProjectConcepts({ limit, useSetting });
    },
    onGenerateEnvironmentAngles: async ({ environmentName }) => {
        setProjectHubRequestedPhase('concept');
        const bindings = await showProjectHub('concept');
        return bindings.generateEnvironmentAngles({ environmentName });
    },
    onRunDirectorPass: async ({ useSetting }) => {
        setProjectHubRequestedPhase('director');
        const bindings = await showProjectHub('director');
        return bindings.runDirectorPass({ useSetting });
    },
    onApplyDirectorTreatment: async () => {
        setProjectHubRequestedPhase('director');
        const bindings = await showProjectHub('director');
        return bindings.applyDirectorTreatment();
    },
    onGenerateStoryboardImages: async ({ limit }) => {
        setProjectHubRequestedPhase('storyboard');
        const bindings = await showProjectHub('storyboard');
        return bindings.generateStoryboardImages({ limit });
    },
    onGenerateStoryboardVideos: async ({ limit }) => {
        setProjectHubRequestedPhase('filming');
        const bindings = await showProjectHub('filming');
        return bindings.generateStoryboardVideos({ limit });
    },
    onResearchWeb: async ({ query, kind }) => {
        const result = await searchBrave(
            query,
            kind === 'news' || kind === 'image' ? kind : 'web',
            { count: 6 },
        );
        if (!result.ok) {
            throw new Error(result.error || 'Brave research failed.');
        }
        return {
            detail: `Research returned ${result.hits.length} ${result.kind} sources for "${query}".`,
        };
    },
    onAnalyzeImageAsset: async ({ imageUrl, objective }) => {
        const { isCurrent } = getSessionWriters();
        const creativeDNA = resolveCreativeDNAForImageUrl(imageUrl);
        const result = await analyzeImageAsset({
            mediaOrUrl: imageUrl,
            prompt: objective || 'Critique this image for cinematic quality, lighting continuity, framing, and shot usefulness.',
            creativeDNA,
        });
        if (!isCurrent()) throw new Error('Another project was opened, so the notes were not added.');
        setMediaItems((prev) => prev.map((item) => (
            item.url !== imageUrl
                ? item
                : {
                    ...item,
                    analysisNotes: [...(item.analysisNotes || []), result.analysis],
                }
        )));
        setShotPrompts((prev) => prev.map((shot) => (
            shot.imageUrl !== imageUrl && shot.sketchUrl !== imageUrl && shot.startFrameUrl !== imageUrl && shot.endFrameUrl !== imageUrl
                ? shot
                : {
                    ...shot,
                    analysisNotes: [...(shot.analysisNotes || []), result.analysis],
                }
        )));
        return {
            detail: result.analysis.slice(0, 180),
        };
    },
    onEditImageAsset: async ({ imageUrl, prompt, referenceImageUrl }) => {
        const { addGeneratedMedia } = getSessionWriters(); // of the project it was asked for
        const source = await resolveLookAgentSource(imageUrl);
        const referenceImage = referenceImageUrl
            ? await resolveLookAgentSource(referenceImageUrl)
            : null;
        const result = await runLookAgentTool({
            tool: 'edit',
            prompt,
            provider: 'gemini',
            source,
            referenceImage,
            creativeDNA: resolveCreativeDNAForImageUrl(imageUrl),
        });
        if (!result.media) {
            throw new Error('Image edit completed without a generated asset.');
        }
        addGeneratedMedia(result.media as MediaItem);
        return {
            detail: `Edited image generated: ${result.media.name}.`,
        };
    },
    onRelightImageAsset: async ({ imageUrl, prompt }) => {
        const { addGeneratedMedia } = getSessionWriters();
        const source = await resolveLookAgentSource(imageUrl);
        const result = await runLookAgentTool({
            tool: 'relight',
            prompt,
            provider: 'gemini',
            source,
            creativeDNA: resolveCreativeDNAForImageUrl(imageUrl),
        });
        if (!result.media) {
            throw new Error('Relight completed without a generated asset.');
        }
        addGeneratedMedia(result.media as MediaItem);
        return {
            detail: `Relit image generated: ${result.media.name}.`,
        };
    },
    onAgentActivity: ({ detail, createdAt }) => {
        setLatestAgentActivity({
            actorName: getAgentActor().name,
            detail,
            createdAt,
        });
    },
});

export const replaceStudioAgentTasks = (nextTasks: StudioAgentTask[]) => {

    setStudioAgentTasks(nextTasks);
};

export const mutateStudioAgentTask = (
    taskId: string,
    updater: (task: StudioAgentTask) => StudioAgentTask,
) => {
    const nextTasks = app.now().studioAgentTasks.map((task) => (
        task.id === taskId ? updater(task) : task
    ));

    setStudioAgentTasks(nextTasks);
    return nextTasks.find((task) => task.id === taskId) || null;
};

export const patchStudioAgentTaskWithSummary = (
    taskId: string,
    updater: (task: StudioAgentTask) => StudioAgentTask,
) => mutateStudioAgentTask(taskId, (task) => {
    const updatedTask = updater(task);
    return patchStudioAgentTask(updatedTask, {
        resultSummary: summarizeStudioAgentTask(updatedTask),
    });
});

export const getActiveStudioAgentTask = derived(() => {
    const { studioAgentActiveTaskId, studioAgentTasks } = app.get();
    if (studioAgentActiveTaskId) {
        return studioAgentTasks.find((task) => task.id === studioAgentActiveTaskId) || null;
    }
    const incompleteTask = [...studioAgentTasks].reverse().find((task) => task.status !== 'completed');
    return incompleteTask || studioAgentTasks[studioAgentTasks.length - 1] || null;
});

export const getActiveStudioAgentTaskSummary = derived(() => {
    const activeStudioAgentTask = getActiveStudioAgentTask();
    return activeStudioAgentTask?.resultSummary || (activeStudioAgentTask ? summarizeStudioAgentTask(activeStudioAgentTask) : null);
});

export const ensureAssistantAgentAccess = () => {
    const { startupPreferences, studioAgentYieldedToManualControl } = app.get();
    if (startupPreferences.studioAgentMode !== 'agent') {
        return {
            ok: false as const,
            message: 'Studio Agent is in manual mode. Switch Agent Mode on in settings to let the assistant drive the workflow.',
        };
    }
    if (studioAgentYieldedToManualControl) {
        return {
            ok: false as const,
            message: 'Studio Agent yielded to manual navigation. Send a new assistant request to resume agent control.',
        };
    }
    if (!assistantExplicitAgentIntentRef.current) {
        return {
            ok: false as const,
            message: 'Studio Agent execution is blocked until you explicitly ask the assistant to use the agent.',
        };
    }
    return { ok: true as const };
};

/** `isApproved`: false for a step that would now run with another model than the one the user read (agentPayments.ts). */
type RunOptions = { initiatedByAssistant?: boolean; isApproved?: (capabilityId: StudioAgentCapabilityId, input: Record<string, unknown>) => boolean };

export const findIncompleteStudioAgentTask = () => {
    const { studioAgentActiveTaskId } = app.get();
    const tasks = app.now().studioAgentTasks;
    if (studioAgentActiveTaskId) {
        const activeTask = tasks.find((task) => task.id === studioAgentActiveTaskId);
        if (activeTask && activeTask.status !== 'completed') {
            return activeTask;
        }
    }
    return [...tasks].reverse().find((task) => task.status !== 'completed') || null;
};

export const resumeStudioAgentTask = async (
    requestedTaskId?: string,
    options?: RunOptions,
): Promise<StudioAgentTaskRunResult> => {
    const { startupPreferences } = app.get();
    const targetTask = requestedTaskId
        ? app.now().studioAgentTasks.find((task) => task.id === requestedTaskId) || null
        : findIncompleteStudioAgentTask();

    if (!targetTask) {
        return { success: false, message: 'No incomplete Studio Agent run is queued.' };
    }

    if (targetTask.status === 'completed') {
        setStudioAgentActiveTaskId(targetTask.id);
        return {
            success: true,
            taskId: targetTask.id,
            message: targetTask.resultSummary || 'Studio Agent run is already complete.',
        };
    }

    if (
        studioAgentRunningTaskIdRef.current
        && studioAgentRunningTaskIdRef.current !== targetTask.id
    ) {
        return {
            success: false,
            taskId: targetTask.id,
            message: 'Another Studio Agent run is already in progress.',
        };
    }

    if (options?.initiatedByAssistant) {
        const access = ensureAssistantAgentAccess();
        if (!access.ok) {
            return {
                success: false,
                taskId: targetTask.id,
                message: access.message,
            };
        }
        setStudioAgentAssistantControlActive(true);
    }

    setStudioAgentActiveTaskId(targetTask.id);
    studioAgentRunningTaskIdRef.current = targetTask.id;
    const session = getProjectSession();
    /** What is left waits for another yes. */
    const pause = (taskId: string, message: string): StudioAgentTaskRunResult => {
        setStudioAgentApprovalBundle(null);
        patchStudioAgentTaskWithSummary(taskId, (task) => patchStudioAgentTask(task, { status: 'awaiting_approval', approvalRequest: null }));
        return { success: false, taskId, message };
    };

    try {
        while (true) {
            // Its steps were for the project that was open.
            if (getProjectSession() !== session) return pause(targetTask.id, 'Another project was opened, so the run stopped. Nothing more was paid.');
            const currentTask = app.now().studioAgentTasks.find((task) => task.id === targetTask.id) || null;
            if (!currentTask) {
                return { success: false, taskId: targetTask.id, message: 'Studio Agent run was not found.' };
            }

            const nextStep = getNextStudioAgentTaskStep(currentTask);
            if (!nextStep) {
                const completedTask = patchStudioAgentTaskWithSummary(currentTask.id, (task) => (
                    patchStudioAgentTask(task, {
                        status: 'completed',
                        approvalRequest: null,
                    })
                ));
                if (app.now().studioAgentApprovalBundle?.taskId === currentTask.id) {
                    setStudioAgentApprovalBundle(null);
                }
                return {
                    success: true,
                    taskId: currentTask.id,
                    message: completedTask?.resultSummary || 'Studio Agent run completed.',
                };
            }

            if (!nextStep.capabilityId) {
                const continuedTask = patchStudioAgentTaskWithSummary(currentTask.id, (task) => (
                    patchStudioAgentTaskStep(task, nextStep.id, {
                        status: 'completed',
                        detail: nextStep.detail || `${nextStep.title} is already satisfied.`,
                    })
                ));
                if (!continuedTask) {
                    return {
                        success: false,
                        taskId: currentTask.id,
                        message: 'Studio Agent run could not advance to the next step.',
                    };
                }
                continue;
            }

            if (options?.isApproved && !options.isApproved(nextStep.capabilityId, nextStep.input || {})) {
                return pause(currentTask.id, `${nextStep.title}: the model or its settings changed after the user said yes, so the run stopped. Resume it to ask again.`);
            }

            patchStudioAgentTaskWithSummary(currentTask.id, (task) => {
                const taskWithRunningStep = patchStudioAgentTaskStep(task, nextStep.id, {
                    status: 'running',
                    detail: `Running ${nextStep.title}.`,
                });
                return patchStudioAgentTask(taskWithRunningStep, {
                    status: 'running',
                    approvalRequest: null,
                });
            });

            let rawResult = await studioAgent.execute(
                nextStep.capabilityId,
                nextStep.input || {},
                { taskId: currentTask.id },
            ) as { ok?: boolean; needsApproval?: boolean; detail?: string; cancelled?: boolean };

            if (rawResult.needsApproval) {
                const bundle = app.now().studioAgentApprovalBundle;
                // Only what the user read: with other shots, another model or another price, this step asks for itself.
                const canAutoApproveWithBundle =
                    startupPreferences.studioAgentApprovalMode !== 'every_action'
                    && bundle?.taskId === currentTask.id
                    && bundle.autoApproveRemaining
                    && bundle.projectSession === getProjectSession()
                    && Boolean(bundle.approvedSteps[nextStep.id])
                    && bundle.approvedSteps[nextStep.id] === describeStepRef.current?.(nextStep.capabilityId, nextStep.input || {});
                if (bundle && !canAutoApproveWithBundle) setStudioAgentApprovalBundle(null);

                if (canAutoApproveWithBundle) {
                    rawResult = await studioAgent.approvePending() as {
                        ok?: boolean;
                        detail?: string;
                        cancelled?: boolean;
                    };
                } else {
                    const blockedTask = patchStudioAgentTaskWithSummary(currentTask.id, (task) => {
                        const taskWithBlockedStep = patchStudioAgentTaskStep(task, nextStep.id, {
                            status: 'blocked',
                            detail: rawResult.detail || `${nextStep.title} is awaiting approval.`,
                        });
                        return patchStudioAgentTask(taskWithBlockedStep, {
                            status: 'awaiting_approval',
                        });
                    });
                    return {
                        success: false,
                        taskId: currentTask.id,
                        needsApproval: true,
                        message: blockedTask?.resultSummary || rawResult.detail || `${nextStep.title} is awaiting approval.`,
                    };
                }
            }

            if (rawResult.ok === false) {
                const failedTask = patchStudioAgentTaskWithSummary(currentTask.id, (task) => {
                    const taskWithFailedStep = patchStudioAgentTaskStep(task, nextStep.id, {
                        status: 'failed',
                        detail: rawResult.detail || `${nextStep.title} failed.`,
                    });
                    return patchStudioAgentTask(taskWithFailedStep, {
                        status: 'failed',
                        approvalRequest: null,
                    });
                });
                return {
                    success: false,
                    taskId: currentTask.id,
                    message: failedTask?.resultSummary || rawResult.detail || `${nextStep.title} failed.`,
                };
            }

            patchStudioAgentTaskWithSummary(currentTask.id, (task) => {
                const taskWithCompletedStep = patchStudioAgentTaskStep(task, nextStep.id, {
                    status: 'completed',
                    detail: rawResult.detail || `${nextStep.title} completed.`,
                });
                return patchStudioAgentTask(taskWithCompletedStep, {
                    status: 'running',
                    approvalRequest: null,
                });
            });
        }
    } finally {
        if (studioAgentRunningTaskIdRef.current === targetTask.id) {
            studioAgentRunningTaskIdRef.current = null;
        }
    }
};

export const runStudioAgentProjectWorkflow = async (payload?: {
    prompt?: string;
    length?: ScriptLength;
    mode?: 'fast' | 'slow';
    conceptLimit?: number;
    storyboardLimit?: number;
    includeVideos?: boolean;
    videoLimit?: number;
}, isApproved?: RunOptions['isApproved']): Promise<StudioAgentTaskRunResult> => {
    const { storyBible } = projectStore.get();
    const existingTask = findIncompleteStudioAgentTask();
    if (existingTask) {
        setStudioAgentActiveTaskId(existingTask.id);
        return {
            success: false,
            taskId: existingTask.id,
            message: `${existingTask.title} is already in progress. ${existingTask.resultSummary || summarizeStudioAgentTask(existingTask)}`,
        };
    }

    try {
        const task = buildStudioAgentProjectRunTask({
            prompt: typeof payload?.prompt === 'string' ? payload.prompt : undefined,
            length: payload?.length,
            mode: payload?.mode,
            scriptExists: Boolean((storyBible.script || '').trim()),
            conceptLimit: typeof payload?.conceptLimit === 'number' && Number.isFinite(payload.conceptLimit)
                ? Math.max(1, Math.floor(payload.conceptLimit))
                : undefined,
            storyboardLimit: typeof payload?.storyboardLimit === 'number' && Number.isFinite(payload.storyboardLimit)
                ? Math.max(1, Math.floor(payload.storyboardLimit))
                : undefined,
            includeVideos: payload?.includeVideos === true,
            videoLimit: typeof payload?.videoLimit === 'number' && Number.isFinite(payload.videoLimit)
                ? Math.max(1, Math.floor(payload.videoLimit))
                : undefined,
        });
        replaceStudioAgentTasks([...app.now().studioAgentTasks, task]);
        setStudioAgentActiveTaskId(task.id);
        setStudioAgentApprovalBundle(null);
        return resumeStudioAgentTask(task.id, { initiatedByAssistant: true, isApproved });
    } catch (error) {
        return {
            success: false,
            message: error instanceof Error ? error.message : 'Failed to create the Studio Agent run.',
        };
    }
};

export const resumeStudioAgentTaskQueue = async (
    options?: RunOptions,
): Promise<StudioAgentTaskRunResult> => {
    return resumeStudioAgentTask(undefined, options);
};

export const approveStudioAgentAction = async () => {
    const { startupPreferences, studioAgentAssistantControlActive } = app.get();
    const studioAgentState = studioAgent.getState();
    const pendingApproval = studioAgentState.pendingApproval;
    // What ran without one would be something that nobody is shown.
    if (!pendingApproval) return { success: false, needsApproval: false, capabilityId: 'navigate_workspace' as const, message: 'No approval is pending.' };

    const capabilityId = pendingApproval.capabilityId;
    const taskId = pendingApproval.taskId;
    const shouldActivateBundle = Boolean(
        taskId
        && startupPreferences.studioAgentApprovalMode !== 'every_action',
    );

    if (shouldActivateBundle && taskId) {
        const task = app.now().studioAgentTasks.find((entry) => entry.id === taskId);
        setStudioAgentApprovalBundle({
            id: `approval-bundle-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
            taskId,
            title: task?.title || 'Studio Agent Run',
            createdAt: pendingApproval.createdAt,
            approvedAt: new Date().toISOString(),
            autoApproveRemaining: true,
            projectSession: getProjectSession(),
            approvedSteps: Object.fromEntries((task?.steps ?? []).flatMap((step) => (
                step.capabilityId && describeStepRef.current ? [[step.id, describeStepRef.current(step.capabilityId, step.input || {})]] : []
            ))),
        });
    }

    const rawResult = await studioAgent.approvePending() as {
        ok?: boolean;
        detail?: string;
        needsApproval?: boolean;
        cancelled?: boolean;
    };
    const detail = typeof rawResult.detail === 'string'
        ? rawResult.detail
        : 'Studio Agent action approved.';

    if (!taskId) {
        return {
            success: rawResult.ok !== false,
            needsApproval: rawResult.needsApproval === true,
            capabilityId,
            message: detail,
        };
    }

    patchStudioAgentTaskWithSummary(taskId, (task) => {
        const pendingStep = task.steps.find((step) => (
            step.capabilityId === capabilityId
            && (step.status === 'blocked' || step.status === 'running' || step.status === 'failed' || step.status === 'pending')
        )) || getNextStudioAgentTaskStep(task);

        if (!pendingStep) {
            return patchStudioAgentTask(task, {
                status: rawResult.ok === false ? 'failed' : 'running',
                approvalRequest: null,
            });
        }

        const taskWithResolvedStep = patchStudioAgentTaskStep(task, pendingStep.id, {
            status: rawResult.ok === false ? 'failed' : 'completed',
            detail,
        });
        return patchStudioAgentTask(taskWithResolvedStep, {
            status: rawResult.ok === false ? 'failed' : 'running',
            approvalRequest: null,
        });
    });

    if (rawResult.ok === false) {
        return {
            success: false,
            capabilityId,
            message: detail,
        };
    }

    const resumeResult = await resumeStudioAgentTask(taskId, {
        initiatedByAssistant: studioAgentAssistantControlActive,
    });
    const prefix = shouldActivateBundle
        ? 'Approval bundle active for the remaining run. '
        : '';
    return {
        success: resumeResult.success,
        needsApproval: resumeResult.needsApproval,
        capabilityId,
        message: `${prefix}${resumeResult.message}`,
    };
};

export const rejectStudioAgentAction = (reason?: string) => {
    const studioAgentState = studioAgent.getState();
    const pendingApproval = studioAgentState.pendingApproval;
    const capabilityId = pendingApproval?.capabilityId || 'navigate_workspace';
    const rawResult = studioAgent.rejectPending(reason) as {
        ok?: boolean;
        detail?: string;
        needsApproval?: boolean;
    };

    if (pendingApproval?.taskId) {
        patchStudioAgentTaskWithSummary(pendingApproval.taskId, (task) => {
            const pendingStep = task.steps.find((step) => (
                step.capabilityId === capabilityId
                && (step.status === 'blocked' || step.status === 'running' || step.status === 'failed' || step.status === 'pending')
            )) || getNextStudioAgentTaskStep(task);

            if (!pendingStep) {
                return patchStudioAgentTask(task, {
                    status: 'failed',
                    approvalRequest: null,
                });
            }

            const taskWithRejectedStep = patchStudioAgentTaskStep(task, pendingStep.id, {
                status: 'failed',
                detail: rawResult.detail || 'Approval rejected.',
            });
            return patchStudioAgentTask(taskWithRejectedStep, {
                status: 'failed',
                approvalRequest: null,
            });
        });

        if (app.now().studioAgentApprovalBundle?.taskId === pendingApproval.taskId) {
            setStudioAgentApprovalBundle(null);
        }

        const task = app.now().studioAgentTasks.find((entry) => entry.id === pendingApproval.taskId) || null;
        return {
            success: false,
            capabilityId,
            message: task?.resultSummary || rawResult.detail || 'Approval rejected.',
        };
    }

    return {
        success: rawResult.ok !== false,
        needsApproval: rawResult.needsApproval === true,
        capabilityId,
        message: rawResult.detail || 'Studio Agent action finished.',
    };
};

export const handleManualWorkspaceSwitch = (workspace: Workspace) => {
    const { studioAgentAssistantControlActive } = app.get();
    const studioAgentState = studioAgent.getState();
    const agentActor = getAgentActor();
    if (!studioAgentAssistantControlActive) {
        setActiveWorkspace(workspace);
        return;
    }

    const activeCapabilityId = studioAgentState.capabilityId;
    const canContinueInBackground = Boolean(
        activeCapabilityId &&
        BACKGROUND_SAFE_STUDIO_AGENT_CAPABILITIES.has(activeCapabilityId) &&
        BACKGROUND_SAFE_STUDIO_AGENT_STATUSES.has(studioAgentState.status),
    );

    if (canContinueInBackground) {
        setStudioAgentYieldedToManualControl(true);
        setStudioAgentAssistantControlActive(false);
        setLatestAgentActivity({
            actorName: agentActor.name,
            detail: `${studioAgentState.capabilityTitle || activeCapabilityId} continues in the background. Further agent UI control is paused while you work in ${workspace}.`,
            createdAt: new Date().toISOString(),
        });
        setActiveWorkspace(workspace);
        return;
    }
    setStudioAgentYieldedToManualControl(true);
    setStudioAgentAssistantControlActive(false);
    studioAgent.cancelCurrent('Manual workspace switch detected. Studio Agent yielded control.');
    setActiveWorkspace(workspace);
};

// Surface the activity drawer automatically when the Studio Agent needs attention.
export const getStudioAgentNeedsAttention = derived(() => Boolean(studioAgent.getState().pendingApproval)
        || studioAgent.getState().status === 'awaiting_approval'
        || studioAgent.getState().status === 'error');

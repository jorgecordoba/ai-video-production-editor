import type { ShotPrompt } from '../types';
import type { BurstReference } from '../services/burstReferences';
import type { AspectRatioOption, LibraryAsset } from './types.ts';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { getProductionFormat } from '../data/productionFormats';
import { scriptLineClipsInDialogueOrder } from '../utils/scriptLineDelivery';
import { outdatedLineClipsUnticked } from '../utils/shotCast';
import { backend } from '../backend/client.ts';
import { loadProjectFromFolder } from '../services/projectService';
import { registerLiveCommands } from '../mcp/liveCommands';
import { shotStartFrame } from '../components/BurstFrameShotModal';
import { conceptReferenceToBurst, sceneConceptReferences } from '../services/burstReferences';
import { burstPromptFromArgs, checkBurstFramePrompt } from '../services/burstFrame';
import { setError } from './status.ts';
import './projectChange.ts';
import { filmingReviewScope, pendingReverseRendersRef } from './reviews.ts';
import {
    hub,
    setActiveCharacterSheetId,
    setActiveDirectorSnapshotId,
    setActivePhase,
    setConceptBrandingSubtab,
    setConceptCharacterSubtab,
    setConceptEntityTab,
    setConceptEnvironmentSubtab,
    setConceptPropSubtab,
    setDeletingScene,
    setDirectorPersona,
    setDirectorPersonaPromptOverride,
    setDirectorSceneListInput,
    setDirectorSceneRangeEnd,
    setDirectorSceneRangeStart,
    setDirectorSceneTargetMode,
    setHubSceneNumber,
    setLastScene,
    setLibraryAssets,
    setLibraryError,
    setLibraryStatus,
    setMarketingImageModel,
    setMergeSelection,
    setReferenceAspectRatio,
    setReferenceImageModel,
    setSceneOverviewMode,
    setScriptLength,
    setScriptPanelCollapsed,
    setShotFilter,
    setShotPersonaFilter,
    setShotSheetOpen,
    setSkipFilmingReview,
    setSkipImageReview,
    setStoryboardFocusShot,
    setStoryboardSceneView,
    setStoryboardTab,
    setTimelineNotice,
    setUseFilmingContinuityAutoRefine,
    setUseGeminiContextMemory,
    setUseStoryboardContinuityAutoRefine,
    setVideoModel,
    setVisualStyle,
} from './state.ts';
import { getActiveShotActivity, getAllowedPhaseIds, getInitialPhaseValue, getUiPrefsScope, lastAppliedRequestedPhaseRef, openedPhaseRef } from './phase.ts';
import { readProjectHubUiPrefs, writeProjectHubUiPrefs } from './uiPrefs.ts';
import { HubReviews } from './components/HubWindows.tsx';
import { refreshAgents } from './scriptWriter.ts';
import { observer } from '../state/observer.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { showActivity } from './appLinks.ts';
import { getEffectiveSceneNumber, getProjectScenes, getSceneNavigationAvailable, getStoryboardSceneFilteringAvailable, selectScene } from './scenes.ts';
import { updateBible } from './storyBible.ts';
import { projectStore } from '../project/session.ts';
import { getDetectedScriptSceneCount, getDirectorSceneSelectionEnabled } from './sceneScope.ts';
import { getDirectorPersonas } from './personas.ts';
import { getDirectorStoryboardSnapshots } from './director.ts';
import { getActiveCharacter } from './references.ts';
import { burstLiveRef } from './burst.ts';
import { handleGenerateShotImage } from './shotImage.ts';

/** What is chosen follows the project: shots and scenes that go away, personas, the phase asked for. */
const KeepSelection = observer(function KeepSelection() {
    const { shotPrompts, storyBible } = projectStore.get();
    const {
        activePhase,
        directorSceneTargetMode,
        directorSceneRangeStart,
        directorSceneRangeEnd,
        lastScene,
        hubSceneNumber,
        directorPersona,
        shotPersonaFilter,
        activeDirectorSnapshotId,
        activeCharacterSheetId,
    } = hub.get();
    const { sceneWallState } = app.get();
    const activeShotActivity = getActiveShotActivity();
    const detectedScriptSceneCount = getDetectedScriptSceneCount();
    const directorSceneSelectionEnabled = getDirectorSceneSelectionEnabled();
    const projectScenes = getProjectScenes();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const sceneNavigationAvailable = getSceneNavigationAvailable();
    const directorPersonas = getDirectorPersonas();
    const storyboardSceneFilteringAvailable = getStoryboardSceneFilteringAvailable();
    const directorStoryboardSnapshots = getDirectorStoryboardSnapshots();
    const activeCharacter = getActiveCharacter();
    // Drop shots that no longer exist (deleted, merged, replaced by the Director) from the selection.
    useEffect(() => {
        setMergeSelection((prev) => {
            if (prev.length === 0) return prev;
            const existing = new Set(shotPrompts.map((entry) => entry.shot));
            const next = prev.filter((n) => existing.has(n));
            return next.length === prev.length ? prev : next;
        });
    }, [shotPrompts]);

    // A production format brings its frame: Microdrama storyboards in 9:16, a feature in 16:9.
    useEffect(() => {
        if (!storyBible.productionFormat) return;
        const formatAspect = getProductionFormat(storyBible.productionFormat).aspectRatio as AspectRatioOption | undefined;
        if (formatAspect) setReferenceAspectRatio(formatAspect);
    }, [storyBible.productionFormat]);

    useEffect(() => {
        showActivity?.({
            activePhase,
            activeShotNumber: activeShotActivity,
        });
    }, [activePhase, activeShotActivity, showActivity]);

    useEffect(() => {
        if (detectedScriptSceneCount <= 0) return;
        setDirectorSceneRangeStart((prev) => {
            const parsed = Number.parseInt(prev, 10);
            if (!Number.isFinite(parsed) || parsed <= 0 || parsed > detectedScriptSceneCount) return '1';
            return prev;
        });
        setDirectorSceneRangeEnd((prev) => {
            const parsed = Number.parseInt(prev, 10);
            if (!Number.isFinite(parsed) || parsed <= 0 || parsed > detectedScriptSceneCount) {
                return String(detectedScriptSceneCount);
            }
            return prev;
        });
    }, [detectedScriptSceneCount]);

    useEffect(() => {
        if (directorSceneTargetMode !== 'range') return;
        if (detectedScriptSceneCount <= 1) return;
        if (directorSceneRangeStart === '1' && directorSceneRangeEnd === '1') {
            setDirectorSceneRangeEnd(String(detectedScriptSceneCount));
        }
    }, [detectedScriptSceneCount, directorSceneRangeEnd, directorSceneRangeStart, directorSceneTargetMode]);

    useEffect(() => {
        if (!directorSceneSelectionEnabled && directorSceneTargetMode !== 'all') {
            setDirectorSceneTargetMode('all');
        }
    }, [directorSceneSelectionEnabled, directorSceneTargetMode]);

    // The Scene Wall is the board of the Scenes tab (#49); agents and the PDF import still ask for it by its old name.
    useLayoutEffect(() => {
        if (activePhase === 'scene_wall') {
            setStoryboardTab('scenes');
            setSceneOverviewMode('board');
            setActivePhase('storyboard');
        } else if (activePhase !== 'storyboard') setStoryboardTab('shots');
    }, [activePhase]);

    // The scene on screen stays the same scene when the script gives it another number (#44).
    useEffect(() => {
        if (!lastScene?.id) return;
        const record = storyBible.scriptScenes?.find((entry) => entry.id === lastScene.id);
        if (!record || record.number === null || record.number === lastScene.number) return;
        if (hubSceneNumber === lastScene.number) selectScene(record.number, true);
        else setLastScene({ number: record.number, id: record.id });
    }, [storyBible.scriptScenes, lastScene, hubSceneNumber, selectScene]);

    // The Storyboard opens on the scene last worked on; "All" stays while you are in it.
    useEffect(() => {
        const opened = activePhase === 'storyboard' && openedPhaseRef.current !== 'storyboard';
        if (opened && !projectScenes.length) return;
        openedPhaseRef.current = activePhase;
        // Without a scene of its own, the one selected in the Scene Wall would show.
        if (opened && (effectiveSceneNumber === null || hubSceneNumber === null) && lastScene && sceneNavigationAvailable && projectScenes.some((scene) => scene.sceneNumber === lastScene.number)) selectScene(lastScene.number);
    }, [activePhase, effectiveSceneNumber, hubSceneNumber, lastScene, projectScenes, sceneNavigationAvailable, selectScene]);

    useEffect(() => {
        setVisualStyle((prev) => {
            const next = storyBible.selectedStyle || '';
            return prev === next ? prev : next;
        });
    }, [storyBible.selectedStyle]);

    useEffect(() => {
        setDirectorPersona((prev) => {
            const next = storyBible.directorPersona || 'none';
            return prev === next ? prev : next;
        });
    }, [storyBible.directorPersona]);

    useEffect(() => {
        setDirectorPersonaPromptOverride((prev) => {
            const next = storyBible.directorPersonaPrompt || '';
            return prev === next ? prev : next;
        });
    }, [storyBible.directorPersonaPrompt]);

    useEffect(() => {
        if (!directorPersonas.some((persona) => persona.id === directorPersona)) {
            setDirectorPersona('none');
            updateBible({ directorPersona: 'none' });
        }
    }, [directorPersonas, directorPersona]);

    useEffect(() => {
        if (shotPersonaFilter !== 'all' && !directorPersonas.some((persona) => persona.id === shotPersonaFilter)) {
            setShotPersonaFilter('all');
        }
    }, [directorPersonas, shotPersonaFilter]);

    useEffect(() => {
        if (!storyboardSceneFilteringAvailable) {
            setStoryboardSceneView('all');
            return;
        }
        setStoryboardSceneView('selected');
    }, [sceneWallState?.selectedSceneId, storyboardSceneFilteringAvailable]);

    useEffect(() => {
        if (!activeDirectorSnapshotId) return;
        const exists = directorStoryboardSnapshots.some((entry) => entry.id === activeDirectorSnapshotId);
        if (!exists) setActiveDirectorSnapshotId(null);
    }, [activeDirectorSnapshotId, directorStoryboardSnapshots]);

    useEffect(() => {
        if (activeCharacterSheetId && !activeCharacter) {
            setActiveCharacterSheetId(null);
        }
    }, [activeCharacter, activeCharacterSheetId]);
    return null;
});

/** Another project: its own preferences, and nothing left of the one before. Also writes the preferences when they change. */
const ProjectOpened = observer(function ProjectOpened() {
    const { projectPath, projectHubRequestedPhase: requestedPhase } = app.get();
    const {
        activePhase,
        conceptEntityTab,
        conceptCharacterSubtab,
        conceptEnvironmentSubtab,
        conceptPropSubtab,
        conceptBrandingSubtab,
        referenceImageModel,
        marketingImageModel,
        videoModel,
        directorSceneTargetMode,
        directorSceneRangeStart,
        directorSceneRangeEnd,
        directorSceneListInput,
        useGeminiContextMemory,
        useStoryboardContinuityAutoRefine,
        skipImageReview,
        useFilmingContinuityAutoRefine,
        skipFilmingReview,
        hubSceneNumber,
        lastScene,
        scriptPanelCollapsed,
        sceneOverviewMode,
    } = hub.get();
    const allowedPhaseIds = getAllowedPhaseIds();
    const initialPhaseValue = getInitialPhaseValue();
    const uiPrefsScope = getUiPrefsScope();
    const { projectSession } = projectStore.get();
    // An error belongs to the project it happened in.
    useEffect(() => { setError(null); }, [projectPath, setError]);

    useEffect(() => {
        if (!allowedPhaseIds.includes(activePhase)) {
            setActivePhase(initialPhaseValue);
        }
    }, [activePhase, allowedPhaseIds, initialPhaseValue]);

    useEffect(() => {
        if (!requestedPhase) {
            lastAppliedRequestedPhaseRef.current = null;
            return;
        }
        if (!allowedPhaseIds.includes(requestedPhase)) {
            return;
        }
        if (lastAppliedRequestedPhaseRef.current === requestedPhase) {
            return;
        }
        lastAppliedRequestedPhaseRef.current = requestedPhase;
        if (requestedPhase !== activePhase) {
            setActivePhase(requestedPhase);
        }
    }, [activePhase, allowedPhaseIds, requestedPhase]);

    /** Set when preferences were just read: what this render has is still of before, and is not written over them. */
    const justRead = useRef(false);
    useEffect(() => {
        justRead.current = true;
        const prefs = readProjectHubUiPrefs(uiPrefsScope);
        setScriptLength(projectStore.now().storyBible.projectType || 'trailer');
        if (prefs.activePhase && allowedPhaseIds.includes(prefs.activePhase)) {
            setActivePhase(prefs.activePhase);
        }
        if (prefs.conceptEntityTab) {
            setConceptEntityTab(prefs.conceptEntityTab);
        }
        if (prefs.conceptCharacterSubtab) {
            setConceptCharacterSubtab(prefs.conceptCharacterSubtab);
        }
        if (prefs.conceptEnvironmentSubtab) {
            setConceptEnvironmentSubtab(prefs.conceptEnvironmentSubtab);
        }
        if (prefs.conceptPropSubtab) {
            setConceptPropSubtab(prefs.conceptPropSubtab);
        }
        if (prefs.conceptBrandingSubtab) {
            setConceptBrandingSubtab(prefs.conceptBrandingSubtab);
        }
        if (prefs.referenceImageModel) {
            setReferenceImageModel(prefs.referenceImageModel);
        }
        if (prefs.marketingImageModel) {
            setMarketingImageModel(prefs.marketingImageModel);
        }
        if (prefs.videoModel) {
            setVideoModel(prefs.videoModel);
        }
        if (prefs.directorSceneTargetMode) {
            setDirectorSceneTargetMode(prefs.directorSceneTargetMode);
        }
        if (typeof prefs.directorSceneRangeStart === 'string') {
            setDirectorSceneRangeStart(prefs.directorSceneRangeStart);
        }
        if (typeof prefs.directorSceneRangeEnd === 'string') {
            setDirectorSceneRangeEnd(prefs.directorSceneRangeEnd);
        }
        if (typeof prefs.directorSceneListInput === 'string') {
            setDirectorSceneListInput(prefs.directorSceneListInput);
        }
        if (typeof prefs.useGeminiContextMemory === 'boolean') {
            setUseGeminiContextMemory(prefs.useGeminiContextMemory);
        }
        // The scene on screen belongs to this project, not to the one open before (#46).
        const scene = typeof prefs.selectedSceneNumber === 'number' ? prefs.selectedSceneNumber : null;
        setHubSceneNumber(scene);
        setStoryboardSceneView(scene === null ? 'all' : 'selected');
        setLastScene(prefs.lastScene ?? (scene !== null ? { number: scene } : undefined));
        setScriptPanelCollapsed(prefs.scriptPanelCollapsed ?? false);
        setSceneOverviewMode(prefs.sceneOverviewMode ?? 'list');
        setStoryboardTab('shots');
        setShotFilter('all');
        setDeletingScene(null);
        setShotSheetOpen(false);
        setStoryboardFocusShot(null);
        openedPhaseRef.current = null;
    }, [allowedPhaseIds, uiPrefsScope]);

    // Also when the same project is read again: every change of project turns them off (projectChange.ts).
    useEffect(() => {
        // Only a saved project has them: all unsaved ones share a name (or none), and a yes in one is not a yes in the next.
        justRead.current = true;
        const prefs = projectPath ? readProjectHubUiPrefs(uiPrefsScope) : {};
        setUseStoryboardContinuityAutoRefine(prefs.storyboardSelfRefineExtraImages ?? false);
        setSkipImageReview(prefs.skipImageReview ?? false);
        setUseFilmingContinuityAutoRefine(prefs.filmingSelfRefineExtraTakes ?? false);
        setSkipFilmingReview(prefs.skipFilmingReview ?? false);
    }, [projectPath ? uiPrefsScope : null, projectSession]);

    useEffect(() => {
        if (justRead.current) { justRead.current = false; return; }
        writeProjectHubUiPrefs(uiPrefsScope, {
            activePhase,
            conceptEntityTab,
            conceptCharacterSubtab,
            conceptEnvironmentSubtab,
            conceptPropSubtab,
            conceptBrandingSubtab,
            referenceImageModel,
            marketingImageModel,
            videoModel,
            directorSceneTargetMode,
            directorSceneRangeStart,
            directorSceneRangeEnd,
            directorSceneListInput,
            useGeminiContextMemory,
            ...(projectPath ? {
                storyboardSelfRefineExtraImages: useStoryboardContinuityAutoRefine,
                skipImageReview,
                filmingSelfRefineExtraTakes: useFilmingContinuityAutoRefine,
                skipFilmingReview,
            } : {}),
            selectedSceneNumber: hubSceneNumber,
            lastScene,
            scriptPanelCollapsed,
            sceneOverviewMode,
        });
    }, [
        sceneOverviewMode,
        lastScene,
        scriptPanelCollapsed,
        hubSceneNumber,
        activePhase,
        conceptBrandingSubtab,
        conceptCharacterSubtab,
        conceptEntityTab,
        conceptEnvironmentSubtab,
        conceptPropSubtab,
        marketingImageModel,
        referenceImageModel,
        projectPath,
        uiPrefsScope,
        // The two readings above: this must run in their commit to leave it out.
        allowedPhaseIds,
        projectSession,
        videoModel,
        directorSceneTargetMode,
        directorSceneRangeStart,
        directorSceneRangeEnd,
        directorSceneListInput,
        useGeminiContextMemory,
        useStoryboardContinuityAutoRefine,
        skipImageReview,
        useFilmingContinuityAutoRefine,
        skipFilmingReview,
    ]);

    return null;
});

const LibraryAssets = observer(function LibraryAssets() {
    const { libraryPicker } = hub.get();
    const { recentProjects } = app.get();
    useEffect(() => {
        if (!libraryPicker.isOpen) return;
        let isActive = true;

        const loadLibraryAssets = async () => {
            if (recentProjects.length === 0) {
                setLibraryAssets([]);
                setLibraryStatus('ready');
                setLibraryError(null);
                return;
            }
            if (!backend().project) {
                setLibraryAssets([]);
                setLibraryStatus('error');
                setLibraryError('Asset library is available in the desktop app.');
                return;
            }

            setLibraryStatus('loading');
            setLibraryError(null);

            const candidates = recentProjects.filter(project => project.path);
            const results = await Promise.allSettled(
                candidates.map(async project => {
                    const loaded = await loadProjectFromFolder(project.path);
                    const projectName = loaded.name || project.name || 'Untitled Project';
                    const assets: LibraryAsset[] = [];

                    (loaded.mediaItems || [])
                        .filter(item => item.type === 'image' && item.url)
                        .forEach((item, index) => {
                            assets.push({
                                id: `media-${project.path}-${item.id || index}`,
                                name: item.name || 'image',
                                url: item.url,
                                projectName,
                                source: item.source,
                            });
                        });

                    (loaded.references || [])
                        .filter(ref => ref.imageUrl)
                        .forEach((ref, index) => {
                            assets.push({
                                id: `ref-${project.path}-${ref.id || index}`,
                                name: ref.name || 'reference',
                                url: ref.imageUrl!,
                                projectName,
                                detail: ref.type,
                            });
                        });

                    (loaded.projectHub?.shotPrompts || [])
                        .filter(shot => shot.imageUrl || shot.sketchUrl || shot.startFrameUrl)
                        .forEach((shot, index) => {
                            const url = shot.imageUrl || shot.sketchUrl || shot.startFrameUrl;
                            if (!url) return;
                            assets.push({
                                id: `shot-${project.path}-${shot.shot}-${index}`,
                                name: `Shot ${shot.shot}`,
                                url,
                                projectName,
                                detail: 'storyboard',
                            });
                        });

                    return assets;
                })
            );

            if (!isActive) return;

            const nextAssets: LibraryAsset[] = [];
            let failures = 0;
            results.forEach(result => {
                if (result.status === 'fulfilled') {
                    nextAssets.push(...result.value);
                } else {
                    failures += 1;
                }
            });

            if (failures > 0 && nextAssets.length === 0) {
                setLibraryError('Could not load assets from recent projects.');
                setLibraryStatus('error');
            } else {
                setLibraryStatus('ready');
            }
            setLibraryAssets(nextAssets);
        };

        loadLibraryAssets().catch(error => {
            if (!isActive) return;
            setLibraryAssets([]);
            setLibraryStatus('error');
            setLibraryError(error instanceof Error ? error.message : 'Failed to load assets.');
        });

        return () => {
            isActive = false;
        };
    }, [libraryPicker.isOpen, recentProjects]);
    return null;
});

const Notices = observer(function Notices() {
    const { sheetImageModel, clayImageModel, timelineNotice } = hub.get();
    useEffect(() => { try { localStorage.setItem('character_sheet_model_v1', sheetImageModel); } catch { /* ignore */ } }, [sheetImageModel]);

    useEffect(() => { try { localStorage.setItem('creature_clay_model_v1', clayImageModel); } catch { /* ignore */ } }, [clayImageModel]);

    useEffect(() => {
        if (!timelineNotice) return undefined;
        const timer = window.setTimeout(() => setTimelineNotice(null), 8000);
        return () => window.clearTimeout(timer);
    }, [timelineNotice]);
    return null;
});

const ShotLines = observer(function ShotLines() {
    const { references, shotPrompts } = projectStore.get();
    const { advancedShotNumber, activePhase } = hub.get();
    const updateShotsWithoutHistory = getSessionWriters().setShotPromptsWithoutHistory;
    const setShotPrompts = getSessionWriters().setShotPrompts;
    /** Voice samples paid for in this session, by character and voice (#59). */
    // A recorded script line whose words the shot no longer has (lines edited anywhere: Storyboard, an
    // agent, the project file) is unticked and marked outdated, never sent as the character's line (#59).
    // Script-line clips are kept in the order the characters speak, so Audio 1 is the first line said (#64).
    useEffect(() => {
        const tidy = (shot: ShotPrompt) => scriptLineClipsInDialogueOrder(
            outdatedLineClipsUnticked(shot.filmingAudioReferences, shot.scriptPassages || [], references), shot.scriptPassages, references);
        const stale = (shot: ShotPrompt) => {
            const clips = shot.filmingAudioReferences || [];
            const next = tidy(shot) || [];
            return next.length !== clips.length || next.some((clip, index) => clip !== clips[index]);
        };
        if (!shotPrompts.some(stale)) return;
        (updateShotsWithoutHistory ?? setShotPrompts)((prev) => prev.map((shot) => (stale(shot) ? { ...shot, filmingAudioReferences: tidy(shot) } : shot)));
    }, [shotPrompts, references]);

    // The window lives in the Advanced window: closing or switching that shot cancels it (nothing paid).
    // Leaving the shot's Advanced window, or the Filming phase cancels it (nothing paid); so does another project (projectChange.ts).
    useEffect(() => { hub.now().scriptLineDialog?.resolve(null); }, [advancedShotNumber, activePhase]);

    useEffect(() => () => { hub.now().scriptLineDialog?.resolve(null); }, []);
    return null;
});

const AgentCommands = observer(function AgentCommands() {
    useEffect(() => registerLiveCommands({
        'project.burst.get': (args) => {
            const list = burstLiveRef.current.shotPrompts;
            const wanted = typeof args.shot === 'number' ? list.filter((entry) => entry.shot === args.shot) : list;
            return {
                shots: wanted.map((entry) => ({
                    shot: entry.shot,
                    label: entry.shotLabel || `Shot ${entry.shot}`,
                    hasFrame: Boolean(shotStartFrame(entry)),
                    sceneReferences: sceneConceptReferences(entry, list, burstLiveRef.current.references).map((ref) => ref.name),
                    burst: entry.burstFrame ? { source: entry.burstFrame.source ?? 'start-frame', references: (entry.burstFrame.references || []).map((ref) => ref.name), aspectRatio: entry.burstFrame.aspectRatio ?? null, updatedAt: entry.burstFrame.updatedAt ?? null, promptChars: entry.burstFrame.prompt.length, check: checkBurstFramePrompt(entry.burstFrame.prompt) } : null,
                })),
            };
        },
        'project.burst.set': (args) => {
            const shotNumber = Number(args.shot);
            const target = burstLiveRef.current.shotPrompts.find((entry) => entry.shot === shotNumber);
            if (!target) throw new Error(`Shot ${String(args.shot)} not found (see project_list_shots).`);
            if (args.clear === true) {
                burstLiveRef.current.save(shotNumber, null);
                return { shot: shotNumber, burst: null };
            }
            const projectRefs = burstLiveRef.current.references;
            let refs: BurstReference[];
            if (Array.isArray(args.references)) {
                refs = (args.references as unknown[]).map((key) => {
                    const wanted = String(key).trim().toLowerCase();
                    const ref = projectRefs.find((entry) => entry.id === key || entry.name.trim().toLowerCase() === wanted);
                    const burst = ref ? conceptReferenceToBurst(ref) : null;
                    if (!burst) throw new Error(`Reference "${String(key)}" not found or has no image (see project_list_references).`);
                    return burst;
                });
            } else {
                refs = sceneConceptReferences(target, burstLiveRef.current.shotPrompts, projectRefs);
            }
            const source = args.source === 'references' ? 'references' as const : 'start-frame' as const;
            if (source === 'references' && refs.length === 0) throw new Error('source "references" needs at least one reference image.');
            if (source === 'start-frame' && !shotStartFrame(target) && refs.length === 0) throw new Error(`Shot ${shotNumber} has no frame: pass source "references" with references.`);
            const { prompt, aspectRatio } = burstPromptFromArgs({ ...args, referenceNames: undefined, references: undefined });
            const finalPrompt = typeof args.prompt === 'string' && args.prompt.trim()
                ? prompt
                : burstPromptFromArgs({ ...args, source, referenceRefs: refs }).prompt;
            burstLiveRef.current.save(shotNumber, { prompt: finalPrompt, aspectRatio, references: refs, source });
            if (args.showDialog === true) burstLiveRef.current.open(shotNumber);
            return { shot: shotNumber, source, hasFrame: Boolean(shotStartFrame(target)), references: refs.map((ref) => ref.name), promptChars: finalPrompt.length, check: checkBurstFramePrompt(finalPrompt), aspectRatio: aspectRatio ?? null };
        },
        'project.burst.dialog': (args) => {
            burstLiveRef.current.open(typeof args.shot === 'number' ? args.shot : burstLiveRef.current.shotPrompts[0]?.shot ?? null);
            return { open: true };
        },
    }), []);
    return null;
});

const ReverseRenders = observer(function ReverseRenders() {
    const { shotPrompts } = projectStore.get();
    // Shots whose review asked for a reverse angle re-render once their current render is done.
    useEffect(() => {
        for (const [shotNumber, carried] of [...pendingReverseRendersRef.current]) {
            const entry = shotPrompts.find((item) => item.shot === shotNumber);
            // Queued in another project (or the shot is gone): dropped, never rendered here (#33).
            if (!entry || carried.scope !== filmingReviewScope.current) { pendingReverseRendersRef.current.delete(shotNumber); continue; }
            if (entry.isGenerating) continue;
            pendingReverseRendersRef.current.delete(shotNumber);
            // One image with what was approved; no self-refine, so it never queues another.
            void handleGenerateShotImage(shotNumber, { carried });
        }
    }, [shotPrompts]);
    return null;
});

/** What the Project Hub does with or without its page: follows the project, keeps its preferences, answers the agents. */
export const HubRuntime = () => {
    useEffect(refreshAgents, []);
    return (
        <>
            <KeepSelection />
            <ProjectOpened />
            <LibraryAssets />
            <Notices />
            <ShotLines />
            <AgentCommands />
            <ReverseRenders />
            <HubReviews />
        </>
    );
};

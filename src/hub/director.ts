import type { DirectorStoryboardSnapshot, DirectorTreatment, ReferenceItem, ShotPrompt } from '../types';
import { generateViMaxStoryboardSceneByScene } from '../services/geminiService';
import { placeInCurrentScenes, stampScenes } from '../utils/sceneIdentity';
import { mergeShotsIntoScenes, readShotTexts, shotsReplacedByMerge } from '../utils/directorScenes';
import { withPassages } from '../utils/scriptPassages';
import { shotReplacementQuestion } from '../utils/shotEditing';
import { startTask } from '../services/taskCenter';
import { derived, rememberStart } from '../state/store.ts';
import { getHighestShotNumber, projectStore, setStoryBible } from '../project/session.ts';
import { buildDirectorSceneSelectionScope, getDirectorSceneScope, getDirectorSceneSelectionEnabled, mapDirectorScopedSceneNumber } from './sceneScope.ts';
import {
    hub,
    setActiveDirectorSnapshotId,
    setActivePhase,
    setDirectingScene,
    setDirectorPersona,
    setDirectorSceneListInput,
    setDirectorSceneRangeEnd,
    setDirectorSceneRangeStart,
    setDirectorSceneTargetMode,
    setDirectorSnapshotName,
    setDirectorTreatment,
    setIsDirecting,
    setIsLoading,
} from './state.ts';
import { getDirectorPersonas, getStylePrompt } from './personas.ts';
import { openSetting } from './setting.ts';
import { handleError, pushUiStatus, setError } from './status.ts';
import { updateBible } from './storyBible.ts';
import { formatSceneNumberRanges } from './sceneNumbers.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { alignShotToConcept, buildContextReferencesFromConcept } from './conceptMatch.ts';
import { archiveMediaOfShotsGone, confirmReplacingShots } from './shotEdit.ts';
import { getEffectiveSceneNumber, selectScene } from './scenes.ts';
import { resolveLightingPresetId, resolveShotTypePresetId } from './prompts/style.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { boardOf, conceptImagesOf } from '../utils/moodboards.ts';

export const DIRECTOR_SNAPSHOT_LIMIT = 60;

export const getDirectorStoryboardSnapshots = derived(() => projectStore.get().storyBible.directorStoryboardSnapshots || []);

export const persistDirectorStoryboardSnapshot = ({
    treatment,
    source,
    nameOverride,
}: {
    treatment: DirectorTreatment;
    source: 'auto' | 'manual';
    nameOverride?: string;
}) => {
    const { directorPersona, visualStyle } = hub.get();
    const { storyBible } = projectStore.get();
    const stylePrompt = getStylePrompt();
    const timestamp = new Date().toISOString();
    const sceneScope = buildDirectorSceneSelectionScope();
    const defaultName = source === 'auto'
        ? `Director ${sceneScope.summary || 'All scenes'} · ${new Date(timestamp).toLocaleString()}`
        : `Storyboard ${sceneScope.summary || 'All scenes'}`;
    const snapshot: DirectorStoryboardSnapshot = {
        id: `dir-snap-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        name: (nameOverride || '').trim() || defaultName,
        createdAt: timestamp,
        source,
        directorPersonaId: directorPersona,
        visualStyle: stylePrompt || visualStyle || storyBible.selectedStyle || '',
        sceneSelection: sceneScope,
        treatment: {
            analysis: {
                mood: treatment.analysis?.mood || '',
                visualTheme: treatment.analysis?.visualTheme || '',
                pacing: treatment.analysis?.pacing || '',
                keySymbols: [...(treatment.analysis?.keySymbols || [])],
            },
            shots: (treatment.shots || []).map((shot) => ({
                ...shot,
                visualTriggers: [...(shot.visualTriggers || [])],
                characters: [...(shot.characters || [])],
            })),
        },
    };

    setStoryBible((prev) => {
        const existing = prev.directorStoryboardSnapshots || [];
        return {
            ...prev,
            directorStoryboardSnapshots: [snapshot, ...existing].slice(0, DIRECTOR_SNAPSHOT_LIMIT),
        };
    });
    setActiveDirectorSnapshotId(snapshot.id);
    return snapshot;
};

export const handleSaveCurrentDirectorSnapshot = () => {
    const { directorTreatment, directorSnapshotName } = hub.get();
    if (!directorTreatment) return;
    const saved = persistDirectorStoryboardSnapshot({
        treatment: directorTreatment,
        source: 'manual',
        nameOverride: directorSnapshotName,
    });
    setDirectorSnapshotName('');
    pushUiStatus(`Saved storyboard "${saved.name}".`);
};

export const handleLoadDirectorSnapshot = (snapshotId: string) => {
    const directorStoryboardSnapshots = getDirectorStoryboardSnapshots();
    const directorPersonas = getDirectorPersonas();
    const snapshot = directorStoryboardSnapshots.find((entry) => entry.id === snapshotId);
    if (!snapshot) return;
    setDirectorTreatment(snapshot.treatment);
    setActiveDirectorSnapshotId(snapshot.id);
    if (snapshot.directorPersonaId && directorPersonas.some((persona) => persona.id === snapshot.directorPersonaId)) {
        setDirectorPersona(snapshot.directorPersonaId);
        updateBible({ directorPersona: snapshot.directorPersonaId });
    }
    const scope = snapshot.sceneSelection;
    if (scope?.mode) {
        setDirectorSceneTargetMode(scope.mode);
        if (Number.isFinite(scope.rangeStart)) setDirectorSceneRangeStart(String(scope.rangeStart));
        if (Number.isFinite(scope.rangeEnd)) setDirectorSceneRangeEnd(String(scope.rangeEnd));
        if (scope.mode === 'list') {
            if (scope.listInput && scope.listInput.trim()) {
                setDirectorSceneListInput(scope.listInput.trim());
            } else if (Array.isArray(scope.selectedSceneNumbers) && scope.selectedSceneNumbers.length > 0) {
                setDirectorSceneListInput(formatSceneNumberRanges(scope.selectedSceneNumbers));
            }
        }
    }
    pushUiStatus(`Loaded storyboard "${snapshot.name}".`);
};

export const handleDeleteDirectorSnapshot = (snapshotId: string) => {
    const { activeDirectorSnapshotId } = hub.get();
    setStoryBible((prev) => ({
        ...prev,
        directorStoryboardSnapshots: (prev.directorStoryboardSnapshots || []).filter((entry) => entry.id !== snapshotId),
    }));
    if (activeDirectorSnapshotId === snapshotId) {
        setActiveDirectorSnapshotId(null);
    }
};

export const handleRunDirector = async (runOptions?: { background?: boolean; useSetting?: boolean; onProgress?: (message: string) => void }) => {
    const { storyBible, references } = projectStore.get();
    const { visualStyle, referenceAspectRatio } = hub.get();
    const directorSceneSelectionEnabled = getDirectorSceneSelectionEnabled();
    const directorSceneScope = getDirectorSceneScope();
    const stylePrompt = getStylePrompt();
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const asStarted = rememberStart();
    const background = Boolean(runOptions && typeof runOptions === 'object' && 'background' in runOptions && runOptions.background);
    const report = (message: string | false) => {
        if (background) { if (message && runOptions?.onProgress) runOptions.onProgress(message); return; }
        setIsLoading(message);
    };
    if (!storyBible.script) {
        const message = "Please write or generate a script first.";
        setError(message);
        return null;
    }
    if (directorSceneSelectionEnabled && directorSceneScope.parseError) {
        setError(directorSceneScope.parseError);
        return null;
    }

    const scopedForFeature = directorSceneSelectionEnabled && directorSceneScope.isScoped;
    const scriptForDirector = scopedForFeature
        ? directorSceneScope.scopedScript
        : storyBible.script;
    if (!scriptForDirector || !scriptForDirector.trim()) {
        const message = "Please write or generate a script first.";
        setError(message);
        return null;
    }

    report(scopedForFeature
        ? `Director Agent is analyzing ${directorSceneScope.summary}... (This may take a moment)`
        : "Director Agent is analyzing script... (This may take a moment)");
    setIsDirecting(true);
    // A click gives its event here, not options.
    const setting = openSetting('director', typeof runOptions?.useSetting === 'boolean' ? runOptions.useSetting : undefined);
    try {
        const style = stylePrompt.trim() || (visualStyle || storyBible.selectedStyle || '').trim();
        const moodboardRefs = Array.from(new Set(conceptImagesOf(boardOf(storyBible)).map(({ label }) => (typeof label === 'string' ? label.trim().slice(0, 120) : '')).filter(Boolean))).slice(0, 12);
        const namedRefs = (types: ReferenceItem['type'][]) => references
            .filter((ref) => types.includes(ref.type) && ref.name?.trim())
            .map((ref) => ({ name: ref.name.trim(), description: (ref.description || ref.prompt || '').trim() || undefined }));
        const conceptCharacters = namedRefs(['character']);
        const knownCharacters = new Set(conceptCharacters.map((item) => item.name.toLowerCase()));
        const bibleCharacters = (storyBible.characters || [])
            .filter((c) => c.name?.trim() && !knownCharacters.has(c.name.trim().toLowerCase()))
            .map((c) => ({ name: c.name.trim(), description: c.description?.trim() || undefined }));

        const context = {
            style: style || undefined,
            characters: [...conceptCharacters, ...bibleCharacters],
            environments: namedRefs(['environment']),
            props: namedRefs(['prop', 'product']),
            references: moodboardRefs.length ? moodboardRefs : undefined,
            aspectRatio: referenceAspectRatio,
            productionFormat: storyBible.productionFormat,
            setting: setting.block || undefined,
        };
        const scenesAtStart = storyBible.scriptScenes || [];
        const treatment = await generateViMaxStoryboardSceneByScene(
            scriptForDirector,
            context,
            (msg) => report(msg),
        );
        // Another project was opened meanwhile: this treatment is not for it (#43 review).
        if (isProjectSessionCurrent?.() === false) return null;
        setting.done();
        const remappedTreatment = scopedForFeature
            ? {
                ...treatment,
                shots: (() => {
                    // The single-pass director returns no scene numbers; scoped shots still belong to the scoped scene(s).
                    const fallbackScene = directorSceneScope.selectedSceneNumbers[0];
                    const perScene = new Map<number, number>();
                    return (treatment.shots || []).map((shot, index) => {
                    const mapped = asStarted(() => mapDirectorScopedSceneNumber(
                        Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : undefined,
                    ));
                    const mappedSceneNumber = Number.isFinite(mapped) ? mapped : fallbackScene;
                    const nextInScene = (perScene.get(Number(mappedSceneNumber)) || 0) + 1;
                    perScene.set(Number(mappedSceneNumber), nextInScene);
                    const sceneShotNumber = Number.isFinite(shot.sceneShotNumber)
                        ? Number(shot.sceneShotNumber)
                        : nextInScene;
                    return {
                        ...shot,
                        shotNumber: Number.isFinite(shot.shotNumber) ? Number(shot.shotNumber) : index + 1,
                        sceneNumber: mappedSceneNumber,
                        sceneShotNumber,
                        shotLabel: Number.isFinite(mappedSceneNumber) && Number.isFinite(sceneShotNumber)
                            ? `${Number(mappedSceneNumber)}.${Number(sceneShotNumber)}`
                            : shot.shotLabel,
                    };
                    });
                })(),
            }
            : treatment;
        remappedTreatment.shots = stampScenes(remappedTreatment.shots || [], scenesAtStart);
        const coveredScenes = Array.from(new Set((remappedTreatment.shots || [])
            .map((shot) => Number(shot.sceneNumber))
            .filter((value) => Number.isFinite(value))));
        remappedTreatment.coverage = { scope: scopedForFeature ? 'scenes' : 'all', sceneNumbers: coveredScenes };
        if (remappedTreatment.warnings?.length) {
            setError(remappedTreatment.warnings.join(' '));
        }
        setDirectorTreatment(remappedTreatment);
        asStarted(() => persistDirectorStoryboardSnapshot({
            treatment: remappedTreatment,
            source: 'auto',
        }));
        return remappedTreatment;
    } catch (e) {
        handleError(e);
        return null;
    } finally {
        report(false);
        setIsDirecting(false);
    }
};

export const handleApplyDirectorToStoryboard = (explicitTreatment?: DirectorTreatment | unknown) => {
    const { activeDirectorSnapshotId, directorTreatment } = hub.get();
    const { storyBible, references } = projectStore.get();
    const directorStoryboardSnapshots = getDirectorStoryboardSnapshots();
    const getScriptScenes = getSessionWriters().getScriptScenes;
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const explicit = explicitTreatment && typeof explicitTreatment === 'object' && Array.isArray((explicitTreatment as DirectorTreatment).shots)
        ? (explicitTreatment as DirectorTreatment)
        : null;
    const fallbackSnapshot = activeDirectorSnapshotId
        ? directorStoryboardSnapshots.find((entry) => entry.id === activeDirectorSnapshotId) || directorStoryboardSnapshots[0]
        : directorStoryboardSnapshots[0];
    const treatmentToApply = explicit || directorTreatment || fallbackSnapshot?.treatment || null;

    if (!treatmentToApply) {
        setError('Run the Director Pass first to create a treatment.');
        return { shotCount: 0 };
    }

    if (!directorTreatment && fallbackSnapshot) {
        setDirectorTreatment(fallbackSnapshot.treatment);
        setActiveDirectorSnapshotId(fallbackSnapshot.id);
    }

    // Map director shots to project ShotPrompt structure
    const mappedShots: ShotPrompt[] = treatmentToApply.shots.map((shot) => ({
        shot: shot.shotNumber,
        sceneNumber: shot.sceneNumber,
        sceneShotNumber: shot.sceneShotNumber,
        shotLabel: shot.shotLabel || (Number.isFinite(shot.sceneNumber) && Number.isFinite(shot.sceneShotNumber)
            ? `${shot.sceneNumber}.${shot.sceneShotNumber}`
            : undefined),
        sceneId: shot.sceneId,
        scriptPassages: shot.scriptPassages,
        sceneSlugline: shot.sceneSlugline,
        prompt: shot.prompt,
        description: shot.description,
        characters: shot.characters || [],
        environment: shot.environment?.trim() || null,
        motionPrompt: shot.cameraMovement && !/^static$/i.test(shot.cameraMovement.trim()) ? `Camera: ${shot.cameraMovement.trim()}` : undefined,
        shotTypePresetId: resolveShotTypePresetId(shot.shotTypePresetId) || shot.shotTypePresetId,
        lightingPresetId: resolveLightingPresetId(shot.lightingPresetId) || shot.lightingPresetId,
        cameraAngle: shot.cameraAngle,
        visualTriggers: shot.visualTriggers || [],
        imageUrl: undefined,
        videoUrl: undefined,
        isGenerating: false,
        isFilming: false,
        cameraPresetId: undefined,
        lensPresetId: undefined,
    }));

    // The script may have changed since the Director ran: each shot goes where its scene is now (#44).
    const placed = placeInCurrentScenes(readShotTexts(mappedShots), getScriptScenes?.() ?? (storyBible.scriptScenes || []));
    if (mappedShots.length && !placed.shots.length) {
        setError('The scenes of this treatment are no longer in the script; nothing was changed. Run the Director again.');
        return { shotCount: 0 };
    }
    const alignedShots = placed.shots.map((shot) => {
        const aligned = alignShotToConcept(shot, references);
        const linked = shot.scriptPassages ? withPassages(aligned, shot.scriptPassages, references) : aligned;
        return {
            ...linked,
            contextReferences: buildContextReferencesFromConcept(aligned, references),
        };
    });

    // Replace exactly the scenes this treatment covers (not the current selection); a whole-script run also replaces unnumbered shots.
    const treatmentScenes = Array.from(new Set(alignedShots.map((shot) => shot.sceneNumber).filter((value): value is number => Number.isFinite(value)))).sort((a, b) => a - b);
    const replaceOptions = { replaceUnnumbered: treatmentToApply.coverage?.scope === 'all' };
    // "Direct scene" applies this after a long background run: use the list as it is now, never
    // the one captured when the run started (deleted shots came back renumbered; review 4, #7).
    if (isProjectSessionCurrent?.() === false) return { shotCount: 0 };
    const currentShots = latestShotsRef.current;
    const replacedShots = treatmentScenes.length > 0 ? shotsReplacedByMerge(currentShots, treatmentScenes, replaceOptions) : currentShots;
    const sceneLabel = treatmentScenes.length > 0
        ? `scene${treatmentScenes.length === 1 ? '' : 's'} ${treatmentScenes.join(', ')}`
        : 'the storyboard';
    // Shots rendering, or holding paid tasks not collected, are checked too (review 5, R5-1).
    const askReplace = shotReplacementQuestion(`Apply the director treatment to ${sceneLabel}`, replacedShots, treatmentScenes.length > 0 ? 'Other scenes stay as they are.' : '');
    if (!confirmReplacingShots(replacedShots, `Applying the director treatment to ${sceneLabel}`, askReplace)) return { shotCount: 0 };
    const highestEver = getHighestShotNumber?.() ?? 0;
    const shotsNow = latestShotsRef.current;
    archiveMediaOfShotsGone(shotsNow, mergeShotsIntoScenes(shotsNow, alignedShots, treatmentScenes, { ...replaceOptions, highestEver }), 'replaced');
    setShotPrompts((prev) => mergeShotsIntoScenes(prev, alignedShots, treatmentScenes, { ...replaceOptions, highestEver }));
    if (treatmentToApply.coverage?.scope === 'scenes' && treatmentScenes.length > 0) {
        selectScene(treatmentScenes[0]);
    }
    setActivePhase('storyboard');
    return { shotCount: alignedShots.length };
};

/** Storyboard bar: direct only the selected scene, in the background, then merge the shots. Without a matching scene block the Director page opens instead. */
export const handleDirectScene = async () => {
    const { directingScene } = hub.get();
    const effectiveSceneNumber = getEffectiveSceneNumber();
    const directorSceneScope = getDirectorSceneScope();
    const asStarted = rememberStart();
    if (effectiveSceneNumber === null || !directorSceneScope.isScoped || !directorSceneScope.selectedSceneNumbers.includes(effectiveSceneNumber)) {
        setActivePhase('director');
        return;
    }
    if (directingScene !== null) return;
    setDirectingScene(effectiveSceneNumber);
    const task = startTask({ label: `Director · scene ${effectiveSceneNumber}`, kind: 'agent', provider: 'gemini', estimatedMs: 90_000, message: 'Reading the scene…' });
    try {
        const treatment = await handleRunDirector({ background: true, onProgress: (message) => task.update({ message }) });
        if (!treatment) { task.fail('The Director returned no treatment.'); return; }
        const applied = asStarted(() => handleApplyDirectorToStoryboard(treatment));
        task.complete(`${applied.shotCount} shots in the storyboard`);
    } catch (error) {
        task.fail(error instanceof Error ? error.message : String(error));
    } finally {
        setDirectingScene(null);
    }
};

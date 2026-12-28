import type { DirectorSceneSelectionScope } from '../types';
import { splitScriptIntoScenes as splitScriptIntoSceneBlocks } from '../utils/directorScenes';
import { listBurstScenes } from '../services/burstStoryboard';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { formatSceneNumberRanges, parseSceneListInput } from './sceneNumbers.ts';
import { hub, setDirectorSceneListInput, setDirectorSceneTargetMode } from './state.ts';
import { pushUiStatus } from './status.ts';
import { getMissingStoryboardSceneNumbers } from './scenes.ts';

export const getScriptSceneBlocks = derived(() => {
    const { storyBible } = projectStore.get();
    return splitScriptIntoSceneBlocks(storyBible.script || '');
});

export const getBurstScenes = derived(() => {
    const { shotPrompts } = projectStore.get();
    const scriptSceneBlocks = getScriptSceneBlocks();
    return listBurstScenes(shotPrompts, scriptSceneBlocks).filter((scene) => scene.shotCount > 0);
});

export const getDetectedScriptSceneCount = derived(() => getScriptSceneBlocks().length);

export const getDirectorSceneSelectionEnabled = derived(() => getDetectedScriptSceneCount() > 1);

export const getDirectorSceneScope = derived(() => {
    const { storyBible } = projectStore.get();
    const { directorSceneTargetMode, directorSceneRangeStart, directorSceneRangeEnd, directorSceneListInput } = hub.get();
    const detectedScriptSceneCount = getDetectedScriptSceneCount();
    const directorSceneSelectionEnabled = getDirectorSceneSelectionEnabled();
    const scriptSceneBlocks = getScriptSceneBlocks();
    const fullScript = (storyBible.script || '').trim();
    const allSummary = detectedScriptSceneCount > 0
        ? `All scenes (${detectedScriptSceneCount})`
        : 'All scenes';

    if (!directorSceneSelectionEnabled || directorSceneTargetMode === 'all') {
        return {
            isScoped: false,
            scopedScript: fullScript,
            selectedSceneNumbers: scriptSceneBlocks.map((scene) => scene.sceneNumber),
            localToGlobalSceneMap: new Map<number, number>(),
            summary: allSummary,
            parseError: null as string | null,
        };
    }

    if (detectedScriptSceneCount === 0) {
        return {
            isScoped: false,
            scopedScript: fullScript,
            selectedSceneNumbers: [] as number[],
            localToGlobalSceneMap: new Map<number, number>(),
            summary: allSummary,
            parseError: 'No scenes detected in the script. Use "All scenes" or add scene headings.',
        };
    }

    let sceneNumbers: number[] = [];
    if (directorSceneTargetMode === 'range') {
        const start = Number.parseInt(directorSceneRangeStart, 10);
        const end = Number.parseInt(directorSceneRangeEnd, 10);
        if (!Number.isFinite(start) || !Number.isFinite(end)) {
            return {
                isScoped: false,
                scopedScript: fullScript,
                selectedSceneNumbers: [] as number[],
                localToGlobalSceneMap: new Map<number, number>(),
                summary: allSummary,
                parseError: 'Scene range is invalid. Example: 12 to 34.',
            };
        }
        const min = Math.min(start, end);
        const max = Math.max(start, end);
        if (min <= 0 || max > detectedScriptSceneCount) {
            return {
                isScoped: false,
                scopedScript: fullScript,
                selectedSceneNumbers: [] as number[],
                localToGlobalSceneMap: new Map<number, number>(),
                summary: allSummary,
                parseError: `Scene range must stay between 1 and ${detectedScriptSceneCount}.`,
            };
        }
        sceneNumbers = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    } else {
        const parsedList = parseSceneListInput(directorSceneListInput, detectedScriptSceneCount);
        if (parsedList.invalidTokens.length > 0) {
            return {
                isScoped: false,
                scopedScript: fullScript,
                selectedSceneNumbers: [] as number[],
                localToGlobalSceneMap: new Map<number, number>(),
                summary: allSummary,
                parseError: `Invalid scene list tokens: ${parsedList.invalidTokens.join(', ')}`,
            };
        }
        if (parsedList.outOfRange.length > 0) {
            return {
                isScoped: false,
                scopedScript: fullScript,
                selectedSceneNumbers: [] as number[],
                localToGlobalSceneMap: new Map<number, number>(),
                summary: allSummary,
                parseError: `Some scenes are out of range (max ${detectedScriptSceneCount}).`,
            };
        }
        sceneNumbers = parsedList.sceneNumbers;
    }

    if (sceneNumbers.length === 0) {
        return {
            isScoped: false,
            scopedScript: fullScript,
            selectedSceneNumbers: [] as number[],
            localToGlobalSceneMap: new Map<number, number>(),
            summary: allSummary,
            parseError: 'Select at least one scene.',
        };
    }

    const selectedSet = new Set(sceneNumbers);
    const selectedBlocks = scriptSceneBlocks.filter((scene) => selectedSet.has(scene.sceneNumber));
    const orderedSceneNumbers = selectedBlocks.map((scene) => scene.sceneNumber);
    const scopedScript = selectedBlocks
        .map((scene) => scene.text.trim())
        .filter(Boolean)
        .join('\n\n')
        .trim();
    if (!scopedScript) {
        return {
            isScoped: false,
            scopedScript: fullScript,
            selectedSceneNumbers: [] as number[],
            localToGlobalSceneMap: new Map<number, number>(),
            summary: allSummary,
            parseError: 'Could not build a scoped script from the selected scenes.',
        };
    }

    const localToGlobalSceneMap = new Map<number, number>();
    orderedSceneNumbers.forEach((sceneNumber, index) => {
        localToGlobalSceneMap.set(index + 1, sceneNumber);
    });

    return {
        isScoped: true,
        scopedScript,
        selectedSceneNumbers: orderedSceneNumbers,
        localToGlobalSceneMap,
        summary: `Scenes ${formatSceneNumberRanges(orderedSceneNumbers)} (${orderedSceneNumbers.length}/${detectedScriptSceneCount})`,
        parseError: null as string | null,
    };
});

export const mapDirectorScopedSceneNumber = (sceneNumber?: number) => {
    const directorSceneScope = getDirectorSceneScope();
    if (!Number.isFinite(sceneNumber)) return undefined;
    const normalized = Number(sceneNumber);
    if (!directorSceneScope.isScoped) return normalized;
    return directorSceneScope.localToGlobalSceneMap.get(normalized) || normalized;
};

export const buildDirectorSceneSelectionScope = (): DirectorSceneSelectionScope => {
    const { directorSceneRangeStart, directorSceneRangeEnd, directorSceneTargetMode, directorSceneListInput } = hub.get();
    const directorSceneSelectionEnabled = getDirectorSceneSelectionEnabled();
    const directorSceneScope = getDirectorSceneScope();
    const rangeStart = Number.parseInt(directorSceneRangeStart, 10);
    const rangeEnd = Number.parseInt(directorSceneRangeEnd, 10);
    return {
        mode: directorSceneSelectionEnabled ? directorSceneTargetMode : 'all',
        rangeStart: Number.isFinite(rangeStart) ? rangeStart : undefined,
        rangeEnd: Number.isFinite(rangeEnd) ? rangeEnd : undefined,
        listInput: directorSceneListInput.trim() || undefined,
        summary: directorSceneScope.summary,
        selectedSceneNumbers: directorSceneScope.selectedSceneNumbers,
    };
};

export const handleUseMissingShotSceneScope = () => {
    const missingStoryboardSceneNumbers = getMissingStoryboardSceneNumbers();
    if (missingStoryboardSceneNumbers.length === 0) {
        setDirectorSceneTargetMode('all');
        setDirectorSceneListInput('');
        pushUiStatus('All detected scenes already have storyboard shots.');
        return;
    }
    setDirectorSceneTargetMode('list');
    setDirectorSceneListInput(formatSceneNumberRanges(missingStoryboardSceneNumbers));
    pushUiStatus(`Scene scope set to missing shots (${missingStoryboardSceneNumbers.length} scenes).`);
};

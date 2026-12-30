import { agesOfFrame } from '../utils/shotAge.ts';
import type { AngleMetadata, ReferenceItem, ShotPrompt } from '../types';
import { buildAngleMetaFromUrls } from './prompts/presets.ts';
import { hub, setCompareState } from './state.ts';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';

export const buildVersionList = (versions: string[] | undefined, currentUrl?: string | null) => {
    const list = (versions || []).filter(Boolean);
    if (currentUrl && !list.includes(currentUrl)) {
        list.push(currentUrl);
    }
    return list;
};

export const buildVersionNotes = (notes: string[] | undefined, versions: string[]) => {
    // Of a project file: by position, so a wrong one is an empty one.
    return versions.map((_, index) => (Array.isArray(notes) && typeof notes[index] === 'string' ? notes[index] : ''));
};

export const applyReferenceVersion = (
    reference: ReferenceItem,
    nextUrl: string | null,
    nextAngles?: string[],
    modelLabel?: string | null,
    nextAngleMeta?: AngleMetadata[],
): Pick<ReferenceItem, 'imageUrl' | 'imageVersions' | 'selectedVersionIndex' | 'multiAngleUrls' | 'multiAngleMeta' | 'generatedBy' | 'imageVersionNotes' | 'multiAngleStale'> => {
    const generatedBy = modelLabel === null ? undefined : modelLabel ?? reference.generatedBy;
    const resolvedAngleMeta = nextAngleMeta
        ? nextAngleMeta
        : nextAngles
            ? reference.multiAngleMeta && reference.multiAngleMeta.length > 0
                ? reference.multiAngleMeta.map((meta, index) => ({
                    ...meta,
                    url: nextAngles[index] || meta.url,
                }))
                : buildAngleMetaFromUrls(nextAngles)
            : reference.multiAngleMeta;
    const resolvedAngleUrls = nextAngleMeta
        ? nextAngleMeta.map((meta) => meta.url)
        : nextAngles ?? reference.multiAngleUrls;
    if (!nextUrl) {
        const list = buildVersionList(reference.imageVersions, reference.imageUrl);
        return {
            imageUrl: null,
            imageVersions: reference.imageVersions,
            selectedVersionIndex: reference.selectedVersionIndex,
            multiAngleUrls: resolvedAngleUrls,
            multiAngleMeta: resolvedAngleMeta,
            generatedBy,
            imageVersionNotes: buildVersionNotes(reference.imageVersionNotes, list),
        };
    }
    const list = buildVersionList(reference.imageVersions, reference.imageUrl);
    // A newly made main image without new views: the old views show an older look (#66).
    // Picking an existing version does not change this; making the views again clears it.
    const multiAngleStale = nextAngles ? false : (nextUrl !== reference.imageUrl && !list.includes(nextUrl)) || reference.multiAngleStale;
    const nextList = list.includes(nextUrl) ? list : [...list, nextUrl];
    return {
        imageUrl: nextUrl,
        imageVersions: nextList,
        selectedVersionIndex: nextList.indexOf(nextUrl),
        multiAngleUrls: resolvedAngleUrls,
        multiAngleMeta: resolvedAngleMeta,
        multiAngleStale: multiAngleStale || undefined,
        generatedBy,
        imageVersionNotes: buildVersionNotes(reference.imageVersionNotes, nextList),
    };
};

/** An image that is already there (an earlier one, an angle) becomes the main one. The one it replaces stays in the history. */
export const getMainImageChange = (reference: ReferenceItem, url: string): Pick<ReferenceItem, 'imageUrl' | 'imageVersions' | 'selectedVersionIndex' | 'imageVersionNotes'> => {
    const list = buildVersionList([...buildVersionList(reference.imageVersions, reference.imageUrl)], url);
    return { imageUrl: url, imageVersions: list, selectedVersionIndex: list.indexOf(url), imageVersionNotes: buildVersionNotes(reference.imageVersionNotes, list) };
};

export const applyShotVersion = (
    shot: ShotPrompt,
    nextUrl: string,
    modelLabel?: string | null
): Pick<ShotPrompt, 'imageUrl' | 'imageVersions' | 'selectedVersionIndex' | 'generatedBy' | 'frameAges'> => {
    const generatedBy = modelLabel === null ? undefined : modelLabel ?? shot.generatedBy;
    const list = buildVersionList(shot.imageVersions, shot.imageUrl);
    const nextList = list.includes(nextUrl) ? list : [...list, nextUrl];
    return {
        imageUrl: nextUrl,
        imageVersions: nextList,
        selectedVersionIndex: nextList.indexOf(nextUrl),
        generatedBy,
        // Another version has its own record, or is taken as of the main ages; one brought by the user is for the ages of now; a retouch shows what the frame did.
        frameAges: nextUrl === shot.imageUrl ? shot.frameAges
            : list.includes(nextUrl) ? (shot.imageRecords?.[nextUrl] || !shot.ageSelections ? undefined : {})
                : modelLabel === null ? undefined : agesOfFrame(shot),
    };
};

export const buildShotVersionList = (shot: ShotPrompt) => buildVersionList(shot.imageVersions, shot.imageUrl);

export const openShotCompare = (shot: ShotPrompt) => {
    const versions = buildShotVersionList(shot);
    if (versions.length < 2) return;
    const currentIndex = typeof shot.selectedVersionIndex === 'number'
        ? shot.selectedVersionIndex
        : Math.max(0, versions.indexOf(shot.imageUrl || versions[versions.length - 1]));
    const leftIndex = Math.max(0, Math.min(currentIndex, versions.length - 1));
    const rightIndex = leftIndex === versions.length - 1 ? Math.max(0, leftIndex - 1) : leftIndex + 1;
    setCompareState({ shotId: shot.shot, leftIndex, rightIndex });
};

export const getCompareShot = derived(() => {
    const { compareState } = hub.get();
    const { shotPrompts } = projectStore.get();
    return compareState
        ? shotPrompts.find((shot) => shot.shot === compareState.shotId) || null
        : null;
});

export const getCompareVersions = derived(() => getCompareShot() ? buildShotVersionList(getCompareShot()) : []);

export const getCompareLeftIndex = derived(() => {
    const { compareState } = hub.get();
    const compareVersions = getCompareVersions();
    return compareState
        ? Math.max(0, Math.min(compareState.leftIndex, compareVersions.length - 1))
        : 0;
});

export const getCompareRightIndex = derived(() => {
    const { compareState } = hub.get();
    const compareVersions = getCompareVersions();
    return compareState
        ? Math.max(0, Math.min(compareState.rightIndex, compareVersions.length - 1))
        : 0;
});

export const getCompareLeftUrl = derived(() => {
    const compareVersions = getCompareVersions();
    const compareLeftIndex = getCompareLeftIndex();
    return compareVersions[compareLeftIndex];
});

export const getCompareRightUrl = derived(() => {
    const compareVersions = getCompareVersions();
    const compareRightIndex = getCompareRightIndex();
    return compareVersions[compareRightIndex];
});

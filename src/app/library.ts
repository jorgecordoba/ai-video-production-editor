import type { LibraryAsset } from '../hooks/useLibraryAssets';
import type { MediaItem } from '../types';
import { repointReviewShots } from '../utils/mergedShotReferences';
import { generateWaveformData, getVideoDuration, readVideoFacts } from '../utils/helpers';
import { MOST_FILE_BYTES, tooLargeMessage } from '../utils/fileLimits.ts';
import { backend } from '../backend/client.ts';
import {
    inferImportedMediaType,
    prepareDesktopVideoForEditing,
    prepareLocalVideoUrlForEditing,
    shouldCreateDesktopVideoProxy,
} from '../services/videoIngestService';
import { registerMediaFile } from '../services/mediaSourceService';
import { collectMediaIntoProject, confirmOutsideFile } from '../services/projectService';
import { fileAddress, mediaOfUrl } from '../utils/fileUrl';
import { isPublicHttpsUrl } from '../utils/publicUrl';
import { app, setActiveWorkspace, setReviewData, setVideoGenSeed, setWaveformCache } from './appState.ts';
import { derived } from '../state/store.ts';
import { getProjectSession, projectStore, setMediaItems } from '../project/session.ts';
import { latestEditStateRef, MIN_TIMELINE_CLIP_DURATION, placeOnTimeline } from './timelineActions.ts';

export type LibraryImportOptions = {
    addToTimeline?: boolean;
    collectToProject?: boolean;
    /** Asked for by an agent: nobody is there to read a message. */
    isAgent?: boolean;
    trackId?: string;
    startTime?: number;
    sourceIn?: number;
    sourceOut?: number;
};

// A merge removes shots; their review notes and shot tasks follow the kept shot
// (review 6, L12). Undo brings the shots back but not these links.
export const handleShotsMerged = (keep: number, removed: number[]) => {
    setReviewData((prev) => repointReviewShots(prev, removed, keep));
};

export const getChangeRequests = derived(() => app.get().reviewData.changeRequests ?? []);

export const getRequestSummaries = derived(() => {
    const { shotPrompts } = projectStore.get();
    const changeRequests = getChangeRequests();
    const normalize = (value: string) => value.trim().toLowerCase();
    return changeRequests.map((request) => {
        const target = normalize(request.targetName);
        const affectedShots = shotPrompts
            .filter((shot) => {
                if (request.type === 'character') {
                    return shot.characters?.some((name) => normalize(name) === target);
                }
                if (request.type === 'environment') {
                    return normalize(shot.environment || '') === target;
                }
                if (request.type === 'product' || request.type === 'brand') {
                    const productMatch = shot.products?.some((name) => normalize(name) === target);
                    const textMatch =
                        normalize(shot.prompt || '').includes(target) ||
                        normalize(shot.description || '').includes(target);
                    return Boolean(productMatch || textMatch);
                }
                return false;
            })
            .map((shot) => shot.shot);
        return { ...request, affectedShots };
    });
});

export const getLibraryAssetMediaType = (asset: LibraryAsset): MediaItem['type'] =>
        asset.kind === 'audio'
            ? 'audio'
            : asset.kind === 'video'
                ? 'video'
                : 'image';

/** How long a video or a sound is. The browser cannot read some files (ProRes), which FFmpeg can. */
export const lengthOfMedia = async (url: string, kind: 'video' | 'audio'): Promise<number | undefined> => {
    const { projectPath } = app.get();
    const seconds = await getVideoDuration(url).catch(async () => (await backend().project?.mediaFacts?.({ folderPath: projectPath || '', path: null, url, kind }).catch(() => null))?.duration);
    return seconds && Number.isFinite(seconds) ? seconds : undefined;
};

export const buildMediaItemFromLibraryAsset = (asset: LibraryAsset, url: string): MediaItem => {
    const mappedType = getLibraryAssetMediaType(asset);
    return {
        id: `library-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: asset.name || `${asset.projectName} Asset`,
        type: mappedType,
        url,
        source: asset.source === 'upload' ? 'upload' : 'generated',
        generatedBy: asset.generatedBy || `${asset.projectName} Library`,
        prompt: asset.prompt,
        // Unknown is not five seconds: it would be taken for the end of the file.
        duration: mappedType !== 'image' && asset.duration ? Math.max(MIN_TIMELINE_CLIP_DURATION, asset.duration) : undefined,
        originUrl: asset.url || undefined,
        originProjectPath: asset.projectPath || null,
    };
};

/** `chosen` may be the live list of an input, which is empty as soon as the input is: it is copied first (#157). */
export const handleAddMedia = async (chosen: FileList | readonly File[]) => {
    const files = Array.from(chosen);
    const refused: string[] = [];
    const unseen: string[] = [];
    const session = getProjectSession();
    const newItems: MediaItem[] = [];
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.size === 0) { refused.push(`${file.name} is empty.`); continue; }
        if (file.size > MOST_FILE_BYTES) { refused.push(tooLargeMessage(file.name, file.size)); continue; }
        const mediaId = `upload-${Date.now()}-${i}`;
        let type: 'video' | 'image' | 'audio' = inferImportedMediaType(file);
        // Unknown is not five seconds: it would be taken for the end of the file.
        let duration: number | undefined;
        let url = '';
        let sourceUrl: string | undefined = undefined;

        if (type === 'video') {
            if (shouldCreateDesktopVideoProxy(file)) {
                try {
                    const prepared = await prepareDesktopVideoForEditing(file);
                    if (prepared) {
                        url = prepared.previewUrl;
                        sourceUrl = prepared.sourceUrl;
                        if (typeof prepared.durationSeconds === 'number' && Number.isFinite(prepared.durationSeconds) && prepared.durationSeconds > 0) {
                            duration = prepared.durationSeconds;
                        }
                    }
                } catch (e) {
                    console.error('Failed to create desktop proxy for imported video', e);
                }
            }

            if (!url) {
                url = URL.createObjectURL(file);
            }

            if (!duration) {
                try {
                    const facts = await readVideoFacts(url);
                    duration = facts.duration;
                    if (!facts.hasPicture) unseen.push(file.name);
                } catch (e) {
                    console.error("Error getting video duration", e);
                    unseen.push(file.name);
                }
            }
        } else if (type === 'audio') {
            url = URL.createObjectURL(file);
            try {
                duration = await getVideoDuration(url);
            } catch (e) { console.error(e); }
            generateWaveformData(url).then(data => {
                if (session === getProjectSession()) setWaveformCache(prev => ({ ...prev, [mediaId]: data }));
            });
        } else {
            url = URL.createObjectURL(file);
        }

        newItems.push({
            id: mediaId,
            name: file.name,
            type,
            url,
            sourceUrl,
            source: 'upload',
            duration
        });
        registerMediaFile(mediaId, file);
    }
    if (session !== getProjectSession()) { alert('Another project was opened meanwhile: the files were not imported.'); return; }
    if (newItems.length) setMediaItems(prev => [...prev, ...newItems]);
    const notes = [
        refused.length ? `Not imported:\n${refused.join('\n')}` : '',
        unseen.length ? `This browser cannot show the pictures of ${unseen.join(', ')} (ProRes, for example): the player stays black. If it is a video, the film can still be exported with it. To see it here, import an H.264 version (.mp4) instead.` : '',
    ].filter(Boolean);
    if (notes.length) alert(notes.join('\n\n'));
};

export const handleImportLibraryAsset = async (given: LibraryAsset, options: LibraryImportOptions = {}): Promise<MediaItem | null> => {
    const { projectPath } = app.get();
    let asset = given;
    if (!asset.url) {
        alert('This library asset has no source URL.');
        return null;
    }
    if (!confirmOutsideFile(asset.url)) return null;
    const session = getProjectSession();
    const isOtherProject = () => {
        if (session === getProjectSession()) return false;
        if (!options.isAgent) alert('Another project was opened meanwhile: the file was not imported.');
        return true;
    };
    const addItem = (item: MediaItem) => {

        setMediaItems((prev) => [...prev, item]);
    };

    const mappedType = getLibraryAssetMediaType(asset);
    if (mappedType !== 'image' && !asset.duration) {
        asset = { ...asset, duration: await lengthOfMedia(asset.url, mappedType) };
        if (isOtherProject()) return null;
    }
    const shouldCollect = options.collectToProject ?? Boolean(projectPath && backend().project);
    const canCollect = Boolean(shouldCollect && projectPath && backend().project);

    if (shouldCollect && !canCollect) {
        alert('Save the project first to collect footage into the project folder. Importing by reference instead.');
    }

    const file = asset.url && fileAddress(asset.url);
    let importedItem = latestEditStateRef.current.mediaItems.find((item) =>
        item.type === mappedType && [item.originUrl, item.url].some((url) => url === asset.url || (url && fileAddress(url) === file)),
    );

    if (canCollect && projectPath) {
        const needsCollection = !importedItem || importedItem.url === asset.url;
        if (needsCollection) {
            try {
                const collected = await collectMediaIntoProject({
                    folderPath: projectPath,
                    item: {
                        id: importedItem?.id || `library-collect-${Date.now()}`,
                        name: asset.name || `${asset.projectName} Asset`,
                        type: mappedType,
                        url: asset.url,
                        source: asset.source === 'upload' ? 'upload' : 'generated',
                        generatedBy: asset.generatedBy || `${asset.projectName} Library`,
                        prompt: asset.prompt,
                        duration: asset.duration,
                    },
                });

                if (isOtherProject()) return null;
                if (importedItem) {
                    importedItem = {
                        ...importedItem,
                        url: collected.url,
                        generatedBy: importedItem.generatedBy || asset.generatedBy || `${asset.projectName} Library`,
                        prompt: importedItem.prompt || asset.prompt,
                        duration: asset.duration || importedItem.duration,
                        originUrl: asset.url,
                        originProjectPath: asset.projectPath || null,
                    };
                    setMediaItems(prev => prev.map((item) => item.id === importedItem!.id ? importedItem! : item));
                } else {
                    importedItem = buildMediaItemFromLibraryAsset(asset, collected.url);
                    addItem(importedItem);
                }
            } catch (error) {
                alert(error instanceof Error ? `Could not collect asset into project: ${error.message}` : 'Could not collect asset into project.');
                if (!importedItem) return null;
            }
        }
    }

    if (isOtherProject()) return null;
    if (!importedItem) {
        importedItem = buildMediaItemFromLibraryAsset(asset, asset.url);
        addItem(importedItem);
    }

    if (importedItem.type === 'video' && !importedItem.sourceUrl) {
        try {
            const prepared = await prepareLocalVideoUrlForEditing(importedItem.url, importedItem.name);
            if (isOtherProject()) return null;
            if (prepared && prepared.previewUrl !== importedItem.url) {
                importedItem = {
                    ...importedItem,
                    url: prepared.previewUrl,
                    sourceUrl: prepared.sourceUrl,
                    originUrl: importedItem.originUrl || asset.url,
                };
                setMediaItems(prev => prev.map((item) => item.id === importedItem!.id ? importedItem! : item));
            }
        } catch (error) {
            console.error('Failed to create proxy for path-imported video', error);
        }
    }

    if (options.addToTimeline) {
        placeOnTimeline(importedItem, {
            trackId: options.trackId,
            startTime: options.startTime,
            sourceIn: options.sourceIn,
            sourceOut: options.sourceOut,
        });
    }
    return importedItem;
};

/** A file or an address that an agent names. It throws when there is nothing to show or hear in it. */
export const importMediaByUrl = async (url: string): Promise<MediaItem> => {
    // A file of an open project may come by the address that the server plays it from.
    if (!/^(file|data):/i.test(fileAddress(url)) && !isPublicHttpsUrl(url)) throw new Error('Pass a full path, or a public https address.');
    const session = getProjectSession();
    const { name, kind } = mediaOfUrl(url);
    if (!kind) throw new Error('Only video, image and audio files can be imported.');
    const duration = kind === 'image' ? undefined : await lengthOfMedia(url, kind);
    if (kind !== 'image' && !duration) throw new Error('The file could not be read.');
    if (session !== getProjectSession()) throw new Error('Another project was opened meanwhile.');
    const item = await handleImportLibraryAsset({ id: url, name, kind, url, duration, projectName: 'Agent', origin: 'current', source: 'upload', generatedBy: undefined }, { collectToProject: false, isAgent: true });
    if (!item) throw new Error('The file was not imported.');
    return item;
};

export const handleAnimateImage = (item: MediaItem) => {
    setVideoGenSeed(item);
    setActiveWorkspace('VIDEO_GEN');
};

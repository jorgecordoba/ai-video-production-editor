import { askToUse } from '../services/projectService.ts';
import type { MediaItem, RecentProject } from '../types';
import type { LibraryAsset, LibraryTarget } from './types.ts';
import { fileToBase64 } from '../utils/helpers';
import { hub, setLibraryError, setLibraryPicker, setLibrarySearch } from './state.ts';
import { applyReferenceVersion, applyShotVersion } from './versions.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { derived } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { imageUploadProblem } from '../utils/libraryImages.ts';
import { setError } from './status.ts';

export const openLibraryPicker = (target: LibraryTarget) => {
    setLibrarySearch('');
    setLibraryError(null);
    setLibraryPicker({ isOpen: true, target });
};

export const closeLibraryPicker = () => {
    setLibraryPicker({ isOpen: false, target: null });
};

export const handleReferenceUpload = async (id: string, file: File) => {
    const refused = imageUploadProblem(file);
    if (refused) { setError(`${refused}.`); return; }
    const setReferences = getSessionWriters().setReferences;
    const base64 = await fileToBase64(file);
    const mime = file.type || 'image/png';
    const dataUrl = `data:${mime};base64,${base64}`;
    setReferences(prev => prev.map(ref => ref.id === id
        ? { ...ref, ...applyReferenceVersion(ref, dataUrl, [], null) }
        : ref
    ));
};

export const handleLibrarySelect = (asset: LibraryAsset) => {
    const { libraryPicker } = hub.get();
    const setReferences = getSessionWriters().setReferences;
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const target = libraryPicker.target;
    if (!target || !askToUse(asset.url)) return;
    if (target.kind === 'reference') {
        setReferences(prev => prev.map(ref => ref.id === target.id
            ? { ...ref, ...applyReferenceVersion(ref, asset.url, [], null) }
            : ref
        ));
    } else {
        setShotPrompts(prev => prev.map(shot => shot.shot === target.shot
            ? { ...shot, ...applyShotVersion(shot, asset.url, null) }
            : shot
        ));
    }
    closeLibraryPicker();
};

export const getGeneratedVideos = derived<MediaItem[]>(() => projectStore.get().shotPrompts
        .filter(s => s.videoUrl)
        .map(s => ({
            id: `video-shot-${s.shot}-${Date.now()}`,
            name: `Shot ${s.shot}: ${s.description.slice(0, 30)}...`,
            type: 'video',
            url: s.videoUrl!,
            source: 'generated',
            duration: 5
        })));

export const getFilteredLibraryAssets = derived(() => {
    const { libraryAssets, librarySearch } = hub.get();
    return libraryAssets.filter(asset => {
        const query = librarySearch.trim().toLowerCase();
        if (!query) return true;
        return (
            asset.name.toLowerCase().includes(query) ||
            asset.projectName.toLowerCase().includes(query) ||
            (asset.detail || '').toLowerCase().includes(query)
        );
    });
});

export const getGroupedRecentProjects = derived(() => {
    const { recentProjects } = app.get();
    const groupMap = new Map<string, Map<string, RecentProject[]>>();
    const groupOrder: string[] = [];
    const subgroupOrder = new Map<string, string[]>();

    recentProjects.forEach(project => {
        const groupKey = (project.projectGroup || '').trim() || 'Ungrouped';
        const subgroupKey = (project.projectSubgroup || '').trim();
        if (!groupMap.has(groupKey)) {
            groupMap.set(groupKey, new Map());
            groupOrder.push(groupKey);
            subgroupOrder.set(groupKey, []);
        }
        const subMap = groupMap.get(groupKey)!;
        const subKey = subgroupKey || '';
        if (!subMap.has(subKey)) {
            subMap.set(subKey, []);
            subgroupOrder.get(groupKey)!.push(subKey);
        }
        subMap.get(subKey)!.push(project);
    });

    return groupOrder.map(groupKey => ({
        name: groupKey,
        subgroups: (subgroupOrder.get(groupKey) || []).map(subKey => ({
            name: subKey || null,
            projects: groupMap.get(groupKey)!.get(subKey || '') || [],
        })),
    }));
});

export const getHasGrouping = derived(() => getGroupedRecentProjects().some(group => group.name !== 'Ungrouped'));

import { buildSceneWallFromProjectContext, normalizeSceneWallState } from '../data/sceneWallTypes';
import { app, setActiveWorkspace, setSceneWallState } from './appState.ts';
import { projectStore } from '../project/session.ts';

export const buildSceneWallFromCurrentProject = (sourceName?: string) => {
    const { storyBible, shotPrompts, references } = projectStore.get();
    setSceneWallState((prev) =>
        buildSceneWallFromProjectContext({
            scriptText: storyBible.script || '',
            sceneRecords: storyBible.scriptScenes,
            shotPrompts,
            references,
            existing: prev,
            enabled: true,
            vfxPrefix: prev?.vfxPrefix,
            autoLinkStoryboard: prev?.autoLinkStoryboard,
            autoLinkConcept: prev?.autoLinkConcept,
            autoSyncFromScriptContext: prev?.autoSyncFromScriptContext,
            scriptSourceName: sourceName,
        }),
    );
};

export const toggleSceneWallFeature = (enabled: boolean) => {
    const { storyBible, shotPrompts, references } = projectStore.get();
    const { activeWorkspace } = app.get();
    if (enabled) {
        setSceneWallState((prev) => {
            if (prev) {
                const normalized = normalizeSceneWallState(prev);
                return {
                    ...normalized,
                    enabled: true,
                    updatedAt: new Date().toISOString(),
                };
            }
            return buildSceneWallFromProjectContext({
                scriptText: storyBible.script || '',
                sceneRecords: storyBible.scriptScenes,
                shotPrompts,
                references,
                enabled: true,
                // The board shows the scenes of the script (#49); it can be switched off there.
                autoSyncFromScriptContext: true,
                scriptSourceName: 'Project Script',
            });
        });
        return;
    }

    setSceneWallState((prev) => {
        if (!prev) return null;
        const normalized = normalizeSceneWallState(prev);
        return {
            ...normalized,
            enabled: false,
            updatedAt: new Date().toISOString(),
        };
    });
    if (activeWorkspace === 'SCENE_WALL') {
        setActiveWorkspace('PROJECT');
    }
};

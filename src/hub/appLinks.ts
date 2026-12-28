import type { MediaItem } from '../types';
import type { ProductionPhase } from './types.ts';
import { app, setActiveWorkspace, setProjectHubActivePhase, setProjectHubActiveShotNumber, setProjectHubRequestedPhase, setShowSettings } from '../app/appState.ts';
import { buildSceneWallFromCurrentProject } from '../app/sceneWall.ts';
import { openProjectSafely } from '../project/lifecycle/open.ts';
import { setMediaItems } from '../project/session.ts';

/** What the Project Hub asks of the rest of the app. */

export const openRoughCut = (newMedia: MediaItem[]) => {
    setMediaItems((prev) => [...prev, ...newMedia]);
    setActiveWorkspace('EDIT');
};

export const openProjectPicker = () => { void openProjectSafely(); };

export const openSettings = () => setShowSettings(true);

export const buildSceneWall = (sourceName?: string) => buildSceneWallFromCurrentProject(sourceName || 'Project Context');

/** Tells the shell and the assistant which phase and shot are being worked on. */
export const showActivity = ({ activePhase, activeShotNumber }: { activePhase: ProductionPhase; activeShotNumber: number | null }) => {
    const { studioAgentAssistantControlActive, studioAgentYieldedToManualControl } = app.now();
    setProjectHubActivePhase(activePhase);
    setProjectHubRequestedPhase((current) => {
        if (!studioAgentAssistantControlActive || studioAgentYieldedToManualControl) return null;
        return current === activePhase ? null : current;
    });
    setProjectHubActiveShotNumber(activeShotNumber);
};

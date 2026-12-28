import type { ProjectHubPhase } from './appConfig.ts';
import { nextPaint } from './appConfig.ts';
import { app, setActiveWorkspace, setProjectHubRequestedPhase } from './appState.ts';
import { projectAutomation } from '../hub/automation.ts';

/** The in-app assistant shows the page and the phase it works in, so the user sees what it does. The tools need neither. */
export const showProjectHub = async (phase?: ProjectHubPhase) => {
    if (app.now().activeWorkspace !== 'PROJECT') {
        setActiveWorkspace('PROJECT');
        await nextPaint();
    }
    if (phase && app.now().projectHubRequestedPhase !== phase) {
        setProjectHubRequestedPhase(phase);
        await nextPaint();
    }
    return projectAutomation;
};

import './connections.ts';
import { useAgentTaskBridge } from '../hooks/useAgentTaskBridge';
import { CloudWatch, ProjectLifecycle } from '../project/lifecycle/ProjectLifecycle.tsx';
import { AgentTools } from './agentTools.ts';
import { Playback, ProjectWatch, StartUp, StoredPreferences, ViewRules } from './effects.tsx';
import { HubRuntime } from '../hub/HubRuntime.tsx';
import { Shortcuts } from './shortcuts.tsx';

/**
 * What runs while the window is open and shows nothing. Each part wakes up only for the values it
 * reads, so an edit of the project does not render the shell again.
 */
export const AppRuntime = () => {
    useAgentTaskBridge();
    return (
        <>
            <ProjectWatch />
            <ViewRules />
            <StoredPreferences />
            <StartUp />
            <Playback />
            <ProjectLifecycle />
            <CloudWatch />
            <HubRuntime />
            <Shortcuts />
            <AgentTools />
        </>
    );
};

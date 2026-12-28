import type { ShotPrompt } from '../types';
import AttachLibraryVideo from '../components/filming/AttachLibraryVideo';
import { attachLibraryTake } from '../utils/shotTakes';
import { formatShotLabel } from './scenes.ts';
import { resolveShotEffectiveAspectRatio } from './prompts/shotPromptText.ts';
import { resolveShotStartFrameUrl } from './filming.ts';
import { projectStore } from '../project/session.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

export const renderLibraryVideoButton = (shot: ShotPrompt, variant: 'overlay' | 'empty') => {
    const { mediaItems } = projectStore.get();
    const { projectPath } = app.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    return (
        <AttachLibraryVideo
            variant={variant}
            shotLabel={formatShotLabel(shot)}
            shotAspectRatio={resolveShotEffectiveAspectRatio(shot)}
            hasFrame={Boolean(resolveShotStartFrameUrl(shot))}
            mediaItems={mediaItems || []}
            projectPath={projectPath}
            onAttach={(url, name) => setShotPrompts((prev) => prev.map((entry) => (entry.shot === shot.shot ? attachLibraryTake(entry, url, name) : entry)))}
        />
    );
};

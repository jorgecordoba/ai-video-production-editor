import ProjectWorldbuildingPanel from '../../components/ProjectWorldbuildingPanel';
import { projectStore } from '../../project/session.ts';
import { observer } from '../../state/observer.ts';
import { updateBible } from '../storyBible.ts';

export const WorldPhase = observer(function WorldPhase() {
    const { storyBible, references } = projectStore.get();
    return (
        <ProjectWorldbuildingPanel
            value={storyBible.worldbuilding}
            onChange={(world) => updateBible({ worldbuilding: world })}
            scriptReady={Boolean(storyBible.script?.trim())}
            conceptCount={references.length}
        />
    );
});

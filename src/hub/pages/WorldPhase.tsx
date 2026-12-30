import { HelpLead } from '../../components/HelpTip.tsx';
import ProjectWorldbuildingPanel from '../../components/ProjectWorldbuildingPanel';
import { projectStore } from '../../project/session.ts';
import { observer } from '../../state/observer.ts';
import { updateBible } from '../storyBible.ts';

export const WorldPhase = observer(function WorldPhase() {
    const { storyBible, references } = projectStore.get();
    return (
        <div className="pk-stack">
            <HelpLead>Optional planning bible for you and Assistant agents. Not sent automatically to Concept, Storyboard, or Filming.</HelpLead>
            <ProjectWorldbuildingPanel
                value={storyBible.worldbuilding}
                onChange={(world) => updateBible({ worldbuilding: world })}
                scriptReady={Boolean(storyBible.script?.trim())}
                conceptCount={references.length}
            />
        </div>
    );
});

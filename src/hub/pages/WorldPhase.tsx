import ProjectWorldbuildingPanel from '../../components/ProjectWorldbuildingPanel';
import { projectStore } from '../../project/session.ts';
import { observer } from '../../state/observer.ts';
import { getBackFromWorldbuildingPhase, getConceptLandingPhase, getNextFromWorldbuildingPhase, getPhaseLabel } from '../phase.ts';
import { setActivePhase } from '../state.ts';
import { updateBible } from '../storyBible.ts';

export const WorldPhase = observer(function WorldPhase() {
    const { storyBible, references } = projectStore.get();
    const back = getBackFromWorldbuildingPhase();
    const next = getNextFromWorldbuildingPhase();
    const concept = getConceptLandingPhase();
    return (
        <ProjectWorldbuildingPanel
            value={storyBible.worldbuilding}
            onChange={(world) => updateBible({ worldbuilding: world })}
            onBack={() => setActivePhase(back)}
            backLabel={getPhaseLabel(back)}
            onNext={() => setActivePhase(next)}
            nextLabel={getPhaseLabel(next)}
            onOpenConcept={() => setActivePhase(concept)}
            conceptLabel={getPhaseLabel(concept)}
            scriptReady={Boolean(storyBible.script?.trim())}
            conceptCount={references.length}
        />
    );
});

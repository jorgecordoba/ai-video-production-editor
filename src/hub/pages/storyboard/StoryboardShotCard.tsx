import { ShotCardBody } from './ShotCardBody.tsx';
import { ShotCardFrameActions } from './ShotCardFrameActions.tsx';
import { ShotCardFrame } from './ShotCardFrame.tsx';
import type { ShotPrompt } from '../../../types';
import { UsesSetting } from '../../components/UsesSetting.tsx';
import { ShotScriptBlock } from '../../../components/storyboard/ScriptLinks';
import { TakeSentDetails } from '../../../components/filming/FilmingReviewPanel';
import { takeRecordFor } from '../../../utils/filmingReview';
import { getUnitsByScene, withLinesAndCast } from '../../scriptSync.ts';
import { rewriteShotFromScript } from '../../shotEdit.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../../state/observer.ts';

/** The sheet of one shot. */
export const StoryboardShotCard = observer(function StoryboardShotCard({ shot }: {
    shot: ShotPrompt;
}) {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const unitsByScene = getUnitsByScene();
    return (
        <div className="bg-gray-800 rounded-xl overflow-hidden border border-gray-700 shadow-lg flex flex-col transition-all hover:border-indigo-500/30">
            <ShotScriptBlock shot={shot} note={<UsesSetting use="rewrite" />} units={unitsByScene.get(Number(shot.sceneNumber)) || []}
                onChange={(passages) => setShotPrompts((prev) => prev.map((entry) => (entry.shot === shot.shot
                    ? withLinesAndCast(entry, passages)
                    : entry)))}
                onLinesChanged={(passages) => { void rewriteShotFromScript(shot.shot, passages); }} />
            <ShotCardFrame shot={shot} />

            <ShotCardFrameActions shot={shot} />
            {/* What the shown image sent (#33). */}
            {!shot.isSketching && (
                <TakeSentDetails
                    record={takeRecordFor(shot.imageRecords, shot.imageUrl)}
                    currentPrompt={shot.prompt || ''}
                    testId={`shot-image-sent-${shot.shot}`}
                    onReuse={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                        ...s,
                        prompt: text,
                        continuityRefinedPrompt: undefined,
                        continuityRefinementSummary: undefined,
                        continuityRefinementPasses: undefined,
                        continuityReview: undefined,
                    } : s))}
                />
            )}

            <ShotCardBody shot={shot} />
        </div>
    );
});

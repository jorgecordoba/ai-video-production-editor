import { ShotFilmingSetup } from './ShotFilmingSetup.tsx';
import type { ShotPrompt } from '../../../types';
import { ShotScriptLines } from '../../../components/storyboard/ScriptLinks';
import { hub } from '../../state.ts';
import { formatShotLabel } from '../../scenes.ts';
import { formatContinuityStatusLabel, getContinuityPriorityRankMap, getContinuityReviewTone } from '../../continuity.ts';
import { appendToMotionPrompt, handleReviewShotVideos, selectShotTake } from '../../takeReviews.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../../models.ts';
import { ShotTakeReviewPanel } from '../../components/ShotTakeReviewPanel.tsx';
import { getDirectorPersonaMeta, getDirectorPersonas, getShowPersonas } from '../../personas.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getShotFilming } from '../../shotFilming.ts';
import { observer } from '../../../state/observer.ts';

/** What a shot says and how it is filmed. */
export const ShotFilmingDetails = observer(function ShotFilmingDetails({ shot }: {
    shot: ShotPrompt;
}) {
    const { videoReviewRunningShots } = hub.get();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const directorPersonas = getDirectorPersonas();
    const continuityPriorityRankMap = getContinuityPriorityRankMap();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const geminiFilmingContextNote = (shot.analysisNotes || []).find((entry) => entry.startsWith('Gemini Filming Context')) || null;
    const filmingContinuityAutoRefineNote = shot.filmingContinuityRefinementSummary || (shot.analysisNotes || []).find((entry) => entry.startsWith('Filming Continuity Auto-Refine')) || null;
    const continuityReview = shot.continuityReview;
    const continuityTone = getContinuityReviewTone(continuityReview?.status);
    const continuityPriorityRank = continuityPriorityRankMap.get(shot.shot) || null;
    const { videoModel, isReadyToFilm } = getShotFilming(shot);
    return (
        <div className="p-4 flex-grow flex flex-col justify-between border-r border-gray-700 min-w-[200px]">
            <div>
                <h4 className="font-bold text-white mb-2 flex items-center gap-2">
                    Shot {formatShotLabel(shot)}
                    {shot.filmingOverride?.videoModel && (
                        <span className="text-[10px] font-semibold rounded bg-indigo-500/20 text-indigo-200 px-1.5 py-0.5" title="This shot uses its own model (Advanced)">
                            {FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label || videoModel}
                        </span>
                    )}
                </h4>
                {getShowPersonas() && (
                    <div className="mb-2">
                        <label className="text-[10px] uppercase tracking-wider text-gray-500">Director Persona</label>
                        <select
                            value={shot.directorPersonaOverride || ''}
                            onChange={(e) => {
                                const value = e.target.value || undefined;
                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, directorPersonaOverride: value } : s));
                            }}
                            className="mt-1 w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                        >
                            <option value="">Project Default ({directorPersonaMeta.label})</option>
                            {directorPersonas.map((persona) => (
                                <option key={persona.id} value={persona.id}>{persona.label}</option>
                            ))}
                        </select>
                    </div>
                )}
                <p className="text-gray-400 text-xs line-clamp-3 mb-3">{shot.description}</p>
                <ShotScriptLines shot={shot} testId={`filming.shot-${shot.shot}.script`} />
                {geminiFilmingContextNote && (
                    <div className="mb-3 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-100">
                        {geminiFilmingContextNote}
                    </div>
                )}
                {filmingContinuityAutoRefineNote && (
                    <div className="mb-3 rounded-md border border-fuchsia-500/20 bg-fuchsia-500/10 px-2 py-1 text-[10px] text-fuchsia-100">
                        {filmingContinuityAutoRefineNote}
                    </div>
                )}
                {continuityReview && (
                    <div className={`mb-3 rounded-md border px-2 py-2 text-[10px] ${continuityTone.pill}`}>
                        <div className="flex items-center justify-between gap-2">
                            <span className="font-bold uppercase tracking-wide">Gemini Continuity Review</span>
                            <span className="font-bold">{formatContinuityStatusLabel(continuityReview.status)} {continuityReview.score}%</span>
                        </div>
                        <div className={`mt-1 ${continuityTone.text}`}>{continuityReview.summary}</div>
                        {continuityPriorityRank && continuityReview.status !== 'aligned' && (
                            <div className={`mt-1 font-semibold ${continuityTone.accent}`}>
                                Re-film priority #{continuityPriorityRank}
                            </div>
                        )}
                    </div>
                )}
                <ShotFilmingSetup shot={shot} />
            </div>
            <div className="mt-4">
                {shot.isFilming ? (
                    <div className="flex items-center gap-2 text-yellow-400 text-xs font-bold animate-pulse">
                        <div className="w-2 h-2 bg-yellow-400 rounded-full"></div>
                        Filming in progress...
                    </div>
                ) : shot.videoUrl ? (
                    <div className="flex items-center gap-2 text-green-400 text-xs font-bold">
                        <div className="w-2 h-2 bg-green-400 rounded-full"></div>
                        Filming Complete
                    </div>
                ) : !isReadyToFilm ? (
                    <div className="flex items-center gap-2 text-gray-500 text-xs font-bold">
                        <div className="w-2 h-2 bg-gray-500 rounded-full"></div>
                        Missing required inputs
                    </div>
                ) : (
                    <div className="flex items-center gap-2 text-gray-500 text-xs font-bold">
                        <div className="w-2 h-2 bg-gray-500 rounded-full"></div>
                        Ready to Film
                    </div>
                )}
            </div>
            {shot.videoUrl && !shot.isFilming && (
                <ShotTakeReviewPanel
                    shot={shot}
                    running={videoReviewRunningShots.includes(shot.shot)}
                    onReview={({ compareVersions, force }) => { void handleReviewShotVideos([shot.shot], { compareVersions, force }); }}
                    onUseTake={(url) => selectShotTake(shot.shot, url)}
                    onApplyFix={(fix) => appendToMotionPrompt(shot.shot, fix)}
                />
            )}
        </div>
    );
});

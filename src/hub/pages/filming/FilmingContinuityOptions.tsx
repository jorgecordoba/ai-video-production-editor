import { BrainIcon, FilmIcon, PlayIcon } from '../../../components/icons';
import { isGeminiEmbedding2Configured } from '../../../services/geminiEmbeddingService';
import { hub, setSkipFilmingReview, setUseFilmingContinuityAutoRefine, setUseGeminiContextMemory } from '../../state.ts';
import { handleRefilmContinuityPriorityShots } from '../../filmBatch.ts';
import { FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS } from '../../models.ts';
import { getFilmingVisibleShots } from '../../scenes.ts';
import { getContinuityPriorityRankMap, handleRunGeminiContinuityReview } from '../../continuity.ts';
import { handleReviewShotVideos } from '../../takeReviews.ts';
import { observer } from '../../../state/observer.ts';

/** Continuity and reference matching of the takes. */
export const FilmingContinuityOptions = observer(function FilmingContinuityOptions() {
    const { useGeminiContextMemory, useFilmingContinuityAutoRefine, skipFilmingReview, geminiContinuityReviewRunning, videoReviewRunningShots } = hub.get();
    const filmingVisibleShots = getFilmingVisibleShots();
    const continuityPriorityRankMap = getContinuityPriorityRankMap();
    return (
        <details className="phase-settings">
            <summary>Continuity &amp; reference matching<small>{useGeminiContextMemory && isGeminiEmbedding2Configured() ? "on" : "off"}</small></summary>
            <div className="phase-settings__body">
                <div className="flex flex-wrap items-center gap-3 bg-gray-800 p-1.5 rounded-lg border border-gray-700">
                    <div className="flex items-center gap-2 pl-1">
                        <BrainIcon className="w-4 h-4 text-cyan-300" />
                        <span className="text-xs font-bold text-gray-200">Smart reference matching</span>
                    </div>
                    <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-100' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                        <input
                            type="checkbox"
                            checked={useGeminiContextMemory}
                            onChange={(e) => setUseGeminiContextMemory(e.target.checked)}
                            disabled={!isGeminiEmbedding2Configured()}
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Auto-pick filming refs
                    </label>
                    <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() && useGeminiContextMemory ? 'border-gray-700 bg-gray-900 text-gray-200' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                        <input
                            type="checkbox"
                            checked={useFilmingContinuityAutoRefine}
                            onChange={(e) => setUseFilmingContinuityAutoRefine(e.target.checked)}
                            disabled={!isGeminiEmbedding2Configured() || !useGeminiContextMemory}
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Auto re-film on drift · up to {FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS}× video cost
                    </label>
                    <label className="inline-flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-100" title="Before a paid render, show the model, the final text, every image and the cost, and let you edit or cancel.">
                        <input
                            type="checkbox"
                            data-testid="filming-review-toggle"
                            checked={!skipFilmingReview}
                            onChange={(e) => setSkipFilmingReview(!e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Review before filming
                    </label>
                    <span className="text-[10px] text-gray-400">
                        {isGeminiEmbedding2Configured()
                            ? 'Before filming, Gemini adds the project images that fit each shot. Auto re-film pays for another take when one drifts, and keeps the best. Check shots sends their frames to Gemini: no image or video is paid.'
                            : 'Add a Gemini API key in Settings to match the project images to each shot.'}
                    </span>
                </div>
                <div className="pk-actions">
                    <button
                        onClick={() => handleRunGeminiContinuityReview(filmingVisibleShots.map((shot) => shot.shot))}
                        disabled={geminiContinuityReviewRunning || filmingVisibleShots.every((shot) => !shot.videoUrl && !shot.imageUrl && !shot.startFrameUrl)}
                        className="app-button app-secondary"
                    >
                        <BrainIcon className="w-5 h-5" /> {geminiContinuityReviewRunning ? 'Checking…' : 'Check shots for drift'}
                    </button>
                    <button
                        onClick={() => handleReviewShotVideos(filmingVisibleShots.filter((shot) => shot.videoUrl).map((shot) => shot.shot))}
                        disabled={videoReviewRunningShots.length > 0 || !filmingVisibleShots.some((shot) => shot.videoUrl)}
                        className="app-button app-secondary"
                        title="Gemini watches every filmed take with sound, scores it and picks the best take per shot."
                    >
                        <FilmIcon className="w-5 h-5" /> {videoReviewRunningShots.length > 0 ? 'Watching takes…' : 'Review all takes'}
                    </button>
                    <button
                        onClick={() => handleRefilmContinuityPriorityShots(
                            filmingVisibleShots.filter((shot) => continuityPriorityRankMap.has(shot.shot)),
                            { review: true },
                        )}
                        disabled={!filmingVisibleShots.some((shot) => continuityPriorityRankMap.has(shot.shot))}
                        className="app-button app-secondary"
                    >
                        <PlayIcon className="w-5 h-5" /> Re-film flagged shots ({filmingVisibleShots.filter((shot) => continuityPriorityRankMap.has(shot.shot)).length})
                    </button>
                </div>
            </div>
        </details>
    );
});

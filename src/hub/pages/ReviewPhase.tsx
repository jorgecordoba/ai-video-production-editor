import { BrainIcon, ClipboardCheckIcon, ListIcon, MagicWandIcon, PdfIcon, PlayIcon } from '../../components/icons';
import {
    formatContinuityStatusLabel,
    getContinuityPriorityQueue,
    getContinuityPriorityRankMap,
    getContinuityReviewedShots,
    getContinuityReviewStats,
    getContinuityReviewTone,
    handleRunGeminiContinuityReview,
} from '../continuity.ts';
import { handleRefilmContinuityPriorityShots } from '../filmBatch.ts';
import { handleAnalyzeDraft, handleExportXml } from '../storyboardExport.ts';
import { handleExportRoughCut } from '../timeline.ts';
import { formatShotLabel } from '../scenes.ts';
import { observer } from '../../state/observer.ts';
import { hub } from '../state.ts';
import { projectStore } from '../../project/session.ts';

export const ReviewPhase = observer(function ReviewPhase() {
    const { geminiContinuityReviewRunning, reviewFeedback } = hub.get();
    const { shotPrompts } = projectStore.get();
    const continuityPriorityQueue = getContinuityPriorityQueue();
    const continuityReviewedShots = getContinuityReviewedShots();
    const continuityReviewStats = getContinuityReviewStats();
    const continuityPriorityRankMap = getContinuityPriorityRankMap();
    return (
        <div className="space-y-6">
            <div className="phase-bar flex flex-wrap justify-between items-center gap-3">
                <div>
                    <h2 className="text-2xl font-bold text-white">Continuity Check & Analysis</h2>
                    <p className="text-gray-400 text-sm mt-1">Finds the shots where a face, a costume or a place does not match the ones around it, before you edit and export.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        onClick={() => handleRunGeminiContinuityReview()}
                        disabled={geminiContinuityReviewRunning || shotPrompts.every((shot) => !shot.videoUrl && !shot.imageUrl && !shot.startFrameUrl)}
                        className="app-button app-secondary"
                    >
                        <BrainIcon className="w-5 h-5" /> {geminiContinuityReviewRunning ? 'Checking…' : 'Check shots for drift'}
                    </button>
                    <button
                        onClick={() => handleRefilmContinuityPriorityShots(undefined, { review: true })}
                        disabled={continuityPriorityQueue.length === 0}
                        className="app-button app-secondary"
                    >
                        <PlayIcon className="w-5 h-5" /> Re-film flagged shots ({continuityPriorityQueue.length})
                    </button>
                    {/* Without an analysis its button is in the middle of the page (#221). */}
                    {reviewFeedback && (
                        <button onClick={handleAnalyzeDraft} className="app-button app-secondary">
                            <MagicWandIcon className="w-5 h-5" /> Re-run Analysis
                        </button>
                    )}
                    <button
                        onClick={handleExportRoughCut}
                        disabled={shotPrompts.filter(s => s.videoUrl).length === 0}
                        className="app-button app-secondary phase-next"
                    >
                        <ListIcon className="w-5 h-5" /> Export to Timeline
                    </button>
                    <button
                        onClick={() => handleExportXml('premiere')}
                        disabled={shotPrompts.filter(s => s.videoUrl).length === 0}
                        className="app-button app-secondary"
                    >
                        <PdfIcon className="w-5 h-5" /> XML for Premiere
                    </button>
                    <button
                        onClick={() => handleExportXml('resolve')}
                        disabled={shotPrompts.filter(s => s.videoUrl).length === 0}
                        className="app-button app-secondary"
                    >
                        <PdfIcon className="w-5 h-5" /> XML for Resolve
                    </button>
                </div>
            </div>

            <div className="pk-card pk-card--accent mb-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="max-w-2xl">
                        <div className="flex items-center gap-2 text-cyan-100">
                            <BrainIcon className="w-5 h-5 text-cyan-300" />
                            <h3 className="text-lg font-bold">Drift between shots</h3>
                        </div>
                        <p className="mt-2 text-sm text-gray-300">
                            Gemini looks at the frame of each shot beside the frames before and after it, its cast and its place. It reads the takes only if no frame can be checked. No image or video is paid until you re-film.
                        </p>
                        {continuityReviewedShots.length > 0 ? (
                            <p className="mt-2 text-xs text-cyan-100/80">
                                Reviewed {continuityReviewedShots.length} shot{continuityReviewedShots.length === 1 ? '' : 's'}.
                                {continuityReviewStats.latestReviewedAt ? ` Last pass: ${new Date(continuityReviewStats.latestReviewedAt).toLocaleString()}.` : ''}
                            </p>
                        ) : (
                            <p className="mt-2 text-xs text-gray-400">
                                Nothing checked yet. The shots that drift will be listed here, the worst first.
                            </p>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <div className="rounded-xl border border-gray-700/60 bg-gray-900/70 px-4 py-3 text-center min-w-[88px]">
                            <div className="text-[10px] uppercase tracking-wide text-gray-500">Average</div>
                            <div className="mt-1 text-xl font-black text-white">{continuityReviewStats.averageScore ?? '--'}</div>
                        </div>
                        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-center min-w-[88px]">
                            <div className="text-[10px] uppercase tracking-wide text-emerald-200/70">Aligned</div>
                            <div className="mt-1 text-xl font-black text-emerald-100">{continuityReviewStats.aligned}</div>
                        </div>
                        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-center min-w-[88px]">
                            <div className="text-[10px] uppercase tracking-wide text-amber-200/70">Watch</div>
                            <div className="mt-1 text-xl font-black text-amber-100">{continuityReviewStats.watch}</div>
                        </div>
                        <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-center min-w-[88px]">
                            <div className="text-[10px] uppercase tracking-wide text-red-200/70">Drift</div>
                            <div className="mt-1 text-xl font-black text-red-100">{continuityReviewStats.drift}</div>
                        </div>
                    </div>
                </div>
                {continuityPriorityQueue.length > 0 && (
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
                        {continuityPriorityQueue.slice(0, 3).map((shot) => (
                            <div key={`continuity-priority-${shot.shot}`} className="rounded-xl border border-amber-500/20 bg-gray-900/70 px-4 py-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-bold text-white">Shot {formatShotLabel(shot)}</span>
                                    <span className="text-[10px] font-bold uppercase text-amber-300">Priority #{continuityPriorityRankMap.get(shot.shot)}</span>
                                </div>
                                <div className="mt-2 text-xs text-amber-100">
                                    {shot.continuityReview?.summary}
                                </div>
                                <div className="mt-2 text-[10px] text-gray-400">
                                    Score {shot.continuityReview?.score ?? '--'}% · Queue {shot.continuityReview?.priority ?? '--'}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {reviewFeedback ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fadeIn">
                    {/* Score Card */}
                    <div className="lg:col-span-1 space-y-6">
                        <div className="bg-gray-800 p-6 rounded-xl border border-gray-700 shadow-lg text-center">
                            <h3 className="text-gray-400 font-bold uppercase text-xs mb-2">Overall Quality Score</h3>
                            <div className="relative inline-flex items-center justify-center">
                                <svg className="w-32 h-32 transform -rotate-90">
                                    <circle className="text-gray-700" strokeWidth="8" stroke="currentColor" fill="transparent" r="58" cx="64" cy="64" />
                                    <circle className={`${reviewFeedback.overallScore > 7 ? 'text-green-500' : reviewFeedback.overallScore > 4 ? 'text-yellow-500' : 'text-red-500'} transition-all duration-1000 ease-out`} strokeWidth="8" strokeDasharray={365} strokeDashoffset={365 - (365 * reviewFeedback.overallScore) / 10} strokeLinecap="round" stroke="currentColor" fill="transparent" r="58" cx="64" cy="64" />
                                </svg>
                                <span className="absolute text-4xl font-black text-white">{reviewFeedback.overallScore}</span>
                            </div>
                            <p className="mt-4 text-sm text-gray-300 italic">"{reviewFeedback.summary}"</p>
                        </div>

                        <div className="bg-gray-800 p-6 rounded-xl border border-gray-700 shadow-lg">
                            <h4 className="font-bold text-white mb-3 flex items-center gap-2"><ClipboardCheckIcon className="w-4 h-4 text-indigo-400" /> Critical Feedback</h4>

                            <div className="space-y-4">
                                <div>
                                    <span className="text-green-400 text-xs font-bold uppercase">Strengths</span>
                                    <ul className="list-disc list-inside text-sm text-gray-300 mt-1 space-y-1">
                                        {reviewFeedback.strengths.map((s, i) => <li key={i}>{s}</li>)}
                                    </ul>
                                </div>
                                <div>
                                    <span className="text-red-400 text-xs font-bold uppercase">Weaknesses</span>
                                    <ul className="list-disc list-inside text-sm text-gray-300 mt-1 space-y-1">
                                        {reviewFeedback.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                                    </ul>
                                </div>
                                <div>
                                    <span className="text-yellow-400 text-xs font-bold uppercase">Continuity Issues</span>
                                    <ul className="list-disc list-inside text-sm text-gray-300 mt-1 space-y-1">
                                        {reviewFeedback.continuityIssues.length > 0 ? reviewFeedback.continuityIssues.map((c, i) => <li key={i}>{c}</li>) : <li className="text-gray-500 italic">None detected.</li>}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Detailed Breakdown */}
                    <div className="lg:col-span-2 bg-gray-800 rounded-xl border border-gray-700 shadow-lg overflow-hidden">
                        <div className="p-4 border-b border-gray-700 bg-gray-900/50">
                            <h3 className="font-bold text-white">Shot-by-Shot Analysis</h3>
                        </div>
                        <div className="overflow-y-auto max-h-[600px] p-4 space-y-4 custom-scrollbar">
                            {shotPrompts.map(shot => {
                                const feedbackItem = reviewFeedback.shotSpecificFeedback.find(f => f.shot === shot.shot);
                                const continuityReview = shot.continuityReview;
                                const continuityTone = getContinuityReviewTone(continuityReview?.status);
                                return (
                                    <div key={shot.shot} className="flex gap-4 p-4 bg-gray-900/50 rounded-lg border border-gray-700/50 hover:border-gray-600 transition-colors">
                                        <div className="w-32 h-20 bg-black rounded flex-shrink-0 overflow-hidden relative group">
                                            {shot.imageUrl ? <img src={shot.imageUrl} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-gray-700 font-bold text-xs">NO IMG</div>}
                                            {shot.videoUrl && <div className="absolute top-1 right-1 w-2 h-2 bg-green-500 rounded-full"></div>}
                                        </div>
                                        <div className="flex-grow">
                                            <div className="flex justify-between mb-1">
                                                <h4 className="font-bold text-white text-sm">Shot {formatShotLabel(shot)}</h4>
                                                {continuityReview && (
                                                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${continuityTone.pill}`}>
                                                        {formatContinuityStatusLabel(continuityReview.status)} {continuityReview.score}%
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-gray-400 text-xs mb-2 line-clamp-2">{shot.description}</p>
                                            {continuityReview && (
                                                <div className={`mb-2 rounded-md border px-2 py-1 text-[10px] ${continuityTone.pill}`}>
                                                    {continuityReview.summary}
                                                </div>
                                            )}
                                            {feedbackItem ? (
                                                <div className="text-xs bg-indigo-900/30 text-indigo-200 p-2 rounded border-l-2 border-indigo-500">
                                                    <span className="font-bold">AI Critique:</span> {feedbackItem.feedback}
                                                </div>
                                            ) : <span className="text-xs text-gray-600 italic">No specific feedback.</span>}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="flex flex-col items-center justify-center py-16 border border-dashed border-gray-700/60 rounded-2xl bg-gradient-to-b from-gray-800/20 to-gray-900/40">
                    <div className="pk-card pk-card--accent mb-5">
                        <MagicWandIcon className="w-10 h-10 text-indigo-400/60" />
                    </div>
                    <h3 className="text-xl font-bold text-white mb-2">No analysis yet</h3>
                    <p className="text-gray-400 max-w-md text-center text-sm mb-2">Let the AI Producer analyze your project draft for continuity, pacing, and visual consistency before export.</p>
                    <div className="flex flex-wrap gap-2 text-[10px] text-gray-500 mb-6">
                        <span className="px-2 py-1 rounded-full bg-gray-800/60 border border-gray-700/50">Continuity Check</span>
                        <span className="px-2 py-1 rounded-full bg-gray-800/60 border border-gray-700/50">Pacing Analysis</span>
                        <span className="px-2 py-1 rounded-full bg-gray-800/60 border border-gray-700/50">Visual Consistency</span>
                        <span className="px-2 py-1 rounded-full bg-gray-800/60 border border-gray-700/50">Shot-by-Shot Feedback</span>
                    </div>
                    <button onClick={handleAnalyzeDraft} className="app-button app-primary">
                        Run Analysis
                    </button>
                </div>
            )}
        </div>
    );
});

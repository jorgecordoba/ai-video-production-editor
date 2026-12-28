import type { ShotPrompt } from '../../../types';
import { isGeminiEmbedding2Configured } from '../../../services/geminiEmbeddingService';
import { hub } from '../../state.ts';
import { formatShotLabel } from '../../scenes.ts';
import { handleSuggestGeminiFilmingContextForShot } from '../../contextMemory.ts';
import { pushUiStatus, setError } from '../../status.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getShotFilming } from '../../shotFilming.ts';
import { observer } from '../../../state/observer.ts';

/** The video a take copies its motion from. */
export const ShotMotionReference = observer(function ShotMotionReference({ shot }: {
    shot: ShotPrompt;
}) {
    const { geminiFilmingContextShotId } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const motionRefUploadId = `motion-ref-upload-${shot.shot}`;
    const { hasImplicitMotionRef, videoModel, klingUseReferenceVideoForO3 } = getShotFilming(shot);
    return (
        (videoModel === 'kling-v2.6-motion-control' || videoModel === 'kling-o3-pro-fal' || (videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal')) && (
            <div className="space-y-2">
                <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500">
                        {(videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal') ? 'Reference Video' : 'Motion Reference Video'}
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={async () => {
                                try {
                                    const result = await handleSuggestGeminiFilmingContextForShot(shot.shot);
                                    setError(null);
                                    if (result.addedCount > 0) {
                                        pushUiStatus(`Shot ${formatShotLabel(shot)}: added ${result.addedCount} Gemini filming image reference(s).`);
                                    } else {
                                        pushUiStatus(`Shot ${formatShotLabel(shot)}: Gemini filming context refreshed.`);
                                    }
                                } catch (contextError) {
                                    const message = contextError instanceof Error ? contextError.message : 'Gemini filming context failed.';
                                    setError(message);
                                }
                            }}
                            disabled={geminiFilmingContextShotId === shot.shot || !isGeminiEmbedding2Configured()}
                            className="text-[10px] text-cyan-300 hover:text-cyan-200 font-semibold disabled:text-gray-600"
                        >
                            {geminiFilmingContextShotId === shot.shot ? 'Matching...' : 'Gemini Context'}
                        </button>
                        <input
                            id={motionRefUploadId}
                            type="file"
                            accept="video/*"
                            className="hidden"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const url = URL.createObjectURL(file);
                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionReferenceUrl: url } : s));
                                if (e.currentTarget) e.currentTarget.value = '';
                            }}
                        />
                        <button
                            onClick={() => document.getElementById(motionRefUploadId)?.click()}
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                        >
                            {shot.motionReferenceUrl ? 'Replace' : 'Upload'}
                        </button>
                        {shot.motionReferenceUrl && (
                            <button
                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionReferenceUrl: undefined } : s))}
                                className="text-[10px] text-gray-400 hover:text-gray-200"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                </div>
                {shot.motionReferenceUrl ? (
                    <video src={shot.motionReferenceUrl} controls className="w-full h-20 rounded border border-gray-700 object-cover" />
                ) : (
                    <div className="w-full h-20 rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                        {videoModel === 'kling-v2.6-motion-control'
                            ? 'Reference video required for motion control'
                            : (videoModel === 'seedance-2.0-omni-fal' || videoModel === 'seedance-2.5-omni-fal')
                                ? 'Optional extra video reference for Seedance Omni'
                                : (klingUseReferenceVideoForO3 ? 'Reference video required for Kling O3 mode' : 'Optional reference video for Kling O3')}
                    </div>
                )}
                {!shot.motionReferenceUrl && hasImplicitMotionRef && (
                    <div className="rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-100">
                        Gemini can auto-supply a ranked prior-shot video reference for this render.
                    </div>
                )}
                {videoModel === 'kling-v2.6-motion-control' && (
                    <>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <span className="text-[10px] uppercase tracking-wider text-gray-500">Mode</span>
                                <select
                                    value={shot.motionControlMode || 'std'}
                                    onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionControlMode: e.target.value as 'std' | 'pro' } : s))}
                                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                >
                                    <option value="std">Standard</option>
                                    <option value="pro">Pro</option>
                                </select>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase tracking-wider text-gray-500">Character Orientation</span>
                                <select
                                    value={shot.motionControlOrientation || 'image'}
                                    onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionControlOrientation: e.target.value as 'image' | 'video' } : s))}
                                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                >
                                    <option value="image">Match Image</option>
                                    <option value="video">Match Video</option>
                                </select>
                            </div>
                        </div>
                        <label className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-gray-500">
                            <input
                                type="checkbox"
                                checked={shot.motionControlKeepSound ?? false}
                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, motionControlKeepSound: e.target.checked } : s))}
                            />
                            Keep reference audio
                        </label>
                    </>
                )}
            </div>
        )
    );
});

import type { ShotPrompt } from '../../../types';
import { setFullResView } from '../../state.ts';
import { handleGenerateOpenPose } from '../../storyboard.ts';
import { renderPosePreset } from '../../prompts/shotPromptText.ts';
import { POSE_PRESETS } from '../../prompts/presets.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../../state/observer.ts';

/** The pose a frame follows: a preset, a photo to read it from or a ready pose map. */
export const ShotPoseControls = observer(function ShotPoseControls({ shot }: {
    shot: ShotPrompt;
}) {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const poseSourceUploadId = `pose-source-upload-${shot.shot}`;
    const poseMapUploadId = `pose-map-upload-${shot.shot}`;
    return (
        <div className="pt-2 border-t border-gray-700/60 space-y-2">
            <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wide text-gray-500">OpenPose Composition</span>
                {shot.openPoseReferenceUrl && (
                    <button
                        onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, openPoseReferenceUrl: undefined } : s))}
                        className="text-[10px] text-gray-400 hover:text-gray-200"
                    >
                        Clear Pose
                    </button>
                )}
            </div>
            <p className="text-[10px] text-gray-500">Lock character position with a pose map. Upload a frame or pick a preset.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="bg-gray-900/60 border border-gray-700 rounded-lg p-2 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Pose Source</span>
                        <div className="flex items-center gap-2">
                            <input
                                id={poseSourceUploadId}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const url = URL.createObjectURL(file);
                                    setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        openPoseSourceUrl: url,
                                        openPoseReferenceUrl: undefined,
                                        openPoseIsGenerating: false
                                    } : s));
                                    if (e.currentTarget) e.currentTarget.value = '';
                                }}
                            />
                            <button
                                onClick={() => document.getElementById(poseSourceUploadId)?.click()}
                                className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                            >
                                {shot.openPoseSourceUrl ? 'Replace' : 'Upload'}
                            </button>
                            {shot.openPoseSourceUrl && (
                                <button
                                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        openPoseSourceUrl: undefined
                                    } : s))}
                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>
                    {shot.openPoseSourceUrl ? (
                        <img src={shot.openPoseSourceUrl} className="w-full h-24 object-cover rounded border border-gray-700" alt={`Shot ${shot.shot} pose source`} />
                    ) : (
                        <div className="w-full h-24 rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                            Upload a pose source image
                        </div>
                    )}
                    <button
                        onClick={() => handleGenerateOpenPose(shot.shot)}
                        disabled={!shot.openPoseSourceUrl || shot.openPoseIsGenerating}
                        className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white text-[10px] font-bold py-1.5 rounded"
                    >
                        {shot.openPoseIsGenerating ? 'Generating OpenPose...' : 'Generate OpenPose'}
                    </button>
                </div>
                <div className="bg-gray-900/60 border border-gray-700 rounded-lg p-2 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Pose Map (OpenPose)</span>
                        <div className="flex items-center gap-2">
                            <input
                                id={poseMapUploadId}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const url = URL.createObjectURL(file);
                                    setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        openPoseReferenceUrl: url,
                                        openPoseIsGenerating: false
                                    } : s));
                                    if (e.currentTarget) e.currentTarget.value = '';
                                }}
                            />
                            <button
                                onClick={() => document.getElementById(poseMapUploadId)?.click()}
                                className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                            >
                                {shot.openPoseReferenceUrl ? 'Replace' : 'Upload'}
                            </button>
                            {shot.openPoseReferenceUrl && (
                                <button
                                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        openPoseReferenceUrl: undefined
                                    } : s))}
                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>
                    {shot.openPoseReferenceUrl ? (
                        <img src={shot.openPoseReferenceUrl} className="w-full h-24 object-cover rounded border border-gray-700" alt={`Shot ${shot.shot} pose map`} />
                    ) : (
                        <div className="w-full h-24 rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                            Upload a pose map or pick a preset
                        </div>
                    )}
                    {shot.openPoseReferenceUrl && (
                        <button
                            onClick={() => setFullResView({ url: shot.openPoseReferenceUrl!, title: `Shot ${shot.shot} Pose Map` })}
                            className="text-[10px] text-gray-400 hover:text-gray-200"
                        >
                            View Full
                        </button>
                    )}
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                {POSE_PRESETS.map(preset => (
                    <button
                        key={preset.id}
                        onClick={() => {
                            const url = renderPosePreset(preset);
                            if (!url) return;
                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                ...s,
                                openPoseReferenceUrl: url,
                                openPoseIsGenerating: false
                            } : s));
                        }}
                        className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                    >
                        {preset.label}
                    </button>
                ))}
            </div>
        </div>
    );
});

import type { ShotPrompt } from '../../../types';
import { BrushIcon, CameraIcon, ChevronLeftIcon, ChevronRightIcon, GridIcon } from '../../../components/icons';
import { fileToBase64 } from '../../../utils/helpers';
import SketchCanvas from '../../../components/SketchCanvas';
import { hub, setActiveAngleShotId, setFullResView } from '../../state.ts';
import { formatShotLabel } from '../../scenes.ts';
import { applyShotVersion, buildShotVersionList, openShotCompare } from '../../versions.ts';
import { resolveShotEffectiveAspectRatio } from '../../prompts/shotPromptText.ts';
import { handleRegenerateShotAngle } from '../../shotAngle.ts';
import { STORYBOARD_ANGLE_PRESETS } from '../../prompts/presets.ts';
import { aspectRatioToCss, isPortraitAspect } from '../../prompts/style.ts';
import { CameraAngleControl } from '../../components/CameraAngleControl.tsx';
import { formatCameraAngleHintFromAngles } from '../../prompts/references.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getDirectorPersonas, getShowPersonas } from '../../personas.ts';
import { observer } from '../../../state/observer.ts';

/** The picture of a shot: its sketch board, its frame and what can be done over it. */
export const ShotCardFrame = observer(function ShotCardFrame({ shot }: {
    shot: ShotPrompt;
}) {
    const { directorPersona, activeAngleShotId } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const directorPersonas = getDirectorPersonas();
    const shotUploadId = `shot-upload-${shot.shot}`;
    const isAnglePanelOpen = activeAngleShotId === shot.shot;
    const angleKeepEverything = shot.angleKeepEverything ?? true;
    const versionList = buildShotVersionList(shot);
    const hasCompare = versionList.length > 1;
    return (
        <div className={`relative bg-black group shot-frame ${isPortraitAspect(resolveShotEffectiveAspectRatio(shot)) ? 'shot-frame--portrait' : ''}`} style={{ aspectRatio: aspectRatioToCss(resolveShotEffectiveAspectRatio(shot)) }}>
            <input
                id={shotUploadId}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const applyUpload = async () => {
                        const base64 = await fileToBase64(file);
                        const mime = file.type || 'image/png';
                        const dataUrl = `data:${mime};base64,${base64}`;
                        setShotPrompts(prev => prev.map(s => s.shot === shot.shot
                            ? { ...s, ...applyShotVersion(s, dataUrl, null) }
                            : s
                        ));
                    };
                    applyUpload();
                    if (e.currentTarget) e.currentTarget.value = '';
                }}
            />
            {shot.isSketching ? (
                <div className="w-full h-full bg-gray-900 relative">
                    <SketchCanvas
                        width={420}
                        height={236}
                        className="w-full h-full"
                        initialImage={shot.sketchUrl || shot.imageUrl}
                        onSave={(dataUrl) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, sketchUrl: dataUrl, isSketching: false } : s))}
                    />
                    <button
                        onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, isSketching: false } : s))}
                        className="absolute top-2 right-2 text-xs bg-gray-700 text-white px-2 py-1 rounded"
                    >
                        Done
                    </button>
                </div>
            ) : (
                <>
                    {shot.imageUrl ? (
                        <img
                            src={shot.imageUrl}
                            className="w-full h-full object-contain"
                            onDoubleClick={() => setFullResView({ url: shot.imageUrl!, title: `Shot ${formatShotLabel(shot)}` })}
                        />
                    ) : shot.sketchUrl ? (
                        <img
                            src={shot.sketchUrl}
                            className="w-full h-full object-contain bg-gray-900 opacity-80"
                            onDoubleClick={() => setFullResView({ url: shot.sketchUrl!, title: `Shot ${formatShotLabel(shot)} Sketch` })}
                        />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-gray-600 bg-gray-900">
                            <GridIcon className="w-12 h-12 opacity-20 mb-2" />
                            <p className="text-xs font-medium uppercase tracking-widest opacity-50">Shot {formatShotLabel(shot)}</p>
                        </div>
                    )}

                    {shot.isGenerating && (
                        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center">
                            <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-indigo-400 mb-2"></div>
                            <span className="text-xs font-bold text-indigo-400">Creating...</span>
                        </div>
                    )}

                    <div className="absolute top-3 left-3 flex flex-col items-start gap-2">
                        <div className="bg-black/60 backdrop-blur-md text-white text-xs font-black px-2.5 py-1 rounded-md border border-white/10">
                            SHOT {formatShotLabel(shot)}
                        </div>
                        {getShowPersonas() && (
                            <div className="bg-black/60 backdrop-blur-md text-[10px] text-gray-200 px-2.5 py-1 rounded-md border border-white/10">
                                Director: {(directorPersonas.find((p) => p.id === (shot.directorPersonaOverride || directorPersona)) || directorPersonas[0]).label}
                            </div>
                        )}
                        <button
                            onClick={() => setActiveAngleShotId(prev => prev === shot.shot ? null : shot.shot)}
                            disabled={shot.isGenerating}
                            className={`text-[10px] font-bold px-2.5 py-1 rounded-md border border-white/10 flex items-center gap-1 ${isAnglePanelOpen ? 'bg-indigo-600 text-white' : 'bg-black/60 text-gray-200 hover:text-white'} disabled:opacity-50 disabled:cursor-not-allowed`}
                            aria-expanded={isAnglePanelOpen}
                        >
                            <CameraIcon className="w-3 h-3" />
                            Angle
                        </button>
                        {hasCompare && (
                            <button
                                onClick={() => openShotCompare(shot)}
                                className="text-[10px] font-bold px-2.5 py-1 rounded-md border border-white/10 bg-black/60 text-gray-200 hover:text-white"
                            >
                                Compare
                            </button>
                        )}
                        {(shot.imageVersions?.length ?? 0) > 1 && (
                            <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md rounded-md border border-white/10 p-0.5 pointer-events-auto">
                                <button
                                    onClick={() => setShotPrompts(prev => prev.map(s => {
                                        if (s.shot !== shot.shot) return s;
                                        const versions = s.imageVersions || [];
                                        const idx = s.selectedVersionIndex ?? versions.length - 1;
                                        const newIdx = Math.max(0, idx - 1);
                                        return { ...s, selectedVersionIndex: newIdx, imageUrl: versions[newIdx] };
                                    }))}
                                    disabled={(shot.selectedVersionIndex ?? (shot.imageVersions!.length - 1)) === 0}
                                    className="p-1 hover:text-white text-gray-400 disabled:opacity-30"
                                >
                                    <ChevronLeftIcon className="w-3 h-3" />
                                </button>
                                <span className="text-[9px] font-bold text-gray-300 min-w-[20px] text-center">
                                    v{(shot.selectedVersionIndex ?? (shot.imageVersions!.length - 1)) + 1}
                                </span>
                                <button
                                    onClick={() => setShotPrompts(prev => prev.map(s => {
                                        if (s.shot !== shot.shot) return s;
                                        const versions = s.imageVersions || [];
                                        const idx = s.selectedVersionIndex ?? versions.length - 1;
                                        const newIdx = Math.min(versions.length - 1, idx + 1);
                                        return { ...s, selectedVersionIndex: newIdx, imageUrl: versions[newIdx] };
                                    }))}
                                    disabled={(shot.selectedVersionIndex ?? (shot.imageVersions!.length - 1)) === shot.imageVersions!.length - 1}
                                    className="p-1 hover:text-white text-gray-400 disabled:opacity-30"
                                >
                                    <ChevronRightIcon className="w-3 h-3" />
                                </button>
                            </div>
                        )}
                        {shot.generatedBy && (
                            <div className="bg-black/60 backdrop-blur-md text-[9px] text-gray-200 px-2 py-1 rounded-md border border-white/10">
                                {shot.generatedBy}
                            </div>
                        )}
                    </div>
                    {shot.sketchUrl && (
                        <div className="absolute top-3 right-3 bg-blue-900/80 backdrop-blur-md text-blue-200 text-[10px] font-bold px-2 py-1 rounded border border-blue-500/30 flex items-center gap-1">
                            <BrushIcon className="w-3 h-3" /> SKETCH REF
                        </div>
                    )}
                    {shot.openPoseReferenceUrl && (
                        <div className="absolute top-12 right-3 bg-emerald-900/80 backdrop-blur-md text-emerald-200 text-[10px] font-bold px-2 py-1 rounded border border-emerald-500/30">
                            POSE MAP
                        </div>
                    )}
                    {shot.endFrameUrl && (
                        <button
                            onClick={() => setFullResView({ url: shot.endFrameUrl!, title: `Shot ${formatShotLabel(shot)} End Frame` })}
                            className="absolute bottom-3 right-3 flex items-center gap-2 rounded-md border border-white/10 bg-black/60 px-2 py-1 text-[9px] text-white"
                        >
                            <img src={shot.endFrameUrl} className="h-8 w-12 rounded object-cover" alt={`Shot ${formatShotLabel(shot)} end frame`} />
                            <span className="uppercase tracking-[0.18em]">End Frame</span>
                        </button>
                    )}

                    {shot.aiFeedback && (
                        <div className="absolute bottom-0 left-0 right-0 bg-yellow-900/90 text-yellow-100 text-xs p-2 border-t border-yellow-500/50">
                            <span className="font-bold mr-1">💡 Suggestion:</span> {shot.aiFeedback}
                        </div>
                    )}
                    {isAnglePanelOpen && !shot.isGenerating && (
                        <div className="absolute inset-x-3 bottom-3 z-30 bg-gray-900/95 border border-gray-700 rounded-lg p-3 shadow-xl backdrop-blur">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-[10px] uppercase tracking-widest text-gray-400">Angle Edit (FAL)</span>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: 0, cameraPitch: 0 } : s))}
                                        className="text-[10px] text-gray-400 hover:text-gray-200"
                                    >
                                        Reset
                                    </button>
                                    <button
                                        onClick={() => setActiveAngleShotId(null)}
                                        className="text-[10px] text-gray-400 hover:text-gray-200"
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2 mb-2">
                                {STORYBOARD_ANGLE_PRESETS.map(preset => (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: preset.yaw, cameraPitch: preset.pitch } : s))}
                                        className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                                    >
                                        {preset.label}
                                    </button>
                                ))}
                            </div>
                            <CameraAngleControl
                                yaw={shot.cameraYaw}
                                pitch={shot.cameraPitch}
                                onChange={(next) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, ...next } : s))}
                            />
                            <div className="text-[10px] text-gray-500">
                                {formatCameraAngleHintFromAngles(shot.cameraYaw ?? 0, shot.cameraPitch ?? 0)}
                            </div>
                            <label className="mt-2 flex items-center gap-2 text-[10px] text-gray-300">
                                <input
                                    type="checkbox"
                                    checked={angleKeepEverything}
                                    onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, angleKeepEverything: e.target.checked } : s))}
                                    className="h-3 w-3 rounded border-gray-600 bg-gray-800"
                                />
                                Angle only, keep everything
                            </label>
                            <button
                                onClick={() => handleRegenerateShotAngle(shot.shot)}
                                disabled={!shot.imageUrl || shot.isAngleGenerating}
                                className="mt-2 w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-xs"
                            >
                                {shot.isAngleGenerating ? 'Adjusting Angle...' : 'Regenerate with Angle (Replicate)'}
                            </button>
                            <div className="text-[10px] text-gray-500 mt-2">
                                Requires a Replicate API key and a base frame.
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
});

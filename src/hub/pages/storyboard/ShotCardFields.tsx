import { ShotPoseControls } from './ShotPoseControls.tsx';
import { ShotContextReferences } from './ShotContextReferences.tsx';
import type { ShotPrompt } from '../../../types';
import { ApertureIcon, CameraIcon } from '../../../components/icons';
import PromptPreview from '../../../components/PromptPreview';
import { describeVoice } from '../../../utils/characterVoice';
import { hub } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { getPreviousShotMap } from '../../scenes.ts';
import { getShotVoiceMatches, handleGenerateShotVoiceover, resolveShotVoiceCharacter, resolveShotVoiceoverVoice } from '../../voiceover.ts';
import { getContinuitySuggestion } from '../../continuity.ts';
import { previewStoryboardPrompt } from '../../prompts/shotPromptText.ts';
import { handleRegenerateShotAngle } from '../../shotAngle.ts';
import { REFERENCE_MODEL_LABELS } from '../../models.ts';
import { CAMERA_PRESETS, LENS_PRESETS, STORYBOARD_ANGLE_PRESETS } from '../../prompts/presets.ts';
import { CameraAngleControl } from '../../components/CameraAngleControl.tsx';
import { formatCameraAngleHintFromAngles } from '../../prompts/references.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { DraftTextarea } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** The texts and settings of a shot, to read or to edit. */
export const ShotCardFields = observer(function ShotCardFields({ shot }: {
    shot: ShotPrompt;
}) {
    const { referenceImageModel, referenceAspectRatio, cameraPresetId, lensPresetId } = hub.get();
    const { references, storyBible } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const previousShotMap = getPreviousShotMap();
    const cameraPreset = CAMERA_PRESETS.find(preset => preset.id === (shot.cameraPresetId || cameraPresetId));
    const lensPreset = LENS_PRESETS.find(preset => preset.id === (shot.lensPresetId || lensPresetId));
    const cameraLabel = cameraPreset?.label || 'Auto';
    const lensLabel = lensPreset?.label || 'Auto';
    const voiceMatches = getShotVoiceMatches(shot);
    const voiceCharacter = resolveShotVoiceCharacter(shot);
    const hasVoiceConflict = voiceMatches.length > 1 && !shot.voiceCharacterId;
    const hasVoiceOverrideMismatch = !!shot.voiceCharacterId && voiceMatches.length > 0 && !voiceMatches.some(match => match.id === shot.voiceCharacterId);
    const geminiContextNote = (shot.analysisNotes || []).find((entry) => entry.startsWith('Gemini Context')) || null;
    const angleKeepEverything = shot.angleKeepEverything ?? true;
    const previousShot = previousShotMap.get(shot.shot);
    const continuitySuggestion = getContinuitySuggestion(shot, previousShot);
    return (
        shot.isEditing ? (
            <div className="space-y-2 animate-fadeIn">
                <DraftTextarea
                    value={shot.description}
                    onCommit={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, description: text } : s))}
                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                    rows={2}
                />
                <DraftTextarea
                    value={shot.prompt}
                    onCommit={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                        ...s,
                        prompt: text,
                        continuityRefinedPrompt: undefined,
                        continuityRefinementSummary: undefined,
                        continuityRefinementPasses: undefined,
                        continuityReview: undefined,
                    } : s))}
                    className="w-full bg-gray-900 text-indigo-200 text-xs p-2 rounded border border-gray-600 focus:border-indigo-500 font-mono"
                    rows={3}
                    placeholder="Image Prompt..."
                />
                <PromptPreview modelId={referenceImageModel} modelLabel={REFERENCE_MODEL_LABELS[referenceImageModel as keyof typeof REFERENCE_MODEL_LABELS] || referenceImageModel} prompt={previewStoryboardPrompt(shot)} kind="image" aspectRatio={referenceAspectRatio} hasReferences={Boolean(shot.imageUrl || (shot.contextReferences || []).length)} />
                <div className="grid grid-cols-2 gap-2">
                    <div>
                        <label className="text-[10px] uppercase tracking-wide text-gray-500 flex items-center gap-1">
                            <CameraIcon className="w-3 h-3 text-gray-500" />
                            Camera
                        </label>
                        <select
                            value={shot.cameraPresetId || cameraPresetId}
                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraPresetId: e.target.value } : s))}
                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                        >
                            {CAMERA_PRESETS.map(preset => (
                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="text-[10px] uppercase tracking-wide text-gray-500 flex items-center gap-1">
                            <ApertureIcon className="w-3 h-3 text-gray-500" />
                            Lens
                        </label>
                        <select
                            value={shot.lensPresetId || lensPresetId}
                            onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, lensPresetId: e.target.value } : s))}
                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                        >
                            {LENS_PRESETS.map(preset => (
                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                            ))}
                        </select>
                    </div>
                </div>
                <div className="pt-2 border-t border-gray-700/60 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Angle Edit (FAL)</span>
                        <button
                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, cameraYaw: 0, cameraPitch: 0 } : s))}
                            className="text-[10px] text-gray-400 hover:text-gray-200"
                        >
                            Reset
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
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
                    <label className="flex items-center gap-2 text-[10px] text-gray-300">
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
                        className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-xs"
                    >
                        {shot.isAngleGenerating ? 'Adjusting Angle...' : 'Regenerate with Angle (Replicate)'}
                    </button>
                    <div className="text-[10px] text-gray-500">
                        Requires a Replicate API key and a base frame.
                    </div>
                </div>
                <div className="pt-2 border-t border-gray-700/60">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] uppercase tracking-wide text-gray-500">Continuity Context</span>
                        <span className="text-[10px] text-gray-500">
                            {shot.usePreviousShotContext === true ? 'Forced On' : shot.usePreviousShotContext === false ? 'Forced Off' : 'Auto'}
                        </span>
                    </div>
                    <div className="flex gap-2">
                        <button
                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                ...s,
                                usePreviousShotContext: undefined,
                                previousShotContextReason: undefined
                            } : s))}
                            className={`px-2 py-1 rounded text-[10px] font-bold ${shot.usePreviousShotContext === undefined ? 'bg-indigo-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                        >
                            Auto
                        </button>
                        <button
                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                ...s,
                                usePreviousShotContext: true,
                                previousShotContextReason: 'Forced on by user'
                            } : s))}
                            className={`px-2 py-1 rounded text-[10px] font-bold ${shot.usePreviousShotContext === true ? 'bg-emerald-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                        >
                            Force On
                        </button>
                        <button
                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                ...s,
                                usePreviousShotContext: false,
                                previousShotContextReason: 'Forced off by user'
                            } : s))}
                            className={`px-2 py-1 rounded text-[10px] font-bold ${shot.usePreviousShotContext === false ? 'bg-gray-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                        >
                            Force Off
                        </button>
                    </div>
                    {continuitySuggestion && (
                        <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-gray-400">
                            <span>
                                Smart Assist: {continuitySuggestion.shouldUse ? 'Suggest On' : 'Suggest Off'} — {continuitySuggestion.reason}
                            </span>
                            <button
                                type="button"
                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                    ...s,
                                    usePreviousShotContext: continuitySuggestion.shouldUse,
                                    previousShotContextReason: continuitySuggestion.reason,
                                } : s))}
                                disabled={!continuitySuggestion.canApply || shot.usePreviousShotContext === continuitySuggestion.shouldUse}
                                className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold disabled:text-gray-600"
                            >
                                Apply
                            </button>
                        </div>
                    )}
                </div>
                <div className="pt-2 border-t border-gray-700/60 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wide text-gray-500" data-testid="shot-voiceover-voice">Voiceover · {resolveShotVoiceoverVoice(shot) ? describeVoice(resolveShotVoiceoverVoice(shot)) : 'ElevenLabs default voice'}</span>
                        {shot.voiceoverUrl && (
                            <button
                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, voiceoverUrl: undefined } : s))}
                                className="text-[10px] text-red-300 hover:text-red-200 font-semibold"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                    <DraftTextarea
                        value={shot.voiceoverText}
                        onCommit={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, voiceoverText: text } : s))}
                        placeholder="Voiceover text for this shot..."
                        rows={3}
                        className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                    />
                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Voice Character</label>
                            <select
                                value={shot.voiceCharacterId || 'auto'}
                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                    ...s,
                                    voiceCharacterId: e.target.value === 'auto' ? undefined : e.target.value
                                } : s))}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                            >
                                <option value="auto">Auto (match shot)</option>
                                {references.filter(r => r.type === 'character').map(ref => (
                                    <option key={ref.id} value={ref.id}>{ref.name}</option>
                                ))}
                            </select>
                        </div>
                        <label className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-gray-500">
                            <input
                                type="checkbox"
                                checked={shot.voiceChangerEnabled ?? true}
                                onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, voiceChangerEnabled: e.target.checked } : s))}
                            />
                            Voice Changer
                        </label>
                    </div>
                    {hasVoiceConflict && (
                        <p className="text-[10px] text-amber-300">Multiple cast matches: {voiceMatches.map(match => match.name).join(', ')}. Select a voice.</p>
                    )}
                    {hasVoiceOverrideMismatch && (
                        <p className="text-[10px] text-amber-300">Selected voice is not in this shot’s cast.</p>
                    )}
                    {!shot.voiceCharacterId && voiceMatches.length === 0 && (shot.voiceChangerEnabled ?? true) && (
                        <p className="text-[10px] text-gray-500">No cast match — using {storyBible.defaultVoice ? `the project voice (${describeVoice(storyBible.defaultVoice)})` : 'the ElevenLabs default voice'}.</p>
                    )}
                    <button
                        onClick={() => handleGenerateShotVoiceover(shot.shot)}
                        disabled={!shot.voiceoverText?.trim() || shot.voiceoverIsGenerating}
                        className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-xs"
                    >
                        {shot.voiceoverIsGenerating ? 'Generating Voice...' : 'Generate Voiceover'}
                    </button>
                    {shot.voiceoverUrl && (
                        <audio controls src={shot.voiceoverUrl} className="w-full" />
                    )}
                </div>
                <ShotContextReferences shot={shot} />
                <ShotPoseControls shot={shot} />
            </div>
        ) : (
            <div className="space-y-2">
                <p className="text-gray-300 text-sm leading-snug line-clamp-3">{shot.description}</p>
                <div className="mt-auto pt-3 border-t border-gray-700/50">
                    <p className="text-gray-500 text--[10px] uppercase tracking-wider font-bold mb-1">Prompt</p>
                    <p className="text-indigo-300/70 text-xs font-mono line-clamp-2">{shot.prompt}</p>
                </div>
                <div className="text-[10px] text-gray-500 uppercase tracking-wider font-bold">
                    Camera: <span className="text-gray-300 font-semibold">{cameraLabel}</span> · Lens: <span className="text-gray-300 font-semibold">{lensLabel}</span>
                </div>
                {shot.usePreviousShotContext && (
                    <div className="text-[10px] text-emerald-300 uppercase tracking-wider font-bold" title={shot.previousShotContextReason || ''}>
                        Continuity: Using previous shot
                    </div>
                )}
                {geminiContextNote && (
                    <div className="text-[10px] text-cyan-300 uppercase tracking-wider font-bold" title={geminiContextNote}>
                        Context: Gemini matched refs
                    </div>
                )}
                {shot.voiceoverUrl && (
                    <div className="text-[10px] text-amber-300 uppercase tracking-wider font-bold">
                        Voice: {voiceCharacter?.name || 'ElevenLabs'}
                    </div>
                )}
            </div>
        )
    );
});

import { ShotMotionReference } from './ShotMotionReference.tsx';
import { ShotMultiFramePanel } from './ShotMultiFramePanel.tsx';
import { ShotFramesControls } from './ShotFramesControls.tsx';
import type { ShotPrompt } from '../../../types';
import { PromptRefiner, VideoPromptHints } from '../../../components/filming/PromptRefiner';
import PromptPreview from '../../../components/PromptPreview';
import { hasShotDialogue, spokenTexts } from '../../../utils/scriptPassages';
import { TakeSentDetails } from '../../../components/filming/FilmingReviewPanel';
import { takeRecordFor } from '../../../utils/filmingReview';
import { LibraryImagePicker } from '../../../components/LibraryImagePicker';
import { hub, setFilmingFramePicker } from '../../state.ts';
import { resolveShotFilmingSettings } from '../../filmingSettings.ts';
import { applyShotCameraPreset } from '../../filming.ts';
import { acceptShotFramePrompt, acceptShotVideoPrompt, handleGenerateMotionPrompt, handleRefineShotPrompt } from '../../promptProposals.ts';
import { alignShotToConcept } from '../../conceptMatch.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../../models.ts';
import { CAMERA_MOVEMENT_PRESETS } from '../../prompts/presets.ts';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getFilmingLibraryImages } from '../../filmingLibrary.ts';
import { getShotFilming } from '../../shotFilming.ts';
import { DraftTextarea } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** What the video model gets for a shot: prompt, frames and references. */
export const ShotFilmingSetup = observer(function ShotFilmingSetup({ shot }: {
    shot: ShotPrompt;
}) {
    const { referenceAspectRatio, filmingFramePicker } = hub.get();
    const { references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const filmingLibraryImages = getFilmingLibraryImages();
    const { videoModel, supportsFrameGuides } = getShotFilming(shot);
    return (
        <div className="bg-gray-900/60 border border-gray-700/60 rounded-lg p-3 space-y-3">
            <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500" title="Used to generate the storyboard image. Filming does not send it; Generate reads it when writing the video prompt.">Frame prompt (storyboard image)</span>
                    <PromptRefiner testId={`filming.shot-${shot.shot}.frame-refine`} current={shot.prompt || ''}
                        onRefine={(instruction) => handleRefineShotPrompt(shot.shot, 'frame', instruction)}
                        onAccept={(text) => acceptShotFramePrompt(shot.shot, text)} />
                </div>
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
                    rows={2}
                    className="w-full bg-gray-900 text-indigo-200 text-xs font-mono p-2 rounded border border-indigo-500/20 focus:border-indigo-500"
                />
            </div>
            <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500" title="What the video model reads. Filming adds the camera move, style and framing shown in the Advanced window's Final prompt; your text is not changed.">Video prompt</span>
                    <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
                        <PromptRefiner testId={`filming.shot-${shot.shot}.video-refine`} current={shot.motionPrompt || ''}
                            onRefine={(instruction) => handleRefineShotPrompt(shot.shot, 'video', instruction)}
                            onAccept={(text) => acceptShotVideoPrompt(shot.shot, text)} />
                        <button
                            onClick={() => handleGenerateMotionPrompt(shot.shot)}
                            disabled={shot.motionPromptIsGenerating}
                            title="Write a new video prompt with Gemini from the description, the frame prompt, the cast and the scene"
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold disabled:text-gray-500"
                        >
                            {shot.motionPrompt ? 'Regenerate' : 'Generate'}
                        </button>
                    </div>
                </div>
                <DraftTextarea
                    value={shot.motionPrompt}
                    onCommit={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                        ...s,
                        motionPrompt: text,
                        filmingContinuityRefinedPrompt: undefined,
                        filmingContinuityRefinementSummary: undefined,
                        filmingContinuityRefinementPasses: undefined,
                        continuityReview: undefined,
                    } : s))}
                    placeholder="Describe the motion and action, or press Generate…"
                    rows={3}
                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                />
                <PromptPreview modelId={videoModel} modelLabel={FILMING_VIDEO_MODEL_OPTIONS.find((option) => option.id === videoModel)?.label} prompt={shot.filmingContinuityRefinedPrompt || shot.motionPrompt || ''} kind="video" aspectRatio={referenceAspectRatio} hasReferences={Boolean(shot.imageUrl || shot.startFrameUrl)} durationSeconds={resolveShotFilmingSettings(shot).durationSeconds} emptyHint="The video prompt is written automatically when you film this shot; Generate above writes it now." />
                <VideoPromptHints prompt={shot.motionPrompt || ''} testId={`filming.shot-${shot.shot}.video-hints`}
                    context={{ hasDialogue: hasShotDialogue(shot), dialogueLines: shot.motionPrompt?.trim() ? spokenTexts(shot) : undefined, characters: alignShotToConcept(shot, references).characters.length, durationSeconds: Number(resolveShotFilmingSettings(shot).durationSeconds) || undefined }} />
                <TakeSentDetails record={takeRecordFor(shot.takeRecords, shot.videoUrl)} currentPrompt={shot.motionPrompt || ''}
                    testId={`filming.shot-${shot.shot}.sent`}
                    onReuse={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                        ...s,
                        motionPrompt: text,
                        filmingContinuityRefinedPrompt: undefined,
                        filmingContinuityRefinementSummary: undefined,
                        filmingContinuityRefinementPasses: undefined,
                        continuityReview: undefined,
                    } : s))} />
                {shot.motionPromptIsGenerating && (
                    <div className="text-[10px] text-amber-300">Generating video prompt...</div>
                )}
            </div>
            <div className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-gray-500">Camera Movement Preset</span>
                <select
                    value={shot.cameraMovementPreset || 'none'}
                    onChange={(e) => applyShotCameraPreset(shot.shot, e.target.value)}
                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                >
                    {CAMERA_MOVEMENT_PRESETS.map(preset => (
                        <option key={preset.id} value={preset.id}>{preset.label}</option>
                    ))}
                </select>
            </div>
            <div className="space-y-2">
                <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-gray-500">Frame Guides</span>
                    {!supportsFrameGuides && (
                        <span className="text-[10px] text-gray-500">Not used by this model</span>
                    )}
                </div>
                <ShotFramesControls shot={shot} />
                {filmingFramePicker?.shot === shot.shot && (
                    <LibraryImagePicker
                        images={filmingLibraryImages}
                        emptyText="No images in Concept, the storyboard or the media library yet."
                        testId={`filming.shot-${shot.shot}.frame-library-picker`}
                        title={filmingFramePicker.slot === 'start' ? 'Pick the start frame' : 'Pick the end frame'}
                        onClose={() => setFilmingFramePicker(null)}
                        onPick={(image) => {
                            const field = filmingFramePicker.slot === 'start' ? 'startFrameUrl' : 'endFrameUrl';
                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, [field]: image.url } : s));
                            setFilmingFramePicker(null);
                        }}
                    />
                )}
                <p className="text-[10px] text-gray-500">
                    Start frame is used as the base image. End frame is stored for review and applied when supported.
                </p>
                <ShotMultiFramePanel shot={shot} />
            </div>
            <ShotMotionReference shot={shot} />
        </div>
    );
});

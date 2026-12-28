import type { FilmingVideoModel } from '../../models.ts';
import { liveVideoHostEnv } from '../../../services/modelAvailability';
import { isRunwayVideoModel, runwayResolutionOptions } from '../../../services/runwayVideoModels';
import { filmingModelFlags } from '../../../utils/filmingShotSettings';
import { GEMINI_OMNI_FLASH_MODEL } from '../../../services/geminiOmniVideo';
import { hasShotDialogue, spokenTexts } from '../../../utils/scriptPassages';
import { ShotAdvancedWindow } from '../../../components/filming/ShotAdvancedWindow';
import { describeVoice } from '../../../utils/characterVoice';
import { hub, setAdvancedShotNumber } from '../../state.ts';
import { shotFilmingBlocker } from '../../filmBatch.ts';
import { getGlobalFilmingSettings, getVideoDurationConfig, resolveShotFilmingSettings } from '../../filmingSettings.ts';
import { formatShotLabel } from '../../scenes.ts';
import { handleDeleteShot, isShotBusyForReplace } from '../../shotEdit.ts';
import { applyShotCameraPreset, previewShotFilmingPrompt, resolveShotStartFrameUrl, shotDraftTake, shotFilmsFromEndFrameOnly } from '../../filming.ts';
import { handleGenerateMotionPrompt, handleRefineShotPrompt } from '../../promptProposals.ts';
import { alignShotToConcept } from '../../conceptMatch.ts';
import { reportFilmError } from '../../status.ts';
import { filmBlockedAdvice, handleDiscardShotTake, handleUpscaleShotDraft } from '../../runwayTasks.ts';
import { handleGenerateShotVideo } from '../../filmShot.ts';
import { resolveShotFilmingReferences } from '../../wardrobe.ts';
import { castVoicesFor } from '../../filmingAudio.ts';
import { resolveShotVoiceoverVoice } from '../../voiceover.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../../models.ts';
import { CAMERA_MOVEMENT_PRESETS } from '../../prompts/presets.ts';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getFilmingLibraryAudio, getFilmingLibraryImages } from '../../filmingLibrary.ts';
import { observer } from '../../../state/observer.ts';

/** The window with the advanced settings of a shot. */
export const FilmingShotAdvanced = observer(function FilmingShotAdvanced() {
    const { advancedShotNumber } = hub.get();
    const { shotPrompts, references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const filmingLibraryImages = getFilmingLibraryImages();
    const globalFilmingSettings = getGlobalFilmingSettings();
    const filmingLibraryAudio = getFilmingLibraryAudio();
    return (
        (() => {
            const advancedShot = advancedShotNumber === null ? null : shotPrompts.find((entry) => entry.shot === advancedShotNumber);
            if (!advancedShot) return null;
            const advancedSettings = resolveShotFilmingSettings(advancedShot);
            const advancedFlags = filmingModelFlags(advancedSettings.videoModel, advancedSettings);
            const autoReferences = resolveShotFilmingReferences({ ...advancedShot, filmingReferences: undefined });
            const notes = [
                'Filming may add continuity anchors and Gemini-matched references at film time.',
                ...(advancedSettings.videoModel === 'auto' ? ['Auto picks the model at film time; the preview uses the Auto prompt shaping.'] : []),
                ...(advancedFlags.isKlingFalVideoModel && advancedSettings.klingBindConceptElements ? ['Kling binds matching Concept images as elements (up to 4).'] : []),
            ];
            const startFrame = resolveShotStartFrameUrl(advancedShot);
            const canFilmAdvanced = (advancedFlags.isTextOnlyVideoModel || advancedSettings.videoModel === 'ltx-audio-to-video' || advancedSettings.videoModel === GEMINI_OMNI_FLASH_MODEL || Boolean(startFrame) || shotFilmsFromEndFrameOnly(advancedShot, advancedSettings) || (isRunwayVideoModel(advancedSettings.videoModel) && advancedFlags.filmsFromReferencesAlone) || Boolean(advancedShot.burstFrame?.prompt?.trim()))
                && (!advancedFlags.requiresShotAudio || Boolean(advancedShot.voiceoverUrl))
                // The same blockers as the card and Film all (a motion-control model without its reference video, #27).
                && !shotFilmingBlocker(advancedShot);
            return (
                <ShotAdvancedWindow
                    key={advancedShot.shot}
                    shot={advancedShot}
                    shotLabel={formatShotLabel(advancedShot)}
                    globalSettings={globalFilmingSettings}
                    modelOptions={FILMING_VIDEO_MODEL_OPTIONS}
                    getModelEnv={liveVideoHostEnv}
                    durationConfig={(model) => getVideoDurationConfig(model as FilmingVideoModel)}
                    runwayResolutions={(model) => (isRunwayVideoModel(model) ? runwayResolutionOptions(model) : [])}
                    autoReferences={autoReferences}
                    cameraPresets={CAMERA_MOVEMENT_PRESETS}
                    libraryImages={filmingLibraryImages}
                    libraryAudio={filmingLibraryAudio}
                    castVoices={castVoicesFor(advancedShot)}
                    preview={previewShotFilmingPrompt(advancedShot, advancedSettings)}
                    previewNotes={notes}
                    canFilm={canFilmAdvanced}
                    filmBlockedReason={canFilmAdvanced ? undefined : (filmBlockedAdvice(advancedShot) || "Can't film this shot with its current settings.")}
                    onDiscardTake={() => handleDiscardShotTake(advancedShot.shot)}
                    onDeleteShot={isShotBusyForReplace(advancedShot) ? undefined : () => { handleDeleteShot(advancedShot); }}
                    onChange={(patch) => setShotPrompts((prev) => prev.map((entry) => (entry.shot === advancedShot.shot ? { ...entry, ...patch } : entry)))}
                    onCameraPreset={(presetId) => applyShotCameraPreset(advancedShot.shot, presetId)}
                    onGenerateMotionPrompt={() => { void handleGenerateMotionPrompt(advancedShot.shot); }}
                    onRefinePrompt={(kind, instruction) => handleRefineShotPrompt(advancedShot.shot, kind, instruction)}
                    promptHintContext={{ hasDialogue: hasShotDialogue(advancedShot), dialogueLines: advancedShot.motionPrompt?.trim() ? spokenTexts(advancedShot) : undefined, characters: alignShotToConcept(advancedShot, references).characters.length, durationSeconds: Number(resolveShotFilmingSettings(advancedShot).durationSeconds) || undefined }}
                    onFilm={() => { void handleGenerateShotVideo(advancedShot.shot, { confirmUncollected: true, review: true }).catch((filmError) => reportFilmError(advancedShot.shot, filmError)); }}
                    voiceLabel={resolveShotVoiceoverVoice(advancedShot) ? describeVoice(resolveShotVoiceoverVoice(advancedShot)) : 'ElevenLabs default voice'}
                    draft={(() => { const take = shotDraftTake(advancedShot); return take ? { state: take.state, onUpscale: () => { void handleUpscaleShotDraft(advancedShot.shot); } } : undefined; })()}
                    onClose={() => setAdvancedShotNumber(null)}
                />
            );
        })()
    );
});

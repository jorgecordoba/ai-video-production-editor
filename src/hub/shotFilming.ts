import type { ShotPrompt } from '../types.ts';
import type { FilmingVideoModel } from './models.ts';
import { filmingModelFlags } from '../utils/filmingShotSettings';
import { isRunwayVideoModel } from '../services/runwayVideoModels';
import { GEMINI_OMNI_FLASH_MODEL } from '../services/geminiOmniVideo';
import { canAutoResolveFilmingMotionReference } from './contextMemory.ts';
import { shotFilmsFromEndFrameOnly } from './filming.ts';
import { resolveShotFilmingSettings } from './filmingSettings.ts';

/** What a shot is filmed with (its own settings from Advanced, else the toolbar's) and whether it has all it needs. */
export const getShotFilming = (shot: ShotPrompt) => {
    const settings = resolveShotFilmingSettings(shot);
    const videoModel = settings.videoModel as FilmingVideoModel;
    const { klingUseReferenceVideoForO3 } = settings;
    const { isTextOnlyVideoModel, requiresShotAudio, isSeedanceStoryboardPanelModel, filmsFromReferencesAlone } = filmingModelFlags(videoModel, settings);
    const storyboardReference = shot.imageUrl || shot.startFrameUrl;
    const hasImplicitMotionRef = canAutoResolveFilmingMotionReference(shot);
    const filmsFromReferences = isRunwayVideoModel(videoModel) && filmsFromReferencesAlone;
    const needsMotionRef = (
        videoModel === 'kling-v2.6-motion-control'
        || (videoModel === 'kling-o3-pro-fal' && klingUseReferenceVideoForO3)
    ) && !shot.motionReferenceUrl && !hasImplicitMotionRef;
    const supportsFrameGuides = !(isTextOnlyVideoModel || videoModel === 'ltx-audio-to-video');
    // A model that takes no frame, or that films from references alone, needs none.
    const baseFrameReady = supportsFrameGuides && !filmsFromReferences && videoModel !== GEMINI_OMNI_FLASH_MODEL
        ? Boolean(storyboardReference) || shotFilmsFromEndFrameOnly(shot, settings)
        : true;
    const audioReady = !requiresShotAudio || Boolean(shot.voiceoverUrl);
    return {
        videoModel,
        klingUseReferenceVideoForO3,
        isSeedanceStoryboardPanelModel,
        storyboardReference,
        hasImplicitMotionRef,
        supportsFrameGuides,
        isReadyToFilm: baseFrameReady && !needsMotionRef && audioReady,
    };
};

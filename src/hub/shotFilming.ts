import type { ShotPrompt } from '../types.ts';
import type { FilmingVideoModel } from './models.ts';
import { filmingModelFlags } from '../utils/filmingShotSettings';
import { videoModelSpec } from '../services/videoModels.ts';
import { canAutoResolveFilmingMotionReference } from './contextMemory.ts';
import { shotFilmsFromEndFrameOnly } from './filming.ts';
import { resolveShotFilmingSettings } from './filmingSettings.ts';

/** What a shot is filmed with (its own settings from Advanced, else the toolbar's) and whether it has all it needs. */
export const getShotFilming = (shot: ShotPrompt) => {
    const settings = resolveShotFilmingSettings(shot);
    const videoModel = settings.videoModel as FilmingVideoModel;
    const { klingUseReferenceVideoForO3 } = settings;
    const { isTextOnlyVideoModel, requiresShotAudio, isKlingFalVideoModel, isSeedanceStoryboardPanelModel, startFrameOptional, followsVideo } = filmingModelFlags(videoModel, settings);
    const storyboardReference = shot.imageUrl || shot.startFrameUrl;
    // MAGI-2 follows only the shot's own clip.
    const hasImplicitMotionRef = videoModelSpec(videoModel)?.settings !== 'magi' && canAutoResolveFilmingMotionReference(shot);
    const needsMotionRef = (
        followsVideo === 'required'
        || (followsVideo === 'when chosen' && klingUseReferenceVideoForO3)
    ) && !shot.motionReferenceUrl && !hasImplicitMotionRef;
    const supportsFrameGuides = !(isTextOnlyVideoModel || videoModelSpec(videoModel)?.settings === 'ltx-audio');
    // A model that takes no frame, or that films from references alone, needs none.
    const baseFrameReady = !startFrameOptional
        ? Boolean(storyboardReference) || shotFilmsFromEndFrameOnly(shot, settings)
        : true;
    const audioReady = !requiresShotAudio || Boolean(shot.voiceoverUrl);
    return {
        videoModel,
        klingUseReferenceVideoForO3,
        isKlingFalVideoModel,
        isSeedanceStoryboardPanelModel,
        followsVideo,
        storyboardReference,
        hasImplicitMotionRef,
        supportsFrameGuides,
        isReadyToFilm: baseFrameReady && !needsMotionRef && audioReady,
    };
};

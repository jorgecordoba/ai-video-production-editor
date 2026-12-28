import type { FilmingModelSettings } from '../utils/filmingShotSettings';
import type { ShotPrompt } from '../types';
import type { RunwayVideoModelId } from '../services/runwayVideoModels';
import type { FilmingVideoModel } from './models.ts';
import { filmingModelFlags, mergeFilmingSettings } from '../utils/filmingShotSettings';
import { estimateRunwayCost, isRunwayVideoModel, RUNWAY_DURATION_OPTIONS } from '../services/runwayVideoModels';
import {
    GEMINI_OMNI_DEFAULT_DURATION,
    GEMINI_OMNI_FLASH_MODEL,
    geminiOmniDuration,
    geminiOmniDurationOptions,
    geminiOmniPriceDate,
    geminiOmniResolutionOrDefault,
    geminiOmniUsdPerSecond,
} from '../services/geminiOmniVideo';
import { priceUpdatedText } from '../utils/providerPrices';
import { getFalVideoCatalogEntry } from '../services/falVideoCatalog';
import { DOP_ENTRY } from '../services/higgsfieldService';
import { MAGI2_DURATIONS } from '../services/magi2Editor';
import { derived } from '../state/store.ts';
import { hub } from './state.ts';
import { app } from '../app/appState.ts';
import { shotSendsEndFrame } from './filming.ts';

/** The toolbar's Filming settings: every shot's default (see utils/filmingShotSettings). */
export const getGlobalFilmingSettings = derived<FilmingModelSettings>(() => {
    const {
        videoModel,
        videoDurationSeconds,
        ltxAspectRatio,
        ltxResolution,
        ltxFps,
        ltxCameraMotion,
        ltxGenerateAudio,
        ltxAudioResolution,
        pVideoAspectRatio,
        pVideoResolution,
        pVideoFps,
        pVideoDraftMode,
        pVideoPromptUpsampling,
        klingAspectRatio,
        klingGenerateAudio,
        klingShotType,
        klingNegativePrompt,
        klingCfgScale,
        klingVoiceIdsText,
        klingMultiPromptText,
        klingBindConceptElements,
        klingUseReferenceVideoForO3,
        veoElementsText,
        veoBindConceptElements,
        runwayFilming,
        geminiOmniFilming,
    } = hub.get();
    return {
        videoModel, durationSeconds: videoDurationSeconds,
        ltxAspectRatio, ltxResolution, ltxFps, ltxCameraMotion, ltxGenerateAudio, ltxAudioResolution,
        pVideoAspectRatio, pVideoResolution, pVideoFps, pVideoDraftMode, pVideoPromptUpsampling,
        klingAspectRatio, klingGenerateAudio, klingShotType, klingNegativePrompt, klingCfgScale, klingVoiceIdsText, klingMultiPromptText, klingBindConceptElements, klingUseReferenceVideoForO3,
        veoElementsText, veoBindConceptElements,
        ...runwayFilming,
        ...geminiOmniFilming,
    };
});

export const resolveShotFilmingSettings = (shot: ShotPrompt): FilmingModelSettings => {
    const globalFilmingSettings = getGlobalFilmingSettings();
    return mergeFilmingSettings(globalFilmingSettings, shot.filmingOverride);
};

export const getFilmingModelFlags = derived(() => {
    const { videoModel } = hub.get();
    const globalFilmingSettings = getGlobalFilmingSettings();
    return filmingModelFlags(videoModel, globalFilmingSettings);
});

export const getSeedreamSize = derived(() => hub.get().imageSize === '4K' ? '4K' : '2K');

/** Cost per take for Runway models (the only ones with a price table in Filming). */
export const filmingRunwayEstimate = (model: string, filming: FilmingModelSettings, seconds: number, imageCount: number, burst: boolean) => {
    const { currentPrices } = app.get();
    void currentPrices; // prices read after the start are shown at once (#73)
    if (!isRunwayVideoModel(model)) return null;
    return estimateRunwayCost(model as RunwayVideoModelId, {
        resolution: filming.runwayResolution,
        draft: filming.runwayDraft,
        audio: !burst && filming.runwayAudio !== false,
    } as Parameters<typeof estimateRunwayCost>[1], seconds, imageCount);
};

export const filmingTakeCredits = (model: string, filming: FilmingModelSettings, seconds: number, imageCount: number, burst: boolean): number | null =>
        filmingRunwayEstimate(model, filming, seconds, imageCount, burst)?.credits ?? null;

export const filmingCostLabel = (model: string, filming: FilmingModelSettings, seconds: number, imageCount: number, burst: boolean): string | null => {
    const { currentPrices } = app.get();
    void currentPrices;
    if (model === GEMINI_OMNI_FLASH_MODEL) {
        const resolution = geminiOmniResolutionOrDefault(filming.geminiOmniResolution);
        return `about US$ ${(geminiOmniUsdPerSecond(resolution) * seconds).toFixed(2)} on your Gemini key (${seconds} s at ${resolution === '4k' ? '4K' : resolution}, Google's list price)`;
    }
    const credits = filmingTakeCredits(model, filming, seconds, imageCount, burst);
    return credits === null ? null : `about ${credits} Runway credits (~US$ ${(credits * 0.01).toFixed(2)})`;
};

/** Hover text of a filming price: whose it is and the day it was read (#73). */
export const filmingPriceTitle = (model: string, filming: FilmingModelSettings, burst: boolean): string | undefined => {
    const { currentPrices } = app.get();
    void currentPrices;
    if (model === GEMINI_OMNI_FLASH_MODEL) return `Google's list price. ${priceUpdatedText(geminiOmniPriceDate(geminiOmniResolutionOrDefault(filming.geminiOmniResolution)))}. Google bills the final amount.`;
    const estimate = filmingRunwayEstimate(model, filming, 5, 0, burst);
    return estimate?.rate.priceDate ? `Runway's list price. ${priceUpdatedText(estimate.rate.priceDate)}. Runway reports the final charge.` : undefined;
};

export const getVideoDurationConfig = (model: ReturnType<typeof hub.get>['videoModel']) => {
    const catalogEntry = getFalVideoCatalogEntry(model) || (model === 'higgsfield-dop-lite' ? DOP_ENTRY : null);
    if (catalogEntry) return { supported: !catalogEntry.noDuration, options: catalogEntry.durations, fallback: catalogEntry.defaultDuration };
    if (isRunwayVideoModel(model)) return RUNWAY_DURATION_OPTIONS[model];
    switch (model) {
        case 'magi-2':
            return { supported: true, options: MAGI2_DURATIONS, fallback: 5 };
        case 'grok-imagine-video':
            return { supported: true, options: [3, 5, 8, 10, 12, 15], fallback: 5 };
        case 'wan-2.2-i2v-fast':
            return { supported: true, options: [3, 5, 8, 10, 12], fallback: 5 };
        case 'wan-2.7-t2v-fal':
        case 'wan-2.7-i2v-fal':
            return { supported: true, options: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], fallback: 5 };
        case 'kling-v2.5-turbo-pro':
            return { supported: false, options: [5], fallback: 5 };
        case 'kling-v2.6-motion-control':
            return { supported: false, options: [5], fallback: 5 };
        case 'kling-o3-pro-fal':
        case 'kling-v3-pro-i2v-fal':
        case 'kling-v3-pro-t2v-fal':
            return { supported: true, options: [3, 5, 8, 10, 12, 15], fallback: 5 };
        case 'grok-imagine-i2v-fal':
            return { supported: true, options: [3, 5, 6, 8, 10, 12, 15], fallback: 6 };
        case 'ltx-2-fast':
            return { supported: true, options: [6, 8, 10, 12, 14, 16, 18, 20], fallback: 6 };
        case 'ltx-2.3-fast':
            return { supported: true, options: [6, 8, 10, 12, 14, 16, 18, 20], fallback: 6 };
        case 'ltx-2.3-pro':
        case 'ltx-audio-to-video':
            return { supported: true, options: [6, 8, 10], fallback: 6 };
        case 'p-video':
            return { supported: true, options: [1, 2, 3, 4, 5, 6, 8, 10], fallback: 5 };
        case 'aurora-fal':
            return { supported: false, options: [8], fallback: 8 };
        case 'veo-3.1-fast-generate-preview':
        case 'veo-3.1-generate-preview':
        case 'seedance-1.5-pro':
            return { supported: false, options: [5], fallback: 5 };
        case 'gemini-omni-1.2-flash':
            // Up to 15 s; the request drops to 10 s when the shot sends an end frame.
            return { supported: true, options: geminiOmniDurationOptions(false), fallback: GEMINI_OMNI_DEFAULT_DURATION };
        case 'seedance-2.0-fal':
        case 'seedance-2.0-omni-fal':
            return { supported: true, options: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], fallback: 10 };
        case 'seedance-2.5-t2v-fal':
        case 'seedance-2.5-i2v-fal':
        case 'seedance-2.5-omni-fal':
            return { supported: true, options: Array.from({ length: 27 }, (_, index) => index + 4), fallback: 10 };
        case 'pixverse-c1-reference-fal':
            return { supported: true, options: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], fallback: 5 };
        case 'minimax-h3-reference-fal':
            return { supported: true, options: [5, 6, 8, 10], fallback: 5 };
        default:
            return { supported: false, options: [5], fallback: 5 };
    }
};

export const resolveVideoDurationSeconds = (model: ReturnType<typeof hub.get>['videoModel'], requested: number) => {
    const config = getVideoDurationConfig(model);
    if (!config.supported) return config.fallback;
    return config.options.reduce((closest, value) => (
        Math.abs(value - requested) < Math.abs(closest - requested) ? value : closest
    ), config.options[0]);
};

/**
 * The length a shot's take runs: the model's nearest duration, and for Gemini Omni Flash at most
 * 10 s between a start and an end frame (#22). The review, the batch summary, the take record and
 * the request all use this.
 */
export const shotFilmingDurationSeconds = (shot: ShotPrompt, settings: FilmingModelSettings, requested: number) => {
    const model = settings.videoModel as FilmingVideoModel;
    const seconds = resolveVideoDurationSeconds(model, requested);
    return model === GEMINI_OMNI_FLASH_MODEL ? geminiOmniDuration(seconds, shotSendsEndFrame(shot, settings)) : seconds;
};

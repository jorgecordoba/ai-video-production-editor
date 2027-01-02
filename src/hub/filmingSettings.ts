import type { FilmingModelSettings } from '../utils/filmingShotSettings';
import type { ShotPrompt } from '../types';
import type { RunwayVideoModelId } from '../services/runwayVideoModels';
import type { FilmingVideoModel } from './models.ts';
import { filmingModelFlags, mergeFilmingSettings } from '../utils/filmingShotSettings';
import { estimateRunwayCost, isRunwayVideoModel, RUNWAY_DURATION_OPTIONS } from '../services/runwayVideoModels';
import {
    GEMINI_OMNI_FLASH_MODEL,
    geminiOmniDuration,
    geminiOmniPriceDate,
    geminiOmniResolutionOrDefault,
    geminiOmniUsdPerSecond,
} from '../services/geminiOmniVideo';
import { priceUpdatedText } from '../utils/providerPrices';
import { billsClip, videoLength, videoModelSpec, type Take } from '../services/videoModels';
import { videoTakeRate } from '../services/higgsfieldVideoModels.ts';
import { takeFollows, takePrice, type TakePrice } from '../utils/takePrice.ts';
import { rateTitle } from '../utils/generationPricing';
import { getListRates } from '../app/effectiveCostRates.ts';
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
        ltxAspectRatio, ltxResolution, ltxFps, ltxCameraMotion, ltxGenerateAudio,
        pVideoAspectRatio, pVideoResolution, pVideoFps, pVideoDraftMode, pVideoPromptUpsampling,
        klingAspectRatio, klingGenerateAudio, klingShotType, klingNegativePrompt, klingCfgScale, klingMultiPromptText, klingBindConceptElements, klingUseReferenceVideoForO3,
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

/** The list price of a model that bills by the second. Only its own rate: the one of another model would be a wrong price. */
const listRate = (model: string, take?: Take) => {
    const { apiKeysRevision } = app.get();
    void apiKeysRevision; // the keys and the host chosen in Settings decide who films it
    const spec = videoModelSpec(model);
    const own = spec && videoTakeRate(spec, take);
    const rate = own && getListRates().find(({ id }) => id === own.id);
    return rate && rate.kind === 'video' && rate.unitLabel === 'second' && rate.unitCost > 0 ? rate : null;
};

/** The files of a shot that can decide how long its take is. Seconds: undefined when nobody measured them. */
export type TakeFiles = { hasAudio?: boolean; audioSeconds?: number; videoSeconds?: number; /** A model with its own price for it follows a clip. */ hasClip?: boolean; /** Something to hear goes too, whatever decides the length. */ sendsAudio?: boolean };

/** The resolution of the models that let it be chosen here. */
const chosenResolution = (model: string, filming: FilmingModelSettings): string | undefined => {
    const group = videoModelSpec(model)?.settings;
    return group === 'ltx-2.3-fast' || group === 'ltx-2.3-pro' ? filming.ltxResolution : group === 'p-video' ? filming.pVideoResolution : undefined;
};

/** What decides the length of a take in place of the chosen one, and that length when it is known. */
export const filmingTakeLength = (model: string, seconds: number, files: TakeFiles = {}) => {
    const follows = takeFollows(videoModelSpec(model), Boolean(files.hasAudio));
    const measured = follows === 'audio' ? files.audioSeconds : files.videoSeconds;
    return { follows, seconds: !follows ? seconds : measured && Number.isFinite(measured) && measured > 0 ? measured : null };
};

/** What `filmShot` asks for: a burst and PixVerse C1 are filmed without sound, and Kling as chosen. */
const isSilent = (model: string, filming: FilmingModelSettings, burst: boolean): boolean => {
    const group = videoModelSpec(model)?.settings;
    return burst || group === 'pixverse' || ((group === 'kling-o3' || group === 'kling-v3') && !filming.klingGenerateAudio);
};

const filmingListPrice = (model: string, filming: FilmingModelSettings, seconds: number, files?: TakeFiles, images = 0, burst = false): TakePrice | null => {
    const withClip = billsClip(videoModelSpec(model)) && Boolean(files?.hasClip);
    const rate = listRate(model, { seconds, silent: isSilent(model, filming, burst), withClip, withAudio: files?.sendsAudio || (files?.hasAudio && Boolean(videoModelSpec(model)?.audio)) });
    return rate && takePrice({ spec: videoModelSpec(model), usdPerSecond: rate.unitCost, resolution: chosenResolution(model, filming), images, clipSeconds: withClip ? files?.videoSeconds ?? null : undefined, ...filmingTakeLength(model, seconds, files) });
};

/** What a take costs in US$, or null: Runway bills credits, Auto picks its model when the shot is filmed, and of some takes only a part is known. */
export const filmingTakeUsd = (model: string, filming: FilmingModelSettings, seconds: number, files?: TakeFiles, images = 0, burst = false): number | null => {
    if (model === GEMINI_OMNI_FLASH_MODEL) return geminiOmniUsdPerSecond(geminiOmniResolutionOrDefault(filming.geminiOmniResolution)) * seconds;
    return filmingListPrice(model, filming, seconds, files, images, burst)?.usd ?? null;
};

export const filmingCostLabel = (model: string, filming: FilmingModelSettings, seconds: number, imageCount: number, burst: boolean, files?: TakeFiles): string | null => {
    const { currentPrices } = app.get();
    void currentPrices;
    if (model === GEMINI_OMNI_FLASH_MODEL) {
        const resolution = geminiOmniResolutionOrDefault(filming.geminiOmniResolution);
        return `about US$ ${(geminiOmniUsdPerSecond(resolution) * seconds).toFixed(2)} on your Gemini key (${seconds} s at ${resolution === '4k' ? '4K' : resolution}, Google's list price)`;
    }
    const credits = filmingTakeCredits(model, filming, seconds, imageCount, burst);
    const listed = credits === null ? filmingListPrice(model, filming, seconds, files, imageCount, burst) : null;
    if (listed) return listed.text;
    return credits === null ? null : `about ${credits} Runway credits (~US$ ${(credits * 0.01).toFixed(2)})`;
};

/** Hover text of a filming price: whose it is and the day it was read (#73). */
export const filmingPriceTitle = (model: string, filming: FilmingModelSettings, burst: boolean): string | undefined => {
    const { currentPrices } = app.get();
    void currentPrices;
    if (model === GEMINI_OMNI_FLASH_MODEL) return `Google's list price. ${priceUpdatedText(geminiOmniPriceDate(geminiOmniResolutionOrDefault(filming.geminiOmniResolution)))}. Google bills the final amount.`;
    const estimate = filmingRunwayEstimate(model, filming, 5, 0, burst);
    return estimate?.rate.priceDate ? `Runway's list price. ${priceUpdatedText(estimate.rate.priceDate)}. Runway reports the final charge.` : rateTitle(listRate(model, { silent: isSilent(model, filming, burst) }));
};

export const getVideoDurationConfig = (model: ReturnType<typeof hub.get>['videoModel']) => {
    if (isRunwayVideoModel(model)) return RUNWAY_DURATION_OPTIONS[model];
    const spec = videoModelSpec(model);
    // Gemini Omni Flash: up to 15 s; the request drops to 10 s when the shot sends an end frame.
    return spec ? videoLength(spec) : { supported: false, options: [5], fallback: 5 };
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

/** What a take costs with the other models of Filming, and taking one of them (#285). */
import type { PriceOption, PriceOptions } from '../utils/cheaperModels.ts';
import type { FilmingModelSettings, ShotFilmingOverride } from '../utils/filmingShotSettings';
import type { FilmingVideoModel } from './models.ts';
import type { ReviewedTake } from '../utils/filmingReview';
import { geminiOmniResolutionOrDefault } from '../services/geminiOmniVideo';
import { liveVideoHostEnv } from '../services/modelAvailability';
import { videoPriceOptions, type VideoPriceSettings, type VideoTake } from '../services/videoPriceOptions.ts';
import { pickVideoAspect, videoModelSpec } from '../services/videoModels';
import { resolveModelAspectRatio } from './models.ts';
import { pruneFilmingOverride } from '../utils/filmingShotSettings';
import { getListRates } from '../app/effectiveCostRates.ts';
import { app } from '../app/appState.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getGlobalFilmingSettings } from './filmingSettings.ts';
import { handleGenerateShotVideo } from './filmShot.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from './models.ts';
import { reportFilmError } from './status.ts';
import { isShotBeingFilmed } from './paidWork.ts';
import { shotsAskedAgain } from './reviewGate.ts';
import { hub } from './state.ts';
import { resolveFilmingDeliveryAspectRatio, resolveShotEffectiveAspectRatio } from './prompts/shotPromptText.ts';
import { resolveShotFilmingSettings } from './filmingSettings.ts';
import type { AspectRatioOption } from './types.ts';

/** What `filmShot` sends for each family of models. */
const priceSettings = (filming: FilmingModelSettings, hasAudio: boolean): VideoPriceSettings => ({
    resolutionOf: (group) => (group?.startsWith('ltx-2.3') ? filming.ltxResolution : group === 'p-video' ? filming.pVideoResolution : undefined),
    soundOf: (group) => (!group || group === 'magi' ? undefined
        : group === 'kling-o3' || group === 'kling-v3' ? filming.klingGenerateAudio
        : group === 'ltx-2.3-pro' ? filming.ltxGenerateAudio
        : group === 'seedance-omni' ? hasAudio : group !== 'pixverse' && group !== 'p-video' ? true : group === 'p-video' ? undefined : false),
    omniResolution: geminiOmniResolutionOrDefault(filming.geminiOmniResolution),
    followsChosenClip: filming.klingUseReferenceVideoForO3,
    runway: { resolution: filming.runwayResolution, draft: filming.runwayDraft, audio: filming.runwayAudio !== false },
});

/** The families that have a ratio of their own: they get the one of the take, and not one left from another day. */
const RATIO_SETTINGS = { 'kling-o3': 'klingAspectRatio', 'kling-v3': 'klingAspectRatio', 'ltx-2.3-fast': 'ltxAspectRatio', 'ltx-2.3-pro': 'ltxAspectRatio', 'p-video': 'pVideoAspectRatio', 'gemini-omni': 'geminiOmniAspectRatio' } as const;
/** The ratio that a take has with this model: some make 21:9, and the others 16:9. */
const ratioOfTake = (model: string, wanted: string): string => {
    const spec = videoModelSpec(model);
    const isWide = wanted === '21:9' && spec && !(spec.settings && spec.settings in RATIO_SETTINGS) && pickVideoAspect(spec, wanted) === '21:9';
    return isWide ? wanted : resolveModelAspectRatio(wanted as AspectRatioOption);
};

/** `excludedUrls`: the references left out in the review. */
export const pricesOfTake = ({ model, filming, seconds, images, files, hasClip, isBurst, audioUrls, aspectRatio }: ReviewedTake, excludedUrls: readonly string[] = []): PriceOptions => {
    const { apiKeysRevision, currentPrices } = app.get();
    void apiKeysRevision;
    void currentPrices;
    const take: VideoTake = {
        hasStart: images.some(({ kind }) => kind === 'start'), hasEnd: images.some(({ kind }) => kind === 'end'),
        references: images.filter(({ kind, url }) => kind === 'reference' && !excludedUrls.includes(url)).length,
        hasAudio: files.hasAudio && Boolean(videoModelSpec(model)?.audio), audioSeconds: files.audioSeconds ?? null, audioClips: audioUrls.filter((url) => !excludedUrls.includes(url)).length,
        hasClip, clipSeconds: files.videoSeconds ?? null, isBurst, aspectRatio: ratioOfTake(model, aspectRatio), seconds,
    };
    // The ratio of these has no 21:9 in the settings of Filming.
    const entries = take.aspectRatio === '21:9' ? FILMING_VIDEO_MODEL_OPTIONS.filter(({ id }) => !((videoModelSpec(id)?.settings ?? '') in RATIO_SETTINGS)) : FILMING_VIDEO_MODEL_OPTIONS;
    return videoPriceOptions(model, entries, take, priceSettings(filming, Boolean(files.hasAudio)), liveVideoHostEnv(), getListRates());
};

const getBarRatio = (): string => resolveFilmingDeliveryAspectRatio(getGlobalFilmingSettings()) || hub.get().referenceAspectRatio;

/** A take like the ones of the bar: from a start frame, or from the text when its model takes no frame. */
export const getBarPrices = (): PriceOptions => {
    const { videoModel, videoDurationSeconds } = hub.get();
    const spec = videoModelSpec(videoModel);
    const modes = spec?.modes ?? ['i2v'];
    const kind = spec?.filmingStart === 'none' || modes.every((mode) => mode === 't2v') ? [] : modes.includes('i2v') ? [{ kind: 'start', url: '' }] : [{ kind: 'reference', url: '' }];
    return pricesOfTake({
        model: videoModel, filming: getGlobalFilmingSettings(), seconds: Number(videoDurationSeconds) || 5, images: kind, files: { hasAudio: spec?.audio === 'required' },
        hasClip: spec?.video === 'required', isBurst: false, audioUrls: [], aspectRatio: getBarRatio(),
    });
};

const settingsOf = ({ id, runway }: PriceOption, aspectRatio: string): ShotFilmingOverride => {
    const group = videoModelSpec(id)?.settings;
    const ratio = runway ? 'runwayAspectRatio' : group && group in RATIO_SETTINGS ? RATIO_SETTINGS[group as keyof typeof RATIO_SETTINGS] : null;
    return { videoModel: id, ...(runway ? { runwayResolution: runway.resolution, runwayImageMode: runway.imageMode } : {}), ...(ratio ? { [ratio]: resolveModelAspectRatio(aspectRatio as AspectRatioOption) } : {}) };
};

/** Every shot without a model of its own. Gives the way back. */
export const takeModelForAll = (option: PriceOption): (() => void) => {
    const { videoModel, runwayFilming, geminiOmniFilming, klingAspectRatio, ltxAspectRatio, pVideoAspectRatio } = hub.now();
    const { runwayResolution, runwayImageMode, runwayAspectRatio, geminiOmniAspectRatio, ...own } = settingsOf(option, getBarRatio()) as Partial<FilmingModelSettings>;
    hub.patch({
        ...own, videoModel: option.id as FilmingVideoModel,
        ...(option.runway ? { runwayFilming: { ...runwayFilming, runwayResolution: runwayResolution!, runwayImageMode: runwayImageMode!, runwayAspectRatio: runwayAspectRatio! } } : {}),
        ...(geminiOmniAspectRatio ? { geminiOmniFilming: { ...geminiOmniFilming, geminiOmniAspectRatio } } : {}),
    });
    return () => hub.patch({ videoModel, runwayFilming, geminiOmniFilming, klingAspectRatio, ltxAspectRatio, pVideoAspectRatio });
};

/** One shot, whose review was closed with a no: asked again with the other model, its text and its price, also in a project that asks no more. Nothing is paid before. */
export const reviewWithModel = async (shotNumber: number, option: PriceOption): Promise<void> => {
    if (isShotBeingFilmed(shotNumber)) shotsAskedAgain.add(shotNumber);
    const base = getGlobalFilmingSettings();
    const { isCurrent } = getSessionWriters();
    getSessionWriters().setShotPrompts((prev) => prev.map((shot) => (shot.shot === shotNumber ? { ...shot, filmingOverride: pruneFilmingOverride(base, { ...shot.filmingOverride, ...settingsOf(option, resolveFilmingDeliveryAspectRatio(resolveShotFilmingSettings(shot)) || resolveShotEffectiveAspectRatio(shot)) }) } : shot)));
    for (let wait = 0; wait < 200 && isShotBeingFilmed(shotNumber); wait += 1) await new Promise((resolve) => { setTimeout(resolve, 20); });
    shotsAskedAgain.delete(shotNumber);
    if (isShotBeingFilmed(shotNumber) || !isCurrent() || !projectStore.get().shotPrompts.some(({ shot }) => shot === shotNumber)) return;
    await handleGenerateShotVideo(shotNumber, { confirmUncollected: true, review: 'always' }).catch((error) => reportFilmError(shotNumber, error));
};

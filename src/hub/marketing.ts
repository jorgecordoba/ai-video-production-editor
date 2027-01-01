import type { ExtraAsset, MediaItem } from '../types';
import type { MarketingReference } from '../utils/marketingImageInputs';
import type { AspectRatioOption } from './types.ts';
import type { MarketingImageModel } from './models.ts';
import { getLocalModel } from '../services/localModelService';
import { marketingAspect, marketingImageSize, marketingInputs, marketingSizeLabel } from '../utils/marketingImageInputs';
import { buildExtraAssetPrompt } from '../data/extraAssetTypes';
import { cleanReviewText, directImageRequest } from '../utils/directImageReview';
import { imagePrice } from '../utils/imagePrices';
import { resolveImageModelHost } from '../utils/imageModelHosts';
import { liveImageModelEnv } from '../services/modelAvailability';
import { projectStore, setStoryBible } from '../project/session.ts';
import { rememberStart } from '../state/store.ts';
import { imageLoader, reviewDirectImage, runPaidImages } from './paidImages.ts';
import { assertImageModelCanRun, isLocalImageModel, MARKETING_MODEL_LABELS } from './models.ts';
import { convertBlobUrlToDataUrl, cropImageToAspectRatio } from './images.ts';
import { hub } from './state.ts';
import { pushUiStatus } from './status.ts';
import { generateImage } from '../services/imageGenerationDispatch.ts';
import { isRunwayImageModel } from '../services/runwayImageRequest.ts';
import { isHiggsfieldTextOnlyModel } from '../services/higgsfieldService.ts';
import { LOCAL_START_IMAGE_STRENGTH } from './editModels.ts';

/** The project images a marketing asset can use: up to three characters, one location and one shot. */
export const marketingReferences = (asset: ExtraAsset): MarketingReference[] => {
    const { references, shotPrompts } = projectStore.get();
    const linkedRefs = asset.linkedConceptIds?.length
        ? references.filter(ref => asset.linkedConceptIds?.includes(ref.id))
        : references;
    const linkedShots = asset.linkedShotNumbers?.length
        ? shotPrompts.filter(shot => asset.linkedShotNumbers?.includes(shot.shot))
        : shotPrompts;
    return [
        ...linkedRefs.filter(ref => ref.type === 'character' && ref.imageUrl).slice(0, 3).map(ref => ({ role: 'character' as const, url: ref.imageUrl!, name: ref.name })),
        ...linkedRefs.filter(ref => ref.type === 'environment' && ref.imageUrl).slice(0, 1).map(ref => ({ role: 'environment' as const, url: ref.imageUrl!, name: ref.name })),
        ...linkedShots.filter(shot => shot.imageUrl).slice(0, 1).map(shot => ({ role: 'shot' as const, url: shot.imageUrl!, name: `Shot ${shot.shot}${shot.description ? `: ${shot.description}` : ''}` })),
    ];
};

/** What a marketing image will send, and the render of what was approved (#38). */
export const planMarketingImage = (asset: ExtraAsset) => {
    const { marketingImageModel, imageSize } = hub.get();
    const { storyBible, references } = projectStore.get();
    const asStarted = rememberStart();
    const model = marketingImageModel;
    const modelLabel = MARKETING_MODEL_LABELS[model] || model;
    assertImageModelCanRun(model, modelLabel);
    const localCanEdit = isLocalImageModel(model) && (model === 'draw-things' || Boolean(getLocalModel(model)?.workflows.edit));
    const inputs = marketingInputs(model, asset.imageUrl || undefined, marketingReferences(asset), { localCanEdit });
    const promptFor = (excluded: readonly string[]) => buildExtraAssetPrompt(asset, {
        projectTitle: storyBible.title,
        logline: storyBible.logline,
        style: storyBible.selectedStyle,
        linkedCharacterNames: references
            .filter(r => asset.linkedConceptIds?.includes(r.id) && !(r.imageUrl && excluded.includes(r.imageUrl)))
            .map(r => r.name),
    });
    const aspect = marketingAspect(model, asset.aspectRatio);
    const aspectRatio = aspect.sent as AspectRatioOption;
    const size = marketingImageSize(model, imageSize);
    const request = directImageRequest({
        subject: `Marketing · ${asset.name || 'Asset'}`,
        requestedModel: model,
        model,
        modelLabel,
        aspectRatio,
        imageSize: marketingSizeLabel(model, size),
        images: inputs.images.map((image) => ({
            url: image.url,
            kind: image.fixed ? 'composition' as const : 'reference' as const,
            label: cleanReviewText(image.label),
            purpose: image.purpose,
            source: image.source,
        })),
        sentFor: inputs.sentFor,
        textFor: (excluded) => inputs.textFor(promptFor(excluded), excluded),
        priceFor: (sentCount) => imagePrice(model, {
            imageSize: size,
            aspectRatio,
            images: sentCount,
            host: resolveImageModelHost(model, liveImageModelEnv()).host,
        }),
        problemFor: inputs.problemFor,
        notes: !aspect.crop ? [] : [aspect.sent === aspect.wanted
            ? `This model picks the format itself; the app crops the image to ${aspect.wanted}.`
            : `This model does not make ${aspect.wanted}: it makes ${aspect.sent}, and the app crops the image to ${aspect.wanted}.`],
        ownText: "The asset's own prompt",
    });
    return {
        request,
        render: async (approved: { text: string; excluded: string[] }) => {
            const loadImage = asStarted(() => imageLoader());
            const { base, refs } = inputs.pick(approved.excluded);
            const loaded = await Promise.all(refs.map((ref) => loadImage(ref.url)));
            const baseImage = base ? await loadImage(base) : undefined;
            const image = await asStarted(() => renderMarketingImage(model, approved.text, aspectRatio, baseImage, loaded));
            const url = aspect.crop ? await cropImageToAspectRatio(image.url, aspect.crop) : image.url;
            return { ...image, url: await convertBlobUrlToDataUrl(url) };
        },
    };
};

export const handleGenerateMarketingAsset = async (assetId: string) => {
    const { storyBible } = projectStore.get();
    const asStarted = rememberStart();
    await runPaidImages(`marketing:${assetId}`, async (sameProject) => {
        const asset = storyBible.extraAssets?.assets.find((item) => item.id === assetId);
        if (!asset) return;
        // On the latest assets: another one may finish, or be edited, while this one renders.
        const patch = (update: (current: ExtraAsset) => Partial<ExtraAsset>) => {
            if (!sameProject()) return;
            setStoryBible((prev) => (prev.extraAssets ? {
                ...prev,
                extraAssets: { ...prev.extraAssets, assets: prev.extraAssets.assets.map((item) => (item.id === assetId ? { ...item, ...update(item) } : item)) },
            } : prev));
        };
        const plan = asStarted(() => planMarketingImage(asset));
        patch(() => ({ isGenerating: true }));
        try {
            const approved = await asStarted(() => reviewDirectImage(plan.request));
            if (!approved) return;
            const image = await plan.render(approved);
            if (!sameProject()) {
                pushUiStatus(`The image for ${cleanReviewText(asset.name) || 'the asset'} was made after another project was opened, so it was not added here.`);
                return;
            }
            patch((current) => {
                const versions = [...(current.imageVersions || []), image.url];
                return { imageUrl: image.url, imageVersions: versions, selectedVersionIndex: versions.length - 1 };
            });
        } finally {
            patch(() => ({ isGenerating: false }));
        }
    });
};

export const renderMarketingImage = async (
    model: MarketingImageModel,
    text: string,
    aspectRatio: AspectRatioOption,
    base: { base64: string; mimeType: string } | undefined,
    refs: { base64: string; mimeType: string }[],
): Promise<MediaItem> => {
    const { imageSize } = hub.get();
    // Never another paid model instead of the picked one (#32).
    if (isRunwayImageModel(model) || isHiggsfieldTextOnlyModel(model)) throw new Error(`${MARKETING_MODEL_LABELS[model] || model} cannot make marketing images here. Pick another model. Nothing was sent.`);
    const references = base ? [base, ...refs] : refs;
    return generateImage({
        // Here GPT Image 2 also works from the text alone.
        model: model === 'gpt-image-2-fal' && references.length === 0 ? 'gpt-image-2-fal-t2i' : model,
        prompt: text,
        aspectRatio, // already one this model makes (marketingAspect)
        size: marketingImageSize(model, imageSize),
        references,
        strength: LOCAL_START_IMAGE_STRENGTH,
    });
};

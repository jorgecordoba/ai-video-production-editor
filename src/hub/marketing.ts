import type { ExtraAsset, MediaItem } from '../types';
import type { MarketingReference } from '../utils/marketingImageInputs';
import type { AspectRatioOption } from './types.ts';
import type { MarketingImageModel, ModelAspectRatio } from './models.ts';
import { getLocalModel } from '../services/localModelService';
import { marketingAspect, marketingImageSize, marketingInputs, marketingSizeLabel } from '../utils/marketingImageInputs';
import { buildExtraAssetPrompt } from '../data/extraAssetTypes';
import { cleanReviewText, directImageRequest } from '../utils/directImageReview';
import { imagePrice } from '../utils/imagePrices';
import { resolveImageModelHost } from '../utils/imageModelHosts';
import { liveImageModelEnv } from '../services/modelAvailability';
import {
    editImageWithFireRed,
    editImageWithQwen,
    generateImageWithFlux,
    generateImageWithFlux2Turbo,
    generateImageWithFluxKlein,
    generateImageWithGemini3ProReplicateOnly,
    generateImageWithGptImage15,
    generateImageWithNanoBananaPro,
    generateImageWithQwenImage,
    generateImageWithSeedream,
    generateImageWithSeedreamReferences,
    generateImageWithWan27ImagePro,
    generateImageWithZImage,
    generateImageWithZTurbo,
} from '../services/replicateService';
import {
    GEMINI_NANO_BANANA_21_IMAGE_MODEL,
    GEMINI_NANO_BANANA_3_IMAGE_MODEL,
    generateImageWithGemini3Pro,
    generateImageWithImagen,
    generateImageWithNano,
    generateImageWithReferences,
} from '../services/geminiService';
import { isReplicateGoogleProvider } from '../services/googleModelProvider';
import { generateImageWithGrok } from '../services/xaiService';
import {
    editImageWithFalFlux3,
    editImageWithFalGptImage2,
    editImageWithFalKrea3,
    editImageWithFalNanoBanana2,
    editImageWithFalSeedreamV5Pro,
    editImageWithFalWanV27Pro,
    generateImageWithFalFlux3,
    generateImageWithFalGptImage2,
    generateImageWithFalGrokImagine,
    generateImageWithFalIdeogramV4,
    generateImageWithFalKrea2,
    generateImageWithFalKrea3,
    generateImageWithFalNanoBanana2,
    generateImageWithFalQwenImageMax,
    generateImageWithFalSeedreamV5Lite,
    generateImageWithFalSeedreamV5Pro,
    generateImageWithFalWanV27Pro,
    toFlux3Options,
} from '../services/falAiService';
import { projectStore, setStoryBible } from '../project/session.ts';
import { rememberStart } from '../state/store.ts';
import { imageLoader, reviewDirectImage, runPaidImages } from './paidImages.ts';
import { assertImageModelCanRun, isLocalImageModel, MARKETING_MODEL_LABELS, seedreamVersionOf } from './models.ts';
import { convertBlobUrlToDataUrl, cropImageToAspectRatio } from './images.ts';
import { hub } from './state.ts';
import { pushUiStatus } from './status.ts';
import { generateWithLocalImageModel, renderMachgenImage, renderQwenImage21 } from './editModels.ts';
import { editMultiAngleImages } from './referenceRender.ts';
import { getSeedreamSize } from './filmingSettings.ts';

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
    const seedreamSize = getSeedreamSize();
    const asStarted = rememberStart();
    const modelAspectRatio = aspectRatio as ModelAspectRatio; // already one this model makes (marketingAspect)

    if (model === 'nano-banana-pro') {
        return generateImageWithNanoBananaPro(text, modelAspectRatio, marketingImageSize(model, imageSize), refs);
    }

    if (model === 'imagen') {
        return generateImageWithImagen(text, modelAspectRatio);
    }

    if (model === 'gemini-pro') {
        if (isReplicateGoogleProvider()) {
            return generateImageWithGemini3ProReplicateOnly(text, modelAspectRatio, imageSize, refs);
        }
        if (refs.length > 0) {
            return generateImageWithReferences(
                text,
                refs,
                undefined,
                'gemini-3-pro-image',
                { aspectRatio: modelAspectRatio, imageSize }
            );
        }
        return generateImageWithGemini3Pro(text, modelAspectRatio, imageSize);
    }

    if (model === 'grok-image') {
        return generateImageWithGrok(text);
    }

    if (model === 'grok-image-fal') {
        return generateImageWithFalGrokImagine(text, { aspectRatio: modelAspectRatio });
    }

    if (model === 'wan-2.7-image-pro') {
        return generateImageWithWan27ImagePro(
            text,
            modelAspectRatio,
            imageSize,
            refs.length > 0 ? refs : undefined
        );
    }

    if (model === 'wan-2.7-pro-fal') {
        if (refs.length > 0) {
            const edited = await editImageWithFalWanV27Pro(text, refs.slice(0, 4), {
                aspectRatio: modelAspectRatio,
                numOutputs: 1,
            });
            if (!edited.length) {
                throw new Error('FAL WAN 2.7 Pro Edit returned no images.');
            }
            return edited[0];
        }
        return generateImageWithFalWanV27Pro(text, { aspectRatio: modelAspectRatio });
    }

    if (model === 'nano-banana-2-fal' || model === 'nano-banana-21-fal') {
        const version = model === 'nano-banana-21-fal' ? '2.1' : '2';
        if (refs.length > 0) {
            const edited = await editImageWithFalNanoBanana2(text, refs, {
                aspectRatio: modelAspectRatio,
                resolution: imageSize,
                numOutputs: 1,
                version,
            });
            if (!edited.length) {
                throw new Error(`FAL Nano Banana ${version} Edit returned no images.`);
            }
            return edited[0];
        }
        return generateImageWithFalNanoBanana2(text, {
            aspectRatio: modelAspectRatio,
            resolution: imageSize,
            version,
        });
    }

    if (model === 'firered') {
        const fireRedInputs = base
            ? [base, ...refs]
            : refs;
        if (fireRedInputs.length === 0) {
            throw new Error('FireRed Edit requires a base image or at least one linked reference image.');
        }
        return editImageWithFireRed(text, fireRedInputs, { aspectRatio: modelAspectRatio });
    }

    if (model === 'z-image') {
        return generateImageWithZImage(text, modelAspectRatio);
    }

    if (model === 'qwen-image-21-fal') {
        return asStarted(() => renderQwenImage21(text, refs, modelAspectRatio));
    }

    if (model === 'machgen-flux2-dev' || model === 'machgen-hidream-o1') {
        return asStarted(() => renderMachgenImage(model, text, refs, modelAspectRatio));
    }

    if (isLocalImageModel(model)) {
        const baseRef = base ? [base] : [];
        return asStarted(() => generateWithLocalImageModel(model, text, modelAspectRatio, baseRef));
    }

    if (model === 'nano' || model === 'nano-21' || model === 'nano-3') {
        const nanoModel = model === 'nano-3' ? GEMINI_NANO_BANANA_3_IMAGE_MODEL : model === 'nano-21' ? GEMINI_NANO_BANANA_21_IMAGE_MODEL : 'gemini-3.1-flash-image';
        if (refs.length > 0) {
            return generateImageWithReferences(
                text,
                refs,
                undefined,
                nanoModel,
                { aspectRatio: modelAspectRatio, imageSize }
            );
        }
        return generateImageWithNano(text, { aspectRatio: modelAspectRatio, imageSize, model: nanoModel });
    }

    if (model === 'qwen-2512') {
        const baseImage = base;
        return generateImageWithQwenImage(text, modelAspectRatio, baseImage);
    }

    if (model === 'qwen-max-fal') {
        return generateImageWithFalQwenImageMax(text, { aspectRatio: modelAspectRatio });
    }

    if (model === 'qwen-multiangle') {
        if (!base) {
            throw new Error('Qwen Multi-Angle requires a base image. Upload an image first.');
        }
        const baseImage = base;
        const images = await asStarted(() => editMultiAngleImages(text, baseImage, { useFal: false, numOutputs: 1 }));
        return images[0];
    }

    if (model === 'qwen-multiangle-fal') {
        if (!base) {
            throw new Error('Qwen Image Max Edit (FAL) requires a base image. Upload an image first.');
        }
        const baseImage = base;
        const images = await asStarted(() => editMultiAngleImages(text, baseImage, { useFal: true, numOutputs: 1 }));
        return images[0];
    }

    if (model === 'qwen') {
        if (!base) {
            throw new Error('Qwen 2511 requires a base image. Upload an image first.');
        }
        const baseImage = base;
        return editImageWithQwen(text, baseImage, { aspectRatio: modelAspectRatio });
    }

    if (model === 'z-turbo') {
        return generateImageWithZTurbo(text, modelAspectRatio);
    }

    if (model === 'flux') {
        return generateImageWithFlux(text, modelAspectRatio);
    }

    if (model === 'flux-klein') {
        const baseImage = base;
        return generateImageWithFluxKlein(text, modelAspectRatio, baseImage);
    }

    if (model === 'flux-2-turbo') {
        const baseImage = base;
        return generateImageWithFlux2Turbo(text, modelAspectRatio, baseImage);
    }

    if (model === 'gpt-image-1.5') {
        return generateImageWithGptImage15(text, modelAspectRatio);
    }

    if (model === 'seedream-v5-lite-fal') {
        return generateImageWithFalSeedreamV5Lite(text, { aspectRatio: modelAspectRatio });
    }

    if (model === 'seedream') {
        if (refs.length > 0) {
            return generateImageWithSeedreamReferences(text, refs, modelAspectRatio, seedreamSize);
        }
        return generateImageWithSeedream(text, modelAspectRatio, seedreamSize);
    }

    if (model === 'gpt-image-2-fal' || model === 'gpt-image-2-fal-t2i') {
        if (model === 'gpt-image-2-fal' && refs.length > 0) {
            const edited = await editImageWithFalGptImage2(text, refs.slice(0, 4), {
                aspectRatio: modelAspectRatio,
                numOutputs: 1,
                quality: 'high',
                outputFormat: 'png',
            });
            if (!edited.length) {
                throw new Error('FAL GPT Image 2 Edit returned no images.');
            }
            return edited[0];
        }
        return generateImageWithFalGptImage2(text, {
            aspectRatio: modelAspectRatio,
            numOutputs: 1,
            quality: 'high',
            outputFormat: 'png',
        });
    }

    if (model === 'seedream-v5-pro-fal' || model === 'seedream-v5-pro-edit-fal' || model === 'seedream-v55-fal' || model === 'seedream-v55-edit-fal') {
        if ((model === 'seedream-v5-pro-edit-fal' || model === 'seedream-v55-edit-fal') && refs.length > 0) {
            const edited = await editImageWithFalSeedreamV5Pro(text, refs.slice(0, 10), { version: seedreamVersionOf(model), aspectRatio: modelAspectRatio, numOutputs: 1, outputFormat: 'png' });
            if (!edited.length) {
                throw new Error('Seedream Edit returned no images.');
            }
            return edited[0];
        }
        return generateImageWithFalSeedreamV5Pro(text, { version: seedreamVersionOf(model), aspectRatio: modelAspectRatio, resolution: imageSize === '1K' ? '1K' : '2K', outputFormat: 'png' });
    }

    if (model === 'krea-2-large-fal' || model === 'krea-2-turbo-fal') {
        return generateImageWithFalKrea2(text, {
            variant: model === 'krea-2-large-fal' ? 'large' : 'turbo',
            aspectRatio: modelAspectRatio === '3:4' ? '4:5' : modelAspectRatio,
            styleReferences: model === 'krea-2-large-fal' && refs.length > 0 ? refs.slice(0, 3) : undefined,
        });
    }

    if (model === 'ideogram-v4-fal') {
        return generateImageWithFalIdeogramV4(text, { aspectRatio: modelAspectRatio, renderingSpeed: imageSize === '1K' ? 'TURBO' : 'QUALITY' });
    }

    if (model === 'krea-3-fal' || model === 'krea-3-edit-fal') {
        const krea3Options = { aspectRatio: modelAspectRatio, variant: imageSize === '1K' ? 'jam' as const : 'berry' as const };
        if (model === 'krea-3-edit-fal' && refs.length > 0) {
            const edited = await editImageWithFalKrea3(text, refs.slice(0, 8), krea3Options);
            if (!edited.length) {
                throw new Error('FAL Krea 3 Edit returned no images.');
            }
            return edited[0];
        }
        return generateImageWithFalKrea3(text, krea3Options);
    }

    if (model === 'flux-3-fal' || model === 'flux-3-edit-fal') {
        if (model === 'flux-3-edit-fal' && refs.length > 0) {
            const edited = await editImageWithFalFlux3(text, refs.slice(0, 10), toFlux3Options(aspectRatio, imageSize));
            if (!edited.length) {
                throw new Error('FAL FLUX.3 Edit returned no images.');
            }
            return edited[0];
        }
        return generateImageWithFalFlux3(text, toFlux3Options(aspectRatio, imageSize));
    }

    // Never another paid model instead of the picked one (#32).
    throw new Error(`${MARKETING_MODEL_LABELS[model] || model} cannot make marketing images here. Pick another model. Nothing was sent.`);
};

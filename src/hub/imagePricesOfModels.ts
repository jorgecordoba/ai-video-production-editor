/** What the images of Concept and Storyboard cost with the other models, and taking one of them (#285). */
import { imagePriceOptions, imageSizeOfModel } from '../utils/imagePriceOptions.ts';
import { imagePrice } from '../utils/imagePrices';
import { conceptInputProblem, needsAnImage } from '../utils/conceptImageInputs.ts';
import { imageSizeFor } from '../utils/storyboardImageReview';
import { estimateRunwayImageCost, isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageSizeFor } from '../services/runwayImageRequest.ts';
import { liveImageModelEnv } from '../services/modelAvailability';
import type { PriceOption, PriceOptions } from '../utils/cheaperModels.ts';
import type { ReferenceItem } from '../types';
import { app } from '../app/appState.ts';
import { conceptBase } from './concepts.ts';
import { getMoodboardItems } from './moodboard.ts';
import { REFERENCE_MODEL_OPTIONS, type ReferenceImageModel } from './models.ts';
import { conceptInputs } from './referenceModels.ts';
import { hub } from './state.ts';

/** With the size that the model makes: one it has no price for becomes the largest it has (#34). */
export const chooseImageModel = (id: ReferenceImageModel) => {
    const { imageSize } = hub.now();
    hub.patch({ referenceImageModel: id, imageSize: isRunwayImageModel(id) ? runwayImageSizeFor(id, imageSize) : imageSizeFor(id, imageSize) });
};
/** Gives the way back. */
export const takeImageModel = ({ id }: PriceOption) => {
    const { referenceImageModel, imageSize } = hub.now();
    chooseImageModel(id as ReferenceImageModel);
    return () => hub.patch({ referenceImageModel, imageSize });
};

/** `inputs`: for each image, what a model would send with it. The price is that of one of them, on average. */
const pricesOf = (inputs: ReadonlyArray<(model: ReferenceImageModel) => number | null>): PriceOptions => {
    const { apiKeysRevision, currentPrices } = app.get();
    const { referenceImageModel, imageSize, referenceAspectRatio, referenceLoraUrl } = hub.get();
    void apiKeysRevision;
    void currentPrices;
    const known = new Map<string, Array<number | null>>();
    const sentBy = (id: string) => {
        const sent = known.get(id) ?? inputs.map((of) => of(id as ReferenceImageModel));
        known.set(id, sent);
        return sent;
    };
    const now = sentBy(referenceImageModel);
    return imagePriceOptions(referenceImageModel, REFERENCE_MODEL_OPTIONS, {
        env: liveImageModelEnv(),
        sends: (id) => {
            const sent = sentBy(id);
            // None of them may lose an image that it has with the model of now.
            return id !== referenceImageModel && sent.some((count, index) => count === null || count < (now[index] ?? 0)) ? null : sent.reduce<number>((sum, count) => sum + (count ?? 0), 0);
        },
        sizeOf: (id) => imageSizeOfModel(id, imageSize, referenceAspectRatio),
        priceOf: (id, host) => {
            const size = isRunwayImageModel(id) ? imageSize : imageSizeFor(id, imageSize);
            const prices = sentBy(id).map((images) => imagePrice(id, { imageSize: size, aspectRatio: referenceAspectRatio, images: images ?? 0, host, lora: Boolean(referenceLoraUrl.trim()) }));
            if (!prices.length || prices.some((price) => price?.usd == null)) return null;
            const credits = isRunwayImageModel(id) ? sentBy(id).reduce<number>((sum, images) => sum + estimateRunwayImageCost(id, imageSize, referenceAspectRatio, images ?? 0).credits, 0) / prices.length : undefined;
            return { usd: prices.reduce((sum, price) => sum + price!.usd!, 0) / prices.length, priceDate: prices[0]!.updatedAt, credits: credits && Number(credits.toFixed(1)) };
        },
    });
};

const needsSome = (model: ReferenceImageModel) => needsAnImage(model) || /-edit(-fal)?$/.test(model) || (isRunwayImageModel(model) && Boolean(RUNWAY_IMAGE_SPECS[model].minReferences));

/** One from its text alone, as the price of the bar. */
export const getImagePricesOfBar = (): PriceOptions => pricesOf([(model) => (needsSome(model) ? null : 0)]);

/** The references chosen in Batch, each with the images that go with it. */
export const pricesOfReferences = (references: readonly ReferenceItem[]): PriceOptions => {
    const moodboard = getMoodboardItems().map(({ url }) => url);
    return pricesOf(references.map((reference) => (model) => {
        const sent = conceptInputs(model, conceptBase(reference, model), moodboard);
        return conceptInputProblem(model, sent) || (needsSome(model) && !sent.length) ? null : sent.length;
    }));
};

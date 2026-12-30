import { isPartShown } from '../castParts.ts';
import { WaitingResults } from '../components/WaitingResults.tsx';
import { ConceptProps } from './concept/ConceptProps.tsx';
import { ConceptEnvironments } from './concept/ConceptEnvironments.tsx';
import { ConceptCharacters } from './concept/ConceptCharacters.tsx';
import { ConceptBranding } from './concept/ConceptBranding.tsx';
import { ConceptTabs } from './concept/ConceptTabs.tsx';
import type { ReferenceImageModel } from '../models.ts';
import { MagicWandIcon } from '../../components/icons';
import { ModelPicker } from '../../components/ModelPicker';
import { estimateRunwayImageCost, isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageSizeFor, runwayImageSizes } from '../../services/runwayImageRequest';
import { groupImageModelsByHost } from '../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../services/modelAvailability';
import { imagePriceTitle } from '../../utils/imagePrices';
import { openConceptBatch } from '../conceptBatch.ts';
import { ASPECT_RATIO_OPTIONS } from '../prompts/presets.ts';
import type { AspectRatioOption } from '../types.ts';
import { projectStore } from '../../project/session.ts';
import {
    hub,
    setImageSize,
    setReferenceAspectRatio,
    setReferenceImageModel,
    setReferenceLoraScale,
    setReferenceLoraUrl,
    setSkipImageReview,
    setVisualStyle,
} from '../state.ts';
import { projectImagePrice } from '../referenceModels.ts';
import { REFERENCE_MODEL_OPTIONS } from '../models.ts';
import { DraftInput } from '../components/DraftField.tsx';
import { observer } from '../../state/observer.ts';

export const ConceptPhase = observer(function ConceptPhase() {
    const {
        referenceAspectRatio,
        skipImageReview,
        referenceImageModel,
        imageSize,
        referenceLoraUrl,
        referenceLoraScale,
        styleSuggestions,
        promptBatch,
        conceptBatch: { making },
    } = hub.get();
    const isAtWork = Boolean(promptBatch || making);
    const { references } = projectStore.get();
    const imagesMissing = references.filter((ref) => !ref.imageUrl).length;
    const price = projectImagePrice(referenceImageModel, referenceAspectRatio, 0);
    // Runway charges some models for the images that are sent too (#34).
    const paysReferences = isRunwayImageModel(referenceImageModel) && RUNWAY_IMAGE_SPECS[referenceImageModel].credits(imageSize, 1, '1:1').credits > RUNWAY_IMAGE_SPECS[referenceImageModel].credits(imageSize, 0, '1:1').credits;
    return (
        <div className="space-y-6">
            <WaitingResults kind="image" />
            <div className="phase-bar concept-bar" role="group" aria-label="Images of Concept">
                <label className="concept-bar__part">
                    <span className="concept-bar__label">Ratio</span>
                    <select aria-label="Aspect ratio" value={referenceAspectRatio} onChange={(event) => setReferenceAspectRatio(event.target.value as AspectRatioOption)} className="concept-bar__field">
                        {ASPECT_RATIO_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <div className="concept-bar__part">
                    <span className="concept-bar__label">Model</span>
                    <ModelPicker
                        options={REFERENCE_MODEL_OPTIONS}
                        value={referenceImageModel}
                        onChange={(id) => {
                            if (id === 'seedream' && imageSize === '1K') setImageSize('2K');
                            // A size the Runway model has no price for becomes the largest it has (#34).
                            if (isRunwayImageModel(id)) setImageSize(runwayImageSizeFor(id, imageSize));
                            setReferenceImageModel(id);
                        }}
                        group={(list, selected) => groupImageModelsByHost(list, selected, liveImageModelEnv())}
                        testId="concept-model-picker"
                        minWidthClass="min-w-0"
                    />
                    {(referenceImageModel === 'gemini-pro' || referenceImageModel === 'nano' || referenceImageModel === 'nano-21' || referenceImageModel === 'nano-3' || referenceImageModel === 'nano-banana-2-fal' || referenceImageModel === 'nano-banana-21-fal' || referenceImageModel === 'wan-2.7-image-pro' || referenceImageModel === 'seedream' || referenceImageModel === 'qwen-image-21-fal' || referenceImageModel === 'machgen-flux2-dev' || referenceImageModel === 'machgen-hidream-o1' || isRunwayImageModel(referenceImageModel)) && (
                        <select
                            title={imagePriceTitle(price)}
                            value={imageSize}
                            onChange={(e) => setImageSize(e.target.value as any)}
                            aria-label="Image size"
                            className="concept-bar__field"
                        >
                            {referenceImageModel === 'seedream' ? (
                                <>
                                    <option value="2K">2K</option>
                                    <option value="4K">4K</option>
                                </>
                            ) : isRunwayImageModel(referenceImageModel) ? (
                                // Only the sizes Runway prices for this model, with their list price (#34).
                                runwayImageSizes(referenceImageModel).map((size) => (
                                    <option key={size} value={size}>{RUNWAY_IMAGE_SPECS[referenceImageModel].sizeLabel?.[size] || size} · ${estimateRunwayImageCost(referenceImageModel, size, referenceAspectRatio, 0).usd.toFixed(2)}</option>
                                ))
                            ) : (
                                <>
                                    <option value="1K">1K</option>
                                    <option value="2K">2K</option>
                                    <option value="4K">4K</option>
                                </>
                            )}
                        </select>
                    )}
                    {price?.label && <span className="concept-bar__price" title={imagePriceTitle(price)} data-testid="concept-image-price">{price.label}{price.usd ? ' / image' : ''}{paysReferences ? ' + references' : ''}</span>}
                </div>
                {isPartShown(skipImageReview) && <label className="concept-bar__part concept-bar__check" title="Before Generate and Generate again on a card: the model, the text, the images and the price are shown, and it asks. Batch always shows them.">
                    <input type="checkbox" checked={!skipImageReview} onChange={(event) => setSkipImageReview(!event.target.checked)} data-testid="concept.review-before-generate" />
                    Review each
                </label>}
                {(['z-image', 'z-turbo'] as ReferenceImageModel[]).includes(referenceImageModel) && (
                    <div className="concept-bar__part">
                        <span className="concept-bar__label">LoRA</span>
                        <DraftInput value={referenceLoraUrl} onCommit={(text) => setReferenceLoraUrl(text)} placeholder="LoRA URL (optional)" aria-label="LoRA URL" className="concept-bar__field" />
                        <input type="number" min={0} max={1} step={0.05} value={referenceLoraScale} onChange={(event) => setReferenceLoraScale(Number(event.target.value))} aria-label="LoRA strength" className="concept-bar__field w-16" />
                    </div>
                )}
                <button
                    type="button"
                    data-testid="concept.batch"
                    disabled={references.length === 0}
                    onClick={() => openConceptBatch()}
                    title="Read and write the prompts of many images, see what they cost, and make them together"
                    className={`app-button concept-bar__batch ${imagesMissing > 0 || isAtWork ? 'app-primary' : 'app-secondary'}`}
                >
                    {isAtWork ? <span className="pk-spinner" aria-hidden="true" /> : <MagicWandIcon className="w-4 h-4" />}
                    {promptBatch ? `Batch: writing ${promptBatch.index}/${promptBatch.total}…` : making ? `Batch: image ${Math.max(1, making.index)}/${making.total}…` : 'Batch generate'}
                    {!isAtWork && imagesMissing > 0 && <span className="concept-bar__count" title={`${imagesMissing} without an image`}>{imagesMissing}</span>}
                </button>
            </div>

            {styleSuggestions.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-2">
                    <span className="text-xs font-bold text-gray-500 py-1">Suggested Styles:</span>
                    {styleSuggestions.map(style => (
                        <button key={style} onClick={() => setVisualStyle(prev => prev ? `${prev}, ${style}` : style)} className="text-[10px] bg-gray-800 hover:bg-indigo-700 text-indigo-300 px-3 py-1 rounded-full border border-indigo-500/30 whitespace-nowrap">
                            {style}
                        </button>
                    ))}
                </div>
            )}

            <ConceptTabs />

            {/* Commercial/Ad Specific: Product & Brand Assets */}
            <ConceptBranding />

            {/* Characters Section */}
            <ConceptCharacters />

            {/* Environments Section */}
            <ConceptEnvironments />

            {/* Props & Insignia Section */}
            <ConceptProps />
        </div>
    );
});

import { isPartShown } from '../castParts.ts';
import { WaitingResults } from '../components/WaitingResults.tsx';
import { ConceptProps } from './concept/ConceptProps.tsx';
import { ConceptEnvironments } from './concept/ConceptEnvironments.tsx';
import { ConceptCharacters } from './concept/ConceptCharacters.tsx';
import { ConceptBranding } from './concept/ConceptBranding.tsx';
import { ConceptTabs } from './concept/ConceptTabs.tsx';
import type { ReferenceImageModel } from '../models.ts';
import { EditIcon, MagicWandIcon } from '../../components/icons';
import { ModelPicker } from '../../components/ModelPicker';
import { estimateRunwayImageCost, isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageSizeFor, runwayImageSizes } from '../../services/runwayImageRequest';
import { groupImageModelsByHost } from '../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../services/modelAvailability';
import { imagePriceTitle } from '../../utils/imagePrices';
import { handleGenerateAllConcepts } from '../concepts.ts';
import { cancelPromptBatch, needsPrompt, writeMissingPrompts } from '../promptWriting.ts';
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
import { AspectRatioPicker } from '../components/AspectRatioPicker.tsx';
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
    } = hub.get();
    const { references } = projectStore.get();
    const promptsMissing = references.filter(needsPrompt).length;
    const imagesMissing = references.filter((ref) => !ref.imageUrl).length;
    const price = projectImagePrice(referenceImageModel, referenceAspectRatio, 0);
    return (
        <div className="space-y-8">
            <WaitingResults kind="image" />
            <div className="phase-bar phase-bar--stack">
                <div className="phase-bar__row">
                <div className="phase-bar__title">
                    <h2 className="text-2xl font-bold text-white">Concept & Casting</h2>
                    <p className="text-gray-400 text-sm mt-1">Review extracted assets and generate visual references.</p>
                </div>
                    <div className="phase-bar__actions">
                    <>
                        {promptBatch ? (
                            <div className="prompt-writing" data-testid="prompt-batch">
                                <span className="pk-spinner" aria-hidden="true" />
                                <span className="prompt-writing__text" role="status">Writing prompt {promptBatch.index} of {promptBatch.total} ({promptBatch.name || 'Untitled'})…</span>
                                <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={cancelPromptBatch}>Cancel</button>
                            </div>
                        ) : isPartShown(false) && (
                            <button
                                onClick={() => void writeMissingPrompts()}
                                disabled={promptsMissing === 0}
                                title={promptsMissing === 0 ? 'Every reference has its prompt' : 'In all of Concept: characters, environments, props and branding. AI writes them from the descriptions; no images are made.'}
                                className="app-button app-secondary"
                            >
                                <EditIcon className="w-5 h-5" /> {promptsMissing === 0 ? 'All prompts written' : `Write ${promptsMissing} missing prompt${promptsMissing === 1 ? '' : 's'}`}
                            </button>
                        )}
                        <button
                            onClick={handleGenerateAllConcepts}
                            disabled={imagesMissing === 0}
                            title={imagesMissing === 0 ? 'Every reference has its image' : 'In all of Concept. Asks once, with the price, before anything is made'}
                            className={`app-button ${imagesMissing === 0 ? 'app-secondary' : 'app-primary'}`}
                        >
                            <MagicWandIcon className="w-5 h-5" /> {imagesMissing === 0 ? 'All images made' : `Generate ${imagesMissing} missing image${imagesMissing === 1 ? '' : 's'}`}
                        </button>
                    </>
                    </div>
                </div>
                <div className="phase-bar__tools">
                    <AspectRatioPicker value={referenceAspectRatio} onChange={setReferenceAspectRatio} />
                    {isPartShown(skipImageReview) && <label className="inline-flex items-center gap-2 rounded-md border border-gray-700 bg-gray-900 px-3 py-1 text-xs font-semibold text-gray-200" title="Before Generate and Generate again on a card: the model, the final text and the images it sends (untick any); Generate missing images asks once. Outfits, ages, sheets, angles, Creature Workshop and Marketing ask the same way; several images from one click always ask once. The same setting as in Storyboard.">
                        <input
                            type="checkbox"
                            checked={!skipImageReview}
                            onChange={(e) => setSkipImageReview(!e.target.checked)}
                            data-testid="concept.review-before-generate"
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Review before generating
                    </label>}
                    <div className="flex flex-wrap max-w-full items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                        <span className="text-xs font-bold text-gray-400 px-2">Model:</span>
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
                            minWidthClass="min-w-[220px]"
                        />
                        {(referenceImageModel === 'gemini-pro' || referenceImageModel === 'nano' || referenceImageModel === 'nano-21' || referenceImageModel === 'nano-3' || referenceImageModel === 'nano-banana-2-fal' || referenceImageModel === 'nano-banana-21-fal' || referenceImageModel === 'wan-2.7-image-pro' || referenceImageModel === 'seedream' || referenceImageModel === 'qwen-image-21-fal' || referenceImageModel === 'machgen-flux2-dev' || referenceImageModel === 'machgen-hidream-o1' || isRunwayImageModel(referenceImageModel)) && (
                            <select
                                title={imagePriceTitle(price)}
                                value={imageSize}
                                onChange={(e) => setImageSize(e.target.value as any)}
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                {referenceImageModel === 'seedream' ? (
                                    <>
                                        <option value="2K">2K</option>
                                        <option value="4K">4K</option>
                                    </>
                                ) : isRunwayImageModel(referenceImageModel) ? (
                                    // Only the sizes Runway prices for this model, with their list price (#34).
                                    runwayImageSizes(referenceImageModel).map((size) => (
                                        <option key={size} value={size}>{RUNWAY_IMAGE_SPECS[referenceImageModel].sizeLabel?.[size] || size} · from {estimateRunwayImageCost(referenceImageModel, size, referenceAspectRatio, 0).label}{RUNWAY_IMAGE_SPECS[referenceImageModel].credits(size, 1, '1:1').credits > RUNWAY_IMAGE_SPECS[referenceImageModel].credits(size, 0, '1:1').credits ? ' + references' : ''}</option>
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
                        {price?.label && <span className="px-2 text-xs text-gray-300 whitespace-nowrap shrink-0 tabular-nums" title={imagePriceTitle(price)} data-testid="concept-image-price">{price.label}{price.usd ? ' per image' : ''}</span>}
                    </div>
                    {(['z-image', 'z-turbo'] as ReferenceImageModel[]).includes(referenceImageModel) && (
                        <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                            <span className="text-xs font-bold text-gray-400 px-2">LoRA:</span>
                            <DraftInput
                                value={referenceLoraUrl}
                                onCommit={(text) => setReferenceLoraUrl(text)}
                                placeholder="LoRA URL (optional)"
                                className="bg-gray-700 text-white text-xs py-1 px-2 rounded focus:outline-none min-w-[180px]"
                            />
                            <input
                                type="number"
                                min={0}
                                max={1}
                                step={0.05}
                                value={referenceLoraScale}
                                onChange={(e) => setReferenceLoraScale(Number(e.target.value))}
                                className="bg-gray-700 text-white text-xs py-1 px-2 rounded focus:outline-none w-16"
                            />
                        </div>
                    )}
                </div>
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

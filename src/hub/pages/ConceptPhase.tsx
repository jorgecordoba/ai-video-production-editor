import type { ReferenceImageModel } from '../models.ts';
import { BoxIcon, EditIcon, LandscapeIcon, MagicWandIcon, UserCircleIcon } from '../../components/icons';
import { ModelPicker } from '../../components/ModelPicker';
import { estimateRunwayImageCost, isRunwayImageModel, RUNWAY_IMAGE_SPECS, runwayImageSizeFor, runwayImageSizes } from '../../services/runwayImageRequest';
import { groupImageModelsByHost } from '../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../services/modelAvailability';
import { imagePriceTitle } from '../../utils/imagePrices';
import { describeVoice, resolveCharacterVoice } from '../../utils/characterVoice';
import { isLikelyChildReference, MINOR_BODY_BASE_NOTE } from '../../utils/characterAge';
import { handleGenerateAllConcepts, handleGenerateAllPrompts } from '../concepts.ts';
import {
    hub,
    setActiveCharacterSheetId,
    setConceptBrandingSubtab,
    setConceptCharacterSubtab,
    setConceptEntityTab,
    setConceptEnvironmentSubtab,
    setConceptPropSubtab,
    setFullResView,
    setImageSize,
    setReferenceAspectRatio,
    setReferenceImageModel,
    setReferenceLoraScale,
    setReferenceLoraUrl,
    setSkipImageReview,
    setVisualStyle,
    setVoicePickerTarget,
} from '../state.ts';
import { getIsMultiAngleModel, projectImagePrice } from '../referenceModels.ts';
import { generateConceptReferenceImage, regenerateReferenceImage, writeReferencePromptWithAi } from '../referenceRender.ts';
import { handleReferenceUpload, openLibraryPicker } from '../libraryPicker.ts';
import { openRelightForReference } from '../relight.ts';
import { updateCharacterOutfit, updateCharacterReference, updateReferenceItem } from '../references.ts';
import { handleGenerateAllCharacterAngles, handleGenerateOutfitAngles } from '../outfitAngles.ts';
import {
    appendGarmentPieceReferenceFiles,
    appendOutfitReferenceFiles,
    fileToDataUrl,
    handleGenerateCharacterOutfits,
    handleGenerateCharacterProfile,
    handleGenerateCharacterSwimsuitBase,
    handleGenerateOutfitGarmentPiece,
    handleRegenerateOutfitImage,
    removeGarmentPieceReference,
    removeOutfitReference,
    setGarmentPieceSelectedReference,
    setOutfitImageModel,
    upsertOutfitGarmentPiece,
} from '../outfits.ts';
import { addAgeVariant, AGE_PRESETS, generateAgeVariant, generateAllAgeVariants, removeAgeVariant } from '../ageVariants.ts';
import {
    addCustomEnvironmentCoverageZone,
    getAngleSameLabel,
    handleGenerateAllReferenceAngles,
    handleGenerateReferenceAngles,
    normalizeCoverageZoneLabel,
    setAngleImageModel,
    toggleEnvironmentCoverageZone,
} from '../angles.ts';
import { AspectRatioPicker } from '../components/AspectRatioPicker.tsx';
import { REFERENCE_MODEL_OPTIONS } from '../models.ts';
import { ReferenceCard } from '../components/ReferenceCard.tsx';
import { aspectRatioToCss, isPortraitAspect } from '../prompts/style.ts';
import { composeCharacterBaseReferencePrompt } from '../prompts/references.ts';
import { CameraAngleControl } from '../components/CameraAngleControl.tsx';
import {
    CHARACTER_BACKGROUND_OPTIONS,
    CHARACTER_PERSPECTIVE_OPTIONS,
    ENVIRONMENT_TIME_OPTIONS,
    ENVIRONMENT_ZONE_SUGGESTIONS,
    GARMENT_CATEGORY_OPTIONS,
} from '../prompts/presets.ts';
import { AngleModelSelect, OutfitModelSelect } from '../components/ModelSelects.tsx';
import { observer } from '../../state/observer.ts';
import { projectStore } from '../../project/session.ts';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';
import { getSameAsImageModelLabel } from '../editModels.ts';

export const ConceptPhase = observer(function ConceptPhase() {
    const {
        referenceAspectRatio,
        skipImageReview,
        referenceImageModel,
        imageSize,
        referenceLoraUrl,
        referenceLoraScale,
        styleSuggestions,
        conceptEntityTab,
        conceptCharacterSubtab,
        conceptEnvironmentSubtab,
        conceptPropSubtab,
        conceptBrandingSubtab,
        outfitImageModel,
        angleImageModel,
    } = hub.get();
    const { references, storyBible } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const isMultiAngleModel = getIsMultiAngleModel();
    const sameAsImageModelLabel = getSameAsImageModelLabel();
    const angleSameLabel = getAngleSameLabel();
    return (
        <div className="space-y-8">
            <div className="phase-bar phase-bar--stack">
                <div className="phase-bar__row">
                <div className="phase-bar__title">
                    <h2 className="text-2xl font-bold text-white">Concept & Casting</h2>
                    <p className="text-gray-400 text-sm mt-1">Review extracted assets and generate visual references.</p>
                </div>
                    <div className="phase-bar__actions">
                    <>
                        <button
                            onClick={handleGenerateAllPrompts}
                            className="app-button app-secondary"
                        >
                            <EditIcon className="w-5 h-5" /> Write All Prompts
                        </button>
                        <button
                            onClick={handleGenerateAllConcepts}
                            className="app-button app-primary"
                        >
                            <MagicWandIcon className="w-5 h-5" /> Generate All
                        </button>
                    </>
                    </div>
                </div>
                <div className="phase-bar__tools">
                    <AspectRatioPicker value={referenceAspectRatio} onChange={setReferenceAspectRatio} />
                    <label className="inline-flex items-center gap-2 rounded-md border border-gray-700 bg-gray-900 px-3 py-1 text-xs font-semibold text-gray-200" title="Before Generate and Generate again on a card: the model, the final text and the images it sends (untick any); Generate All asks once. Outfits, ages, sheets, angles, Creature Workshop and Marketing ask the same way; several images from one click always ask once. The same setting as in Storyboard.">
                        <input
                            type="checkbox"
                            checked={!skipImageReview}
                            onChange={(e) => setSkipImageReview(!e.target.checked)}
                            data-testid="concept.review-before-generate"
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Review before generating
                    </label>
                    <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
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
                                title={imagePriceTitle(projectImagePrice(referenceImageModel, referenceAspectRatio, 0))}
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
                    </div>
                    {(['flux', 'flux-klein', 'flux-2-turbo', 'z-image', 'z-turbo'] as ReferenceImageModel[]).includes(referenceImageModel) && (
                        <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                            <span className="text-xs font-bold text-gray-400 px-2">LoRA:</span>
                            <input
                                value={referenceLoraUrl}
                                onChange={(e) => setReferenceLoraUrl(e.target.value)}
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

            <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] uppercase tracking-wide text-gray-500">Concept Areas</span>
                    <button
                        type="button"
                        onClick={() => setConceptEntityTab('characters')}
                        className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'characters' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                    >
                        Characters
                    </button>
                    <button
                        type="button"
                        onClick={() => setConceptEntityTab('environments')}
                        className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'environments' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                    >
                        Environments
                    </button>
                    <button
                        type="button"
                        onClick={() => setConceptEntityTab('props')}
                        className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'props' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                    >
                        Props
                    </button>
                    <button
                        type="button"
                        onClick={() => setConceptEntityTab('branding')}
                        className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'branding' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                    >
                        Branding
                    </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] uppercase tracking-wide text-gray-500">Tab</span>
                    {conceptEntityTab === 'characters' && (
                        <>
                            <button
                                type="button"
                                onClick={() => setConceptCharacterSubtab('base_ref')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'base_ref' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Base Ref
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptCharacterSubtab('angles')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'angles' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Angles
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptCharacterSubtab('outfits')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'outfits' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Outfits
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptCharacterSubtab('ages')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'ages' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Ages
                            </button>
                        </>
                    )}
                    {conceptEntityTab === 'environments' && (
                        <>
                            <button
                                type="button"
                                onClick={() => setConceptEnvironmentSubtab('base_ref')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptEnvironmentSubtab === 'base_ref' ? 'bg-teal-600/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Base Ref
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptEnvironmentSubtab('angles')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptEnvironmentSubtab === 'angles' ? 'bg-teal-600/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Angles
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptEnvironmentSubtab('time_of_day')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptEnvironmentSubtab === 'time_of_day' ? 'bg-teal-600/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Time of Day
                            </button>
                        </>
                    )}
                    {conceptEntityTab === 'props' && (
                        <>
                            <button
                                type="button"
                                onClick={() => setConceptPropSubtab('base_ref')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptPropSubtab === 'base_ref' ? 'bg-amber-600/80 text-white border-amber-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Base Ref
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptPropSubtab('angles')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptPropSubtab === 'angles' ? 'bg-amber-600/80 text-white border-amber-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Angles
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptPropSubtab('state')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptPropSubtab === 'state' ? 'bg-amber-600/80 text-white border-amber-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                State
                            </button>
                        </>
                    )}
                    {conceptEntityTab === 'branding' && (
                        <>
                            <button
                                type="button"
                                onClick={() => setConceptBrandingSubtab('base_ref')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptBrandingSubtab === 'base_ref' ? 'bg-pink-600/80 text-white border-pink-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Base Ref
                            </button>
                            <button
                                type="button"
                                onClick={() => setConceptBrandingSubtab('variations')}
                                className={`text-xs px-3 py-1.5 rounded border ${conceptBrandingSubtab === 'variations' ? 'bg-pink-600/80 text-white border-pink-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Variations
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Commercial/Ad Specific: Product & Brand Assets */}
            {conceptEntityTab === 'branding' && (
                <div>
                    <div className="flex items-center gap-2 mb-4">
                        <div className="p-2 bg-pink-500/20 rounded-lg">
                            <BoxIcon className="w-6 h-6 text-pink-400" />
                        </div>
                        <h3 className="text-xl font-bold text-white">Product & Brand Assets</h3>
                    </div>
                    {conceptBrandingSubtab === 'base_ref' && (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                            {references.filter(r => r.type === 'product').map(ref => (
                                <ReferenceCard previewModelId={referenceImageModel}
                                    aspect={isPortraitAspect(referenceAspectRatio) ? '3 / 4' : aspectRatioToCss(referenceAspectRatio)}
                                    key={ref.id}
                                    reference={ref}
                                    onUpdate={(id, u) => setReferences(prev => prev.map(r => r.id === id ? { ...r, ...u } : r))}
                                    showCameraControls={isMultiAngleModel}
                                    onGenerateDetails={writeReferencePromptWithAi}
                                    onRegenerateImage={async (id) => {
                                        await regenerateReferenceImage(id);
                                    }}
                                    onUpload={handleReferenceUpload}
                                    onImportFromLibrary={(id) => openLibraryPicker({ kind: 'reference', id })}
                                    onRemove={(id) => setReferences(prev => prev.filter(r => r.id !== id))}
                                    onViewFull={(url, title) => setFullResView({ url, title })}
                                    onRelight={openRelightForReference}
                                />
                            ))}
                            <button onClick={() => setReferences(prev => [...prev, { id: `prod-${Date.now()}`, type: 'product', name: 'New Product', description: '', prompt: '', imageUrl: null, isGenerating: false, tags: [] }])} className="aspect-[3/4] rounded-xl border-2 border-dashed border-gray-700 flex flex-col items-center justify-center text-gray-500 hover:border-pink-500 hover:text-pink-400 transition-all group bg-gray-900/30">
                                <div className="w-12 h-12 rounded-full border-2 border-gray-600 flex items-center justify-center group-hover:border-pink-500 mb-2 transition-colors">
                                    <span className="text-2xl font-light">+</span>
                                </div>
                                <span className="text-sm font-medium">Add Product/Logo</span>
                            </button>
                        </div>
                    )}
                    {conceptBrandingSubtab === 'variations' && (
                        <div className="space-y-4">
                            <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-lg p-3">
                                Create logo/product variants by colorway and usage context (e.g. on packaging, on uniforms, on props).
                            </div>
                            {references.filter(r => r.type === 'product').length === 0 && (
                                <div className="text-sm text-gray-500 bg-gray-900/40 border border-gray-800 rounded-lg p-4">
                                    Add a product/logo first in Base Ref.
                                </div>
                            )}
                            {references.filter(r => r.type === 'product').map(ref => {
                                const versions = (ref.imageVersions || []).filter(Boolean);
                                return (
                                    <div key={`${ref.id}-branding-variation`} className="bg-gray-900/50 border border-gray-800 rounded-lg p-4 space-y-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-16 h-16 rounded border border-gray-700 overflow-hidden bg-gray-950 flex items-center justify-center text-[10px] text-gray-500">
                                                {ref.imageUrl ? <img src={ref.imageUrl} alt={ref.name} className="w-full h-full object-cover" /> : 'No image'}
                                            </div>
                                            <div className="flex-1">
                                                <div className="text-sm font-semibold text-white">{ref.name || 'Brand Asset'}</div>
                                                <div className="text-[10px] text-gray-500">Base ref + variation prompts</div>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                            <textarea
                                                value={ref.brandingColorNotes || ''}
                                                onChange={(e) => updateReferenceItem(ref.id, { brandingColorNotes: e.target.value })}
                                                rows={2}
                                                placeholder="Color variations (e.g. white logo on black, monochrome, red accent)"
                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-pink-500"
                                            />
                                            <textarea
                                                value={ref.brandingApplicationPrompt || ''}
                                                onChange={(e) => updateReferenceItem(ref.id, { brandingApplicationPrompt: e.target.value })}
                                                rows={2}
                                                placeholder="Application context (e.g. logo embroidered on jacket, logo on coffee mug)"
                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-pink-500"
                                            />
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                onClick={() => regenerateReferenceImage(ref.id, {
                                                    includeCamera: false,
                                                    keepPrevious: true,
                                                    promptSuffix: [
                                                        ref.brandingColorNotes ? `Color variants: ${ref.brandingColorNotes}` : '',
                                                        ref.brandingApplicationPrompt ? `Placement/context: ${ref.brandingApplicationPrompt}` : ''
                                                    ].filter(Boolean).join('. ')
                                                })}
                                                className="text-xs px-3 py-1.5 rounded bg-pink-700 text-white hover:bg-pink-600"
                                            >
                                                {ref.isGenerating ? 'Generating...' : 'Generate Variant'}
                                            </button>
                                        </div>
                                        {versions.length > 0 && (
                                            <div className="space-y-1">
                                                <div className="text-[10px] uppercase tracking-wide text-gray-500">Generated Variants</div>
                                                <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                                    {versions.map((url, index) => (
                                                        <button
                                                            key={`${ref.id}-brand-version-${index}`}
                                                            type="button"
                                                            onClick={() => {
                                                                setReferences(prev => prev.map(item => item.id === ref.id ? {
                                                                    ...item,
                                                                    imageUrl: url,
                                                                    selectedVersionIndex: index
                                                                } : item));
                                                            }}
                                                            className={`w-16 h-16 rounded-md overflow-hidden border ${url === ref.imageUrl ? 'border-pink-400' : 'border-gray-700'} flex-shrink-0`}
                                                            title="Set as active variant"
                                                        >
                                                            <img src={url} alt={`${ref.name} variant ${index + 1}`} className="w-full h-full object-cover" />
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Characters Section */}
            {conceptEntityTab === 'characters' && (
                <div>
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-indigo-500/20 rounded-lg">
                                <UserCircleIcon className="w-6 h-6 text-indigo-400" />
                            </div>
                            <h3 className="text-xl font-bold text-white">Characters</h3>
                            <button
                                type="button"
                                data-testid="project-voice-button"
                                onClick={() => setVoicePickerTarget('project')}
                                title="Voice for characters that have none of their own"
                                className="ml-2 text-[11px] px-2 py-1 rounded border border-gray-700 bg-gray-800/70 text-gray-300 hover:border-indigo-500 hover:text-white"
                            >
                                Project voice: {storyBible.defaultVoice ? describeVoice(storyBible.defaultVoice) : 'ElevenLabs default'}
                            </button>
                        </div>
                        {conceptCharacterSubtab === 'angles' && (
                            <button
                                onClick={handleGenerateAllCharacterAngles}
                                className="text-xs font-semibold px-3 py-1.5 rounded bg-indigo-700/70 text-white hover:bg-indigo-600"
                            >
                                Generate All Angles
                            </button>
                        )}
                    </div>
                    {conceptCharacterSubtab === 'angles' && (
                        <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-lg p-3 mb-4">
                            Standard angle set from base reference: left side, right side, back view, and face close-up.
                        </div>
                    )}
                    <div className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 ${conceptCharacterSubtab === 'outfits' ? 'hidden' : ''}`}>
                        {references.filter(r => r.type === 'character').map(ref => (
                            <ReferenceCard previewModelId={referenceImageModel}
                                aspect="3 / 4"
                                key={ref.id}
                                reference={ref}
                                onUpdate={(id, u) => setReferences(prev => prev.map(r => r.id === id ? { ...r, ...u } : r))}
                                showCameraControls={isMultiAngleModel}
                                detailsLabel="Character Sheet"
                                showAngleStrip
                                onOpenSheet={setActiveCharacterSheetId}
                                onGenerateDetails={writeReferencePromptWithAi}
                                onRegenerateImage={(id) => generateConceptReferenceImage(
                                    id,
                                    (prepared) => composeCharacterBaseReferencePrompt(prepared, { includeCamera: isMultiAngleModel }),
                                    { subjectLabel: `Character base reference · ${ref.name || 'Untitled'}` },
                                )}
                                onUpload={handleReferenceUpload}
                                onImportFromLibrary={(id) => openLibraryPicker({ kind: 'reference', id })}
                                onRemove={(id) => setReferences(prev => prev.filter(r => r.id !== id))}
                                onViewFull={(url, title) => setFullResView({ url, title })}
                                onRelight={openRelightForReference}
                                detailsContent={(
                                    <div className="space-y-3">
                                        {isMultiAngleModel && (
                                            <CameraAngleControl
                                                yaw={ref.cameraYaw}
                                                pitch={ref.cameraPitch}
                                                onChange={(next) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, ...next } : r))}
                                            />
                                        )}
                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <label className="text-[10px] uppercase tracking-wide text-gray-500">Background</label>
                                                <select
                                                    value={ref.characterBackground || 'auto'}
                                                    onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, characterBackground: e.target.value as any } : r))}
                                                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                >
                                                    {CHARACTER_BACKGROUND_OPTIONS.map(option => (
                                                        <option key={option.value} value={option.value}>{option.label}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div>
                                                <label className="text-[10px] uppercase tracking-wide text-gray-500">Perspective</label>
                                                <select
                                                    value={ref.characterPerspective || 'auto'}
                                                    onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, characterPerspective: e.target.value as any } : r))}
                                                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                                >
                                                    {CHARACTER_PERSPECTIVE_OPTIONS.map(option => (
                                                        <option key={option.value} value={option.value}>{option.label}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                onClick={() => handleGenerateCharacterProfile(ref.id)}
                                                className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                            >
                                                Auto Profile
                                            </button>
                                            <button
                                                onClick={() => handleGenerateCharacterOutfits(ref.id)}
                                                className="text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                            >
                                                {ref.isGeneratingOutfits ? 'Generating Outfits...' : 'Generate Outfits'}
                                            </button>
                                            <OutfitModelSelect
                                                value={outfitImageModel}
                                                onChange={setOutfitImageModel}
                                                sameLabel={sameAsImageModelLabel}
                                                className="bg-gray-800 text-white text-[10px] px-1.5 py-1 rounded border border-gray-700 max-w-[14rem]"
                                            />
                                        </div>
                                        <textarea
                                            value={ref.personalityNotes || ''}
                                            onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, personalityNotes: e.target.value } : r))}
                                            placeholder="Personality & emotional tone"
                                            rows={2}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        />
                                        <textarea
                                            value={ref.voiceNotes || ''}
                                            onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, voiceNotes: e.target.value } : r))}
                                            placeholder="Voice, accent, cadence"
                                            rows={2}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        />
                                        <div className="flex items-center justify-between gap-2 rounded border border-gray-700 bg-gray-900/60 px-2 py-1.5" data-testid="character-voice">
                                            <div className="min-w-0">
                                                <div className="text-[10px] uppercase tracking-wide text-gray-500">Voice</div>
                                                <div className="truncate text-xs text-gray-200">{resolveCharacterVoice(ref) ? describeVoice(resolveCharacterVoice(ref)) : `Project voice (${storyBible.defaultVoice ? describeVoice(storyBible.defaultVoice) : 'ElevenLabs default'})`}</div>
                                            </div>
                                            <button
                                                type="button"
                                                data-testid="character-voice-button"
                                                onClick={() => setVoicePickerTarget(ref.id)}
                                                className="shrink-0 text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                            >
                                                Choose voice…
                                            </button>
                                        </div>
                                        <textarea
                                            value={ref.backstory || ''}
                                            onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, backstory: e.target.value } : r))}
                                            placeholder="Backstory & history"
                                            rows={2}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        />
                                        <textarea
                                            value={ref.characterGoals || ''}
                                            onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, characterGoals: e.target.value } : r))}
                                            placeholder="Needs, goals, or motivations"
                                            rows={2}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        />
                                        <textarea
                                            value={ref.characterArc || ''}
                                            onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, characterArc: e.target.value } : r))}
                                            placeholder="Arc / change over story"
                                            rows={2}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        />
                                        <textarea
                                            value={ref.designNotes || ''}
                                            onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, designNotes: e.target.value } : r))}
                                            placeholder="Design notes (wardrobe, silhouette, materials)"
                                            rows={2}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        />
                                        {(ref.outfits || []).length > 0 && (
                                            <div className="pt-2 border-t border-gray-700/60 space-y-2">
                                                <div className="text-[10px] uppercase tracking-wide text-gray-500">Outfit Variations</div>
                                                <div className="grid grid-cols-1 gap-2">
                                                    {(ref.outfits || []).map(outfit => (
                                                        <div key={outfit.id} className="flex gap-2 bg-gray-900/60 border border-gray-700 rounded-lg p-2">
                                                            <div className="w-16 h-16 bg-gray-800 rounded-md overflow-hidden flex items-center justify-center text-gray-500 text-[10px]">
                                                                {outfit.imageUrl ? (
                                                                    <img src={outfit.imageUrl} className="w-full h-full object-cover" alt={outfit.name} />
                                                                ) : (
                                                                    <span>{outfit.isGenerating ? '...' : 'No Image'}</span>
                                                                )}
                                                            </div>
                                                            <div className="flex-1 space-y-1">
                                                                <input
                                                                    value={outfit.name}
                                                                    onChange={(e) => updateCharacterOutfit(ref.id, outfit.id, { name: e.target.value })}
                                                                    className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                                                />
                                                                <textarea
                                                                    value={outfit.prompt}
                                                                    onChange={(e) => updateCharacterOutfit(ref.id, outfit.id, { prompt: e.target.value })}
                                                                    rows={2}
                                                                    className="w-full bg-gray-800 text-white text-[10px] p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                                                />
                                                                <div className="flex flex-wrap gap-2">
                                                                    <button
                                                                        onClick={() => handleRegenerateOutfitImage(ref.id, outfit.id)}
                                                                        className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                                    >
                                                                        {outfit.isGenerating ? 'Generating...' : 'Regenerate'}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            />
                        ))}
                        <button onClick={() => setReferences(prev => [...prev, { id: `char-${Date.now()}`, type: 'character', name: 'New Character', description: '', prompt: '', imageUrl: null, isGenerating: false, tags: [], characterBackground: 'white', characterPerspective: 'full_body' }])} className="aspect-[3/4] rounded-xl border-2 border-dashed border-gray-700 flex flex-col items-center justify-center text-gray-500 hover:border-indigo-500 hover:text-indigo-400 transition-all group bg-gray-900/30">
                            <div className="w-12 h-12 rounded-full border-2 border-gray-600 flex items-center justify-center group-hover:border-indigo-500 mb-2 transition-colors">
                                <span className="text-2xl font-light">+</span>
                            </div>
                            <span className="text-sm font-medium">Add Character</span>
                        </button>
                    </div>
                    {conceptCharacterSubtab === 'outfits' && (
                        <div className="space-y-4">
                            <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-lg p-3">
                                Use one base swimsuit reference per character. Outfit outputs are generated as white-studio T-pose references with the selected outfit pieces applied.
                            </div>
                            {references.filter(r => r.type === 'character').length === 0 && (
                                <div className="text-sm text-gray-500 bg-gray-900/40 border border-gray-800 rounded-lg p-4">
                                    Add a character first, then generate or define outfits.
                                </div>
                            )}
                            {references.filter(r => r.type === 'character').map(ref => (
                                <div key={`${ref.id}-outfit-workspace`} className="bg-gray-950/80 border border-gray-800 rounded-xl p-4 space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div>
                                            <div className="text-sm font-semibold text-white">{ref.name || 'Unnamed Character'}</div>
                                            <div className="text-[11px] text-gray-500">
                                                Keep one base identity. Outfit variants should stay in this section only.
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <OutfitModelSelect value={outfitImageModel} onChange={setOutfitImageModel} sameLabel={sameAsImageModelLabel} />
                                            <button
                                                onClick={() => handleGenerateCharacterOutfits(ref.id)}
                                                className="text-xs font-semibold px-3 py-1.5 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                            >
                                                {ref.isGeneratingOutfits ? 'Generating Outfits...' : 'Generate Outfits'}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-1 lg:grid-cols-[260px,1fr] gap-4">
                                        <div className="bg-gray-900/60 border border-gray-800 rounded-lg p-3 space-y-3">
                                            <div className="text-[10px] uppercase tracking-wide text-gray-500">Swimsuit Base</div>
                                            <div className="aspect-[3/4] bg-gray-900 rounded border border-gray-800 overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                                {ref.swimsuitBaseUrl ? (
                                                    <img
                                                        src={ref.swimsuitBaseUrl}
                                                        alt={`${ref.name} swimsuit base`}
                                                        className="w-full h-full object-cover"
                                                    />
                                                ) : (
                                                    <span>No base image</span>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <label className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded cursor-pointer">
                                                    Upload Base
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        className="hidden"
                                                        onChange={async (event) => {
                                                            const inputEl = event.currentTarget;
                                                            const file = event.target.files?.[0];
                                                            if (!file) return;
                                                            const dataUrl = await fileToDataUrl(file);
                                                            updateCharacterReference(ref.id, { swimsuitBaseUrl: dataUrl });
                                                            inputEl.value = '';
                                                        }}
                                                    />
                                                </label>
                                                {ref.imageUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => updateCharacterReference(ref.id, { swimsuitBaseUrl: ref.imageUrl || undefined })}
                                                        className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded hover:bg-gray-700"
                                                    >
                                                        Use Character Ref
                                                    </button>
                                                )}
                                                {ref.imageUrl && !isLikelyChildReference(ref) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleGenerateCharacterSwimsuitBase(ref.id)}
                                                        disabled={!!ref.isGeneratingSwimsuitBase}
                                                        className="text-[10px] bg-indigo-700 text-white px-2 py-1 rounded hover:bg-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed"
                                                    >
                                                        {ref.isGeneratingSwimsuitBase ? 'Generating Base...' : 'AI Swimsuit Base'}
                                                    </button>
                                                )}
                                                {ref.swimsuitBaseUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => updateCharacterReference(ref.id, { swimsuitBaseUrl: undefined })}
                                                        className="text-[10px] text-gray-400 hover:text-gray-200"
                                                    >
                                                        Clear
                                                    </button>
                                                )}
                                            </div>
                                            {ref.swimsuitBaseUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => setFullResView({ url: ref.swimsuitBaseUrl!, title: `${ref.name} swimsuit base` })}
                                                    className="w-full text-[10px] px-2 py-1.5 rounded bg-gray-800 text-white hover:bg-gray-700"
                                                >
                                                    Full View Base
                                                </button>
                                            )}
                                            <div className="text-[10px] text-gray-500">
                                                {isLikelyChildReference(ref) ? MINOR_BODY_BASE_NOTE : 'The AI base is made with Nano Banana 2.'}
                                            </div>
                                        </div>
                                        <div className="space-y-3">
                                            {(ref.outfits || []).length === 0 ? (
                                                <div className="text-xs text-gray-500 bg-gray-900/40 border border-gray-800 rounded-lg p-3">
                                                    No outfits yet. Click <span className="text-gray-300 font-semibold">Generate Outfits</span> or add prompts in Character Sheet.
                                                </div>
                                            ) : (
                                                (ref.outfits || []).map(outfit => {
                                                    const outfitRefs = (outfit.clothingReferenceUrls || []).filter(Boolean);
                                                    const garmentPieces = outfit.garmentPieces || [];
                                                    const garmentRefCount = garmentPieces.reduce(
                                                        (sum, piece) => sum + (piece.referenceUrls || []).filter(Boolean).length,
                                                        0
                                                    );
                                                    return (
                                                        <div key={outfit.id} className="bg-gray-900/60 border border-gray-800 rounded-lg p-3 space-y-3">
                                                            <div className="flex gap-3">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => outfit.imageUrl && setFullResView({ url: outfit.imageUrl, title: `${ref.name} - ${outfit.name}` })}
                                                                    className="w-20 h-20 bg-gray-900 rounded border border-gray-700 overflow-hidden flex items-center justify-center text-[10px] text-gray-500 disabled:cursor-default"
                                                                    disabled={!outfit.imageUrl}
                                                                >
                                                                    {outfit.imageUrl ? (
                                                                        <img src={outfit.imageUrl} className="w-full h-full object-cover" alt={outfit.name} />
                                                                    ) : (
                                                                        <span>{outfit.isGenerating ? '...' : 'No Image'}</span>
                                                                    )}
                                                                </button>
                                                                <div className="flex-1 space-y-2">
                                                                    <input
                                                                        value={outfit.name}
                                                                        onChange={(e) => updateCharacterOutfit(ref.id, outfit.id, { name: e.target.value })}
                                                                        className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                                    />
                                                                    <textarea
                                                                        value={outfit.prompt}
                                                                        onChange={(e) => updateCharacterOutfit(ref.id, outfit.id, { prompt: e.target.value })}
                                                                        rows={2}
                                                                        className="w-full bg-gray-800 text-white text-[10px] p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                                    />
                                                                    <div className="text-[10px] text-gray-500">
                                                                        {(ref.swimsuitBaseUrl ? 'Swimsuit base active' : 'No swimsuit base') + ` · ${outfitRefs.length + garmentRefCount} outfit ref${outfitRefs.length + garmentRefCount === 1 ? '' : 's'}`}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="space-y-2">
                                                                <div className="flex items-center justify-between">
                                                                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Global Outfit References</div>
                                                                    <label className="text-[10px] bg-gray-700 text-white px-2 py-1 rounded cursor-pointer hover:bg-gray-600">
                                                                        Add Refs
                                                                        <input
                                                                            type="file"
                                                                            accept="image/*"
                                                                            multiple
                                                                            className="hidden"
                                                                            onChange={async (event) => {
                                                                                const inputEl = event.currentTarget;
                                                                                await appendOutfitReferenceFiles(ref.id, outfit, event.target.files);
                                                                                inputEl.value = '';
                                                                            }}
                                                                        />
                                                                    </label>
                                                                </div>
                                                                <div className="text-[10px] text-amber-300">
                                                                    Garment-only refs only. No human/model/mannequin in these images.
                                                                </div>
                                                                {outfitRefs.length === 0 ? (
                                                                    <div className="text-[10px] text-gray-500">
                                                                        Add garment refs for better matching (jacket, pants, shoes, accessories) with no person visible.
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                                                        {outfitRefs.map((url, index) => (
                                                                            <div key={`${outfit.id}-outfit-ref-${index}`} className="relative w-16 h-16 rounded-md overflow-hidden border border-gray-700 flex-shrink-0 bg-gray-900">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setFullResView({ url, title: `${outfit.name} reference ${index + 1}` })}
                                                                                    className="absolute inset-0"
                                                                                >
                                                                                    <img src={url} alt={`${outfit.name} reference ${index + 1}`} className="w-full h-full object-cover" />
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(event) => {
                                                                                        event.stopPropagation();
                                                                                        removeOutfitReference(ref.id, outfit, url);
                                                                                    }}
                                                                                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white text-[10px] leading-none flex items-center justify-center"
                                                                                    title="Remove reference"
                                                                                >
                                                                                    ×
                                                                                </button>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="pt-2 border-t border-gray-800/70 space-y-2">
                                                                <div className="flex items-center justify-between">
                                                                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Garment Slots (Virtual Try-On)</div>
                                                                    <div className="text-[10px] text-gray-500">Swap one piece, then apply</div>
                                                                </div>
                                                                <div className="text-[10px] text-amber-300">
                                                                    Slot refs should show only the clothing item on a plain background.
                                                                </div>
                                                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                                                                    {GARMENT_CATEGORY_OPTIONS.map((category) => {
                                                                        const piece = garmentPieces.find((item) => item.category === category.value);
                                                                        const pieceRefs = (piece?.referenceUrls || []).filter(Boolean);
                                                                        const selectedIndex = pieceRefs.length > 0
                                                                            ? Math.max(0, Math.min(piece?.selectedReferenceIndex ?? 0, pieceRefs.length - 1))
                                                                            : 0;
                                                                        const selectedUrl = pieceRefs[selectedIndex];
                                                                        return (
                                                                            <div key={`${outfit.id}-${category.value}`} className="bg-gray-950/60 border border-gray-800 rounded p-2 space-y-2">
                                                                                <div>
                                                                                    <div className="text-[10px] text-gray-200 font-semibold">{category.label}</div>
                                                                                    <div className="text-[10px] text-gray-500">{category.hint}</div>
                                                                                </div>
                                                                                <div className="w-full h-20 bg-gray-900 rounded border border-gray-700 overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                                                                    {selectedUrl ? (
                                                                                        <img src={selectedUrl} alt={`${outfit.name} ${category.label}`} className="w-full h-full object-cover" />
                                                                                    ) : (
                                                                                        <span>No ref selected</span>
                                                                                    )}
                                                                                </div>
                                                                                <input
                                                                                    value={piece?.prompt || ''}
                                                                                    onChange={(e) => upsertOutfitGarmentPiece(ref.id, outfit.id, category.value, { prompt: e.target.value, name: piece?.name || category.label })}
                                                                                    placeholder={`${category.label} prompt`}
                                                                                    className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-indigo-500"
                                                                                />
                                                                                <div className="flex flex-wrap gap-1.5">
                                                                                    <label className="text-[10px] bg-gray-700 text-white px-2 py-1 rounded cursor-pointer hover:bg-gray-600">
                                                                                        Upload
                                                                                        <input
                                                                                            type="file"
                                                                                            accept="image/*"
                                                                                            multiple
                                                                                            className="hidden"
                                                                                            onChange={async (event) => {
                                                                                                const inputEl = event.currentTarget;
                                                                                                await appendGarmentPieceReferenceFiles(ref.id, outfit, category.value, event.target.files);
                                                                                                inputEl.value = '';
                                                                                            }}
                                                                                        />
                                                                                    </label>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => handleGenerateOutfitGarmentPiece(ref.id, outfit.id, category.value)}
                                                                                        className="text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                                                                    >
                                                                                        {piece?.isGenerating ? 'Generating...' : 'Generate'}
                                                                                    </button>
                                                                                </div>
                                                                                {pieceRefs.length > 0 && (
                                                                                    <div className="flex gap-1.5 overflow-x-auto custom-scrollbar pb-1">
                                                                                        {pieceRefs.map((url, index) => (
                                                                                            <div key={`${outfit.id}-${category.value}-piece-ref-${index}`} className={`relative w-10 h-10 rounded overflow-hidden border ${index === selectedIndex ? 'border-indigo-400' : 'border-gray-700'} flex-shrink-0`}>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={() => setGarmentPieceSelectedReference(ref.id, outfit, category.value, index)}
                                                                                                    className="absolute inset-0"
                                                                                                    title="Select for try-on"
                                                                                                >
                                                                                                    <img src={url} alt={`${category.label} ${index + 1}`} className="w-full h-full object-cover" />
                                                                                                </button>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(event) => {
                                                                                                        event.stopPropagation();
                                                                                                        removeGarmentPieceReference(ref.id, outfit, category.value, url);
                                                                                                    }}
                                                                                                    className="absolute top-0 right-0 w-3.5 h-3.5 rounded-full bg-black/70 text-white text-[8px] leading-none flex items-center justify-center"
                                                                                                    title="Remove"
                                                                                                >
                                                                                                    ×
                                                                                                </button>
                                                                                            </div>
                                                                                        ))}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                            <div className="flex flex-wrap gap-2">
                                                                <button
                                                                    onClick={() => handleRegenerateOutfitImage(ref.id, outfit.id)}
                                                                    className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                                >
                                                                    {outfit.isGenerating ? 'Applying...' : 'Apply to Character'}
                                                                </button>
                                                                <button
                                                                    onClick={() => handleGenerateOutfitAngles(ref.id, outfit.id)}
                                                                    className="text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                                                >
                                                                    {outfit.isGeneratingAngles ? 'Angles...' : 'Generate Angles'}
                                                                </button>
                                                            </div>
                                                            {isMultiAngleModel && (
                                                                <CameraAngleControl
                                                                    yaw={outfit.cameraYaw}
                                                                    pitch={outfit.cameraPitch}
                                                                    onChange={(next) => updateCharacterOutfit(ref.id, outfit.id, next)}
                                                                />
                                                            )}
                                                            {(outfit.multiAngleUrls || []).length > 0 && (
                                                                <div className="space-y-1">
                                                                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Outfit Angles</div>
                                                                    <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                                                        {(outfit.multiAngleUrls || []).map((url, index) => (
                                                                            <button
                                                                                key={`${outfit.id}-angle-${index}`}
                                                                                type="button"
                                                                                onClick={() => updateCharacterOutfit(ref.id, outfit.id, { imageUrl: url })}
                                                                                className={`w-16 h-16 rounded-md overflow-hidden border ${url === outfit.imageUrl ? 'border-indigo-400' : 'border-gray-700'} flex-shrink-0`}
                                                                                title="Set as primary angle"
                                                                            >
                                                                                <img src={url} alt={`${outfit.name} angle ${index + 1}`} className="w-full h-full object-cover" />
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}
                            <button
                                onClick={() => setReferences(prev => [...prev, { id: `char-${Date.now()}`, type: 'character', name: 'New Character', description: '', prompt: '', imageUrl: null, isGenerating: false, tags: [], characterBackground: 'white', characterPerspective: 'full_body' }])}
                                className="w-full rounded-xl border-2 border-dashed border-gray-700 flex items-center justify-center text-gray-500 hover:border-indigo-500 hover:text-indigo-400 transition-all group bg-gray-900/30 py-6"
                            >
                                <span className="text-sm font-medium">Add Character</span>
                            </button>
                        </div>
                    )}
                    {conceptCharacterSubtab === 'ages' && (
                        <div className="pk-stack">
                            <p className="pk-hint">One base age per character; every other age is derived from that base so identity stays locked. Pick a preset or type an age, then generate. Under-18 variants are always rendered fully clothed.</p>
                            {references.filter(r => r.type === 'character').length === 0 && (
                                <div className="pk-empty"><strong>No characters yet</strong><span>Add a character in Base Ref first.</span></div>
                            )}
                            {references.filter(r => r.type === 'character').map((ref) => {
                                const variants = ref.ageVariants || [];
                                const pending = variants.filter((v) => !v.imageUrl && !v.isGenerating).length;
                                return (
                                    <section key={`ages-${ref.id}`} className="pk-card">
                                        <div className="pk-card__head">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <span className="w-12 h-12 rounded-md overflow-hidden flex-shrink-0" style={{ background: 'var(--edit-control-bg)' }}>
                                                    {ref.imageUrl && <img src={ref.imageUrl} alt="" className="w-full h-full object-cover" />}
                                                </span>
                                                <div className="min-w-0">
                                                    <div className="pk-card__title">{ref.name}</div>
                                                    <label className="pk-inline">Base age
                                                        <input type="number" min={1} max={110} value={ref.baseAge ?? ''} placeholder="e.g. 32" onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, baseAge: e.target.value ? Number(e.target.value) : undefined } : r))} />
                                                    </label>
                                                </div>
                                            </div>
                                            <span className="pk-actions">
                                                {pending > 0 && <button type="button" className="edit-text-btn edit-text-btn--primary" onClick={() => { void generateAllAgeVariants(ref.id); }} disabled={!ref.imageUrl}>Generate {pending} missing</button>}
                                            </span>
                                        </div>
                                        {!ref.imageUrl && <div className="pk-alert pk-alert--warn">Generate the base reference first — ages are derived from it.</div>}
                                        <div className="pk-chips">
                                            {AGE_PRESETS.filter((preset) => !variants.some((v) => v.age === preset.age) && preset.age !== ref.baseAge).map((preset) => (
                                                <button key={preset.age} type="button" className="pk-chip" onClick={() => addAgeVariant(ref.id, preset.age, preset.label)}>+ {preset.label} · {preset.age}</button>
                                            ))}
                                            <form className="pk-inline" onSubmit={(e) => { e.preventDefault(); const input = (e.currentTarget.elements.namedItem('age') as HTMLInputElement); const value = Number(input.value); if (value > 0) { addAgeVariant(ref.id, value); input.value = ''; } }}>
                                                <input name="age" type="number" min={1} max={110} placeholder="Custom age" aria-label="Custom age" />
                                                <button type="submit" className="edit-text-btn edit-text-btn--outline">Add</button>
                                            </form>
                                        </div>
                                        {variants.length > 0 && (
                                            <div className="fx-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(7.5rem, 1fr))' }}>
                                                {variants.map((variant) => (
                                                    <div key={variant.id} className="fx-tile fx-tile--div" role="group" aria-label={`${ref.name} at ${variant.age}`}>
                                                        <div className="fx-tile__thumb fx-tile__thumb--square" style={{ aspectRatio: '3 / 4' }}>
                                                            {variant.imageUrl ? <img src={variant.imageUrl} alt="" draggable={false} /> : <div className="fx-tile__placeholder" style={{ opacity: 0.35 }} />}
                                                            {variant.isGenerating && <div className="fx-tile__shimmer" />}
                                                            <span className="fx-tile__badge fx-tile__badge--left">{variant.age}</span>
                                                            <div className="fx-tile__actions">
                                                                <button type="button" className="fx-tile__action fx-tile__action--primary" onClick={() => { void generateAgeVariant(ref.id, variant.id); }} disabled={variant.isGenerating || !ref.imageUrl}>{variant.imageUrl ? 'Again' : 'Generate'}</button>
                                                                {variant.imageUrl && <button type="button" className="fx-tile__action" onClick={() => setFullResView({ url: variant.imageUrl!, title: `${ref.name} · ${variant.age}` })}>View</button>}
                                                                <button type="button" className="fx-tile__action" onClick={() => removeAgeVariant(ref.id, variant.id)} title="Remove this age">×</button>
                                                            </div>
                                                        </div>
                                                        <span className="fx-tile__name">{variant.label}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </section>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Environments Section */}
            {conceptEntityTab === 'environments' && (
                <div>
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-teal-500/20 rounded-lg">
                                <LandscapeIcon className="w-6 h-6 text-teal-400" />
                            </div>
                            <h3 className="text-xl font-bold text-white">Environments</h3>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            {conceptEnvironmentSubtab === 'angles' && (
                                <>
                                    <AngleModelSelect value={angleImageModel} onChange={setAngleImageModel} sameLabel={angleSameLabel} />
                                    <button
                                        onClick={() => handleGenerateAllReferenceAngles('environment')}
                                        className="text-xs font-semibold px-3 py-1.5 rounded bg-teal-700/80 text-white hover:bg-teal-600"
                                    >
                                        Generate All Angles
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                    {conceptEnvironmentSubtab === 'angles' && (
                        <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-lg p-3 mb-4">
                            Generates environment-type-aware coverage from the base reference (AI-planned per location, e.g. bar/apartment/street) with the chosen angle model. Manual zones are used as required detail shots.
                        </div>
                    )}
                    <div className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 ${conceptEnvironmentSubtab === 'time_of_day' ? 'hidden' : ''}`}>
                        {references.filter(r => r.type === 'environment').map(ref => (
                            <ReferenceCard previewModelId={referenceImageModel}
                                aspect={isPortraitAspect(referenceAspectRatio) ? '3 / 4' : aspectRatioToCss(referenceAspectRatio)}
                                key={ref.id}
                                reference={ref}
                                onUpdate={(id, u) => setReferences(prev => prev.map(r => r.id === id ? { ...r, ...u } : r))}
                                showCameraControls={isMultiAngleModel}
                                onGenerateDetails={writeReferencePromptWithAi}
                                onRegenerateImage={async (id) => {
                                    await regenerateReferenceImage(id);
                                }}
                                onUpload={handleReferenceUpload}
                                onImportFromLibrary={(id) => openLibraryPicker({ kind: 'reference', id })}
                                onRemove={(id) => setReferences(prev => prev.filter(r => r.id !== id))}
                                onViewFull={(url, title) => setFullResView({ url, title })}
                                onRelight={openRelightForReference}
                                extraContent={(
                                    <div>
                                        <label className="text-[10px] uppercase tracking-wide text-gray-500">Time of Day</label>
                                        <select
                                            value={ref.environmentTimeOfDay || 'auto'}
                                            onChange={(e) => updateReferenceItem(ref.id, { environmentTimeOfDay: e.target.value as any })}
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                                        >
                                            {ENVIRONMENT_TIME_OPTIONS.map(option => (
                                                <option key={option.value} value={option.value}>{option.label}</option>
                                            ))}
                                        </select>
                                        {conceptEnvironmentSubtab === 'angles' && (
                                            <div className="mt-2 space-y-2">
                                                <div>
                                                    <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-1">Coverage Zones</div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {ENVIRONMENT_ZONE_SUGGESTIONS.map((zone) => {
                                                            const normalizedZone = normalizeCoverageZoneLabel(zone).toLowerCase();
                                                            const selected = (ref.environmentCoverageZones || []).some(
                                                                (item) => normalizeCoverageZoneLabel(item).toLowerCase() === normalizedZone
                                                            );
                                                            return (
                                                                <button
                                                                    key={`${ref.id}-zone-suggestion-${zone}`}
                                                                    type="button"
                                                                    onClick={() => toggleEnvironmentCoverageZone(ref.id, zone)}
                                                                    className={`text-[10px] px-2 py-1 rounded border ${selected ? 'bg-teal-700/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-teal-600'}`}
                                                                >
                                                                    {zone}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                                {(ref.environmentCoverageZones || []).length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {(ref.environmentCoverageZones || []).map((zone) => (
                                                            <button
                                                                key={`${ref.id}-zone-selected-${zone}`}
                                                                type="button"
                                                                onClick={() => toggleEnvironmentCoverageZone(ref.id, zone)}
                                                                className="text-[10px] px-2 py-1 rounded border border-teal-600/70 bg-teal-900/30 text-teal-200"
                                                                title="Remove zone"
                                                            >
                                                                {zone} ×
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                                <div className="flex flex-wrap gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => addCustomEnvironmentCoverageZone(ref.id)}
                                                        className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                    >
                                                        Add Custom Zone
                                                    </button>
                                                    {(ref.environmentCoverageZones || []).length > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => updateReferenceItem(ref.id, { environmentCoverageZones: [] })}
                                                            className="text-[10px] px-2 py-1 rounded bg-gray-800 text-gray-300 hover:text-white"
                                                        >
                                                            Clear Zones
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleGenerateReferenceAngles(ref.id)}
                                                        className="text-[10px] px-2 py-1 rounded bg-teal-700 text-white hover:bg-teal-600"
                                                    >
                                                        {ref.isGeneratingAngles ? 'Angles...' : 'Generate Angles'}
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            />
                        ))}
                        <button onClick={() => setReferences(prev => [...prev, { id: `env-${Date.now()}`, type: 'environment', name: 'New Location', description: '', prompt: '', imageUrl: null, isGenerating: false, tags: [] }])} className="aspect-[4/3] rounded-xl border-2 border-dashed border-gray-700 flex flex-col items-center justify-center text-gray-500 hover:border-teal-500 hover:text-teal-400 transition-all group bg-gray-900/30">
                            <div className="w-12 h-12 rounded-full border-2 border-gray-600 flex items-center justify-center group-hover:border-teal-500 mb-2 transition-colors">
                                <span className="text-2xl font-light">+</span>
                            </div>
                            <span className="text-sm font-medium">Add Location</span>
                        </button>
                    </div>
                    {conceptEnvironmentSubtab === 'time_of_day' && (
                        <div className="space-y-4">
                            {references.filter(r => r.type === 'environment').length === 0 && (
                                <div className="text-sm text-gray-500 bg-gray-900/40 border border-gray-800 rounded-lg p-4">
                                    Add an environment first in Base Ref.
                                </div>
                            )}
                            {references.filter(r => r.type === 'environment').map(ref => (
                                <div key={`${ref.id}-time-of-day`} className="bg-gray-900/50 border border-gray-800 rounded-lg p-4 space-y-3">
                                    <div className="flex items-center gap-3">
                                        <div className="w-20 h-20 rounded border border-gray-700 overflow-hidden bg-gray-950 flex items-center justify-center text-[10px] text-gray-500">
                                            {ref.imageUrl ? <img src={ref.imageUrl} alt={ref.name} className="w-full h-full object-cover" /> : 'No image'}
                                        </div>
                                        <div className="flex-1 space-y-2">
                                            <div className="text-sm font-semibold text-white">{ref.name || 'Environment'}</div>
                                            <select
                                                value={ref.environmentTimeOfDay || 'auto'}
                                                onChange={(e) => updateReferenceItem(ref.id, { environmentTimeOfDay: e.target.value as any })}
                                                className="w-full md:w-64 bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-teal-500"
                                            >
                                                {ENVIRONMENT_TIME_OPTIONS.map(option => (
                                                    <option key={option.value} value={option.value}>{option.label}</option>
                                                ))}
                                            </select>
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => regenerateReferenceImage(ref.id, {
                                                        includeCamera: false,
                                                        promptSuffix: `Focus on ${ref.environmentTimeOfDay || 'auto'} time-of-day lighting and mood`
                                                    })}
                                                    className="text-xs px-3 py-1.5 rounded bg-teal-700 text-white hover:bg-teal-600"
                                                >
                                                    {ref.isGenerating ? 'Generating...' : 'Regenerate Time of Day'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Props & Insignia Section */}
            {conceptEntityTab === 'props' && (
                <div>
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-amber-500/20 rounded-lg">
                                <BoxIcon className="w-6 h-6 text-amber-400" />
                            </div>
                            <h3 className="text-xl font-bold text-white">Props, Weapons & Insignia</h3>
                        </div>
                        {conceptPropSubtab === 'angles' && (
                            <div className="flex items-center gap-2">
                                <AngleModelSelect value={angleImageModel} onChange={setAngleImageModel} sameLabel={angleSameLabel} />
                                <button
                                    onClick={() => handleGenerateAllReferenceAngles('prop')}
                                    className="text-xs font-semibold px-3 py-1.5 rounded bg-amber-700/80 text-white hover:bg-amber-600"
                                >
                                    Generate All Angles
                                </button>
                            </div>
                        )}
                    </div>
                    <div className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 ${conceptPropSubtab === 'state' ? 'hidden' : ''}`}>
                        {references.filter(r => r.type === 'prop').map(ref => (
                            <ReferenceCard previewModelId={referenceImageModel}
                                aspect={isPortraitAspect(referenceAspectRatio) ? '3 / 4' : aspectRatioToCss(referenceAspectRatio)}
                                key={ref.id}
                                reference={ref}
                                onUpdate={(id, u) => setReferences(prev => prev.map(r => r.id === id ? { ...r, ...u } : r))}
                                showCameraControls={isMultiAngleModel}
                                onGenerateDetails={writeReferencePromptWithAi}
                                onRegenerateImage={async (id) => {
                                    await regenerateReferenceImage(id);
                                }}
                                onUpload={handleReferenceUpload}
                                onImportFromLibrary={(id) => openLibraryPicker({ kind: 'reference', id })}
                                onRemove={(id) => setReferences(prev => prev.filter(r => r.id !== id))}
                                onViewFull={(url, title) => setFullResView({ url, title })}
                                onRelight={openRelightForReference}
                                extraContent={conceptPropSubtab === 'angles' ? (
                                    <button
                                        type="button"
                                        onClick={() => handleGenerateReferenceAngles(ref.id)}
                                        className="text-[10px] px-2 py-1 rounded bg-amber-700 text-white hover:bg-amber-600"
                                    >
                                        {ref.isGeneratingAngles ? 'Angles...' : 'Generate Angles'}
                                    </button>
                                ) : undefined}
                            />
                        ))}
                        <button onClick={() => setReferences(prev => [...prev, { id: `prop-${Date.now()}`, type: 'prop', name: 'New Prop', description: '', prompt: '', imageUrl: null, isGenerating: false, tags: [] }])} className="aspect-[4/3] rounded-xl border-2 border-dashed border-gray-700 flex flex-col items-center justify-center text-gray-500 hover:border-amber-500 hover:text-amber-400 transition-all group bg-gray-900/30">
                            <div className="w-12 h-12 rounded-full border-2 border-gray-600 flex items-center justify-center group-hover:border-amber-500 mb-2 transition-colors">
                                <span className="text-2xl font-light">+</span>
                            </div>
                            <span className="text-sm font-medium">Add Prop/Emblem</span>
                        </button>
                    </div>
                    {conceptPropSubtab === 'state' && (
                        <div className="space-y-4">
                            <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-lg p-3">
                                Define prop state variants (e.g. new, damaged, dirty, burnt, wet, glowing) and regenerate.
                            </div>
                            {references.filter(r => r.type === 'prop').length === 0 && (
                                <div className="text-sm text-gray-500 bg-gray-900/40 border border-gray-800 rounded-lg p-4">
                                    Add a prop first in Base Ref.
                                </div>
                            )}
                            {references.filter(r => r.type === 'prop').map(ref => (
                                <div key={`${ref.id}-state-variant`} className="bg-gray-900/50 border border-gray-800 rounded-lg p-4 space-y-3">
                                    <div className="flex items-center gap-3">
                                        <div className="w-20 h-20 rounded border border-gray-700 overflow-hidden bg-gray-950 flex items-center justify-center text-[10px] text-gray-500">
                                            {ref.imageUrl ? <img src={ref.imageUrl} alt={ref.name} className="w-full h-full object-cover" /> : 'No image'}
                                        </div>
                                        <div className="flex-1 space-y-2">
                                            <div className="text-sm font-semibold text-white">{ref.name || 'Prop'}</div>
                                            <textarea
                                                value={ref.propStatePrompt || ''}
                                                onChange={(e) => updateReferenceItem(ref.id, { propStatePrompt: e.target.value })}
                                                rows={2}
                                                placeholder="State prompt (e.g. scratched and weathered metal, partially broken handle)"
                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-amber-500"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => regenerateReferenceImage(ref.id, {
                                                    includeCamera: false,
                                                    promptSuffix: ref.propStatePrompt ? `Prop state: ${ref.propStatePrompt}` : 'Generate a realistic state variation while preserving identity'
                                                })}
                                                className="text-xs px-3 py-1.5 rounded bg-amber-700 text-white hover:bg-amber-600"
                                            >
                                                {ref.isGenerating ? 'Generating...' : 'Generate State Variant'}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
});

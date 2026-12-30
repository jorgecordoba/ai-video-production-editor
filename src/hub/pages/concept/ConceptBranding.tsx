import { BoxIcon } from '../../../components/icons';
import { hub, setFullResView } from '../../state.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { composeReferenceImagePrompt, regenerateReferenceImage } from '../../referenceRender.ts';
import { writeReferencePromptWithAi } from '../../promptWriting.ts';
import { handleReferenceUpload, openLibraryPicker } from '../../libraryPicker.ts';
import { openRelightForReference } from '../../relight.ts';
import { currentReference, updateReferenceItem } from '../../references.ts';
import { ReferenceCard } from '../../components/ReferenceCard.tsx';
import { VariantPrice } from '../../components/VariantPrice.tsx';
import { aspectRatioToCss, isPortraitAspect } from '../../prompts/style.ts';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { DraftTextarea } from '../../components/DraftField.tsx';
import { UsesSetting } from '../../components/UsesSetting.tsx';
import { observer } from '../../../state/observer.ts';

/** Products: the brand's images and their variations. */
export const ConceptBranding = observer(function ConceptBranding() {
    const { conceptEntityTab, conceptBrandingSubtab, referenceImageModel, referenceAspectRatio } = hub.get();
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const isMultiAngleModel = getIsMultiAngleModel();
    return (
        conceptEntityTab === 'branding' && (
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
                            <ReferenceCard compose={composeReferenceImagePrompt}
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
                                        <DraftTextarea
                                            value={ref.brandingColorNotes}
                                            onCommit={(text) => updateReferenceItem(ref.id, { brandingColorNotes: text })}
                                            rows={2}
                                            placeholder="Color variations (e.g. white logo on black, monochrome, red accent)"
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-pink-500"
                                        />
                                        <DraftTextarea
                                            value={ref.brandingApplicationPrompt}
                                            onCommit={(text) => updateReferenceItem(ref.id, { brandingApplicationPrompt: text })}
                                            rows={2}
                                            placeholder="Application context (e.g. logo embroidered on jacket, logo on coffee mug)"
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-pink-500"
                                        />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const { brandingColorNotes, brandingApplicationPrompt } = currentReference(ref);
                                                void regenerateReferenceImage(ref.id, {
                                                    includeCamera: false,
                                                    keepPrevious: true,
                                                    promptSuffix: [
                                                        brandingColorNotes ? `Color variants: ${brandingColorNotes}` : '',
                                                        brandingApplicationPrompt ? `Placement/context: ${brandingApplicationPrompt}` : ''
                                                    ].filter(Boolean).join('. ')
                                                });
                                            }}
                                            className="text-xs px-3 py-1.5 rounded bg-pink-700 text-white hover:bg-pink-600"
                                        >
                                            {ref.isGenerating ? 'Generating...' : 'Generate Variant'}
                                        </button>
                                        <VariantPrice reference={ref} note="Earlier versions stay below." />
                                            {!ref.prompt?.trim() && <UsesSetting use={`prompt:${ref.id}`} />}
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
        )
    );
});

import { BoxIcon } from '../../../components/icons';
import { hub, setFullResView } from '../../state.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { composeReferenceImagePrompt, regenerateReferenceImage } from '../../referenceRender.ts';
import { writeReferencePromptWithAi } from '../../promptWriting.ts';
import { handleReferenceUpload, openLibraryPicker } from '../../libraryPicker.ts';
import { openRelightForReference } from '../../relight.ts';
import { currentReference, updateReferenceItem } from '../../references.ts';
import { getAngleSameLabel, handleGenerateAllReferenceAngles, handleGenerateReferenceAngles, setAngleImageModel } from '../../angles.ts';
import { ReferenceCard } from '../../components/ReferenceCard.tsx';
import { VariantPrice } from '../../components/VariantPrice.tsx';
import { aspectRatioToCss, isPortraitAspect } from '../../prompts/style.ts';
import { AngleModelSelect } from '../../components/ModelSelects.tsx';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { DraftTextarea } from '../../components/DraftField.tsx';
import { UsesSetting } from '../../components/UsesSetting.tsx';
import { observer } from '../../../state/observer.ts';

/** The objects of the story. */
export const ConceptProps = observer(function ConceptProps() {
    const { conceptEntityTab, conceptPropSubtab, angleImageModel, referenceImageModel, referenceAspectRatio } = hub.get();
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const isMultiAngleModel = getIsMultiAngleModel();
    const angleSameLabel = getAngleSameLabel();
    return (
        conceptEntityTab === 'props' && (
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
                        <ReferenceCard compose={composeReferenceImagePrompt}
                            aspect={isPortraitAspect(referenceAspectRatio) ? '3 / 4' : aspectRatioToCss(referenceAspectRatio)}
                            key={ref.id}
                            reference={ref}
                            onUpdate={(id, u) => setReferences(prev => prev.map(r => r.id === id ? { ...r, ...u } : r))}
                            showCameraControls={isMultiAngleModel}
                            showAngles={conceptPropSubtab === 'angles'}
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
                                        <DraftTextarea
                                            value={ref.propStatePrompt}
                                            onCommit={(text) => updateReferenceItem(ref.id, { propStatePrompt: text })}
                                            rows={2}
                                            placeholder="State prompt (e.g. scratched and weathered metal, partially broken handle)"
                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-amber-500"
                                        />
                                        <div className="flex flex-wrap items-center gap-2"><button
                                            type="button"
                                            onClick={() => {
                                                const { propStatePrompt } = currentReference(ref);
                                                void regenerateReferenceImage(ref.id, {
                                                    includeCamera: false,
                                                    promptSuffix: propStatePrompt ? `Prop state: ${propStatePrompt}` : 'Generate a realistic state variation while preserving identity'
                                                });
                                            }}
                                            className="text-xs px-3 py-1.5 rounded bg-amber-700 text-white hover:bg-amber-600"
                                        >
                                            {ref.isGenerating ? 'Generating...' : 'Replace image with this state'}
                                        </button>
                                        <VariantPrice reference={ref} />
                                            {!ref.prompt?.trim() && <UsesSetting use={`prompt:${ref.id}`} />}</div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )
    );
});

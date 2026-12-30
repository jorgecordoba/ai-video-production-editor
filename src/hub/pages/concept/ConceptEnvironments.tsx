import { LandscapeIcon } from '../../../components/icons';
import { hub, setFullResView } from '../../state.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { composeReferenceImagePrompt, regenerateReferenceImage } from '../../referenceRender.ts';
import { writeReferencePromptWithAi } from '../../promptWriting.ts';
import { handleReferenceUpload, openLibraryPicker } from '../../libraryPicker.ts';
import { openRelightForReference } from '../../relight.ts';
import { updateReferenceItem } from '../../references.ts';
import { addCustomEnvironmentCoverageZone, getAngleSameLabel, handleGenerateAllReferenceAngles, handleGenerateReferenceAngles, normalizeCoverageZoneLabel, setAngleImageModel, toggleEnvironmentCoverageZone } from '../../angles.ts';
import { ReferenceCard } from '../../components/ReferenceCard.tsx';
import { VariantPrice } from '../../components/VariantPrice.tsx';
import { aspectRatioToCss, isPortraitAspect } from '../../prompts/style.ts';
import { ENVIRONMENT_TIME_OPTIONS, ENVIRONMENT_ZONE_SUGGESTIONS } from '../../prompts/presets.ts';
import { AngleModelSelect } from '../../components/ModelSelects.tsx';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { UsesSetting } from '../../components/UsesSetting.tsx';
import { observer } from '../../../state/observer.ts';

/** The places, their hours and their angles. */
export const ConceptEnvironments = observer(function ConceptEnvironments() {
    const { conceptEntityTab, conceptEnvironmentSubtab, angleImageModel, referenceImageModel, referenceAspectRatio } = hub.get();
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const isMultiAngleModel = getIsMultiAngleModel();
    const angleSameLabel = getAngleSameLabel();
    return (
        conceptEntityTab === 'environments' && (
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
                        <ReferenceCard compose={composeReferenceImagePrompt}
                            aspect={isPortraitAspect(referenceAspectRatio) ? '3 / 4' : aspectRatioToCss(referenceAspectRatio)}
                            key={ref.id}
                            reference={ref}
                            onUpdate={(id, u) => setReferences(prev => prev.map(r => r.id === id ? { ...r, ...u } : r))}
                            showCameraControls={isMultiAngleModel}
                            showAngles={conceptEnvironmentSubtab === 'angles'}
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
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => regenerateReferenceImage(ref.id, {
                                                    includeCamera: false,
                                                    promptSuffix: `Focus on ${ref.environmentTimeOfDay || 'auto'} time-of-day lighting and mood`
                                                })}
                                                className="text-xs px-3 py-1.5 rounded bg-teal-700 text-white hover:bg-teal-600"
                                            >
                                                {ref.isGenerating ? 'Generating...' : 'Replace image with this time of day'}
                                            </button>
                                            <VariantPrice reference={ref} />
                                            {!ref.prompt?.trim() && <UsesSetting use={`prompt:${ref.id}`} />}
                                        </div>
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

import { describeVoice, resolveCharacterVoice } from '../../../utils/characterVoice';
import { hub, setActiveCharacterSheetId, setFullResView, setVoicePickerTarget } from '../../state.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { generateConceptReferenceImage, writeReferencePromptWithAi } from '../../referenceRender.ts';
import { handleReferenceUpload, openLibraryPicker } from '../../libraryPicker.ts';
import { openRelightForReference } from '../../relight.ts';
import { updateCharacterOutfit } from '../../references.ts';
import { handleGenerateCharacterOutfits, handleGenerateCharacterProfile, handleRegenerateOutfitImage, setOutfitImageModel } from '../../outfits.ts';
import { ReferenceCard } from '../../components/ReferenceCard.tsx';
import { composeCharacterBaseReferencePrompt } from '../../prompts/references.ts';
import { CameraAngleControl } from '../../components/CameraAngleControl.tsx';
import { CHARACTER_BACKGROUND_OPTIONS, CHARACTER_PERSPECTIVE_OPTIONS } from '../../prompts/presets.ts';
import { OutfitModelSelect } from '../../components/ModelSelects.tsx';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getSameAsImageModelLabel } from '../../editModels.ts';
import { DraftTextarea, DraftInput } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** The characters as cards, with their angles. */
export const CharacterCards = observer(function CharacterCards() {
    const { conceptCharacterSubtab, referenceImageModel, outfitImageModel } = hub.get();
    const { references, storyBible } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    const isMultiAngleModel = getIsMultiAngleModel();
    const sameAsImageModelLabel = getSameAsImageModelLabel();
    return (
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
                            <DraftTextarea
                                value={ref.personalityNotes}
                                onCommit={(text) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, personalityNotes: text } : r))}
                                placeholder="Personality & emotional tone"
                                rows={2}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                            />
                            <DraftTextarea
                                value={ref.voiceNotes}
                                onCommit={(text) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, voiceNotes: text } : r))}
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
                            <DraftTextarea
                                value={ref.backstory}
                                onCommit={(text) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, backstory: text } : r))}
                                placeholder="Backstory & history"
                                rows={2}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                            />
                            <DraftTextarea
                                value={ref.characterGoals}
                                onCommit={(text) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, characterGoals: text } : r))}
                                placeholder="Needs, goals, or motivations"
                                rows={2}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                            />
                            <DraftTextarea
                                value={ref.characterArc}
                                onCommit={(text) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, characterArc: text } : r))}
                                placeholder="Arc / change over story"
                                rows={2}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                            />
                            <DraftTextarea
                                value={ref.designNotes}
                                onCommit={(text) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, designNotes: text } : r))}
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
                                                    <DraftInput
                                                        value={outfit.name}
                                                        onCommit={(text) => updateCharacterOutfit(ref.id, outfit.id, { name: text })}
                                                        className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                                    />
                                                    <DraftTextarea
                                                        value={outfit.prompt}
                                                        onCommit={(text) => updateCharacterOutfit(ref.id, outfit.id, { prompt: text })}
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
    );
});

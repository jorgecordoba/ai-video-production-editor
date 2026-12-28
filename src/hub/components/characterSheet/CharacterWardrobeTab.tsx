import React from 'react';
import type { CharacterOutfit, ReferenceItem } from '../../../types';
import type { OutfitImageModel } from '../../models.ts';
import { isLikelyChildReference, MINOR_BODY_BASE_NOTE } from '../../../utils/characterAge';
import { OutfitModelSelect } from '../ModelSelects.tsx';
import { CameraAngleControl } from '../CameraAngleControl.tsx';
import { fileToDataUrl } from './fileToDataUrl.ts';
import { DraftInput, DraftTextarea } from '../DraftField.tsx';
import type { ReferenceChange } from '../../references.ts';
import { observer } from '../../../state/observer.ts';

/** What the character wears. */
export const CharacterWardrobeTab = observer(function CharacterWardrobeTab({ outfitModel, onOutfitModelChange, outfitSameLabel, outfitCount, setOutfitCount, onGenerateOutfits, character, onViewFull, onUpdate, onGenerateSwimsuitBase, onUpdateOutfit, onRegenerateOutfit, onGenerateOutfitAngles, showCameraControls }: {
    outfitModel: OutfitImageModel;
    onOutfitModelChange: (model: OutfitImageModel) => void;
    outfitSameLabel: string;
    outfitCount: number;
    setOutfitCount: React.Dispatch<React.SetStateAction<number>>;
    onGenerateOutfits: (characterId: string, options?: { count?: number; }) => void;
    character: ReferenceItem;
    onViewFull: (url: string, title?: string) => void;
    onUpdate: (id: string, change: ReferenceChange) => void;
    onGenerateSwimsuitBase: (characterId: string) => void;
    onUpdateOutfit: (characterId: string, outfitId: string, updates: Partial<CharacterOutfit>) => void;
    onRegenerateOutfit: (characterId: string, outfitId: string) => void;
    onGenerateOutfitAngles: (characterId: string, outfitId: string) => void;
    showCameraControls: boolean;
}) {
    const outfits = character.outfits || [];
    const update = (change: ReferenceChange) => onUpdate(character.id, change);
    const updateOutfit = (outfitId: string, updates: Partial<CharacterOutfit>) => onUpdateOutfit(character.id, outfitId, updates);
    const appendOutfitReferenceFiles = async (outfit: CharacterOutfit, files: FileList | null) => {
        if (!files || files.length === 0) return;
        const uploaded = await Promise.all(Array.from(files).map((file) => fileToDataUrl(file)));
        const nextUrls = Array.from(new Set([...(outfit.clothingReferenceUrls || []), ...uploaded]));
        updateOutfit(outfit.id, { clothingReferenceUrls: nextUrls });
    };
    const removeOutfitReference = (outfit: CharacterOutfit, url: string) => {
        const nextUrls = (outfit.clothingReferenceUrls || []).filter((item) => item !== url);
        updateOutfit(outfit.id, { clothingReferenceUrls: nextUrls });
    };
    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">Outfit Variations</div>
                <div className="flex items-center gap-2">
                    <OutfitModelSelect value={outfitModel} onChange={onOutfitModelChange} sameLabel={outfitSameLabel} />
                    <select
                        value={outfitCount}
                        onChange={(e) => setOutfitCount(Number(e.target.value) || 4)}
                        className="bg-gray-800 text-white text-xs px-2 py-1.5 rounded border border-gray-700"
                    >
                        <option value={1}>1 outfit</option>
                        <option value={2}>2 outfits</option>
                        <option value={3}>3 outfits</option>
                        <option value={4}>4 outfits</option>
                        <option value={5}>5 outfits</option>
                        <option value={6}>6 outfits</option>
                        <option value={7}>7 outfits</option>
                    </select>
                    <button
                        onClick={() => onGenerateOutfits(character.id, { count: outfitCount })}
                        className="text-xs px-3 py-1.5 rounded bg-indigo-600/80 text-white hover:bg-indigo-500"
                    >
                        {character.isGeneratingOutfits ? 'Generating...' : 'Generate Outfits'}
                    </button>
                </div>
            </div>
            <div className="bg-gray-900/70 border border-gray-800 rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between">
                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Swimsuit Base (Character)</div>
                    <div className="text-[10px] text-gray-500">
                        {character.swimsuitBaseUrl ? 'Configured' : 'Optional, recommended'}
                    </div>
                </div>
                <div className="flex items-start gap-3">
                    <div className="w-20 h-20 bg-gray-950 border border-gray-800 rounded-md overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                        {character.swimsuitBaseUrl ? (
                            <img
                                src={character.swimsuitBaseUrl}
                                alt={`${character.name} swimsuit base`}
                                className="w-full h-full object-cover"
                                onDoubleClick={() => onViewFull(character.swimsuitBaseUrl!, `${character.name} swimsuit base`)}
                            />
                        ) : (
                            <span>No base</span>
                        )}
                    </div>
                    <div className="flex-1 min-w-[200px] space-y-2">
                        <div className="text-[10px] text-gray-400">
                            This base is combined with outfit references to generate a clean outfit reference in white studio background and T-pose.
                        </div>
                        <div className="text-[10px] text-gray-500">
                            {isLikelyChildReference(character) ? MINOR_BODY_BASE_NOTE : 'The AI base is made with Nano Banana 2.'}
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
                                        update({ swimsuitBaseUrl: dataUrl });
                                        inputEl.value = '';
                                    }}
                                />
                            </label>
                            {character.imageUrl && (
                                <button
                                    type="button"
                                    onClick={() => update({ swimsuitBaseUrl: character.imageUrl || undefined })}
                                    className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded hover:bg-gray-700"
                                >
                                    Use Current Character
                                </button>
                            )}
                            {character.imageUrl && !isLikelyChildReference(character) && (
                                <button
                                    type="button"
                                    onClick={() => onGenerateSwimsuitBase(character.id)}
                                    disabled={!!character.isGeneratingSwimsuitBase}
                                    className="text-[10px] bg-indigo-700 text-white px-2 py-1 rounded hover:bg-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed"
                                >
                                    {character.isGeneratingSwimsuitBase ? 'Generating Base...' : 'AI Swimsuit Base'}
                                </button>
                            )}
                            {character.swimsuitBaseUrl && (
                                <button
                                    type="button"
                                    onClick={() => update({ swimsuitBaseUrl: '' })}
                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            {outfits.length === 0 && (
                <div className="text-xs text-gray-500">No outfits generated yet.</div>
            )}
            <div className="space-y-3">
                {outfits.map(outfit => {
                    const outfitRefs = (outfit.clothingReferenceUrls || []).filter(Boolean);
                    const outfitRefCount = outfitRefs.length;
                    return (
                        <div key={outfit.id} className="bg-gray-900/70 border border-gray-800 rounded-xl p-4 space-y-3">
                            <div className="flex gap-4">
                                <div className="w-28 h-28 bg-gray-800 rounded-lg overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                    {outfit.imageUrl ? (
                                        <img src={outfit.imageUrl} className="w-full h-full object-cover" alt={outfit.name} />
                                    ) : (
                                        <span>No image</span>
                                    )}
                                </div>
                                <div className="flex-1 space-y-2">
                                    <DraftInput
                                        value={outfit.name}
                                        onCommit={(text) => updateOutfit(outfit.id, { name: text })}
                                        className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <DraftTextarea
                                        value={outfit.prompt}
                                        onCommit={(text) => updateOutfit(outfit.id, { prompt: text })}
                                        rows={2}
                                        className="w-full bg-gray-800 text-white text-[10px] p-2 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <div className="text-[10px] text-gray-500">
                                        {(character.swimsuitBaseUrl ? 'Swimsuit base active' : 'No swimsuit base') + ` · ${outfitRefCount} outfit ref${outfitRefCount === 1 ? '' : 's'}`}
                                    </div>
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <div className="text-[10px] uppercase tracking-wide text-gray-500">Outfit References</div>
                                            <label className="text-[10px] bg-gray-700 text-white px-2 py-1 rounded cursor-pointer hover:bg-gray-600">
                                                Add Refs
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    className="hidden"
                                                    onChange={async (event) => {
                                                        const inputEl = event.currentTarget;
                                                        await appendOutfitReferenceFiles(outfit, event.target.files);
                                                        inputEl.value = '';
                                                    }}
                                                />
                                            </label>
                                        </div>
                                        <div className="text-[10px] text-amber-300">
                                            Use garment-only refs (no person/model/mannequin visible).
                                        </div>
                                        {outfitRefs.length === 0 ? (
                                            <div className="text-[10px] text-gray-500">
                                                Add garment references (e.g. jacket, pants, shoes) without any human in frame.
                                            </div>
                                        ) : (
                                            <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                                {outfitRefs.map((url, index) => (
                                                    <div key={`${outfit.id}-cloth-ref-${index}`} className="relative w-16 h-16 rounded-md overflow-hidden border border-gray-700 flex-shrink-0 bg-gray-900">
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewFull(url, `${outfit.name} reference ${index + 1}`)}
                                                            className="absolute inset-0"
                                                        >
                                                            <img src={url} alt={`${outfit.name} reference ${index + 1}`} className="w-full h-full object-cover" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={(event) => {
                                                                event.stopPropagation();
                                                                removeOutfitReference(outfit, url);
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
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            onClick={() => onRegenerateOutfit(character.id, outfit.id)}
                                            className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                        >
                                            {outfit.isGenerating ? 'Generating...' : 'Regenerate'}
                                        </button>
                                        <button
                                            onClick={() => onGenerateOutfitAngles(character.id, outfit.id)}
                                            className="text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                        >
                                            {outfit.isGeneratingAngles ? 'Angles...' : 'Generate Angles'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                            {showCameraControls && (
                                <CameraAngleControl
                                    yaw={outfit.cameraYaw}
                                    pitch={outfit.cameraPitch}
                                    onChange={(next) => updateOutfit(outfit.id, next)}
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
                                                onClick={() => updateOutfit(outfit.id, { imageUrl: url })}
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
                    )
                })}
            </div>
        </div>
    );
});

import { setFullResView } from '../../state.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { updateCharacterOutfit } from '../../references.ts';
import { handleGenerateOutfitAngles } from '../../outfitAngles.ts';
import { appendGarmentPieceReferenceFiles, appendOutfitReferenceFiles, handleGenerateOutfitGarmentPiece, handleRegenerateOutfitImage, removeGarmentPieceReference, removeOutfitReference, setGarmentPieceSelectedReference, upsertOutfitGarmentPiece } from '../../outfits.ts';
import { CameraAngleControl } from '../../components/CameraAngleControl.tsx';
import { GARMENT_CATEGORY_OPTIONS } from '../../prompts/presets.ts';
import type { CharacterOutfit, ReferenceItem } from '../../../types';
import { DraftInput, DraftTextarea } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** One outfit: its clothes, its pieces and its images. */
export const OutfitCard = observer(function OutfitCard({ outfit, character }: {
    outfit: CharacterOutfit;
    character: ReferenceItem;
}) {
    const isMultiAngleModel = getIsMultiAngleModel();
    const outfitRefs = (outfit.clothingReferenceUrls || []).filter(Boolean);
    const garmentPieces = outfit.garmentPieces || [];
    const garmentRefCount = garmentPieces.reduce(
        (sum, piece) => sum + (piece.referenceUrls || []).filter(Boolean).length,
        0
    );
    return (
        <div className="bg-gray-900/60 border border-gray-800 rounded-lg p-3 space-y-3">
            <div className="flex gap-3">
                <button
                    type="button"
                    onClick={() => outfit.imageUrl && setFullResView({ url: outfit.imageUrl, title: `${character.name} - ${outfit.name}` })}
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
                    <DraftInput
                        value={outfit.name}
                        onCommit={(text) => updateCharacterOutfit(character.id, outfit.id, { name: text })}
                        className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                    />
                    <DraftTextarea
                        value={outfit.prompt}
                        onCommit={(text) => updateCharacterOutfit(character.id, outfit.id, { prompt: text })}
                        rows={2}
                        className="w-full bg-gray-800 text-white text-[10px] p-2 rounded border border-gray-700 focus:border-indigo-500"
                    />
                    <div className="text-[10px] text-gray-500">
                        {(character.swimsuitBaseUrl ? 'Swimsuit base active' : 'No swimsuit base') + ` · ${outfitRefs.length + garmentRefCount} outfit ref${outfitRefs.length + garmentRefCount === 1 ? '' : 's'}`}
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
                                await appendOutfitReferenceFiles(character.id, outfit, event.target.files);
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
                                        removeOutfitReference(character.id, outfit, url);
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
                                <DraftInput
                                    value={piece?.prompt}
                                    onCommit={(text) => upsertOutfitGarmentPiece(character.id, outfit.id, category.value, { prompt: text, name: piece?.name || category.label })}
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
                                                await appendGarmentPieceReferenceFiles(character.id, outfit, category.value, event.target.files);
                                                inputEl.value = '';
                                            }}
                                        />
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => handleGenerateOutfitGarmentPiece(character.id, outfit.id, category.value)}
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
                                                    onClick={() => setGarmentPieceSelectedReference(character.id, outfit, category.value, index)}
                                                    className="absolute inset-0"
                                                    title="Select for try-on"
                                                >
                                                    <img src={url} alt={`${category.label} ${index + 1}`} className="w-full h-full object-cover" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        removeGarmentPieceReference(character.id, outfit, category.value, url);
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
                    onClick={() => handleRegenerateOutfitImage(character.id, outfit.id)}
                    className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                >
                    {outfit.isGenerating ? 'Applying...' : 'Apply to Character'}
                </button>
                <button
                    onClick={() => handleGenerateOutfitAngles(character.id, outfit.id)}
                    className="text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                >
                    {outfit.isGeneratingAngles ? 'Angles...' : 'Generate Angles'}
                </button>
            </div>
            {isMultiAngleModel && (
                <CameraAngleControl
                    yaw={outfit.cameraYaw}
                    pitch={outfit.cameraPitch}
                    onChange={(next) => updateCharacterOutfit(character.id, outfit.id, next)}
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
                                onClick={() => updateCharacterOutfit(character.id, outfit.id, { imageUrl: url })}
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
});

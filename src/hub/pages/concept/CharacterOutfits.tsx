import { OutfitCard } from './OutfitCard.tsx';
import { bodyBaseProblem } from '../../../utils/characterAge';
import { hub, setFullResView } from '../../state.ts';
import { updateCharacterReference } from '../../references.ts';
import { imageDataUrl } from '../../imageFiles.ts';
import { handleGenerateCharacterOutfits, handleGenerateCharacterSwimsuitBase, setOutfitImageModel } from '../../outfits.ts';
import { OutfitModelSelect } from '../../components/ModelSelects.tsx';
import { projectStore } from '../../../project/session.ts';
import { getSameAsImageModelLabel } from '../../editModels.ts';
import { observer } from '../../../state/observer.ts';

/** The outfits of every character. */
export const CharacterOutfits = observer(function CharacterOutfits() {
    const { conceptCharacterSubtab, outfitImageModel } = hub.get();
    const { references } = projectStore.get();
    const sameAsImageModelLabel = getSameAsImageModelLabel();
    return (
        conceptCharacterSubtab === 'outfits' && (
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
                                                const dataUrl = await imageDataUrl(file);
                                                if (dataUrl) updateCharacterReference(ref.id, { swimsuitBaseUrl: dataUrl });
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
                                    {ref.imageUrl && !bodyBaseProblem(ref) && (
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
                                    {bodyBaseProblem(ref) || 'The AI base is made with Nano Banana 2.'}
                                </div>
                            </div>
                            <div className="space-y-3">
                                {(ref.outfits || []).length === 0 ? (
                                    <div className="text-xs text-gray-500 bg-gray-900/40 border border-gray-800 rounded-lg p-3">
                                        No outfits yet. Click <span className="text-gray-300 font-semibold">Generate Outfits</span> to begin.
                                    </div>
                                ) : (
                                    (ref.outfits || []).map(outfit => {
                                        return (
                                            <OutfitCard key={outfit.id} outfit={outfit} character={ref} />
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        )
    );
});

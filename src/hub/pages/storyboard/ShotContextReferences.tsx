import type { ShotPrompt } from '../../../types';
import { isGeminiEmbedding2Configured } from '../../../services/geminiEmbeddingService';
import { fileToBase64 } from '../../../utils/helpers';
import { LibraryImagePicker } from '../../../components/LibraryImagePicker';
import { appendPickedImageToShotContext, removeShotContextReference } from '../../../utils/shotContextComposer';
import { hub, setContextRefPicker } from '../../state.ts';
import { pushUiStatus, setError } from '../../status.ts';
import { projectStore } from '../../../project/session.ts';
import { formatShotLabel } from '../../scenes.ts';
import { handleAddConceptReferenceToShot } from '../../storyboard.ts';
import { handleSuggestGeminiContextForShot } from '../../contextMemory.ts';
import { CONTEXT_TAG_OPTIONS } from '../../prompts/presets.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getFilmingLibraryImages } from '../../filmingLibrary.ts';
import { DraftInput } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** The extra images a shot sends with its frame, each with a tag and a note, and what the context memory suggests. */
export const ShotContextReferences = observer(function ShotContextReferences({ shot }: {
    shot: ShotPrompt;
}) {
    const { geminiContextShotId, contextRefPicker } = hub.get();
    const { references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const filmingLibraryImages = getFilmingLibraryImages();
    const contextReferences = shot.contextReferences || [];
    const geminiContextNote = (shot.analysisNotes || []).find((entry) => entry.startsWith('Gemini Context')) || null;
    const continuityAutoRefineNote = shot.continuityRefinementSummary || (shot.analysisNotes || []).find((entry) => entry.startsWith('Continuity Auto-Refine')) || null;
    const quickCharacterRefs = references.filter(ref => ref.type === 'character');
    const quickEnvironmentRefs = references.filter(ref => ref.type === 'environment');
    const quickObjectRefs = references.filter(ref => ref.type === 'product' || ref.type === 'prop');
    return (
        <div className="pt-2 border-t border-gray-700/60">
            <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] uppercase tracking-wide text-gray-500">Context References</span>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={async () => {
                            try {
                                const result = await handleSuggestGeminiContextForShot(shot.shot);
                                setError(null);
                                if (result.addedCount > 0) {
                                    pushUiStatus(`Shot ${formatShotLabel(shot)}: added ${result.addedCount} Gemini context reference(s).`);
                                } else {
                                    pushUiStatus(`Shot ${formatShotLabel(shot)}: Gemini Context refreshed existing anchors.`);
                                }
                            } catch (contextError) {
                                const message = contextError instanceof Error ? contextError.message : 'Gemini Context failed.';
                                setError(message);
                            }
                        }}
                        disabled={geminiContextShotId === shot.shot || !isGeminiEmbedding2Configured()}
                        className="text-[10px] text-cyan-300 hover:text-cyan-200 font-semibold disabled:text-gray-600"
                    >
                        {geminiContextShotId === shot.shot ? 'Matching...' : 'Gemini Context'}
                    </button>
                    <button
                        onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                            ...s,
                            contextReferences: [
                                ...(s.contextReferences || []),
                                { id: `ctx-${Date.now()}`, name: '', purpose: '', tag: 'other', imageUrl: undefined }
                            ]
                        } : s))}
                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                    >
                        + Add
                    </button>
                    <button
                        type="button"
                        onClick={() => setContextRefPicker((current) => (current === shot.shot ? null : shot.shot))}
                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                        data-testid={`storyboard.shot-${shot.shot}.context-refs.library`}
                    >
                        + From library
                    </button>
                </div>
            </div>
            {geminiContextNote && (
                <div className="mb-2 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-100">
                    {geminiContextNote}
                </div>
            )}
            {continuityAutoRefineNote && (
                <div className="mb-2 rounded-md border border-fuchsia-500/20 bg-fuchsia-500/10 px-2 py-1 text-[10px] text-fuchsia-100">
                    {continuityAutoRefineNote}
                </div>
            )}
            <div className="mb-2 grid grid-cols-1 gap-2">
                <select
                    value=""
                    onChange={(e) => {
                        const id = e.target.value;
                        if (id) handleAddConceptReferenceToShot(shot.shot, id);
                        e.currentTarget.value = '';
                    }}
                    className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-indigo-500"
                >
                    <option value="">+ Character</option>
                    {quickCharacterRefs.map(ref => (
                        <option key={ref.id} value={ref.id}>{ref.name}</option>
                    ))}
                </select>
                <select
                    value=""
                    onChange={(e) => {
                        const id = e.target.value;
                        if (id) {
                            handleAddConceptReferenceToShot(shot.shot, id);
                        }
                        e.currentTarget.value = '';
                    }}
                    className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-teal-500"
                >
                    <option value="">+ Environment</option>
                    {quickEnvironmentRefs.map(ref => (
                        <option key={ref.id} value={ref.id}>
                            {ref.name}
                        </option>
                    ))}
                </select>
                <select
                    value=""
                    onChange={(e) => {
                        const id = e.target.value;
                        if (id) handleAddConceptReferenceToShot(shot.shot, id);
                        e.currentTarget.value = '';
                    }}
                    className="w-full bg-gray-900 text-white text-[10px] p-1.5 rounded border border-gray-700 focus:border-amber-500"
                >
                    <option value="">+ Prop / Product</option>
                    {quickObjectRefs.map(ref => (
                        <option key={ref.id} value={ref.id}>{ref.name}</option>
                    ))}
                </select>
            </div>
            {contextRefPicker === shot.shot && (
                <div className="mb-2">
                    <LibraryImagePicker
                        images={filmingLibraryImages}
                        emptyText="No images in Concept, the storyboard or the media library yet."
                        testId={`storyboard.shot-${shot.shot}.context-refs.library-picker`}
                        title={`Add context references · Shot ${formatShotLabel(shot)}`}
                        multi
                        selectedUrls={contextReferences.map((ctx) => ctx.imageUrl).filter((url): url is string => Boolean(url))}
                        onClose={() => setContextRefPicker(null)}
                        onPick={(image) => {
                            const id = `ctx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? appendPickedImageToShotContext(s, image, references, id) : s));
                        }}
                    />
                </div>
            )}
            <div className="space-y-2">
                {contextReferences.map((ref, index) => {
                    const refUploadId = `ctx-upload-${shot.shot}-${ref.id}`;
                    return (
                        <div key={ref.id} className="flex gap-2 bg-gray-900/60 border border-gray-700 rounded-lg p-2">
                            <input
                                id={refUploadId}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    // Raster images only (no SVG or untyped files) for a reference sent to models (#66).
                                    if (!/^image\/(png|jpe?g|webp|gif|avif)$/i.test(file.type)) {
                                        setError('Use a PNG, JPEG, WebP, GIF or AVIF image.');
                                        if (e.currentTarget) e.currentTarget.value = '';
                                        return;
                                    }
                                    const attachFile = async () => {
                                        const base64 = await fileToBase64(file);
                                        const dataUrl = `data:${file.type};base64,${base64}`;
                                        setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                            ...s,
                                            contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, imageUrl: dataUrl, userImage: true } : ctx)
                                        } : s));
                                    };
                                    attachFile();
                                    if (e.currentTarget) e.currentTarget.value = '';
                                }}
                            />
                            <div className="w-16 h-16 bg-gray-800 rounded-md overflow-hidden flex items-center justify-center text-gray-500 text-[10px]">
                                {ref.imageUrl ? (
                                    <img src={ref.imageUrl} className="w-full h-full object-cover" alt={ref.name || `Context ${index + 1}`} />
                                ) : (
                                    <span>No Image</span>
                                )}
                            </div>
                            <div className="flex-1 space-y-1">
                                <DraftInput
                                    value={ref.name}
                                    onCommit={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, name: text } : ctx)
                                    } : s))}
                                    placeholder="Name (e.g., Wardrobe)"
                                    className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                />
                                <DraftInput
                                    value={ref.purpose}
                                    onCommit={(text) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, purpose: text } : ctx)
                                    } : s))}
                                    placeholder="Purpose (e.g., match lighting)"
                                    className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                />
                                <select
                                    value={ref.tag || 'other'}
                                    onChange={(e) => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                        ...s,
                                        contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, tag: e.target.value as any } : ctx)
                                    } : s))}
                                    className="w-full bg-gray-800 text-white text-xs p-1.5 rounded border border-gray-600 focus:border-indigo-500"
                                >
                                    {CONTEXT_TAG_OPTIONS.map(option => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </select>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        onClick={() => document.getElementById(refUploadId)?.click()}
                                        className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                    >
                                        Upload
                                    </button>
                                    {ref.imageUrl && (
                                        <button
                                            onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? {
                                                ...s,
                                                contextReferences: (s.contextReferences || []).map(ctx => ctx.id === ref.id ? { ...ctx, imageUrl: undefined, userImage: undefined } : ctx)
                                            } : s))}
                                            className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                        >
                                            Clear
                                        </button>
                                    )}
                                    <button
                                        onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? removeShotContextReference(s, ref.id, references) : s))}
                                        className="text-[10px] px-2 py-1 rounded bg-red-900/60 text-red-200 hover:bg-red-700"
                                    >
                                        Remove
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
});

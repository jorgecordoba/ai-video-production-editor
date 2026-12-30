import { SparklesIcon, UploadIcon } from '../../../components/icons';
import { hub } from '../../state.ts';
import { moodboardFileInputRef } from '../../inputs.ts';
import { autoLinkMoodboardToConcept, getMoodboardImages, getMoodboardItems, getMoodboardLimit, handleApproveMoodboardLink, handleMoodboardRemove, handleMoodboardUpload, handleRejectMoodboardLink, setMoodboardWithConcept } from '../../moodboard.ts';
import { app } from '../../../app/appState.ts';
import { observer } from '../../../state/observer.ts';

/** What the moodboard gives the script. */
export const ScriptMoodboardSection = observer(function ScriptMoodboardSection() {
    const { moodboardLinkSummary, moodboardLinkProgress, moodboardLinkReport } = hub.get();
    const { apiKeyReady } = app.get();
    const images = getMoodboardImages();
    const sent = getMoodboardItems();
    const limit = getMoodboardLimit();
    return (
        <details className="script-section">
            <summary className="script-section__summary"><span>Moodboard</span><small>{images.length ? `${images.length} image${images.length === 1 ? '' : 's'}, ${sent.length} sent with Concept` : 'Style references'}</small></summary>
            <p className="text-xs text-gray-400">The same images as Moodboard in the side menu. The ticked ones go with every image made in Concept, as style references.</p>
                <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            type="file"
                            ref={moodboardFileInputRef}
                            onChange={(e) => {
                                handleMoodboardUpload(e.target.files);
                                if (e.currentTarget) e.currentTarget.value = '';
                            }}
                            className="hidden"
                            accept="image/*"
                            multiple
                        />
                        <button
                            onClick={() => moodboardFileInputRef.current?.click()}
                            className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-2 rounded flex items-center gap-2"
                        >
                            <UploadIcon className="w-3 h-3" /> Upload Images
                        </button>
                        <button
                            onClick={() => autoLinkMoodboardToConcept()}
                            disabled={sent.length === 0 || !apiKeyReady}
                            className="text-xs bg-emerald-700 hover:bg-emerald-600 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white px-3 py-2 rounded flex items-center gap-2"
                        >
                            <SparklesIcon className="w-3 h-3" /> Auto-Link to Concept
                        </button>
                        {sent.length > 0 && (
                            <button
                                onClick={() => setMoodboardWithConcept(images.map((item) => item.id), false)}
                                className="text-xs bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded"
                            >
                                Send none
                            </button>
                        )}
                    </div>
                    {limit && <p className="text-xs text-amber-300" role="status">{limit}</p>}
                    {moodboardLinkSummary && (
                        <div className="text-xs text-emerald-300 bg-emerald-900/20 border border-emerald-700/40 rounded-lg px-3 py-2">
                            {moodboardLinkSummary}
                        </div>
                    )}
                    {moodboardLinkProgress && (
                        <div className="text-xs text-sky-200 bg-sky-900/20 border border-sky-700/40 rounded-lg px-3 py-2">
                            {moodboardLinkProgress.phase === 'analyzing' ? 'Analyzing' : 'Mapping'}{' '}
                            {moodboardLinkProgress.processed}/{moodboardLinkProgress.total}
                        </div>
                    )}
                    {moodboardLinkReport.length > 0 && (
                        <div className="border border-gray-700 rounded-lg p-3 bg-gray-900/40 space-y-2">
                            <div className="text-[10px] uppercase tracking-wider text-gray-400">Auto-Link Report</div>
                            <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                                {moodboardLinkReport.map((entry) => (
                                    <div key={`${entry.itemId}-${entry.action}-${entry.targetName || 'none'}`} className="flex items-start justify-between gap-3 text-[11px] border border-gray-800 rounded px-2 py-1 bg-gray-900/60">
                                        <div className="min-w-0">
                                            <div className="text-gray-200 truncate">{entry.label}</div>
                                            <div className="text-gray-500 truncate">
                                                {entry.type}
                                                {entry.targetName ? ` -> ${entry.targetName}` : ''}
                                                {` (${Math.round(entry.confidence * 100)}%)`}
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <div className={
                                                entry.action === 'linked'
                                                    ? 'text-emerald-300'
                                                    : entry.action === 'created'
                                                        ? 'text-indigo-300'
                                                        : 'text-amber-300'
                                            }>
                                                {entry.action}
                                            </div>
                                            <div className="text-gray-500">{entry.reason}</div>
                                            {(entry.action === 'linked' || entry.action === 'created') && entry.decision === 'pending' && (
                                                <div className="mt-1 flex items-center justify-end gap-1">
                                                    <button
                                                        onClick={() => handleApproveMoodboardLink(entry.itemId)}
                                                        className="text-[10px] px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white"
                                                    >
                                                        Approve
                                                    </button>
                                                    <button
                                                        onClick={() => handleRejectMoodboardLink(entry.itemId)}
                                                        className="text-[10px] px-2 py-1 rounded bg-red-700 hover:bg-red-600 text-white"
                                                    >
                                                        Reject
                                                    </button>
                                                </div>
                                            )}
                                            {(entry.action === 'linked' || entry.action === 'created') && entry.decision !== 'pending' && (
                                                <div className={entry.decision === 'approved' ? 'text-[10px] text-emerald-300 mt-1' : 'text-[10px] text-red-300 mt-1'}>
                                                    {entry.decision}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {images.length === 0 ? (
                        <div className="text-xs text-gray-500 border border-dashed border-gray-700 rounded-lg p-4 text-center">
                            No images yet. Upload the look you want: colours, light, sets.
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-3">
                            {images.map((item, index) => (
                                <figure key={item.id} className="m-0 space-y-1">
                                    <img src={item.url} alt={item.label || `Moodboard ${index + 1}`} className="w-full aspect-video object-cover rounded-lg border border-[var(--app-border)]" />
                                    <figcaption className="flex items-center justify-between gap-2 text-[11px] text-[var(--app-text)]">
                                        <label className="mood-send flex items-center gap-1.5 cursor-pointer">
                                            <input type="checkbox" aria-label={`Send ${item.label || `image ${index + 1}`} with Concept`} checked={item.withConcept === true} onChange={(e) => setMoodboardWithConcept([item.id], e.target.checked)} />
                                            Send
                                        </label>
                                        <button type="button" onClick={() => handleMoodboardRemove(item.id)} aria-label={`Delete ${item.label || `image ${index + 1}`} from Moodboard`} title="Also deletes it from Moodboard. Undo brings it back." className="text-[var(--app-muted)] hover:text-[var(--app-danger)] hover:underline">Delete</button>
                                    </figcaption>
                                </figure>
                            ))}
                        </div>
                    )}
                </div>
        </details>
    );
});

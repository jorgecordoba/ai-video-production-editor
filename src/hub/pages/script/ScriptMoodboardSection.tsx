import { SparklesIcon, TrashIcon, UploadIcon } from '../../../components/icons';
import { hub, setShowMoodboard } from '../../state.ts';
import { moodboardFileInputRef } from '../../inputs.ts';
import { autoLinkMoodboardToConcept, getMoodboardItems, handleApproveMoodboardLink, handleMoodboardClear, handleMoodboardRemove, handleMoodboardUpload, handleRejectMoodboardLink } from '../../moodboard.ts';
import { app } from '../../../app/appState.ts';
import { observer } from '../../../state/observer.ts';

/** What the moodboard gives the script. */
export const ScriptMoodboardSection = observer(function ScriptMoodboardSection() {
    const { showMoodboard, moodboardLinkSummary, moodboardLinkProgress, moodboardLinkReport } = hub.get();
    const { apiKeyReady } = app.get();
    const moodboardItems = getMoodboardItems();
    return (
        <details className="script-section">
            <summary className="script-section__summary"><span>Moodboard</span><small>Style references for preproduction</small></summary>
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="text-xs text-gray-400">Collect style references for preproduction.</p>
                </div>
                <button
                    onClick={() => setShowMoodboard(prev => !prev)}
                    className="text-xs text-indigo-300 hover:text-white font-semibold"
                >
                    {showMoodboard ? 'Hide' : 'Create'}
                </button>
            </div>
            {!showMoodboard ? (
                <div className="mt-4 text-sm text-gray-400">
                    Add a moodboard when you want visual direction before concepting.
                </div>
            ) : (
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
                            disabled={moodboardItems.length === 0 || !apiKeyReady}
                            className="text-xs bg-emerald-700 hover:bg-emerald-600 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white px-3 py-2 rounded flex items-center gap-2"
                        >
                            <SparklesIcon className="w-3 h-3" /> Auto-Link to Concept
                        </button>
                        {moodboardItems.length > 0 && (
                            <button
                                onClick={handleMoodboardClear}
                                className="text-xs bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded flex items-center gap-2"
                            >
                                <TrashIcon className="w-3 h-3" /> Clear
                            </button>
                        )}
                        <span className="text-xs text-gray-500">{moodboardItems.length} items</span>
                    </div>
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
                    {moodboardItems.length === 0 ? (
                        <div className="text-xs text-gray-500 border border-dashed border-gray-700 rounded-lg p-4 text-center">
                            Upload references if you want a moodboard.
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-3">
                            {moodboardItems.map(item => (
                                <div key={item.id} className="relative aspect-video bg-gray-900 rounded-lg overflow-hidden border border-gray-700">
                                    <img src={item.url} alt="Moodboard" className="w-full h-full object-cover" />
                                    <button
                                        onClick={() => handleMoodboardRemove(item.id)}
                                        className="absolute top-2 right-2 bg-black/60 text-white text-[10px] px-2 py-1 rounded"
                                    >
                                        Remove
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </details>
    );
});

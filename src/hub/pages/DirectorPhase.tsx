import { offered } from '../../config/offered.ts';
import { AudioIcon, CameraIcon, ClapperboardIcon, GridIcon, MagicWandIcon, ScriptIcon, SparklesIcon, UploadIcon } from '../../components/icons';
import {
    hub,
    setActiveDirectorSnapshotId,
    setDirectorAudioSourceName,
    setDirectorAudioStatus,
    setDirectorAudioTranscript,
    setDirectorPersona,
    setDirectorSceneListInput,
    setDirectorSceneRangeEnd,
    setDirectorSceneRangeStart,
    setDirectorSceneTargetMode,
    setDirectorSnapshotName,
    setDirectorTreatment,
    setIsDirectorVoiceOpen,
} from '../state.ts';
import { updateBible } from '../storyBible.ts';
import {
    getDirectorStoryboardSnapshots,
    handleApplyDirectorToStoryboard,
    handleDeleteDirectorSnapshot,
    handleLoadDirectorSnapshot,
    handleRunDirector,
    handleSaveCurrentDirectorSnapshot,
} from '../director.ts';
import { getDetectedScriptSceneCount, getDirectorSceneScope, getDirectorSceneSelectionEnabled, handleUseMissingShotSceneScope } from '../sceneScope.ts';
import { directorAudioInputRef } from '../inputs.ts';
import { applyDirectorTranscriptToScript, handleDirectorAudioUpload } from '../script.ts';
import { DraftInput } from '../components/DraftField.tsx';
import { UsesSetting } from '../components/UsesSetting.tsx';
import { observer } from '../../state/observer.ts';
import { app } from '../../app/appState.ts';
import { getDirectorPersonas, getShowPersonas } from '../personas.ts';
import { getMissingStoryboardSceneNumbers } from '../scenes.ts';

export const DirectorPhase = observer(function DirectorPhase() {
    const {
        directorPersona,
        directorTreatment,
        isDirecting,
        directorSceneTargetMode,
        directorSceneRangeStart,
        directorSceneRangeEnd,
        directorSceneListInput,
        directorSnapshotName,
        activeDirectorSnapshotId,
        isDirectorAudioTranscribing,
        directorAudioStatus,
        directorAudioTranscript,
        directorAudioSourceName,
    } = hub.get();
    const { apiKeyReady } = app.get();
    const directorPersonas = getDirectorPersonas();
    const directorSceneSelectionEnabled = getDirectorSceneSelectionEnabled();
    const directorSceneScope = getDirectorSceneScope();
    const detectedScriptSceneCount = getDetectedScriptSceneCount();
    const missingStoryboardSceneNumbers = getMissingStoryboardSceneNumbers();
    const directorStoryboardSnapshots = getDirectorStoryboardSnapshots();
    return (
        <div className="h-full flex flex-col gap-6">
            <>
                <div className="phase-bar flex justify-between items-end">
                    <div>
                        <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                            <ClapperboardIcon className="w-8 h-8 text-indigo-400" /> AI Director Mode
                        </h2>
                        <p className="text-gray-400 text-sm mt-1">
                            Turn your script into a shot list with cinematic direction.
                        </p>
                    </div>
                    <div className="flex gap-2 items-center">
                        {getShowPersonas() && (
                            <div className="bg-gray-800 border border-gray-700 rounded-lg px-2 py-1">
                                <select
                                    value={directorPersona}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        setDirectorPersona(next);
                                        updateBible({ directorPersona: next });
                                    }}
                                    className="bg-gray-800 text-white text-xs font-semibold focus:outline-none"
                                >
                                    {directorPersonas.map((persona) => (
                                        <option key={persona.id} value={persona.id}>{persona.label}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                        {offered.liveVoice && (
                            <button
                                type="button"
                                onClick={() => setIsDirectorVoiceOpen(true)}
                                disabled={!apiKeyReady}
                                className="bg-gray-800 hover:bg-gray-700 disabled:bg-gray-900 disabled:text-gray-500 disabled:cursor-not-allowed border border-gray-700 text-white font-bold py-2 px-4 rounded-lg shadow-lg flex items-center gap-2"
                            >
                                <AudioIcon className="w-4 h-4" />
                                Talk to Director
                            </button>
                        )}
                        {!directorTreatment ? (
                            <span className="help-pair"><button
                                onClick={() => { void handleRunDirector(); }}
                                disabled={isDirecting}
                                className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 px-6 rounded-lg shadow-lg flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isDirecting ? (
                                    <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent"></div>
                                ) : (
                                    <MagicWandIcon className="w-5 h-5" />
                                )}
                                {isDirecting
                                    ? 'Analyzing...'
                                    : (directorSceneSelectionEnabled && directorSceneScope.isScoped
                                        ? 'Auto-Direct Selected Scenes'
                                        : 'Auto-Direct Scenes')}
                            </button><UsesSetting use="director" /></span>
                        ) : (
                            <>
                                <button
                                    onClick={handleSaveCurrentDirectorSnapshot}
                                    className="bg-gray-700 hover:bg-gray-600 text-white font-bold py-2 px-4 rounded-lg shadow-lg text-sm"
                                >
                                    Save
                                </button>
                                <button
                                    onClick={handleApplyDirectorToStoryboard}
                                    className="bg-green-600 hover:bg-green-500 text-white font-bold py-2 px-6 rounded-lg shadow-lg flex items-center gap-2"
                                >
                                    <GridIcon className="w-5 h-5" /> {directorSceneScope.isScoped ? `Apply to ${directorSceneScope.summary}` : 'Apply to Storyboard'}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {directorSceneSelectionEnabled && (
                    <div className="bg-gray-900/60 border border-gray-700 rounded-xl p-4 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] uppercase tracking-wider text-gray-400">Storyboard Scope</span>
                            <button
                                type="button"
                                onClick={() => setDirectorSceneTargetMode('all')}
                                className={`text-xs px-3 py-1 rounded border ${directorSceneTargetMode === 'all' ? 'bg-indigo-700/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                All
                            </button>
                            <button
                                type="button"
                                onClick={() => setDirectorSceneTargetMode('range')}
                                className={`text-xs px-3 py-1 rounded border ${directorSceneTargetMode === 'range' ? 'bg-indigo-700/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                Range
                            </button>
                            <button
                                type="button"
                                onClick={() => setDirectorSceneTargetMode('list')}
                                className={`text-xs px-3 py-1 rounded border ${directorSceneTargetMode === 'list' ? 'bg-indigo-700/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                            >
                                List
                            </button>
                            <span className="text-[11px] text-gray-500 ml-auto">{detectedScriptSceneCount} scenes detected</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={handleUseMissingShotSceneScope}
                                className="text-xs px-3 py-1 rounded border bg-gray-900 text-emerald-300 border-emerald-700/60 hover:border-emerald-500"
                            >
                                Missing Shots
                            </button>
                            <span className="text-[11px] text-gray-500">
                                {missingStoryboardSceneNumbers.length > 0
                                    ? `${missingStoryboardSceneNumbers.length} scenes without shots`
                                    : 'All detected scenes already covered'}
                            </span>
                        </div>

                        {directorSceneTargetMode === 'range' && (
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    type="number"
                                    min={1}
                                    max={Math.max(1, detectedScriptSceneCount)}
                                    value={directorSceneRangeStart}
                                    onChange={(e) => setDirectorSceneRangeStart(e.target.value)}
                                    className="w-24 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-white"
                                />
                                <span className="text-xs text-gray-400">to</span>
                                <input
                                    type="number"
                                    min={1}
                                    max={Math.max(1, detectedScriptSceneCount)}
                                    value={directorSceneRangeEnd}
                                    onChange={(e) => setDirectorSceneRangeEnd(e.target.value)}
                                    className="w-24 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-white"
                                />
                                <span className="text-[11px] text-gray-500">Example: 12 to 34</span>
                            </div>
                        )}

                        {directorSceneTargetMode === 'list' && (
                            <div className="flex flex-col gap-2">
                                <DraftInput
                                    type="text"
                                    value={directorSceneListInput}
                                    onCommit={(text) => setDirectorSceneListInput(text)}
                                    placeholder="1,2,7-10,33"
                                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-xs text-white"
                                />
                                <span className="text-[11px] text-gray-500">Comma list and ranges are supported.</span>
                            </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2 py-1 rounded bg-gray-800 border border-gray-700 text-gray-200">{directorSceneScope.summary}</span>
                            <span className="text-gray-500">Applies to Director and Generate Storyboard from Script.</span>
                        </div>
                        {directorSceneScope.parseError && (
                            <p className="text-xs text-rose-300">{directorSceneScope.parseError}</p>
                        )}
                        {directorTreatment && (
                            <div className="flex flex-wrap items-center gap-2">
                                <DraftInput
                                    type="text"
                                    value={directorSnapshotName}
                                    onCommit={(text) => setDirectorSnapshotName(text)}
                                    placeholder="Snapshot name (optional)"
                                    className="flex-1 min-w-[220px] bg-gray-800 border border-gray-700 rounded px-3 py-2 text-xs text-white"
                                />
                                <button
                                    type="button"
                                    onClick={handleSaveCurrentDirectorSnapshot}
                                    className="text-xs px-3 py-2 rounded border bg-gray-700 hover:bg-gray-600 text-white border-gray-600"
                                >
                                    Save Snapshot
                                </button>
                            </div>
                        )}
                        <div className="space-y-2">
                            <div className="text-[11px] uppercase tracking-wide text-gray-500">
                                Saved Storyboards ({directorStoryboardSnapshots.length})
                            </div>
                            {directorStoryboardSnapshots.length === 0 ? (
                                <p className="text-xs text-gray-500">No saved director storyboards yet.</p>
                            ) : (
                                <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                                    {directorStoryboardSnapshots.map((entry) => (
                                        <div
                                            key={entry.id}
                                            className={`p-2 rounded border ${activeDirectorSnapshotId === entry.id ? 'bg-indigo-950/40 border-indigo-500/60' : 'bg-gray-900/70 border-gray-700'}`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-semibold text-gray-100 truncate">{entry.name}</p>
                                                    <p className="text-[10px] text-gray-500">
                                                        {(entry.sceneSelection?.summary || 'All scenes')} · {(entry.treatment?.shots || []).length} shots · {new Date(entry.createdAt).toLocaleString()}
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleLoadDirectorSnapshot(entry.id)}
                                                        className="text-[10px] px-2 py-1 rounded border border-indigo-600/60 text-indigo-200 hover:bg-indigo-900/50"
                                                    >
                                                        Load
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteDirectorSnapshot(entry.id)}
                                                        className="text-[10px] px-2 py-1 rounded border border-rose-700/60 text-rose-200 hover:bg-rose-900/40"
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                <div className="bg-gray-900/60 border border-gray-700 rounded-xl p-4 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <div className="flex items-center gap-2 text-white font-semibold">
                                <AudioIcon className="w-4 h-4 text-fuchsia-300" />
                                Director Voice & Transcript
                            </div>
                            <p className="text-xs text-gray-400 mt-1">
                                {offered.liveVoice ? 'Speak live with Director Mode or import' : 'Import'} audio, podcasts, interviews, or video clips and turn them into a transcript for Script.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <input
                                type="file"
                                ref={directorAudioInputRef}
                                onChange={handleDirectorAudioUpload}
                                className="hidden"
                                accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.mp4,.mov,.m4v,.webm,.avi,.mkv"
                            />
                            {offered.liveVoice && (
                                <button
                                    type="button"
                                    onClick={() => setIsDirectorVoiceOpen(true)}
                                    disabled={!apiKeyReady}
                                    className="text-xs px-3 py-2 rounded-lg border border-fuchsia-500/40 bg-fuchsia-900/20 text-fuchsia-200 hover:bg-fuchsia-800/30 disabled:bg-gray-900 disabled:text-gray-500 disabled:border-gray-700 disabled:cursor-not-allowed"
                                >
                                    Live Talk
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => directorAudioInputRef.current?.click()}
                                disabled={!apiKeyReady || isDirectorAudioTranscribing}
                                className="text-xs px-3 py-2 rounded-lg border border-indigo-500/40 bg-indigo-900/20 text-indigo-200 hover:bg-indigo-800/30 disabled:bg-gray-900 disabled:text-gray-500 disabled:border-gray-700 disabled:cursor-not-allowed flex items-center gap-1"
                            >
                                <UploadIcon className="w-3 h-3" />
                                {isDirectorAudioTranscribing ? 'Transcribing...' : 'Import Audio / Video'}
                            </button>
                        </div>
                    </div>

                    {directorAudioStatus && (
                        <div className="text-xs text-gray-300 bg-gray-950/70 border border-gray-800 rounded-lg px-3 py-2">
                            {directorAudioStatus}
                        </div>
                    )}

                    {directorAudioTranscript && (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="text-[11px] uppercase tracking-wider text-gray-500">Last Transcript</div>
                                    <div className="text-xs text-gray-300 truncate">
                                        {directorAudioSourceName || 'Audio transcript'}
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => applyDirectorTranscriptToScript('replace')}
                                        className="text-xs px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                                    >
                                        Use as Script
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => applyDirectorTranscriptToScript('append')}
                                        className="text-xs px-3 py-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-white"
                                    >
                                        Append to Script
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setDirectorAudioTranscript('');
                                            setDirectorAudioSourceName('');
                                            setDirectorAudioStatus(null);
                                        }}
                                        className="text-xs px-3 py-2 rounded-lg border border-gray-700 bg-gray-900 text-gray-300 hover:border-gray-500"
                                    >
                                        Clear
                                    </button>
                                </div>
                            </div>
                            <pre className="text-[11px] text-gray-200 bg-gray-950/80 border border-gray-800 rounded-lg p-3 max-h-64 overflow-auto whitespace-pre-wrap">
                                {directorAudioTranscript}
                            </pre>
                            <p className="text-[11px] text-gray-500">
                                Tip: this imports the transcript into Script. If you want screenplay formatting afterwards, use AI Writer or Script Doctor in the Script phase.
                            </p>
                        </div>
                    )}
                </div>

                {isDirecting && (
                    <div className="flex-1 flex flex-col items-center justify-center text-gray-400 animate-pulse">
                        <ClapperboardIcon className="w-16 h-16 text-gray-600 mb-4" />
                        <p className="text-lg">The Director is reading your script...</p>
                        <p className="text-xs mt-2">Analyzing mood, pacing, and visual symbolism.</p>
                    </div>
                )}

                {!isDirecting && !directorTreatment && (
                    <div className="flex-1 flex flex-col items-center justify-center text-gray-500 border-2 border-dashed border-gray-700 rounded-xl bg-gray-900/30">
                        <ScriptIcon className="w-12 h-12 mb-3 opacity-50" />
                        <p>Ready to direct. Click "Auto-Direct Scenes" to begin.</p>
                    </div>
                )}

                {!isDirecting && directorTreatment && (
                    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-full overflow-hidden">
                        {/* Analysis Sidebar */}
                        <div className="lg:col-span-1 bg-gray-800 rounded-xl p-6 border border-gray-700 overflow-y-auto shadow-xl">
                            <h3 className="text-lg font-bold text-white mb-4 border-b border-gray-700 pb-2">Director's Notes</h3>

                            <div className="space-y-6">
                                <div>
                                    <span className="text-xs font-bold text-indigo-400 uppercase tracking-widest block mb-1">Mood</span>
                                    <p className="text-sm text-gray-200 italic">"{directorTreatment.analysis.mood}"</p>
                                </div>

                                <div>
                                    <span className="text-xs font-bold text-pink-400 uppercase tracking-widest block mb-1">Visual Theme</span>
                                    <p className="text-sm text-gray-200">{directorTreatment.analysis.visualTheme}</p>
                                </div>

                                <div>
                                    <span className="text-xs font-bold text-teal-400 uppercase tracking-widest block mb-1">Pacing</span>
                                    <p className="text-sm text-gray-200">{directorTreatment.analysis.pacing}</p>
                                </div>

                                <div>
                                    <span className="text-xs font-bold text-yellow-500 uppercase tracking-widest block mb-2">Key Symbols</span>
                                    <div className="flex flex-wrap gap-2">
                                        {directorTreatment.analysis.keySymbols.map((sym, i) => (
                                            <span key={i} className="px-2 py-1 bg-gray-700 rounded text-xs text-gray-300 border border-gray-600">
                                                {sym}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Shot List Grid */}
                        <div className="lg:col-span-3 bg-gray-900 rounded-xl p-6 border border-gray-800 overflow-y-auto">
                            <div className="flex justify-between items-center mb-4">
                                <h3 className="text-lg font-bold text-white">Proposed Shot List ({directorTreatment.shots.length})</h3>
                                <button
                                    onClick={() => {
                                        setDirectorTreatment(null);
                                        setActiveDirectorSnapshotId(null);
                                    }}
                                    className="text-xs text-red-400 hover:text-red-300"
                                >
                                    Discard & Retry
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                {directorTreatment.shots.map((shot) => (
                                    <div key={shot.shotNumber} className="bg-gray-800 rounded-lg p-4 border border-gray-700 hover:border-indigo-500 transition-colors group">
                                        <div className="flex justify-between items-start mb-2">
                                            <span className="bg-indigo-900 text-indigo-200 text-[10px] font-bold px-2 py-0.5 rounded">
                                                Shot {shot.shotLabel || (Number.isFinite(shot.sceneNumber) && Number.isFinite(shot.sceneShotNumber)
                                                    ? `${shot.sceneNumber}.${shot.sceneShotNumber}`
                                                    : shot.shotNumber)}
                                            </span>
                                            <span className="text-[10px] text-gray-500 uppercase">{shot.shotTypePresetId}</span>
                                        </div>
                                        <p className="text-sm font-medium text-white mb-2 line-clamp-2" title={shot.description}>
                                            {shot.description}
                                        </p>
                                        <div className="space-y-2 mb-3">
                                            <div className="flex items-center gap-2 text-xs text-gray-400">
                                                <CameraIcon className="w-3 h-3" />
                                                <span className="truncate">{shot.cameraAngle}</span>
                                            </div>
                                            <div className="flex items-center gap-2 text-xs text-gray-400">
                                                <SparklesIcon className="w-3 h-3" />
                                                <span className="truncate">{shot.lightingPresetId}</span>
                                            </div>
                                        </div>
                                        <div className="bg-gray-900/50 p-2 rounded border border-gray-700/50">
                                            <p className="text-[10px] text-indigo-300 italic line-clamp-3">
                                                " {shot.rationale} "
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </>
        </div>
    );
});

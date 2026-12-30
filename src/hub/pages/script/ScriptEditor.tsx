import { ScriptReport } from './ScriptReport.tsx';
import type { ScriptLength } from '../../../types';
import { MagicWandIcon } from '../../../components/icons';
import { ScriptWriterProviderSelect, ScriptWriterStatus } from '../../../components/ScriptWriterControls';
import { ScriptRevisionsDialog } from '../../../components/ScriptRevisionsDialog';
import { hub, setEditInstruction, setPlotSuggestions, setRevisionsOpen, setScriptGenerationPrompt, setScriptLength, setScriptWritingMode, setShowEditPopup } from '../../state.ts';
import { scriptTextAreaRef } from '../../inputs.ts';
import { commitScriptRevision, handleAppendBeat, handleEditScriptSelection, handleGenerateScript, handleScriptSelect } from '../../script.ts';
import { updateBible } from '../../storyBible.ts';
import { projectStore } from '../../../project/session.ts';
import { getScriptWriter } from '../../scriptWriter.ts';
import { DraftInput, DraftTextarea } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';
import { UsesSetting } from '../../components/UsesSetting.tsx';

/** The script itself. */
export const ScriptEditor = observer(function ScriptEditor() {
    const { scriptInputMode, scriptGenerationPrompt, scriptLength, scriptWritingMode, revisionsOpen, showEditPopup, selectedScriptText, editInstruction, plotSuggestions } = hub.get();
    const { storyBible } = projectStore.get();
    const scriptWriter = getScriptWriter();
    return (
        <div className="script-page__editor">
            <div className="bg-gray-800 rounded-xl border border-gray-700 flex-grow flex flex-col overflow-hidden shadow-xl relative">

                {scriptInputMode === 'generate' && (
                    <div className="p-4 bg-gray-900 border-b border-gray-700">
                        <div className="flex flex-col gap-2">
                            <div className="flex gap-2">
                                <DraftInput
                                    type="text"
                                    value={scriptGenerationPrompt}
                                    onCommit={(text) => setScriptGenerationPrompt(text)}
                                    placeholder="Describe your story idea..."
                                    className="flex-grow bg-gray-800 border border-gray-600 rounded-lg p-2 text-sm focus:ring-1 focus:ring-indigo-500"
                                />
                                <select
                                    value={scriptLength}
                                    onChange={(e) => {
                                        const val = e.target.value as ScriptLength;
                                        setScriptLength(val);
                                        updateBible({ projectType: val });
                                    }}
                                    className="bg-gray-800 border border-gray-600 rounded-lg p-2 text-sm text-gray-300"
                                >
                                    <option value="teaser">Teaser (30s)</option>
                                    <option value="micro-drama">Micro Drama (45-120s)</option>
                                    <option value="reelshort">ReelShort Episode (2-4m)</option>
                                    <option value="commercial">Commercial / Ad (30-60s)</option>
                                    <option value="trailer">Trailer (60s)</option>
                                    <option value="short">Short (5-10m)</option>
                                    <option value="feature">Feature Treatment</option>
                                </select>
                                <select
                                    value={scriptWritingMode}
                                    onChange={(e) => setScriptWritingMode(e.target.value as 'fast' | 'slow')}
                                    className="bg-gray-800 border border-gray-600 rounded-lg p-2 text-sm text-gray-300"
                                >
                                    <option value="fast">Fast Mode</option>
                                    <option value="slow">Slow Quality</option>
                                </select>
                                <ScriptWriterProviderSelect writer={scriptWriter} />
                            </div>
                            <ScriptWriterStatus writer={scriptWriter} />
                            <button onClick={handleGenerateScript} className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 rounded-lg text-sm w-full">
                                {scriptWritingMode === 'fast' ? 'Generate (Fast)' : 'Generate (Quality)'}
                            </button>
                            <UsesSetting use="script" />
                            <p className="text-[11px] text-gray-400">
                                Tip: use <span className="text-fuchsia-300">Image -&gt; Script</span> above to generate from visual references.
                            </p>
                        </div>
                    </div>
                )}

                <div className="relative flex-grow">
                    <DraftTextarea
                        ref={scriptTextAreaRef}
                        value={storyBible.script}
                        onCommit={(text) => updateBible({ script: text })}
                        onSelect={(event) => { if (showEditPopup || event.currentTarget.selectionStart !== event.currentTarget.selectionEnd) handleScriptSelect(event); }}
                        className="w-full h-full bg-gray-900 p-8 font-mono text-sm text-gray-300 leading-relaxed resize-none focus:outline-none"
                        placeholder="INT. SCENE - DAY..."
                        spellCheck={false}
                    />

                    {revisionsOpen && <ScriptRevisionsDialog script={storyBible.script} revisions={storyBible.scriptRevisions} onClose={() => setRevisionsOpen(false)}
                        onRestore={(revision) => { commitScriptRevision(storyBible.script, revision.script, { summary: [`Restored: ${revision.label}`] }); setRevisionsOpen(false); }} />}
                    {/* Interactive Edit Popup */}
                    {showEditPopup && selectedScriptText && (
                        <div className="absolute bottom-4 right-4 left-4 bg-gray-800 border border-indigo-500 rounded-lg shadow-2xl p-4 animate-slideUp z-20">
                            <div className="flex justify-between items-start mb-2">
                                <h4 className="text-sm font-bold text-white flex items-center gap-2"><MagicWandIcon className="w-4 h-4 text-indigo-400" /> Edit Selection</h4>
                                <button onClick={() => setShowEditPopup(false)} className="text-gray-400 hover:text-white">&times;</button>
                            </div>
                            <p className="text-xs text-gray-400 mb-2 truncate italic border-l-2 border-gray-600 pl-2">"{selectedScriptText}"</p>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={editInstruction}
                                    onChange={e => setEditInstruction(e.target.value)}
                                    placeholder="e.g., Make dialogue funnier, add more tension..."
                                    className="flex-grow bg-gray-900 border border-gray-600 rounded p-2 text-sm text-white"
                                    onKeyDown={e => e.key === 'Enter' && handleEditScriptSelection()}
                                />
                                <button onClick={handleEditScriptSelection} className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded text-xs font-bold">Rewrite</button>
                            </div>
                        </div>
                    )}

                    {/* Plot Suggestions Overlay */}
                    {plotSuggestions.length > 0 && (
                        <div className="absolute top-4 right-4 w-64 bg-gray-800 border border-purple-500 rounded-lg shadow-xl p-3 z-20 animate-fadeIn">
                            <div className="flex justify-between items-center mb-2">
                                <h4 className="text-xs font-bold text-purple-300">Plot Suggestions</h4>
                                <button onClick={() => setPlotSuggestions([])} className="text-gray-500 hover:text-white">&times;</button>
                            </div>
                            <div className="space-y-2">
                                {plotSuggestions.map((s, i) => (
                                    <button key={i} onClick={() => handleAppendBeat(s)} className="w-full text-left text-xs p-2 bg-gray-700 hover:bg-purple-900/50 rounded border border-gray-600 hover:border-purple-500 transition-colors">
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Script Report Modal */}
                    <ScriptReport />
                </div>
            </div>
        </div>
    );
});

import { ClipboardCheckIcon, ListIcon, SparklesIcon } from '../../../components/icons';
import { hub, setScriptReport } from '../../state.ts';
import { handleApplyScriptDoctor } from '../../script.ts';
import { observer } from '../../../state/observer.ts';

/** The report of the script doctor. */
export const ScriptReport = observer(function ScriptReport() {
    const { scriptReport, isApplyingScriptDoctor, scriptDoctorStatus, scriptDoctorPreview } = hub.get();
    return (
        scriptReport && (
            <div className="absolute inset-0 bg-gray-900/95 backdrop-blur-md z-30 p-8 overflow-y-auto">
                <div className="max-w-3xl mx-auto bg-gray-800 border border-gray-700 rounded-xl shadow-2xl overflow-hidden">
                    <div className="p-6 border-b border-gray-700 flex justify-between items-center bg-gray-900/50">
                        <h3 className="text-xl font-bold text-white flex items-center gap-2">
                            <ClipboardCheckIcon className="w-6 h-6 text-teal-400" /> Script Doctor Report
                        </h3>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={handleApplyScriptDoctor}
                                disabled={isApplyingScriptDoctor}
                                className="bg-teal-600 hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold px-3 py-2 rounded"
                            >
                                {isApplyingScriptDoctor ? 'Applying...' : 'Apply Improvements'}
                            </button>
                            <button onClick={() => setScriptReport(null)} className="text-gray-400 hover:text-white font-bold text-xl">&times;</button>
                        </div>
                    </div>
                    <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="md:col-span-1 text-center border-r border-gray-700 pr-6">
                            <h4 className="text-xs uppercase font-bold text-gray-500 mb-2">Overall Quality</h4>
                            <div className="relative inline-flex items-center justify-center mb-4">
                                <svg className="w-32 h-32 transform -rotate-90">
                                    <circle className="text-gray-700" strokeWidth="8" stroke="currentColor" fill="transparent" r="58" cx="64" cy="64" />
                                    <circle className={`${scriptReport.score > 80 ? 'text-green-500' : scriptReport.score > 60 ? 'text-yellow-500' : 'text-red-500'}`} strokeWidth="8" strokeDasharray={365} strokeDashoffset={365 - (365 * scriptReport.score) / 100} strokeLinecap="round" stroke="currentColor" fill="transparent" r="58" cx="64" cy="64" />
                                </svg>
                                <span className="absolute text-4xl font-black text-white">{scriptReport.score}</span>
                            </div>
                            <div className="text-left space-y-4">
                                <div>
                                    <h5 className="text-xs font-bold text-teal-400 uppercase">Pacing</h5>
                                    <p className="text-sm text-gray-300">{scriptReport.pacingAnalysis}</p>
                                </div>
                                <div>
                                    <h5 className="text-xs font-bold text-indigo-400 uppercase">Consistency</h5>
                                    <p className="text-sm text-gray-300">{scriptReport.characterConsistency}</p>
                                </div>
                            </div>
                        </div>
                        <div className="md:col-span-2 space-y-6">
                            {scriptDoctorStatus && (
                                <div className="text-xs text-teal-200 bg-teal-900/30 border border-teal-500/30 rounded-lg px-3 py-2">
                                    {scriptDoctorStatus}
                                </div>
                            )}
                            <div>
                                <h4 className="text-sm font-bold text-white mb-2 flex items-center gap-2"><ListIcon className="w-4 h-4 text-red-400" /> Plot Holes & Logic Gaps</h4>
                                <ul className="list-disc list-inside space-y-1">
                                    {scriptReport.plotHoles.map((hole, i) => (
                                        <li key={i} className="text-sm text-gray-300">{hole}</li>
                                    ))}
                                    {scriptReport.plotHoles.length === 0 && <li className="text-sm text-gray-500 italic">No major plot holes detected.</li>}
                                </ul>
                            </div>
                            <div>
                                <h4 className="text-sm font-bold text-white mb-2 flex items-center gap-2"><SparklesIcon className="w-4 h-4 text-yellow-400" /> Golden Shots (Visual Enhancements)</h4>
                                <div className="space-y-3">
                                    {scriptReport.goldenShots.map((shot, i) => (
                                        <div key={i} className="bg-gray-700/50 p-3 rounded-lg border border-gray-600">
                                            <div className="flex justify-between mb-1">
                                                <span className="text-xs font-bold text-white bg-gray-600 px-2 py-0.5 rounded">{shot.sceneHeader}</span>
                                            </div>
                                            <p className="text-xs text-gray-400 mb-1">{shot.description}</p>
                                            <p className="text-sm text-yellow-200 font-medium">✨ {shot.visualEnhancement}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <h4 className="text-sm font-bold text-white mb-2">Dialogue Notes</h4>
                                <ul className="list-disc list-inside space-y-1">
                                    {scriptReport.dialogueNotes.map((note, i) => (
                                        <li key={i} className="text-sm text-gray-300">{note}</li>
                                    ))}
                                </ul>
                            </div>
                            {scriptDoctorPreview && (
                                <div className="space-y-3">
                                    <div>
                                        <h4 className="text-sm font-bold text-white mb-2">Applied Changes</h4>
                                        <ul className="list-disc list-inside space-y-1">
                                            {scriptDoctorPreview.summary.map((item, i) => (
                                                <li key={i} className="text-sm text-gray-300">{item}</li>
                                            ))}
                                        </ul>
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <h5 className="text-xs font-bold text-gray-400 uppercase">Diff</h5>
                                            <button
                                                onClick={() => navigator.clipboard.writeText(scriptDoctorPreview.diff)}
                                                className="text-[10px] text-teal-300 hover:text-teal-200"
                                            >
                                                Copy Diff
                                            </button>
                                        </div>
                                        <pre className="text-[11px] text-gray-300 bg-gray-900/60 border border-gray-700 rounded-lg p-3 max-h-64 overflow-auto whitespace-pre-wrap">
                                            {scriptDoctorPreview.diff}
                                        </pre>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        )
    );
});

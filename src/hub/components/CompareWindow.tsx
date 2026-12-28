import { setCompareState, setFullResView } from '../state.ts';
import {
    applyShotVersion,
    getCompareLeftIndex,
    getCompareLeftUrl,
    getCompareRightIndex,
    getCompareRightUrl,
    getCompareShot,
    getCompareVersions,
} from '../versions.ts';
import { observer } from '../../state/observer.ts';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';

export const CompareWindow = observer(function CompareWindow() {
    const compareShot = getCompareShot();
    const compareLeftIndex = getCompareLeftIndex();
    const compareVersions = getCompareVersions();
    const compareLeftUrl = getCompareLeftUrl();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const compareRightIndex = getCompareRightIndex();
    const compareRightUrl = getCompareRightUrl();
    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="w-full max-w-6xl bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-gray-700">
                    <div>
                        <h3 className="text-lg font-bold text-white">Compare Versions — Shot {compareShot.shot}</h3>
                        <p className="text-xs text-gray-400">Pick two versions to compare side by side.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setCompareState(prev => prev ? {
                                ...prev,
                                leftIndex: prev.rightIndex,
                                rightIndex: prev.leftIndex,
                            } : prev)}
                            className="text-xs text-gray-200 bg-gray-800 hover:bg-gray-700 px-3 py-1 rounded"
                        >
                            Swap
                        </button>
                        <button
                            onClick={() => setCompareState(null)}
                            className="text-xl text-gray-400 hover:text-white"
                        >
                            &times;
                        </button>
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-0">
                    <div className="p-4 border-b md:border-b-0 md:border-r border-gray-800 space-y-3">
                        <div className="flex items-center justify-between">
                            <select
                                value={compareLeftIndex}
                                onChange={(e) => setCompareState(prev => prev ? { ...prev, leftIndex: Number(e.target.value) } : prev)}
                                className="bg-gray-800 text-white text-xs font-semibold py-1 px-2 rounded"
                            >
                                {compareVersions.map((_, index) => (
                                    <option key={`left-${index}`} value={index}>
                                        Version {index + 1}{compareShot.selectedVersionIndex === index ? ' (current)' : ''}
                                    </option>
                                ))}
                            </select>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => {
                                        if (!compareLeftUrl) return;
                                        setShotPrompts(prev => prev.map(s => s.shot === compareShot.shot ? {
                                            ...s,
                                            ...applyShotVersion(s, compareLeftUrl),
                                        } : s));
                                    }}
                                    className="text-[10px] text-emerald-300 hover:text-emerald-200 font-semibold"
                                >
                                    Set Current
                                </button>
                                {compareLeftUrl && (
                                    <button
                                        onClick={() => setFullResView({ url: compareLeftUrl, title: `Shot ${compareShot.shot} v${compareLeftIndex + 1}` })}
                                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                    >
                                        Full View
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="bg-black rounded-lg overflow-hidden border border-gray-800">
                            {compareLeftUrl ? (
                                <img src={compareLeftUrl} className="w-full h-full object-contain" />
                            ) : (
                                <div className="h-64 flex items-center justify-center text-gray-600">No image</div>
                            )}
                        </div>
                    </div>
                    <div className="p-4 space-y-3">
                        <div className="flex items-center justify-between">
                            <select
                                value={compareRightIndex}
                                onChange={(e) => setCompareState(prev => prev ? { ...prev, rightIndex: Number(e.target.value) } : prev)}
                                className="bg-gray-800 text-white text-xs font-semibold py-1 px-2 rounded"
                            >
                                {compareVersions.map((_, index) => (
                                    <option key={`right-${index}`} value={index}>
                                        Version {index + 1}{compareShot.selectedVersionIndex === index ? ' (current)' : ''}
                                    </option>
                                ))}
                            </select>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => {
                                        if (!compareRightUrl) return;
                                        setShotPrompts(prev => prev.map(s => s.shot === compareShot.shot ? {
                                            ...s,
                                            ...applyShotVersion(s, compareRightUrl),
                                        } : s));
                                    }}
                                    className="text-[10px] text-emerald-300 hover:text-emerald-200 font-semibold"
                                >
                                    Set Current
                                </button>
                                {compareRightUrl && (
                                    <button
                                        onClick={() => setFullResView({ url: compareRightUrl, title: `Shot ${compareShot.shot} v${compareRightIndex + 1}` })}
                                        className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                    >
                                        Full View
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="bg-black rounded-lg overflow-hidden border border-gray-800">
                            {compareRightUrl ? (
                                <img src={compareRightUrl} className="w-full h-full object-contain" />
                            ) : (
                                <div className="h-64 flex items-center justify-center text-gray-600">No image</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
});

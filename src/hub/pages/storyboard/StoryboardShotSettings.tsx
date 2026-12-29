import type { ReferenceImageModel } from '../../models.ts';
import { ApertureIcon, BrainIcon, CameraIcon } from '../../../components/icons';
import { isGeminiEmbedding2Configured } from '../../../services/geminiEmbeddingService';
import { hub, setCameraPresetId, setLensPresetId, setReferenceLoraScale, setReferenceLoraUrl, setShotPersonaFilter, setSkipImageReview, setUseGeminiContextMemory, setUseStoryboardContinuityAutoRefine } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { applyCameraLensToAllShots, handleSyncContextWithConceptAI } from '../../storyboard.ts';
import { getSelectedLensPreset } from '../../referenceModels.ts';
import { STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS } from '../../models.ts';
import { CAMERA_PRESETS, LENS_PRESETS } from '../../prompts/presets.ts';
import { getDirectorPersonas, getShowPersonas } from '../../personas.ts';
import { DraftInput } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** Camera, lens and what else every new frame follows. */
export const StoryboardShotSettings = observer(function StoryboardShotSettings() {
    const { storyboardTab, cameraPresetId, lensPresetId, shotPersonaFilter, referenceImageModel, referenceLoraUrl, referenceLoraScale, useGeminiContextMemory, useStoryboardContinuityAutoRefine, skipImageReview } = hub.get();
    const { shotPrompts, references } = projectStore.get();
    const directorPersonas = getDirectorPersonas();
    const selectedLensPreset = getSelectedLensPreset();
    return (
        <details className="phase-settings" hidden={storyboardTab === 'scenes'}>
            <summary>Camera, lens &amp; context<small>{CAMERA_PRESETS.find((preset) => preset.id === cameraPresetId)?.label || "Auto"} · {LENS_PRESETS.find((preset) => preset.id === lensPresetId)?.label || "Auto"}{shotPersonaFilter !== "all" ? " · persona filter" : ""}</small></summary>
            <div className="phase-settings__body">
                {getShowPersonas() && (
                    <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                        <span className="text-xs font-bold text-gray-400 px-2">Persona:</span>
                        <select
                            value={shotPersonaFilter}
                            onChange={(e) => setShotPersonaFilter(e.target.value)}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="all">All Personas</option>
                            {directorPersonas.map((persona) => (
                                <option key={persona.id} value={persona.id}>{persona.label}</option>
                            ))}
                        </select>
                    </div>
                )}
                {(['z-image', 'z-turbo'] as ReferenceImageModel[]).includes(referenceImageModel) && (
                    <div className="flex items-center gap-2 bg-gray-800 p-1 rounded-lg border border-gray-700">
                        <span className="text-xs font-bold text-gray-400 px-2">LoRA:</span>
                        <DraftInput
                            value={referenceLoraUrl}
                            onCommit={(text) => setReferenceLoraUrl(text)}
                            placeholder="LoRA URL (optional)"
                            className="bg-gray-700 text-white text-xs py-1 px-2 rounded focus:outline-none min-w-[200px]"
                        />
                        <input
                            type="number"
                            min={0}
                            max={1}
                            step={0.05}
                            value={referenceLoraScale}
                            onChange={(e) => setReferenceLoraScale(Number(e.target.value))}
                            className="bg-gray-700 text-white text-xs py-1 px-2 rounded focus:outline-none w-20"
                        />
                    </div>
                )}
                <div className="flex items-center gap-3 bg-gray-800 p-1.5 rounded-lg border border-gray-700 flex-wrap">
                    <div className="flex items-center gap-1 pl-1">
                        <CameraIcon className="w-4 h-4 text-gray-400" />
                        <span className="text-xs font-bold text-gray-400">Camera</span>
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto py-0.5">
                        {CAMERA_PRESETS.map(preset => (
                            <button
                                key={preset.id}
                                onClick={() => setCameraPresetId(preset.id)}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-bold transition-all whitespace-nowrap flex-shrink-0 ${cameraPresetId === preset.id ? 'bg-indigo-900/40 border-indigo-500/50 text-indigo-200' : 'bg-gray-900/60 border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'}`}
                            >
                                {preset.image && (
                                    <img src={preset.image} className="w-5 h-5 rounded object-cover" alt="" />
                                )}
                                <span>{preset.label}</span>
                            </button>
                        ))}
                    </div>
                    <div className="h-5 w-px bg-gray-600 flex-shrink-0"></div>
                    <div className="flex items-center gap-1">
                        <ApertureIcon className="w-4 h-4 text-gray-400" />
                        <span className="text-xs font-bold text-gray-400">Lens</span>
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto py-0.5">
                        {LENS_PRESETS.map(preset => (
                            <button
                                key={preset.id}
                                onClick={() => setLensPresetId(preset.id)}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-bold transition-all whitespace-nowrap flex-shrink-0 ${lensPresetId === preset.id ? 'bg-indigo-900/40 border-indigo-500/50 text-indigo-200' : 'bg-gray-900/60 border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'}`}
                            >
                                {preset.image && (
                                    <img src={preset.image} className="w-5 h-5 rounded object-cover" alt="" />
                                )}
                                <span>{preset.label}</span>
                            </button>
                        ))}
                    </div>
                    {selectedLensPreset?.aspectRatioOverride && (
                        <span className="text-[10px] text-amber-300 font-semibold px-2" title="Lens overrides aspect ratio">
                            Auto AR {selectedLensPreset.aspectRatioOverride}
                        </span>
                    )}
                    {shotPrompts.length > 0 && (
                        <button
                            onClick={applyCameraLensToAllShots}
                            className="px-3 py-1 rounded text-xs font-bold bg-gray-700 text-white hover:bg-gray-600"
                        >
                            Apply to All
                        </button>
                    )}
                </div>
                <div className="flex items-center gap-3 bg-gray-800 p-1.5 rounded-lg border border-gray-700 flex-wrap">
                    <div className="flex items-center gap-2 pl-1">
                        <BrainIcon className="w-4 h-4 text-cyan-300" />
                        <span className="text-xs font-bold text-gray-200">Gemini Context Memory</span>
                    </div>
                    <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-100' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                        <input
                            type="checkbox"
                            checked={useGeminiContextMemory}
                            onChange={(e) => setUseGeminiContextMemory(e.target.checked)}
                            disabled={!isGeminiEmbedding2Configured()}
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Auto-rank multimodal refs for shots
                    </label>
                    <label className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold ${isGeminiEmbedding2Configured() && useGeminiContextMemory ? 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-100' : 'border-gray-700 bg-gray-900 text-gray-500'}`}>
                        <input
                            type="checkbox"
                            checked={useStoryboardContinuityAutoRefine}
                            onChange={(e) => setUseStoryboardContinuityAutoRefine(e.target.checked)}
                            disabled={!isGeminiEmbedding2Configured() || !useGeminiContextMemory}
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Self-refine storyboard continuity (up to {STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS - 1} extra paid images)
                    </label>
                    <label className="inline-flex items-center gap-2 rounded-md border border-gray-700 bg-gray-900 px-3 py-1 text-xs font-semibold text-gray-200" title="Before each Generate: the model, the final text, the references (untick any) and the paid images it may cost. The same setting as in Concept.">
                        <input
                            type="checkbox"
                            checked={!skipImageReview}
                            onChange={(e) => setSkipImageReview(!e.target.checked)}
                            data-testid="storyboard.review-before-generate"
                            className="h-3.5 w-3.5 rounded border-gray-600 bg-gray-900"
                        />
                        Review before generating
                    </label>
                    <button
                        type="button"
                        onClick={() => void handleSyncContextWithConceptAI()}
                        disabled={references.length === 0 || shotPrompts.length === 0}
                        className="rounded-md border border-gray-700 bg-gray-900 px-3 py-1 text-xs font-semibold text-gray-200 hover:bg-gray-800 disabled:opacity-40"
                        title="Let AI re-read every shot and attach the matching characters, location and props from Concept"
                    >
                        Re-match references with AI
                    </button>
                    <span className="text-[10px] text-gray-400">
                        {isGeminiEmbedding2Configured()
                            ? 'Uses Gemini Embedding 2 to pull the most relevant project images and references into each shot. Optional self-refine retries drifted storyboard frames up to two extra passes.'
                            : 'Add a Gemini API key in Settings to enable image + text context matching.'}
                    </span>
                </div>
            </div>
        </details>
    );
});

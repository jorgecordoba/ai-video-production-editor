import { isRunwayVideoModel, runwayResolutionOptions } from '../../../services/runwayVideoModels';
import { filmingSettingControls } from '../../../utils/filmingShotSettings';
import { shownRunwayAspectRatio, shownRunwayResolution } from '../../../services/runwayVideoOptions';
import { GEMINI_OMNI_FLASH_MODEL } from '../../../services/geminiOmniVideo';
import { hub, setGeminiOmniFilming, setKlingAspectRatio, setKlingBindConceptElements, setKlingCfgScale, setKlingGenerateAudio, setKlingMultiPromptText, setKlingNegativePrompt, setKlingShotType, setKlingUseReferenceVideoForO3, setKlingVoiceIdsText, setLtxAspectRatio, setLtxAudioResolution, setLtxCameraMotion, setLtxFps, setLtxGenerateAudio, setLtxResolution, setPVideoAspectRatio, setPVideoDraftMode, setPVideoFps, setPVideoPromptUpsampling, setPVideoResolution, setRunwayFilming, setShotPersonaFilter, setVeoBindConceptElements, setVeoElementsText } from '../../state.ts';
import { FILMING_VIDEO_MODEL_OPTIONS } from '../../models.ts';
import { getDirectorPersonas } from '../../personas.ts';
import { getFilmingModelFlags } from '../../filmingSettings.ts';
import { DraftTextarea, DraftInput } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** The options of the chosen video model. */
export const FilmingModelOptions = observer(function FilmingModelOptions() {
    const { videoModel, shotPersonaFilter, klingAspectRatio, klingShotType, klingGenerateAudio, klingBindConceptElements, klingUseReferenceVideoForO3, klingMultiPromptText, klingNegativePrompt, klingCfgScale, klingVoiceIdsText, ltxAspectRatio, ltxResolution, ltxFps, ltxCameraMotion, ltxGenerateAudio, ltxAudioResolution, runwayFilming, geminiOmniFilming, pVideoAspectRatio, pVideoResolution, pVideoFps, pVideoDraftMode, pVideoPromptUpsampling, veoBindConceptElements, veoElementsText } = hub.get();
    const { isKlingFalVideoModel, isKlingFalV3Model } = getFilmingModelFlags();
    const directorPersonas = getDirectorPersonas();
    return (
        <details className="phase-settings">
            <summary>Model options<small>{FILMING_VIDEO_MODEL_OPTIONS.find(o => o.id === videoModel)?.label}{shotPersonaFilter !== "all" ? " · persona filter" : ""}</small></summary>
            <div className="phase-settings__body">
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
                {isKlingFalVideoModel && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">Kling</span>
                        <select
                            value={klingAspectRatio}
                            onChange={(e) => setKlingAspectRatio(e.target.value as '16:9' | '9:16' | '1:1')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="16:9">16:9</option>
                            <option value="9:16">9:16</option>
                            <option value="1:1">1:1</option>
                        </select>
                        <select
                            value={klingShotType}
                            onChange={(e) => setKlingShotType(e.target.value as 'static' | 'dynamic' | 'customize' | 'intelligent')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="dynamic">dynamic</option>
                            <option value="static">static</option>
                            <option value="customize">customize</option>
                            <option value="intelligent">intelligent</option>
                        </select>
                        <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                            <input
                                type="checkbox"
                                checked={klingGenerateAudio}
                                onChange={(e) => setKlingGenerateAudio(e.target.checked)}
                            />
                            Audio
                        </label>
                        <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                            <input
                                type="checkbox"
                                checked={klingBindConceptElements}
                                onChange={(e) => setKlingBindConceptElements(e.target.checked)}
                            />
                            Bind Elements
                        </label>
                        {videoModel === 'kling-o3-pro-fal' && (
                            <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                <input
                                    type="checkbox"
                                    checked={klingUseReferenceVideoForO3}
                                    onChange={(e) => setKlingUseReferenceVideoForO3(e.target.checked)}
                                />
                                Use Reference Video
                            </label>
                        )}
                        <DraftTextarea
                            value={klingMultiPromptText}
                            onCommit={(text) => setKlingMultiPromptText(text)}
                            placeholder="Multi-shot: one line per segment (optional), e.g. 2|Close-up tracking left"
                            className="w-full bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500"
                            rows={2}
                        />
                        {isKlingFalV3Model && (
                            <>
                                <DraftInput
                                    value={klingNegativePrompt}
                                    onCommit={(text) => setKlingNegativePrompt(text)}
                                    placeholder="Negative prompt (V3)"
                                    className="bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500 min-w-[180px]"
                                />
                                <input
                                    type="number"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={klingCfgScale}
                                    onChange={(e) => setKlingCfgScale(Number(e.target.value))}
                                    className="bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500 w-24"
                                    title="CFG scale (V3)"
                                />
                                <DraftInput
                                    value={klingVoiceIdsText}
                                    onCommit={(text) => setKlingVoiceIdsText(text)}
                                    placeholder="Voice IDs (comma-separated, V3 optional)"
                                    className="bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500 min-w-[220px]"
                                />
                            </>
                        )}
                    </div>
                )}
                {(videoModel === 'ltx-2.3-fast' || videoModel === 'ltx-2.3-pro') && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">LTX 2.3</span>
                        <select
                            value={ltxAspectRatio}
                            onChange={(e) => setLtxAspectRatio(e.target.value as '16:9' | '9:16')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="16:9">16:9</option>
                            <option value="9:16">9:16</option>
                        </select>
                        <select
                            value={ltxResolution}
                            onChange={(e) => setLtxResolution(e.target.value as '1080p' | '2k' | '4k')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="1080p">1080p</option>
                            <option value="2k">2K</option>
                            <option value="4k">4K</option>
                        </select>
                        <select
                            value={ltxFps}
                            onChange={(e) => setLtxFps(Number(e.target.value) as 24 | 25 | 48 | 50)}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value={24}>24fps</option>
                            <option value={25}>25fps</option>
                            <option value={48}>48fps</option>
                            <option value={50}>50fps</option>
                        </select>
                        {videoModel === 'ltx-2.3-pro' && (
                            <>
                                <select
                                    value={ltxCameraMotion}
                                    onChange={(e) => setLtxCameraMotion(e.target.value as 'none' | 'low' | 'medium' | 'high')}
                                    className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                >
                                    <option value="none">No camera motion</option>
                                    <option value="low">Low motion</option>
                                    <option value="medium">Medium motion</option>
                                    <option value="high">High motion</option>
                                </select>
                                <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                                    <input
                                        type="checkbox"
                                        checked={ltxGenerateAudio}
                                        onChange={(e) => setLtxGenerateAudio(e.target.checked)}
                                    />
                                    Audio
                                </label>
                            </>
                        )}
                    </div>
                )}
                {videoModel === 'ltx-audio-to-video' && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">LTX Audio</span>
                        <select
                            value={ltxAudioResolution}
                            onChange={(e) => setLtxAudioResolution(e.target.value as '720p' | '1080p' | '1440p' | '2160p')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="720p">720p</option>
                            <option value="1080p">1080p</option>
                            <option value="1440p">1440p</option>
                            <option value="2160p">2160p</option>
                        </select>
                    </div>
                )}
                {isRunwayVideoModel(videoModel) && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2" data-testid="filming-runway-options">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">Runway</span>
                        {filmingSettingControls(videoModel, runwayResolutionOptions(videoModel)).map((control) => {
                            const key = control.key as keyof ReturnType<typeof hub.get>['runwayFilming'];
                            if (control.type === 'toggle') {
                                return (
                                    <label key={key} className="text-[10px] text-gray-300 flex items-center gap-1 px-1" title={control.label}>
                                        <input type="checkbox" checked={Boolean(runwayFilming[key])} onChange={(e) => setRunwayFilming((prev) => ({ ...prev, [key]: e.target.checked }))} />
                                        {key === 'runwayDraft' ? 'Draft 480p' : control.label}
                                    </label>
                                );
                            }
                            if (control.type !== 'select') return null;
                            return (
                                <select
                                    key={key}
                                    title={control.label}
                                    value={key === 'runwayResolution' ? shownRunwayResolution(videoModel, String(runwayFilming.runwayResolution)) : key === 'runwayAspectRatio' ? shownRunwayAspectRatio(videoModel, String(runwayFilming.runwayAspectRatio)) : String(runwayFilming[key])}
                                    onChange={(e) => setRunwayFilming((prev) => ({ ...prev, [key]: e.target.value }))}
                                    className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                >
                                    {control.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                                </select>
                            );
                        })}
                    </div>
                )}
                {videoModel === GEMINI_OMNI_FLASH_MODEL && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2" data-testid="filming-gemini-omni-options">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">Omni Flash</span>
                        {filmingSettingControls(videoModel).map((control) => {
                            if (control.type !== 'select') return null;
                            const key = control.key as keyof ReturnType<typeof hub.get>['geminiOmniFilming'];
                            return (
                                <select
                                    key={key}
                                    title={control.label}
                                    aria-label={control.label}
                                    value={String(geminiOmniFilming[key])}
                                    onChange={(e) => setGeminiOmniFilming((prev) => ({ ...prev, [key]: e.target.value }))}
                                    className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                                >
                                    {control.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                                </select>
                            );
                        })}
                    </div>
                )}
                {videoModel === 'p-video' && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">P-Video</span>
                        <select
                            value={pVideoAspectRatio}
                            onChange={(e) => setPVideoAspectRatio(e.target.value as '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '1:1')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="16:9">16:9</option>
                            <option value="9:16">9:16</option>
                            <option value="4:3">4:3</option>
                            <option value="3:4">3:4</option>
                            <option value="3:2">3:2</option>
                            <option value="2:3">2:3</option>
                            <option value="1:1">1:1</option>
                        </select>
                        <select
                            value={pVideoResolution}
                            onChange={(e) => setPVideoResolution(e.target.value as '720p' | '1080p')}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value="720p">720p</option>
                            <option value="1080p">1080p</option>
                        </select>
                        <select
                            value={pVideoFps}
                            onChange={(e) => setPVideoFps(Number(e.target.value) as 24 | 48)}
                            className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                        >
                            <option value={24}>24fps</option>
                            <option value={48}>48fps</option>
                        </select>
                        <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                            <input
                                type="checkbox"
                                checked={pVideoDraftMode}
                                onChange={(e) => setPVideoDraftMode(e.target.checked)}
                            />
                            Draft
                        </label>
                        <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                            <input
                                type="checkbox"
                                checked={pVideoPromptUpsampling}
                                onChange={(e) => setPVideoPromptUpsampling(e.target.checked)}
                            />
                            Upsample Prompt
                        </label>
                    </div>
                )}
                {videoModel.startsWith('veo-') && (
                    <div className="flex flex-wrap items-center gap-2 bg-gray-800 p-2 rounded-lg border border-gray-700 mr-2">
                        <span className="text-[10px] uppercase tracking-wider text-gray-400">Veo Elements</span>
                        <label className="text-[10px] text-gray-300 flex items-center gap-1 px-1">
                            <input
                                type="checkbox"
                                checked={veoBindConceptElements}
                                onChange={(e) => setVeoBindConceptElements(e.target.checked)}
                            />
                            Bind Concept Refs (max 3)
                        </label>
                        <DraftTextarea
                            value={veoElementsText}
                            onCommit={(text) => setVeoElementsText(text)}
                            placeholder="Elements: one per line or comma-separated (e.g. red umbrella, neon sign, wet asphalt)"
                            className="w-full bg-gray-900 text-gray-200 text-[10px] p-2 rounded border border-gray-700 focus:outline-none focus:border-indigo-500"
                            rows={2}
                        />
                    </div>
                )}
            </div>
        </details>
    );
});

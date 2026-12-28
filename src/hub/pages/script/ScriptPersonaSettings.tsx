import { LIGHTING_PRESETS } from '../../../data/lightingData';
import { hub, setDirectorPersona, setDirectorPersonaPromptOverride, setPersonaImportError, setPersonaImportOpen, setPersonaImportText, setPersonaPresetCameraId, setPersonaPresetLensId, setPersonaPresetLightingId, setPersonaPresetName, setPersonaPresetPersonaId } from '../../state.ts';
import { updateBible } from '../../storyBible.ts';
import { getDirectorPersonaMeta, getDirectorPersonas, getPersonaPresets, handleApplyPersonaPreset, handleDeletePersonaPreset, handleLoadPersonaPreset, handleSavePersonaPreset } from '../../personas.ts';
import { normalizeCustomPersonas } from '../../prompts/personas.ts';
import { CAMERA_PRESETS, LENS_PRESETS } from '../../prompts/presets.ts';
import { projectStore } from '../../../project/session.ts';
import { DraftTextarea, DraftInput } from '../../components/DraftField.tsx';
import { observer } from '../../../state/observer.ts';

/** Who writes: the persona, its stacks and the user's own ones. */
export const ScriptPersonaSettings = observer(function ScriptPersonaSettings() {
    const { directorPersona, personaImportOpen, personaImportText, personaImportError, directorPersonaPromptOverride, cameraPresetId, lensPresetId, personaPresetLightingId, personaPresetName, personaPresetPersonaId, personaPresetCameraId, personaPresetLensId } = hub.get();
    const { storyBible } = projectStore.get();
    const directorPersonas = getDirectorPersonas();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const personaPresets = getPersonaPresets();
    return (
        <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Director Persona</label>
            <select
                value={directorPersona}
                onChange={(e) => {
                    const next = e.target.value;
                    setDirectorPersona(next);
                    updateBible({ directorPersona: next });
                }}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow"
            >
                {directorPersonas.map((persona) => (
                    <option key={persona.id} value={persona.id}>{persona.label}</option>
                ))}
            </select>
            <div className="mt-2 text-[10px] text-gray-500">
                <span className="block">Style inspiration only. {directorPersonaMeta.summary}</span>
            </div>
            <details className="script-more">
                <summary>Persona import, stacks and custom prompt</summary>
                <div className="mt-2 flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => setPersonaImportOpen((prev) => !prev)}
                        className="text-[10px] text-indigo-300 hover:text-white"
                    >
                        {personaImportOpen ? 'Hide JSON Import' : 'Import Personas (JSON)'}
                    </button>
                    {storyBible.directorPersonas && storyBible.directorPersonas.length > 0 && (
                        <button
                            type="button"
                            onClick={() => updateBible({ directorPersonas: [] })}
                            className="text-[10px] text-gray-400 hover:text-white"
                        >
                            Clear Custom
                        </button>
                    )}
                </div>
                {personaImportOpen && (
                    <div className="mt-3 space-y-2">
                        <DraftTextarea
                            value={personaImportText}
                            onCommit={(text) => {
                                setPersonaImportText(text);
                                setPersonaImportError(null);
                            }}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500 transition-shadow"
                            rows={4}
                            placeholder='Paste JSON: {"id":"precision-thriller","label":"Precision Thriller","summary":"Precision + cold lighting","prompt":"cool palette, precise blocking, slow push-ins"}'
                        />
                        {personaImportError && (
                            <div className="text-[10px] text-red-300">{personaImportError}</div>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                try {
                                    const parsed = JSON.parse(hub.now().personaImportText);
                                    const incoming = normalizeCustomPersonas(parsed);
                                    if (incoming.length === 0) {
                                        setPersonaImportError('No valid personas found. Ensure label + prompt are set.');
                                        return;
                                    }
                                    const existing = normalizeCustomPersonas(storyBible.directorPersonas || []);
                                    const byId = new Map(existing.map((p) => [p.id, p]));
                                    incoming.forEach((p) => {
                                        if (!byId.has(p.id)) {
                                            byId.set(p.id, p);
                                        }
                                    });
                                    updateBible({ directorPersonas: Array.from(byId.values()) });
                                    setPersonaImportText('');
                                    setPersonaImportError(null);
                                } catch (e) {
                                    setPersonaImportError('Invalid JSON. Paste an object or array.');
                                }
                            }}
                            className="bg-gray-800 hover:bg-indigo-600 text-white text-xs px-3 py-2 rounded-lg"
                        >
                            Add Personas
                        </button>
                    </div>
                )}
                {directorPersona === 'custom' && (
                    <div className="mt-3">
                        <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Custom Persona Prompt</label>
                        <DraftTextarea
                            value={directorPersonaPromptOverride}
                            onCommit={(text) => {
                                const next = text;
                                setDirectorPersonaPromptOverride(next);
                                updateBible({ directorPersonaPrompt: next });
                            }}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500 transition-shadow"
                            rows={3}
                            placeholder="e.g., minimalist framing, clinical lighting, slow push-ins, restrained color"
                        />
                    </div>
                )}
                <div className="mt-4 bg-gray-900/60 border border-gray-700 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] uppercase tracking-wider text-gray-500">Persona Stacks</span>
                        <button
                            type="button"
                            onClick={() => {
                                setPersonaPresetPersonaId(directorPersona);
                                setPersonaPresetCameraId(cameraPresetId);
                                setPersonaPresetLensId(lensPresetId);
                                setPersonaPresetLightingId(personaPresetLightingId || (LIGHTING_PRESETS[0]?.id || 'golden'));
                            }}
                            className="text-[10px] text-indigo-300 hover:text-white"
                        >
                            Use Current
                        </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <DraftInput
                            type="text"
                            value={personaPresetName}
                            onCommit={(text) => setPersonaPresetName(text)}
                            placeholder="Stack name"
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500"
                        />
                        <select
                            value={personaPresetPersonaId}
                            onChange={(e) => setPersonaPresetPersonaId(e.target.value)}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500"
                        >
                            {directorPersonas.map((persona) => (
                                <option key={persona.id} value={persona.id}>{persona.label}</option>
                            ))}
                        </select>
                        <select
                            value={personaPresetCameraId}
                            onChange={(e) => setPersonaPresetCameraId(e.target.value)}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500"
                        >
                            {CAMERA_PRESETS.map((preset) => (
                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                            ))}
                        </select>
                        <select
                            value={personaPresetLensId}
                            onChange={(e) => setPersonaPresetLensId(e.target.value)}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500"
                        >
                            {LENS_PRESETS.map((preset) => (
                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                            ))}
                        </select>
                        <select
                            value={personaPresetLightingId}
                            onChange={(e) => setPersonaPresetLightingId(e.target.value)}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg p-2 text-xs focus:ring-2 focus:ring-indigo-500 md:col-span-2"
                        >
                            {LIGHTING_PRESETS.map((preset) => (
                                <option key={preset.id} value={preset.id}>{preset.label}</option>
                            ))}
                        </select>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleSavePersonaPreset}
                            className="bg-gray-800 hover:bg-indigo-600 text-white text-xs px-3 py-2 rounded-lg"
                        >
                            Save Stack
                        </button>
                    </div>
                    {personaPresets.length > 0 && (
                        <div className="mt-3 space-y-2">
                            {personaPresets.map((preset) => (
                                <div key={preset.id} className="flex flex-col gap-2 bg-gray-900 border border-gray-700 rounded-lg p-2">
                                    <div className="text-xs font-semibold text-white">{preset.label}</div>
                                    <div className="text-[10px] text-gray-400">
                                        Director: {(directorPersonas.find((p) => p.id === preset.directorPersonaId) || directorPersonas[0]).label}
                                        {' · '}Camera: {(CAMERA_PRESETS.find((p) => p.id === preset.cameraPresetId) || CAMERA_PRESETS[0]).label}
                                        {' · '}Lens: {(LENS_PRESETS.find((p) => p.id === preset.lensPresetId) || LENS_PRESETS[0]).label}
                                        {' · '}Light: {(LIGHTING_PRESETS.find((p) => p.id === preset.lightingPresetId) || LIGHTING_PRESETS[0]).label}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleApplyPersonaPreset(preset)}
                                            className="text-[10px] text-emerald-300 hover:text-emerald-200 font-semibold"
                                        >
                                            Apply to All Shots
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleLoadPersonaPreset(preset)}
                                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                                        >
                                            Load
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeletePersonaPreset(preset.id)}
                                            className="text-[10px] text-red-300 hover:text-red-200 font-semibold"
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                    <details className="script-more">
                        <summary>Project group and subgroup</summary>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Project Group</label>
                                <DraftInput
                                    type="text"
                                    value={storyBible.projectGroup}
                                    onCommit={(text) => updateBible({ projectGroup: text })}
                                    className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow text-white"
                                    placeholder="Client / Show / Franchise"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Subgroup</label>
                                <DraftInput
                                    type="text"
                                    value={storyBible.projectSubgroup}
                                    onCommit={(text) => updateBible({ projectSubgroup: text })}
                                    className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow text-white"
                                    placeholder="Campaign / Season / Batch"
                                />
                            </div>
                        </div>
                    </details>
                </div>
            </details>
        </div>
    );
});

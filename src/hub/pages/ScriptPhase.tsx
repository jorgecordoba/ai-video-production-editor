import type { ScriptLength } from '../../types';
import { BrainIcon, ClipboardCheckIcon, ListIcon, MagicWandIcon, PaletteIcon, PdfIcon, SparklesIcon, TrashIcon, UploadIcon } from '../../components/icons';
import { LIGHTING_PRESETS } from '../../data/lightingData';
import { STYLE_PRESETS as RICH_STYLE_PRESETS } from '../../data/styleData';
import { ScriptWriterProviderSelect, ScriptWriterStatus } from '../../components/ScriptWriterControls';
import { ScriptRevisionsDialog } from '../../components/ScriptRevisionsDialog';
import {
    hub,
    setDirectorPersona,
    setDirectorPersonaPromptOverride,
    setEditInstruction,
    setPersonaImportError,
    setPersonaImportOpen,
    setPersonaImportText,
    setPersonaPresetCameraId,
    setPersonaPresetLensId,
    setPersonaPresetLightingId,
    setPersonaPresetName,
    setPersonaPresetPersonaId,
    setPlotSuggestions,
    setRevisionsOpen,
    setScriptGenerationPrompt,
    setScriptInputMode,
    setScriptLength,
    setScriptReport,
    setScriptWritingMode,
    setShowEditPopup,
    setShowMoodboard,
    setShowPresets,
    setVisualStyle,
} from '../state.ts';
import {
    moodboardFileInputRef,
    pdfMoodboardInputRef,
    scriptFileInputRef,
    scriptImageInputRef,
    scriptSceneWallPdfInputRef,
    scriptTextAreaRef,
} from '../inputs.ts';
import {
    commitScriptRevision,
    handleAnalyzeScriptQuality,
    handleAppendBeat,
    handleApplyScriptDoctor,
    handleEditScriptSelection,
    handleGenerateScript,
    handleOneClickSceneWallPdfImport,
    handleScriptImageUpload,
    handleScriptSelect,
    handleScriptUpload,
    handleSuggestNextBeats,
} from '../script.ts';
import {
    autoLinkMoodboardToConcept,
    getMoodboardItems,
    handleApproveMoodboardLink,
    handleMoodboardClear,
    handleMoodboardRemove,
    handleMoodboardUpload,
    handlePdfMoodboardExtract,
    handleRejectMoodboardLink,
} from '../moodboard.ts';
import { handleAnalyzeScript } from '../scriptBreakdown.ts';
import { updateBible } from '../storyBible.ts';
import {
    getDirectorPersonaMeta,
    getDirectorPersonas,
    getPersonaPresets,
    handleApplyPersonaPreset,
    handleDeletePersonaPreset,
    handleLoadPersonaPreset,
    handleSavePersonaPreset,
} from '../personas.ts';
import { addPreset } from '../concepts.ts';
import { normalizeCustomPersonas } from '../prompts/personas.ts';
import { CAMERA_PRESETS, LENS_PRESETS } from '../prompts/presets.ts';
import { observer } from '../../state/observer.ts';
import { projectStore } from '../../project/session.ts';
import { app } from '../../app/appState.ts';
import { getSceneWallFeatureAvailable } from '../../app/access.ts';
import { getScriptWriter } from '../scriptWriter.ts';

export const ScriptPhase = observer(function ScriptPhase() {
    const {
        scriptInputMode,
        directorPersona,
        personaImportOpen,
        personaImportText,
        personaImportError,
        directorPersonaPromptOverride,
        cameraPresetId,
        lensPresetId,
        personaPresetLightingId,
        personaPresetName,
        personaPresetPersonaId,
        personaPresetCameraId,
        personaPresetLensId,
        showPresets,
        visualStyle,
        styleSuggestions,
        showMoodboard,
        moodboardLinkSummary,
        moodboardLinkProgress,
        moodboardLinkReport,
        scriptGenerationPrompt,
        scriptLength,
        scriptWritingMode,
        revisionsOpen,
        showEditPopup,
        selectedScriptText,
        editInstruction,
        plotSuggestions,
        scriptReport,
        isApplyingScriptDoctor,
        scriptDoctorStatus,
        scriptDoctorPreview,
    } = hub.get();
    const { storyBible } = projectStore.get();
    const { apiKeyReady } = app.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const directorPersonas = getDirectorPersonas();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const personaPresets = getPersonaPresets();
    const moodboardItems = getMoodboardItems();
    const scriptWriter = getScriptWriter();
    return (
        <div className="script-page">
            <div className="script-page__bar">
                <div className="script-page__bar-left">
                    <div className="toolbar-segmented" role="radiogroup" aria-label="Script mode">
                        <button type="button" role="radio" aria-checked={scriptInputMode === 'paste'} onClick={() => setScriptInputMode('paste')} className={`toolbar-segmented__item ${scriptInputMode === 'paste' ? 'toolbar-segmented__item--active' : ''}`}>Editor</button>
                        <button type="button" role="radio" aria-checked={scriptInputMode === 'generate'} onClick={() => setScriptInputMode('generate')} className={`toolbar-segmented__item ${scriptInputMode === 'generate' ? 'toolbar-segmented__item--active' : ''}`}><MagicWandIcon className="w-3.5 h-3.5" /> AI Writer</button>
                    </div>
                    <span className="script-page__stats">
                        {(storyBible.script || '').trim() ? `${(storyBible.script || '').trim().split(/\s+/).length.toLocaleString()} words · ${((storyBible.script || '').match(/^\s*(INT\.|EXT\.|INT\/EXT\.|EXT\/INT\.|I\/E\.)/gim) || []).length} scenes` : 'No script yet'}
                    </span>
                </div>
                <div className="script-page__bar-right">
                    <input type="file" ref={scriptFileInputRef} onChange={handleScriptUpload} className="hidden" accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json" />
                    <input type="file" ref={scriptSceneWallPdfInputRef} onChange={handleOneClickSceneWallPdfImport} className="hidden" accept=".pdf,application/pdf" />
                    <input type="file" ref={scriptImageInputRef} onChange={handleScriptImageUpload} className="hidden" accept="image/*" multiple />
                    <input type="file" ref={pdfMoodboardInputRef} onChange={handlePdfMoodboardExtract} className="hidden" accept=".pdf" />
                    <details className="script-page__menu">
                        <summary className="toolbar-button"><PdfIcon className="w-3.5 h-3.5" /> Import</summary>
                        <div className="app-menu script-page__menu-panel" role="menu">
                            <div className="app-menu__section app-menu__section--list">
                                <button type="button" className="app-menu-item" onClick={(event) => { scriptFileInputRef.current?.click(); (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); }}>Script file (PDF, DOCX, TXT…)</button>
                                {canUseSceneWall && (
                                    <button type="button" className="app-menu-item" onClick={(event) => { scriptSceneWallPdfInputRef.current?.click(); (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); }}>PDF → Scene Wall (1 click)</button>
                                )}
                                <button type="button" className="app-menu-item" onClick={(event) => { scriptImageInputRef.current?.click(); (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); }}>Images → Script</button>
                                <button type="button" className="app-menu-item" onClick={(event) => { pdfMoodboardInputRef.current?.click(); (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); }}>PDF → Moodboard</button>
                            </div>
                        </div>
                    </details>
                    {Boolean(storyBible.script || storyBible.scriptRevisions?.length) && (
                        <button type="button" onClick={() => setRevisionsOpen(true)} className="toolbar-button" data-testid="script-revisions-open" title="Earlier versions of the script: compare and restore"><ListIcon className="w-3.5 h-3.5" /> Revisions</button>
                    )}
                    {storyBible.script && (
                        <>
                            <button type="button" onClick={handleSuggestNextBeats} className="toolbar-button" title="Suggest the next story beats"><BrainIcon className="w-3.5 h-3.5" /> What's next?</button>
                            <button type="button" onClick={handleAnalyzeScriptQuality} className="toolbar-button" title="Plot holes, dialogue notes, golden shots"><ClipboardCheckIcon className="w-3.5 h-3.5" /> Script Doctor</button>
                        </>
                    )}
                    <button
                        type="button"
                        onClick={handleAnalyzeScript}
                        disabled={!(storyBible.script || '').trim()}
                        className="app-button app-primary text-xs script-page__analyze"
                        title="Extract characters, locations and assets from the script"
                    >
                        <SparklesIcon className="w-3.5 h-3.5" /> Analyze Script
                    </button>
                </div>
            </div>
            <div className="script-page__body">
            <aside className="script-page__inspector">
                <details className="script-section" open>
                    <summary className="script-section__summary"><span>Story Bible</span><small>Title, logline, personas and style</small></summary>
                    <div className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Project Title</label>
                            <input
                                type="text"
                                value={storyBible.title || ''}
                                onChange={e => updateBible({ title: e.target.value })}
                                className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow font-bold text-white"
                                placeholder="Enter project title..."
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Logline</label>
                            <textarea
                                value={storyBible.logline}
                                onChange={e => updateBible({ logline: e.target.value })}
                                className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow"
                                rows={3}
                                placeholder="In a world where..."
                            />
                        </div>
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
                                        <textarea
                                            value={personaImportText}
                                            onChange={(e) => {
                                                setPersonaImportText(e.target.value);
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
                                                    const parsed = JSON.parse(personaImportText);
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
                                        <textarea
                                            value={directorPersonaPromptOverride}
                                            onChange={(e) => {
                                                const next = e.target.value;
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
                                        <input
                                            type="text"
                                            value={personaPresetName}
                                            onChange={(e) => setPersonaPresetName(e.target.value)}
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
                                    <input
                                        type="text"
                                        value={storyBible.projectGroup || ''}
                                        onChange={e => updateBible({ projectGroup: e.target.value })}
                                        className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow text-white"
                                        placeholder="Client / Show / Franchise"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Subgroup</label>
                                    <input
                                        type="text"
                                        value={storyBible.projectSubgroup || ''}
                                        onChange={e => updateBible({ projectSubgroup: e.target.value })}
                                        className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow text-white"
                                        placeholder="Campaign / Season / Batch"
                                    />
                                </div>
                            </div>
                            </details>
                                </div>
                            </details>
                        </div>
                        <div>
                            <div className="flex justify-between items-center mb-1">
                                <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider">Visual Style</label>
                                <button onClick={() => setShowPresets(!showPresets)} className="text-xs text-indigo-400 hover:text-white flex items-center gap-1">
                                    <PaletteIcon className="w-3 h-3" /> Presets
                                </button>
                            </div>

                            {showPresets && (
                                <div className="mb-3 bg-gray-900 p-3 rounded-lg border border-gray-700 animate-fadeIn">
                                    <div className="space-y-3">
                                        <div>
                                            <span className="text-xs text-gray-500 block mb-2">Visual Style Presets</span>
                                            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-[300px] overflow-y-auto pr-1">
                                                {RICH_STYLE_PRESETS.map(preset => (
                                                    <button
                                                        key={preset.id}
                                                        onClick={() => {
                                                            addPreset(preset.prompt);
                                                            setVisualStyle(preset.prompt);
                                                            setShowPresets(false);
                                                        }}
                                                        className="relative group rounded-lg overflow-hidden border border-gray-700 hover:border-indigo-500 hover:ring-2 hover:ring-indigo-500/50 transition-all aspect-video flex-shrink-0 bg-gray-800"
                                                    >
                                                        <img src={preset.image} alt={preset.label} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex flex-col justify-end p-2">
                                                            <span className="text-[10px] font-bold text-white leading-tight drop-shadow-md">{preset.label}</span>
                                                        </div>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <textarea
                                value={visualStyle}
                                onChange={e => {
                                    const next = e.target.value;
                                    setVisualStyle(next);
                                    updateBible({ selectedStyle: next });
                                }}
                                className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow"
                                rows={3}
                                placeholder="e.g., Cyberpunk, Neo-Noir..."
                            />
                        </div>
                        {styleSuggestions.length > 0 && (
                            <div>
                                <span className="text-xs font-bold text-indigo-300 block mb-2">AI Suggested Styles:</span>
                                <div className="flex flex-wrap gap-2">
                                    {styleSuggestions.map(style => (
                                        <button key={style} onClick={() => addPreset(style)} className="flex items-center gap-1 text-[10px] bg-indigo-900/50 hover:bg-indigo-600 text-indigo-100 px-2 py-1 rounded-full border border-indigo-700 transition-colors">
                                            <SparklesIcon className="w-3 h-3" /> {style}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </details>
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
            </aside>
            <div className="script-page__editor">
                <div className="bg-gray-800 rounded-xl border border-gray-700 flex-grow flex flex-col overflow-hidden shadow-xl relative">

                    {scriptInputMode === 'generate' && (
                        <div className="p-4 bg-gray-900 border-b border-gray-700">
                            <div className="flex flex-col gap-2">
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={scriptGenerationPrompt}
                                        onChange={e => setScriptGenerationPrompt(e.target.value)}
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
                                <p className="text-[11px] text-gray-400">
                                    Tip: use <span className="text-fuchsia-300">Image -&gt; Script</span> above to generate from visual references.
                                </p>
                            </div>
                        </div>
                    )}

                    <div className="relative flex-grow">
                        <textarea
                            ref={scriptTextAreaRef}
                            value={storyBible.script}
                            onChange={e => updateBible({ script: e.target.value })}
                            onSelect={handleScriptSelect}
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
                        {scriptReport && (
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
                        )}
                    </div>
                </div>
            </div>
            </div>
        </div>
    );
});

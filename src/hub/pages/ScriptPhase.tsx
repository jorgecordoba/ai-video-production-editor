import { app } from '../../app/appState.ts';
import { getMoodboardCount } from '../moodboard.ts';
import { getShowPersonas } from '../personas.ts';
import { ScriptEditor } from './script/ScriptEditor.tsx';
import { SavedWorldNotes } from './script/SavedWorldNotes.tsx';
import { SettingSection } from './script/SettingSection.tsx';
import { ScriptMoodboardSection } from './script/ScriptMoodboardSection.tsx';
import { ProjectGroupFields, ScriptPersonaSettings } from './script/ScriptPersonaSettings.tsx';
import { BrainIcon, ClipboardCheckIcon, ListIcon, MagicWandIcon, PaletteIcon, PdfIcon, SparklesIcon } from '../../components/icons';
import { STYLE_PRESETS as RICH_STYLE_PRESETS } from '../../data/styleData';
import {
    hub,
    setRevisionsOpen,
    setScriptInputMode,
    setShowPresets,
    setVisualStyle,
} from '../state.ts';
import {
    pdfMoodboardInputRef,
    scriptFileInputRef,
    scriptImageInputRef,
    scriptSceneWallPdfInputRef,
} from '../inputs.ts';
import {
    handleAnalyzeScriptQuality,
    handleOneClickSceneWallPdfImport,
    handleScriptImageUpload,
    handleScriptUpload,
    handleSuggestNextBeats,
} from '../script.ts';
import {
    handlePdfMoodboardExtract,
} from '../moodboard.ts';
import { handleAnalyzeScript } from '../scriptBreakdown.ts';
import { updateBible } from '../storyBible.ts';
import { addPreset } from '../concepts.ts';
import { DraftInput, DraftTextarea } from '../components/DraftField.tsx';
import { observer } from '../../state/observer.ts';
import { projectStore } from '../../project/session.ts';
import { getSceneWallFeatureAvailable } from '../../app/access.ts';

export const ScriptPhase = observer(function ScriptPhase() {
    const {
        scriptInputMode,
        showPresets,
        visualStyle,
        styleSuggestions,
    } = hub.get();
    const { storyBible, projectSession } = projectStore.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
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
                    <summary className="script-section__summary"><span>Story Bible</span><small>{getShowPersonas() ? 'Title, logline, setting, personas and style' : 'Title, logline, setting and style'}</small></summary>
                    <div className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Project Title</label>
                            <DraftInput
                                type="text"
                                value={storyBible.title}
                                onCommit={(text) => updateBible({ title: text })}
                                className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow font-bold text-white"
                                placeholder="Enter project title..."
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Logline</label>
                            <DraftTextarea
                                value={storyBible.logline}
                                onCommit={(text) => updateBible({ logline: text })}
                                className="w-full bg-gray-900 border border-gray-700 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 transition-shadow"
                                rows={3}
                                placeholder="In a world where..."
                            />
                        </div>
                        <SettingSection key={`setting-${projectSession}`} />
                        {getShowPersonas() ? <ScriptPersonaSettings /> : <ProjectGroupFields />}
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

                            <DraftTextarea
                                value={visualStyle}
                                onCommit={(text) => {
                                    const next = text;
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
                <SavedWorldNotes key={projectSession} />
                {/* In Simple a moodboard is there when it has images; Import can start one. */}
                {(app.get().uiMode === 'pro' || getMoodboardCount() > 0) && <ScriptMoodboardSection />}
            </aside>
            <ScriptEditor />
            </div>
        </div>
    );
});

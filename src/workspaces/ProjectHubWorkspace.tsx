import type { ProductionPhase } from '../hub/types.ts';
import { ScriptLineSpeakDialog } from '../components/filming/ScriptLineSpeakDialog';
import VoicePickerModal from '../components/voices/VoicePickerModal';
import { characterVoicePatch, resolveCharacterVoice } from '../utils/characterVoice';
import ProjectWorldbuildingPanel from '../components/ProjectWorldbuildingPanel';
import LiveConversation from '../components/LiveConversation';
import { projectStore, setStoryBible } from '../project/session.ts';
import {
    hub,
    setActiveCharacterSheetId,
    setActiveInpaintShotId,
    setActivePhase,
    setActiveRelight,
    setClayImageModel,
    setFullResView,
    setIsDirectorVoiceOpen,
    setLibrarySearch,
    setRelightColor,
    setRelightDirectionId,
    setRelightEnvironment,
    setRelightIntensity,
    setRelightModel,
    setRelightNotes,
    setRelightPresetId,
    setRelightSoftness,
    setRelightStatus,
    setSheetImageModel,
    setVoicePickerTarget,
} from '../hub/state.ts';
import { setError } from '../hub/status.ts';
import {
    getActivePhaseLabel,
    getActiveToolParent,
    getBackFromWorldbuildingPhase,
    getConceptLandingPhase,
    getIsToolPhase,
    getNextFromWorldbuildingPhase,
    getPhaseLabel,
    getPhases,
} from '../hub/phase.ts';
import { updateBible } from '../hub/storyBible.ts';
import { handleGenerateCharacterOutfits, handleGenerateCharacterSwimsuitBase, handleRegenerateOutfitImage, setOutfitImageModel } from '../hub/outfits.ts';
import { getActiveCharacter, updateCharacterOutfit } from '../hub/references.ts';
import { handleGenerateOutfitAngles } from '../hub/outfitAngles.ts';
import { getAngleSameLabel, setAngleImageModel } from '../hub/angles.ts';
import { deliverShotImageEdit, handleRelightApply, markRetouching } from '../hub/relight.ts';
import { handleCreatureStep, handleGenerateCharacterAngles, handleGenerateCharacterSheet } from '../hub/characterSheets.ts';
import { closeLibraryPicker, getFilteredLibraryAssets, handleLibrarySelect } from '../hub/libraryPicker.ts';
import { HubPageLeft } from '../hub/components/HubWindows.tsx';
import { PHASE_DESCRIPTIONS } from '../hub/phases.ts';
import { ShotInpaintModal } from '../hub/components/ShotInpaintModal.tsx';
import { RelightModal } from '../hub/components/RelightModal.tsx';
import { CharacterSheetModal } from '../hub/components/CharacterSheetModal.tsx';
import { FullResModal } from '../hub/components/FullResModal.tsx';
import { LibraryPickerModal } from '../hub/components/LibraryPickerModal.tsx';
import { HubNav } from '../hub/components/HubNav.tsx';
import { LibraryPhase } from '../hub/pages/LibraryPhase.tsx';
import { ScriptPhase } from '../hub/pages/ScriptPhase.tsx';
import { DirectorPhase } from '../hub/pages/DirectorPhase.tsx';
import { ConceptPhase } from '../hub/pages/ConceptPhase.tsx';
import { StoryboardPhase } from '../hub/pages/StoryboardPhase.tsx';
import { FilmingPhase } from '../hub/pages/FilmingPhase.tsx';
import { MarketingPhase } from '../hub/pages/MarketingPhase.tsx';
import { ReviewPhase } from '../hub/pages/ReviewPhase.tsx';
import { CompareWindow } from '../hub/components/CompareWindow.tsx';
import { observer } from '../state/observer.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getCurrentPhaseIndex, getNextPhase } from '../hub/progress.ts';
import { getIsMultiAngleModel } from '../hub/referenceModels.ts';
import { getSameAsImageModelLabel } from '../hub/editModels.ts';
import { getActiveInpaintShot } from '../hub/shotEdit.ts';
import { getCompareShot, getCompareVersions } from '../hub/versions.ts';
import { getDirectorLiveSystemInstruction } from '../hub/script.ts';

const ProjectHubWorkspace = observer(function ProjectHubWorkspace() {
    const {
        scriptLineDialog,
        voicePickerTarget,
        isLoading,
        error,
        activePhase,
        outfitImageModel,
        angleImageModel,
        activeRelight,
        relightModel,
        relightPresetId,
        relightDirectionId,
        relightIntensity,
        relightSoftness,
        relightColor,
        relightEnvironment,
        relightNotes,
        relightStatus,
        relightIsRunning,
        compareState,
        sheetImageModel,
        clayImageModel,
        fullResView,
        libraryPicker,
        libraryStatus,
        libraryError,
        librarySearch,
        isDirectorVoiceOpen,
    } = hub.get();
    const { storyBible, references } = projectStore.get();
    const { apiKeyReady } = app.get();
    const setReferences = getSessionWriters().setReferences;
    const phases = getPhases();
    const activeToolParent = getActiveToolParent();
    const nextPhase = getNextPhase();
    const isToolPhase = getIsToolPhase();
    const currentPhaseIndex = getCurrentPhaseIndex();
    const activePhaseLabel = getActivePhaseLabel();
    const backFromWorldbuildingPhase = getBackFromWorldbuildingPhase();
    const nextFromWorldbuildingPhase = getNextFromWorldbuildingPhase();
    const conceptLandingPhase = getConceptLandingPhase();
    const isMultiAngleModel = getIsMultiAngleModel();
    const sameAsImageModelLabel = getSameAsImageModelLabel();
    const angleSameLabel = getAngleSameLabel();
    const activeInpaintShot = getActiveInpaintShot();
    const compareShot = getCompareShot();
    const compareVersions = getCompareVersions();
    const activeCharacter = getActiveCharacter();
    const filteredLibraryAssets = getFilteredLibraryAssets();
    const directorLiveSystemInstruction = getDirectorLiveSystemInstruction();
    return (
        <div className="project-hub h-full flex flex-col">
            <HubPageLeft />
            {/* The script-line window (#64): rendered here, so leaving its shot or phase cancels it instead of hiding it. */}
            {scriptLineDialog && <ScriptLineSpeakDialog key={scriptLineDialog.id} request={scriptLineDialog} />}
            {/* Main Workspace Area */}
            <div className="flex-grow overflow-hidden relative">
                {voicePickerTarget && (() => {
                    if (voicePickerTarget === 'project') {
                        return (
                            <VoicePickerModal
                                title="Project voice (characters without their own voice)"
                                value={storyBible.defaultVoice}
                                clearLabel="Use the ElevenLabs default voice"
                                onAssign={(voice) => setStoryBible((prev) => ({ ...prev, defaultVoice: voice }))}
                                onClose={() => setVoicePickerTarget(null)}
                            />
                        );
                    }
                    const character = references.find((ref) => ref.id === voicePickerTarget);
                    if (!character) return null;
                    return (
                        <VoicePickerModal
                            title={`Voice for ${character.name}`}
                            value={resolveCharacterVoice(character)}
                            clearLabel="Clear (use the project voice)"
                            onAssign={(voice) => setReferences((prev) => prev.map((ref) => (ref.id === character.id ? { ...ref, ...characterVoicePatch(voice) } : ref)))}
                            onClose={() => setVoicePickerTarget(null)}
                        />
                    );
                })()}
                {isLoading && (
                    <div className="project-hub__loading" role="status" aria-live="polite">
                        <span className="pk-spinner" />
                        <span>{typeof isLoading === 'string' ? isLoading : 'Working…'}</span>
                    </div>
                )}

                <div className="h-full overflow-y-auto project-hub__scroll custom-scrollbar">
                    <div className="project-hub__inner">
                        {error && (
                            <div className="pk-alert pk-alert--danger mb-4 flex justify-between items-start gap-3" role="alert">
                                <span className="min-w-0 break-words">{error.length > 400 ? `${error.slice(0, 400)}…` : error}</span>
                                <button type="button" onClick={() => setError(null)} className="edit-icon-btn" aria-label="Dismiss">&times;</button>
                            </div>
                        )}

                        <HubNav />

                        <header className="project-hub__phase-head">
                            <div>
                                <div className="project-hub-kicker">{isToolPhase && activeToolParent ? `${getPhaseLabel(activeToolParent)} · tool` : `Step ${currentPhaseIndex + 1} of ${phases.length}`}</div>
                                <h3>{activePhaseLabel}</h3>
                                <p>{PHASE_DESCRIPTIONS[activePhase]}</p>
                            </div>
                            <div className="project-hub__phase-nav">
                                {isToolPhase && activeToolParent ? (
                                    <button type="button" className="toolbar-button" onClick={() => setActivePhase(activeToolParent)}>‹ Back to {getPhaseLabel(activeToolParent)}</button>
                                ) : (
                                    <>
                                        {currentPhaseIndex > 0 && (
                                            <button type="button" className="toolbar-button" onClick={() => setActivePhase(phases[currentPhaseIndex - 1].id as ProductionPhase)}>‹ {phases[currentPhaseIndex - 1].label}</button>
                                        )}
                                        {nextPhase && (
                                            <button type="button" className="toolbar-button toolbar-button--text" onClick={() => setActivePhase(nextPhase.id)}>{nextPhase.label} ›</button>
                                        )}
                                    </>
                                )}
                            </div>
                        </header>


                        {/* Library Phase */}
                        {activePhase === 'library' && (
                            <LibraryPhase />
                        )}

                        {/* Script Phase */}
                        {activePhase === 'script' && (
                            <ScriptPhase />
                        )}

                        {/* Worldbuilding Phase */}
                        {activePhase === 'worldbuilding' && (
                            <ProjectWorldbuildingPanel
                                value={storyBible.worldbuilding}
                                onChange={(next) => updateBible({ worldbuilding: next })}
                                onBack={() => setActivePhase(backFromWorldbuildingPhase)}
                                backLabel={getPhaseLabel(backFromWorldbuildingPhase)}
                                onNext={() => setActivePhase(nextFromWorldbuildingPhase)}
                                nextLabel={getPhaseLabel(nextFromWorldbuildingPhase)}
                                onOpenConcept={() => setActivePhase(conceptLandingPhase)}
                                conceptLabel={getPhaseLabel(conceptLandingPhase)}
                                scriptReady={Boolean(storyBible.script?.trim())}
                                conceptCount={references.length}
                            />
                        )}


                        {/* Director Phase */}
                        {activePhase === 'director' && (
                            <DirectorPhase />
                        )}

                        {/* Concept Phase */}
                        {activePhase === 'concept' && (
                            <ConceptPhase />
                        )}

                        {/* Storyboard Phase */}
                        {activePhase === 'storyboard' && (
                            <StoryboardPhase />
                        )}

                        {/* Filming Phase */}
                        {activePhase === 'filming' && (
                            <FilmingPhase />
                        )}



                        {activePhase === 'marketing' && (
                            <MarketingPhase />
                        )}
                        {activePhase === 'review' && (
                            <ReviewPhase />
                        )}

                        {!isToolPhase && nextPhase && activePhase !== 'library' && (
                            <div className="phase-next-bar">
                                <button type="button" className="phase-next-bar__button" data-testid="phase-next" onClick={() => setActivePhase(nextPhase.id)}>Next: {nextPhase.label} <span aria-hidden="true">→</span></button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
            <ShotInpaintModal
                shot={activeInpaintShot}
                onClose={() => setActiveInpaintShotId(null)}
                onApply={(url, shotId) => deliverShotImageEdit(shotId, url, 'inpaint', (s) => ({ ...s, imageUrl: url }))}
                onRunning={markRetouching}
            />
            {activeRelight && (
                <RelightModal
                    isOpen={!!activeRelight}
                    imageUrl={activeRelight.imageUrl}
                    title={activeRelight.title}
                    model={relightModel}
                    presetId={relightPresetId}
                    directionId={relightDirectionId}
                    intensity={relightIntensity}
                    softness={relightSoftness}
                    color={relightColor}
                    environment={relightEnvironment}
                    notes={relightNotes}
                    status={relightStatus}
                    isRunning={relightIsRunning}
                    onModelChange={setRelightModel}
                    onPresetChange={setRelightPresetId}
                    onDirectionChange={setRelightDirectionId}
                    onIntensityChange={setRelightIntensity}
                    onSoftnessChange={setRelightSoftness}
                    onColorChange={setRelightColor}
                    onEnvironmentChange={setRelightEnvironment}
                    onNotesChange={setRelightNotes}
                    onClose={() => {
                        setActiveRelight(null);
                        setRelightStatus(null);
                    }}
                    onApply={handleRelightApply}
                    onViewFull={(url, title) => setFullResView({ url, title })}
                />
            )}
            {compareState && compareShot && compareVersions.length > 1 && (
                <CompareWindow />
            )}
            {activeCharacter && (
                <CharacterSheetModal
                    character={activeCharacter}
                    onClose={() => setActiveCharacterSheetId(null)}
                    onUpdate={(id, updates) => setReferences(prev => prev.map(ref => ref.id === id ? { ...ref, ...updates } : ref))}
                    onUpdateOutfit={updateCharacterOutfit}
                    onGenerateOutfits={handleGenerateCharacterOutfits}
                    onGenerateSwimsuitBase={handleGenerateCharacterSwimsuitBase}
                    onRegenerateOutfit={handleRegenerateOutfitImage}
                    onGenerateCharacterAngles={handleGenerateCharacterAngles}
                    onGenerateOutfitAngles={handleGenerateOutfitAngles}
                    onViewFull={(url, title) => setFullResView({ url, title })}
                    showCameraControls={isMultiAngleModel}
                    outfitModel={outfitImageModel}
                    onOutfitModelChange={setOutfitImageModel}
                    outfitSameLabel={sameAsImageModelLabel}
                    angleModel={angleImageModel}
                    onAngleModelChange={setAngleImageModel}
                    angleSameLabel={angleSameLabel}
                    sheetModel={sheetImageModel}
                    onSheetModelChange={setSheetImageModel}
                    onGenerateSheet={handleGenerateCharacterSheet}
                    clayModel={clayImageModel}
                    onClayModelChange={setClayImageModel}
                    onCreatureStep={handleCreatureStep}
                />
            )}
            {fullResView && (
                <FullResModal
                    url={fullResView.url}
                    title={fullResView.title}
                    onClose={() => setFullResView(null)}
                />
            )}
            <LibraryPickerModal
                isOpen={libraryPicker.isOpen}
                assets={filteredLibraryAssets}
                isLoading={libraryStatus === 'loading'}
                error={libraryStatus === 'error' ? libraryError : null}
                search={librarySearch}
                onSearch={setLibrarySearch}
                onSelect={handleLibrarySelect}
                onClose={closeLibraryPicker}
            />
            {isDirectorVoiceOpen && (
                <LiveConversation
                    apiKeyReady={apiKeyReady}
                    onClose={() => setIsDirectorVoiceOpen(false)}
                    systemInstruction={directorLiveSystemInstruction}
                />
            )}
        </div>
    );
});

export default ProjectHubWorkspace;

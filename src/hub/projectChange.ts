import { whenProjectChanges } from '../project/session.ts';
import { pendingReverseRendersRef, reviewGate } from './reviewGate.ts';
import { conceptBusyIds } from './referenceRender.ts';
import { rewritingShots } from './shotEdit.ts';
import { paidVoiceSamplesRef } from './filmingAudio.ts';
import { mergeAnchorRef } from './scenes.ts';
import { stopPromptWriting } from './promptWriting.ts';
import { stopConceptBatch } from './conceptBatch.ts';
import { stopProfileWriting } from './profileWriting.ts';
import { hub } from './state.ts';

/** Closes every window of Project Hub. What waits for an answer gets a no. */
export const closeHubWindows = () => {
    hub.now().scriptLineDialog?.resolve(null); // nothing is paid
    mergeAnchorRef.current = null;
    hub.patch({
        storyboardTab: 'shots', shotFilter: 'all', shotSheetOpen: false, deletingScene: null,
        mergeSelection: [], mergeDialogOpen: false, burstShotNumber: null, burstSceneNumber: null,
        advancedShotNumber: null, contextRefPicker: null, filmingFramePicker: null,
        sceneRepairOpen: false, scriptLinkOpen: false, syncSceneKey: null, syncShowKept: false,
        personaImportOpen: false, showPresets: false, showEditPopup: false, revisionsOpen: false, isDirectorVoiceOpen: false,
        activeInpaintShotId: null, activeKlingPanelShotId: null, activeAngleShotId: null, activeRelight: null,
        activeCharacterSheetId: null, newCharacterOpen: false, conceptBatch: { ...hub.now().conceptBatch, isOpen: false }, voicePickerTarget: null, fullResView: null, activeHistoryId: null, compareState: null,
        libraryPicker: { isOpen: false, target: null },
    });
};

/**
 * What Project Hub made or was told for one project and is not saved in it. The style and the persona
 * follow the story (HubRuntime.tsx), and the models are the user's.
 */
const OF_ONE_PROJECT = [
    'moreStepsOpen', 'conceptBatch', 'settingLeftOut',
    'error', 'notice', 'isLoading', 'scriptGenerationPrompt', 'reviewFeedback', 'selectedScriptText', 'editInstruction', 'plotSuggestions', 'styleSuggestions',
    'scriptReport', 'scriptDoctorPreview', 'scriptDoctorStatus', 'isApplyingScriptDoctor',
    'moodboardLinkSummary', 'moodboardLinkProgress', 'moodboardLinkReport', 'libraryAssets', 'libraryStatus', 'libraryError', 'librarySearch',
    'directorTreatment', 'activeDirectorSnapshotId', 'directorSnapshotName', 'isDirecting', 'directingScene',
    'isDirectorAudioTranscribing', 'directorAudioTranscript', 'directorAudioSourceName', 'directorAudioStatus',
    'relightStatus', 'relightIsRunning', 'relightNotes', 'relightEnvironment', 'extraShotIdea', 'extraShotPosition', 'extraShotSuggestions', 'isGeneratingExtraShot',
    'geminiContextShotId', 'geminiFilmingContextShotId', 'geminiContinuityReviewRunning', 'videoReviewRunningShots', 'buildingKlingPanelShotIds',
    'filmingFocusShot', 'storyboardFocusShot', 'collectingRunwayTaskIds', 'timelineNotice',
    'klingNegativePrompt', 'klingMultiPromptText', 'veoElementsText', 'referenceLoraUrl', 'referenceLoraScale',
] as const;
const atStart = hub.now();
const empty = Object.fromEntries(OF_ONE_PROJECT.map((key) => [key, atStart[key]])) as Partial<typeof atStart>;

// Not in an effect: an agent works with no page, and a paid step may go on before React draws again (#112 review).
whenProjectChanges(({ sameFolder }) => {
    // Reverse-angle re-renders queued for the previous project are dropped (#33).
    pendingReverseRendersRef.current.clear();
    reviewGate.cancelAll();
    stopPromptWriting();
    stopProfileWriting();
    stopConceptBatch();
    hub.now().scriptLineDialog?.resolve(null);
    // New ones: a run still going in the old project neither blocks nor unlocks anything here.
    conceptBusyIds.current = new Set();
    rewritingShots.current = new Set();
    paidVoiceSamplesRef.current = new Map();
    // Proposals of the previous project (#44, #45), and its loading message (#38).
    hub.patch({ scriptLinkOpen: false, scriptLinkLater: false, sceneRepairOpen: false, syncSceneKey: null, deletingScene: null, revisionsOpen: false, isLoading: false });
    // "Don't ask again" is of one project: this one asks until its own choice is read.
    hub.patch({ skipImageReview: false, skipFilmingReview: false, useStoryboardContinuityAutoRefine: false, useFilmingContinuityAutoRefine: false });
    if (sameFolder) return; // read again: the user goes on with what they had open
    closeHubWindows();
    hub.patch(empty);
});

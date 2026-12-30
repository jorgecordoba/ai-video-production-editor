import { whenScriptEditorShows } from './scriptEditor.ts';
import type { ScriptDoctorImprovement, ScriptLength, ScriptQualityReport } from '../types';
import {
    analyzeScriptQuality,
    applyScriptDoctorImprovements,
    editScriptSelection,
    generateScriptFromImages,
    suggestNextPlotPoints,
    suggestVisualStyles,
    transcribeAudio,
    transcribeVideo,
} from '../services/geminiService';
import { addScriptRevision } from '../utils/scriptRevisions';
import { named, titleFromIdea } from '../utils/projectName.ts';
import { fileToBase64 } from '../utils/helpers';
import React from 'react';
import { parseScriptDocument } from '../services/documentParsingService';
import { parsePdfScript } from '../services/pdfParsingService';
import {
    hub,
    setActiveDirectorSnapshotId,
    setActivePhase,
    setDirectorAudioSourceName,
    setDirectorAudioStatus,
    setDirectorAudioTranscript,
    setDirectorTreatment,
    setEditInstruction,
    setIsApplyingScriptDoctor,
    setIsDirectorAudioTranscribing,
    setPlotSuggestions,
    setScriptDoctorPreview,
    setScriptDoctorStatus,
    setScriptInputMode,
    setScriptReport,
    setSelectedScriptText,
    setShowEditPopup,
    setStyleSuggestions,
} from './state.ts';
import { updateBible } from './storyBible.ts';
import { openSetting } from './setting.ts';
import { messagesOfProject } from './status.ts';
import { getScriptWriter } from './scriptWriter.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters, keepToProject } from '../project/lifecycle/sessionWriters.ts';
import { app } from '../app/appState.ts';
import { derived, rememberStart } from '../state/store.ts';
import { getDirectorPersonaMeta, getStylePrompt } from './personas.ts';
import { runScriptBreakdown } from './scriptBreakdown.ts';
import { toggleSceneWallFeature } from '../app/sceneWall.ts';

export const fetchStyleSuggestions = async (scriptText: string) => {
    const inProject = keepToProject();
    try {
        const styles = await inProject(suggestVisualStyles(scriptText));
        setStyleSuggestions(styles);
    } catch (e) { console.error("Style suggestion failed", e); }
};

// --- Script Phase Logic ---
export const runWriteProjectScript = async ({
    prompt,
    length,
    mode,
    useSetting,
}: {
    prompt: string;
    length?: ScriptLength;
    mode?: 'fast' | 'slow';
    /** An agent says it; without it, what the user marked beside the button. */
    useSetting?: boolean;
}) => {
    const { setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { scriptLength, scriptWritingMode } = hub.get();
    const scriptWriter = getScriptWriter();
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
        throw new Error('Please enter an idea.');
    }

    const setting = openSetting('script', useSetting);
    const resolvedLength = length || scriptLength;
    const resolvedMode = mode || scriptWritingMode;
    setIsLoading(
        resolvedMode === 'fast'
            ? 'Writing Script (Fast Mode)...'
            : 'Writing Script (Slow Quality Mode)...'
    );
    try {
        const generatedScript = await inProject(scriptWriter.write(trimmedPrompt, resolvedLength, resolvedMode, setting.block));
        setting.done();
        updateBible({ script: generatedScript, title: titleOr(trimmedPrompt) });
        setScriptInputMode('paste');
        fetchStyleSuggestions(generatedScript);
        return {
            detail: `Script draft written to the script panel with ${generatedScript.length} characters.`,
            script: generatedScript,
        };
    } catch (e) {
        if (!scriptWriter.showsError(e)) handleError(e);
        throw e;
    } finally {
        setIsLoading(false);
    }
};

/** The title the film has is never replaced; without one, from what was asked (#190). */
const titleOr = (idea: string) => named(projectStore.now().storyBible.title) || titleFromIdea(idea);

export const handleGenerateScript = async () => {
    const { scriptGenerationPrompt, scriptLength, scriptWritingMode } = hub.get();
    try {
        await runWriteProjectScript({
            prompt: scriptGenerationPrompt,
            length: scriptLength,
            mode: scriptWritingMode,
        });
    } catch {
        // Error is already surfaced via handleError.
    }
};

/** Saves a version and puts it in the script; only lists it when the script is no longer `originalScript`. */
export const commitScriptRevision = (originalScript: string, revisedScript: string, options?: { diff?: string; summary?: string[] }) => {
    const latest = projectStore.now().storyBible;
    const applied = (latest.script || '').trim() === originalScript.trim();
    const { revisions, label } = addScriptRevision(latest.scriptRevisions, latest.script || '', revisedScript, { ...options, proposal: !applied });
    const change = { scriptRevisions: revisions, ...(applied ? { script: revisedScript } : {}) };
    updateBible(change);
    return { applied, status: applied ? `${label} created.` : `The script changed meanwhile, so it was left as it is. The new version is in Revisions as ${label}.` };
};

export const runImproveProjectScript = async (payload?: {
    instruction?: string;
    targetScore?: number;
    maxPasses?: number;
}) => {
    const { only, setIsLoading, handleError } = messagesOfProject();
    const { storyBible } = projectStore.get();
    const inProject = keepToProject();
    const initialScript = (storyBible.script || '').trim();
    if (!initialScript) {
        throw new Error('Write or generate a script first.');
    }

    const rewriteInstruction = payload?.instruction?.trim() || '';
    const targetScore = Math.max(50, Math.min(100, Math.round(payload?.targetScore || 82)));
    const maxPasses = Math.max(1, Math.min(3, Math.round(payload?.maxPasses || 2)));
    let workingScript = initialScript;
    let latestReport: ScriptQualityReport | null = null;
    let latestImprovement: ScriptDoctorImprovement | null = null;
    let passesApplied = 0;
    const extraSummary: string[] = [];

    setIsLoading('Studio Agent is refining the script...');
    only(setScriptDoctorStatus)('Analyzing script quality...');
    try {
        if (rewriteInstruction) {
            const rewrittenScript = await inProject(editScriptSelection(workingScript, workingScript, rewriteInstruction));
            if (rewrittenScript.trim()) {
                workingScript = rewrittenScript.trim();
                extraSummary.push(`Assistant rewrite: ${rewriteInstruction}`);
            }
        }

        while (passesApplied < maxPasses) {
            latestReport = await inProject(analyzeScriptQuality(workingScript));
            setScriptReport(latestReport);
            if (latestReport.score >= targetScore) {
                break;
            }
            only(setScriptDoctorStatus)(`Applying Script Doctor pass ${passesApplied + 1}/${maxPasses}...`);
            latestImprovement = await inProject(applyScriptDoctorImprovements(workingScript, latestReport));
            workingScript = latestImprovement.revisedScript;
            passesApplied += 1;
        }

        const revisionSummary = [
            ...extraSummary,
            ...(latestImprovement?.summary || []),
            latestReport ? `Final score: ${latestReport.score}/100` : null,
        ].filter(Boolean) as string[];

        if (workingScript !== initialScript) {
            const saved = commitScriptRevision(initialScript, workingScript, {
                diff: latestImprovement?.diff,
                summary: revisionSummary.length > 0 ? revisionSummary : undefined,
            });
            if (saved.applied) fetchStyleSuggestions(workingScript);
            only(setScriptDoctorStatus)(saved.status);
        } else {
            fetchStyleSuggestions(workingScript);
            only(setScriptDoctorStatus)(latestReport ? `Script already meets the target score (${latestReport.score}/100).` : 'Script checked.');
        }

        setScriptDoctorPreview(latestImprovement);
        return {
            detail: latestReport
                ? `Script refined. Final quality score ${latestReport.score}/100 after ${passesApplied} Script Doctor pass${passesApplied === 1 ? '' : 'es'}.`
                : 'Script refined.',
            score: latestReport?.score,
            passesApplied,
        };
    } catch (e) {
        handleError(e);
        only(setScriptDoctorStatus)(e instanceof Error ? e.message : 'Failed to improve script.');
        throw e;
    } finally {
        setIsLoading(false);
    }
};

export const prepareScriptImagePayload = async (file: File): Promise<{ base64: string; mimeType: string }> => {
    const base64 = await fileToBase64(file);
    const mimeType = file.type || 'image/jpeg';
    if (typeof document === 'undefined') return { base64, mimeType };

    const src = `data:${mimeType};base64,${base64}`;
    const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to read image "${file.name}".`));
        img.src = src;
    });

    const maxSide = 1600;
    const largestSide = Math.max(loaded.width, loaded.height);
    if (!largestSide || largestSide <= maxSide) {
        return { base64, mimeType };
    }

    const ratio = maxSide / largestSide;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(loaded.width * ratio));
    canvas.height = Math.max(1, Math.round(loaded.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) return { base64, mimeType };
    context.drawImage(loaded, 0, 0, canvas.width, canvas.height);

    const outMimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(outMimeType, 0.78);
    const [, outBase64 = base64] = dataUrl.split(',');
    return { base64: outBase64, mimeType: outMimeType };
};

export const handleScriptImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const { setError, setIsLoading } = messagesOfProject();
    const inProject = keepToProject();
    const { apiKeyReady } = app.get();
    const { scriptLength, scriptGenerationPrompt } = hub.get();
    const files = Array.from(e.target.files || []).filter(file => file.type.startsWith('image/'));
    if (files.length === 0) return;
    if (!apiKeyReady) {
        setError('Add your API key first to generate a script from images.');
        e.target.value = '';
        return;
    }

    setError(null);
    setIsLoading(`Analyzing ${Math.min(files.length, 6)} image(s) and writing script...`);
    try {
        const payload = await Promise.all(files.slice(0, 6).map(prepareScriptImagePayload));
        const generatedScript = await inProject(generateScriptFromImages({
            images: payload,
            length: scriptLength,
            prompt: scriptGenerationPrompt,
        }));
        const titleBase = scriptGenerationPrompt.trim() || files[0]?.name.replace(/\.[^/.]+$/, '') || 'Image-based Script';
        updateBible({ script: generatedScript, title: titleOr(titleBase) });
        setScriptInputMode('paste');
        fetchStyleSuggestions(generatedScript);
    } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to generate script from images.');
    } finally {
        setIsLoading(false);
        e.target.value = '';
    }
};

export const resolveAudioMimeType = (file: File) => {
    if (file.type) return file.type;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.m4a')) return 'audio/mp4';
    if (lower.endsWith('.aac')) return 'audio/aac';
    if (lower.endsWith('.ogg')) return 'audio/ogg';
    if (lower.endsWith('.flac')) return 'audio/flac';
    if (lower.endsWith('.wav')) return 'audio/wav';
    return 'audio/mpeg';
};

export const focusScriptEditorSoon = () => whenScriptEditorShows((area) => area.focus());

export const applyDirectorTranscriptToScript = (mode: 'replace' | 'append') => {
    const { directorAudioTranscript, directorAudioSourceName } = hub.get();
    const { storyBible } = projectStore.get();
    const transcript = directorAudioTranscript.trim();
    if (!transcript) {
        setDirectorAudioStatus('No transcript available yet.');
        return;
    }

    const existingScript = (storyBible.script || '').trim();
    const nextScript = mode === 'append' && existingScript
        ? `${existingScript}\n\n${transcript}`
        : transcript;
    const fallbackTitle = directorAudioSourceName
        ? directorAudioSourceName.replace(/\.[^/.]+$/, '')
        : storyBible.title;

    updateBible({
        script: nextScript,
        title: storyBible.title || fallbackTitle,
    });
    setDirectorTreatment(null);
    setActiveDirectorSnapshotId(null);
    setScriptInputMode('paste');
    setActivePhase('script');
    setDirectorAudioStatus(mode === 'append'
        ? 'Transcript appended to Script.'
        : 'Transcript imported into Script.');
    fetchStyleSuggestions(nextScript);
    focusScriptEditorSoon();
};

export const isVideoTranscriptFile = (file: File) => {
    if (file.type.startsWith('video/')) return true;
    const lower = file.name.toLowerCase();
    return ['.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv'].some((ext) => lower.endsWith(ext));
};

export const handleDirectorAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const { only, setError, setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { apiKeyReady } = app.get();
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!apiKeyReady) {
        setError('Add your API key first to transcribe audio in Director Mode.');
        return;
    }

    setError(null);
    const isVideoFile = isVideoTranscriptFile(file);
    only(setDirectorAudioStatus)(`${isVideoFile ? 'Transcribing video' : 'Transcribing audio'} ${file.name}...`);
    only(setIsDirectorAudioTranscribing)(true);
    setIsLoading(`${isVideoFile ? 'Transcribing video' : 'Transcribing audio'} ${file.name}...`);

    try {
        const transcript = (isVideoFile
            ? await inProject(transcribeVideo(file))
            : await inProject(transcribeAudio({
                base64: await fileToBase64(file),
                mimeType: resolveAudioMimeType(file),
            }))).trim();

        if (!transcript) {
            throw new Error(`No transcript was returned for this ${isVideoFile ? 'video' : 'audio'} file.`);
        }

        setDirectorAudioTranscript(transcript);
        setDirectorAudioSourceName(file.name);
        only(setDirectorAudioStatus)(`Transcript ready from ${file.name}.`);
    } catch (e) {
        const msg = e instanceof Error ? e.message : 'Failed to transcribe audio.';
        only(setDirectorAudioStatus)(`Transcription failed: ${msg}`);
        handleError(e);
    } finally {
        only(setIsDirectorAudioTranscribing)(false);
        setIsLoading(false);
    }
};

export const getDirectorLiveSystemInstruction = derived(() => {
    const { storyBible } = projectStore.get();
    const { directorTreatment, visualStyle } = hub.get();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const stylePrompt = getStylePrompt();
    const trimmedScript = (storyBible.script || '').trim();
    const scriptExcerpt = trimmedScript
        ? trimmedScript.slice(0, 8000)
        : 'No script has been written yet.';
    const shotPreview = directorTreatment?.shots?.slice(0, 10).map((shot) => {
        const label = shot.shotLabel || shot.shotNumber;
        return `Shot ${label}: ${shot.description}`;
    }).join('\n') || 'No shot treatment exists yet.';
    const personaSummary = directorPersonaMeta?.summary || 'No persona selected.';
    const styleSummary = (stylePrompt || visualStyle || storyBible.selectedStyle || 'No explicit style set.').trim();

    return [
        'You are the live Director Mode assistant inside an AI video production app.',
        'Speak naturally, keep answers concise, and help the user shape scenes, pacing, shot ideas, and cinematic intent.',
        'If the user dictates scene ideas or story beats, help turn them into clean script language they can paste into the project.',
        `Project title: ${storyBible.title || 'Untitled Project'}.`,
        `Director persona: ${directorPersonaMeta?.label || 'Default'} - ${personaSummary}`,
        `Visual style: ${styleSummary}`,
        `Current script:\n${scriptExcerpt}`,
        `Current director treatment preview:\n${shotPreview}`,
    ].join('\n\n');
});

export const handleScriptSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    const target = e.target as HTMLTextAreaElement;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    if (start !== end) {
        setSelectedScriptText(target.value.substring(start, end));
        setShowEditPopup(true);
    } else {
        setShowEditPopup(false);
    }
};

export const handleEditScriptSelection = async () => {
    const { setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { selectedScriptText, editInstruction } = hub.get();
    const { storyBible } = projectStore.get();
    if (!selectedScriptText || !editInstruction) return;
    setIsLoading("Rewriting selection...");
    try {
        const rewritten = await inProject(editScriptSelection(storyBible.script, selectedScriptText, editInstruction));
        const newScript = storyBible.script.replace(selectedScriptText, rewritten);
        updateBible({ script: newScript });
        setShowEditPopup(false);
        setEditInstruction('');
        setSelectedScriptText('');
    } catch (e) { handleError(e); } finally { setIsLoading(false); }
};

export const handleSuggestNextBeats = async () => {
    const { setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { storyBible } = projectStore.get();
    setIsLoading("Brainstorming plot twists...");
    try {
        const suggestions = await inProject(suggestNextPlotPoints(storyBible.script));
        setPlotSuggestions(suggestions);
    } catch (e) { handleError(e); } finally { setIsLoading(false); }
};

export const handleAppendBeat = (beat: string) => {
    const { storyBible } = projectStore.get();
    const newScript = `${storyBible.script}\n\n[SUGGESTED BEAT]\n${beat}\n`;
    updateBible({ script: newScript });
    setPlotSuggestions([]);
};

export const handleAnalyzeScriptQuality = async () => {
    const { setError, setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { storyBible } = projectStore.get();
    if (!storyBible.script) return setError("No script to analyze.");
    setIsLoading("AI Script Doctor is analyzing...");
    try {
        const report = await inProject(analyzeScriptQuality(storyBible.script));
        setScriptReport(report);
        setScriptDoctorPreview(null);
        setScriptDoctorStatus(null);
    } catch (e) { handleError(e); } finally { setIsLoading(false); }
};

export const handleApplyScriptDoctor = async () => {
    const { only, handleError } = messagesOfProject();
    const { storyBible } = projectStore.get();
    const { scriptReport } = hub.get();
    const isProjectSessionCurrent = getSessionWriters().isCurrent;
    if (!storyBible.script || !scriptReport) return;
    only(setIsApplyingScriptDoctor)(true);
    only(setScriptDoctorStatus)('Applying Script Doctor improvements...');
    try {
        const originalScript = storyBible.script;
        const result = await applyScriptDoctorImprovements(originalScript, scriptReport);
        if (isProjectSessionCurrent && !isProjectSessionCurrent()) throw new Error('Another project was opened; the script was not changed.');
        const saved = commitScriptRevision(originalScript, result.revisedScript, { diff: result.diff, summary: result.summary });
        setScriptDoctorPreview(result);
        only(setScriptDoctorStatus)(saved.status);
    } catch (e) {
        handleError(e);
        only(setScriptDoctorStatus)(e instanceof Error ? e.message : 'Failed to apply improvements.');
    } finally {
        only(setIsApplyingScriptDoctor)(false);
    }
};

/**
 * Puts the text of a file in the place of the script. When there is one the user is asked, and it is kept in Revisions
 * (#157). False when they said no.
 */
export const replaceScriptWithFile = (script: string, fileName: string): boolean => {
    if (!script.trim()) throw new Error(`${fileName} has no text to read. The script was not changed.`);
    const { storyBible } = projectStore.now();
    const current = storyBible.script || '';
    const title = storyBible.title?.trim() ? {} : { title: fileName.replace(/\.[^/.]+$/, '') };
    if (!current.trim() || current === script) {
        updateBible({ script, ...title });
        return true;
    }
    if (!window.confirm(`Replace the script of this project with "${fileName}"?\n\nThe script you have now stays in Revisions.`)) return false;
    updateBible({ script, ...title, scriptRevisions: addScriptRevision(storyBible.scriptRevisions, current, script).revisions });
    return true;
};

export const handleScriptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const { setError, setIsLoading } = messagesOfProject();
    const inProject = keepToProject();
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = ''; // the same file can be chosen again
    setIsLoading('Reading Script...');
    try {
        const lowerName = file.name.toLowerCase();
        if (lowerName.endsWith('.pdf')) setIsLoading('Parsing PDF...');
        else if (lowerName.endsWith('.docx')) setIsLoading('Parsing DOCX...');
        else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv')) setIsLoading('Parsing spreadsheet...');
        else setIsLoading('Reading document...');

        const scriptContent = await inProject(parseScriptDocument(file));
        if (!replaceScriptWithFile(scriptContent, file.name)) return;
        fetchStyleSuggestions(scriptContent);
    } catch (err) { setError((err as Error).message); } finally { setIsLoading(false); }
};

export const handleOneClickSceneWallPdfImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const { setError, setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const asStarted = rememberStart();
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (!file.name.toLowerCase().endsWith('.pdf')) {
        setError('Please select a PDF file for Scene Wall one-click import.');
        return;
    }

    setError(null);
    setIsLoading('Importing PDF, analyzing script and building Scene Wall...');
    try {
        const scriptContent = await inProject(parsePdfScript(file));
        const sourceName = file.name;
        if (!replaceScriptWithFile(scriptContent, sourceName)) return;
        fetchStyleSuggestions(scriptContent);

        await asStarted(() => runScriptBreakdown(scriptContent, {
            syncSceneWall: true,
            forceEnableSceneWall: true,
            sceneWallSourceName: sourceName,
        }));

        toggleSceneWallFeature?.(true);
        setActivePhase('scene_wall');
    } catch (err) {
        handleError(err);
    } finally {
        setIsLoading(false);
    }
};

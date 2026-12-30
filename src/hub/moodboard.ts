import type { ReferenceItem } from '../types';
import type { MoodboardImage, MoodboardLinkReportEntry, MoodboardLinkRollback } from './types.ts';
import { fileToBase64, getBase64FromUrl } from '../utils/helpers';
import { matchMoodboardImageToConcept } from '../services/geminiService';
import React from 'react';
import { extractPdfPageImages, parsePdfScript } from '../services/pdfParsingService';
import { derived, rememberStart } from '../state/store.ts';
import { projectStore, setStoryBible } from '../project/session.ts';
import {
    setActivePhase,
    setIsLoading,
    setMoodboardLinkProgress,
    setMoodboardLinkReport,
    setMoodboardLinkSummary,
    setScriptInputMode,
    hub,
} from './state.ts';
import { boardOf, changeBoard, conceptImagesOf, imagesOf, withoutItems } from '../utils/moodboards.ts';
import { conceptInputProblem } from '../utils/conceptImageInputs.ts';
import { conceptInputs } from './referenceModels.ts';
import { REFERENCE_MODEL_LABELS } from './models.ts';
import { alignShotToConcept, buildContextReferencesFromConcept } from './conceptMatch.ts';
import { getSessionWriters, keepToProject } from '../project/lifecycle/sessionWriters.ts';
import { handleError, messagesOfProject, setError } from './status.ts';
import { applyReferenceVersion } from './versions.ts';
import { app } from '../app/appState.ts';
import { updateBible } from './storyBible.ts';
import { fetchStyleSuggestions } from './script.ts';
import { runScriptBreakdown } from './scriptBreakdown.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';

const getBoard = derived(() => boardOf(projectStore.get().storyBible));
/** Every image of the board. */
export const getMoodboardImages = derived(() => imagesOf(getBoard()));
/** Those that go with the images of Concept. */
export const getMoodboardItems = derived(() => conceptImagesOf(getBoard()));
/** What the chosen image model does not take of them, or ''. A picture that has a main image sends that one first. */
export const getMoodboardLimit = derived(() => {
    const { referenceImageModel: model } = hub.get();
    const urls = getMoodboardItems().map(({ url }) => url);
    if (urls.length === 0 || model === 'auto') return '';
    const problem = conceptInputProblem(model, conceptInputs(model, undefined, urls));
    const label = REFERENCE_MODEL_LABELS[model] || model;
    if (problem) return `${label}: ${problem.replace('This model', 'it')}`;
    const alone = conceptInputs(model, undefined, urls).length;
    const besides = conceptInputs(model, '\0main', urls).filter((url) => url !== '\0main').length;
    if (besides === urls.length) return '';
    if (alone === 0) return `${label} takes none of them. Pick another image model in Concept to use them.`;
    if (besides === 0) return `${label} takes one image: the first of them, and none when there is already a main image.`;
    return `${label} takes only the first ${besides} when there is already a main image.`;
});
const addToBoard = (images: Array<{ id: string; url: string; label?: string }>) =>
    setStoryBible((prev) => changeBoard(prev, () => boardOf({ categorizedMoodboard: boardOf(prev), moodboard: images })));
export const setMoodboardWithConcept = (ids: string[], withConcept: boolean) =>
    setStoryBible((prev) => changeBoard(prev, (board) => ({ ...board, items: board.items.map((item) => (ids.includes(item.id) ? { ...item, withConcept } : item)) })));

export const getMoodboardCount = derived(() => {
    return getMoodboardImages().length; // notes and texts are no references
});

export const handleMoodboardUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const additions: MoodboardImage[] = await Promise.all(
        Array.from(files).map(async (file, index) => {
            const base64 = await fileToBase64(file);
            const mime = file.type || 'image/png';
            return {
                id: `mood-${Date.now()}-${index}`,
                url: `data:${mime};base64,${base64}`,
            };
        })
    );
    addToBoard(additions);
};

export const handleMoodboardRemove = (id: string) => {
    setStoryBible((prev) => changeBoard(prev, (board) => withoutItems(board, new Set([id]))));
    setMoodboardLinkReport(prev => prev.filter(entry => entry.itemId !== id));
};

export const buildMoodboardLinkSummary = (entries: MoodboardLinkReportEntry[]) => {
    const linked = entries.filter(entry => entry.action === 'linked').length;
    const created = entries.filter(entry => entry.action === 'created').length;
    const skipped = entries.filter(entry => entry.action === 'skipped').length;
    const pending = entries.filter(entry =>
        (entry.action === 'linked' || entry.action === 'created') && entry.decision === 'pending'
    ).length;
    return `Auto-link finished: ${linked} linked, ${created} created, ${skipped} skipped. Pending review: ${pending}.`;
};

export const updateMoodboardReport = (updater: (prev: MoodboardLinkReportEntry[]) => MoodboardLinkReportEntry[]) => {
    setMoodboardLinkReport(prev => {
        const next = updater(prev);
        setMoodboardLinkSummary(next.length > 0 ? buildMoodboardLinkSummary(next) : null);
        return next;
    });
};

export const syncShotsWithConceptReferences = (nextReferences: ReferenceItem[]) => {
    const { shotPrompts } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    if (shotPrompts.length === 0) return;
    setShotPrompts(prev => prev.map((shot) => {
        const aligned = alignShotToConcept(shot, nextReferences);
        return {
            ...shot,
            characters: aligned.characters,
            products: aligned.products,
            environment: aligned.environment,
            contextReferences: buildContextReferencesFromConcept({ ...aligned, contextReferences: [] }, nextReferences),
        };
    }));
};

export const optimizeMoodboardImageForVision = async (url: string): Promise<{ base64: string; mimeType: string }> => {
    const image = await getBase64FromUrl(url);
    if (typeof document === 'undefined') return image;

    const src = `data:${image.mimeType};base64,${image.base64}`;
    const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Failed to decode moodboard image.'));
        img.src = src;
    });

    const maxSide = 1152;
    const largestSide = Math.max(loaded.width, loaded.height);
    if (!largestSide || largestSide <= maxSide) return image;

    const scale = maxSide / largestSide;
    const targetWidth = Math.max(1, Math.round(loaded.width * scale));
    const targetHeight = Math.max(1, Math.round(loaded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext('2d');
    if (!context) return image;
    context.drawImage(loaded, 0, 0, targetWidth, targetHeight);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
    const parts = dataUrl.split(',');
    if (parts.length !== 2) return image;
    return { mimeType: 'image/jpeg', base64: parts[1] };
};

export const handleApproveMoodboardLink = (itemId: string) => {
    updateMoodboardReport(prev => prev.map(entry =>
        entry.itemId === itemId && entry.decision === 'pending'
            ? { ...entry, decision: 'approved' }
            : entry
    ));
};

export const handleRejectMoodboardLink = (itemId: string) => {
    const setReferences = getSessionWriters().setReferences;
    let rollback: MoodboardLinkRollback | null = null;
    updateMoodboardReport(prev => prev.map(entry => {
        if (entry.itemId !== itemId || entry.decision !== 'pending') return entry;
        rollback = entry.rollback;
        return { ...entry, decision: 'rejected' };
    }));

    const rollbackValue = rollback;
    if (!rollbackValue || rollbackValue.kind === 'none') return;

    setReferences(prev => {
        let next = prev;
        if (rollbackValue.kind === 'created') {
            next = prev.filter(ref => ref.id !== rollbackValue.referenceId);
        } else {
            next = prev.map(ref => ref.id === rollbackValue.referenceBefore.id ? rollbackValue.referenceBefore : ref);
        }
        syncShotsWithConceptReferences(next);
        return next;
    });
};

export const autoLinkMoodboardToConcept = async (items?: Array<{ id: string; url: string; label?: string }>) => {
    const { only, setError, setIsLoading, handleError } = messagesOfProject();
    const { apiKeyReady } = app.get();
    const { references, storyBible } = projectStore.get();
    const moodboardItems = getMoodboardItems();
    const setReferences = getSessionWriters().setReferences;
    const asStarted = rememberStart();
    const inProject = keepToProject();
    const sourceItems = (items && items.length > 0 ? items : moodboardItems).filter(item => !!item.url);
    if (sourceItems.length === 0) {
        setError('Tick or upload moodboard images first.');
        return;
    }
    if (!apiKeyReady) {
        setError('Add your API key first to run auto-link.');
        return;
    }

    setIsLoading('Auto-linking moodboard to concept references...');
    setError(null);
    setMoodboardLinkSummary(null);
    only(setMoodboardLinkProgress)(null);
    setMoodboardLinkReport([]);

    try {
        const normalized = (value?: string) => (value || '').trim().toLowerCase();
        const mergeTags = (left?: string[], right?: string[]) =>
            Array.from(new Set([...(left || []), ...(right || [])].map(tag => tag.trim()).filter(Boolean)));
        const analyzeConcurrency = 3;
        const baseReferences = [...references];
        type AnalyzedMoodboardItem = {
            item: { id: string; url: string; label?: string };
            label: string;
            match?: Awaited<ReturnType<typeof matchMoodboardImageToConcept>>;
            errorReason?: string;
        };

        let nextReferences = [...references];
        let linkedCount = 0;
        let createdCount = 0;
        let skippedCount = 0;
        const reportEntries: MoodboardLinkReportEntry[] = [];

        const cappedItems = sourceItems.slice(0, 12);
        const analyzedItems: AnalyzedMoodboardItem[] = [];
        let analyzedCount = 0;
        for (let start = 0; start < cappedItems.length; start += analyzeConcurrency) {
            const chunk = cappedItems.slice(start, start + analyzeConcurrency);
            const chunkResults = await inProject(Promise.all(chunk.map(async (item, offset) => {
                const index = start + offset;
                const label = item.label || `Moodboard ${index + 1}`;
                try {
                    const image = await optimizeMoodboardImageForVision(item.url);
                    const match = await matchMoodboardImageToConcept({
                        image,
                        references: baseReferences,
                        script: storyBible.script,
                    });
                    return { item, label, match } as AnalyzedMoodboardItem;
                } catch (error) {
                    console.error('Moodboard auto-link analysis failed for item', item.id, error);
                    return { item, label, errorReason: 'analysis failed for this image' } as AnalyzedMoodboardItem;
                }
            })));
            analyzedItems.push(...chunkResults);
            analyzedCount += chunk.length;
            only(setMoodboardLinkProgress)({ phase: 'analyzing', processed: analyzedCount, total: cappedItems.length });
            setIsLoading(`Auto-link: analyzing ${analyzedCount}/${cappedItems.length} images...`);
        }

        for (let index = 0; index < analyzedItems.length; index += 1) {
            const analyzed = analyzedItems[index];
            const { item, label } = analyzed;
            only(setMoodboardLinkProgress)({ phase: 'mapping', processed: index + 1, total: analyzedItems.length });
            setIsLoading(`Auto-link: mapping ${index + 1}/${analyzedItems.length} images...`);

            if (!analyzed.match) {
                skippedCount += 1;
                reportEntries.push({
                    itemId: item.id,
                    label,
                    type: 'environment',
                    confidence: 0,
                    action: 'skipped',
                    reason: analyzed.errorReason || 'analysis failed for this image',
                    decision: 'approved',
                    rollback: { kind: 'none' },
                });
                continue;
            }

            const match = analyzed.match;
            const confidence = Math.max(0, Math.min(1, match.confidence || 0));
            const minLinkConfidence = match.type === 'character' ? 0.74 : 0.66;
            const minCreateConfidence = match.type === 'character' ? 0.7 : 0.55;

            let targetIndex = -1;
            let targetReason = '';
            if (match.referenceId) {
                const byIdIndex = nextReferences.findIndex(ref => ref.id === match.referenceId);
                if (byIdIndex >= 0 && nextReferences[byIdIndex].type === match.type && confidence >= Math.max(0.55, minLinkConfidence - 0.18)) {
                    targetIndex = byIdIndex;
                    targetReason = 'matched by reference id';
                }
            }
            if (targetIndex === -1 && confidence >= minLinkConfidence) {
                targetIndex = nextReferences.findIndex(
                    ref => ref.type === match.type && normalized(ref.name) === normalized(match.name)
                );
                if (targetIndex >= 0) targetReason = 'matched by exact type+name';
            }
            if (targetIndex === -1 && confidence >= minLinkConfidence + 0.12) {
                targetIndex = nextReferences.findIndex((ref) => {
                    if (ref.type !== match.type) return false;
                    const a = normalized(ref.name);
                    const b = normalized(match.name);
                    return a.includes(b) || b.includes(a);
                });
                if (targetIndex >= 0) targetReason = 'matched by fuzzy type+name';
            }

            if (targetIndex >= 0) {
                const target = nextReferences[targetIndex];
                const referenceBefore: ReferenceItem = JSON.parse(JSON.stringify(target));
                nextReferences[targetIndex] = {
                    ...target,
                    ...applyReferenceVersion(target, item.url, undefined, 'Moodboard import'),
                    description: target.description || match.description || '',
                    tags: mergeTags(target.tags, match.tags),
                };
                linkedCount += 1;
                reportEntries.push({
                    itemId: item.id,
                    label,
                    type: match.type,
                    confidence,
                    action: 'linked',
                    targetName: target.name,
                    reason: targetReason || 'linked to existing reference',
                    decision: 'pending',
                    rollback: { kind: 'linked', referenceBefore },
                });
            } else if (confidence >= minCreateConfidence) {
                const id = `${match.type}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
                const newName = (match.name || item.label || `${match.type} reference`).trim();
                nextReferences.push({
                    id,
                    type: match.type,
                    name: newName,
                    description: (match.description || '').trim(),
                    prompt: '',
                    imageUrl: item.url,
                    imageVersions: [item.url],
                    selectedVersionIndex: 0,
                    imageVersionNotes: ['Imported from moodboard'],
                    isGenerating: false,
                    tags: mergeTags([], match.tags),
                    generatedBy: 'Moodboard import',
                });
                createdCount += 1;
                reportEntries.push({
                    itemId: item.id,
                    label,
                    type: match.type,
                    confidence,
                    action: 'created',
                    targetName: newName,
                    reason: 'no reliable existing match',
                    decision: 'pending',
                    rollback: { kind: 'created', referenceId: id },
                });
            } else {
                skippedCount += 1;
                reportEntries.push({
                    itemId: item.id,
                    label,
                    type: match.type,
                    confidence,
                    action: 'skipped',
                    reason: `low confidence (${Math.round(confidence * 100)}%)`,
                    decision: 'approved',
                    rollback: { kind: 'none' },
                });
            }
        }

        setReferences(nextReferences);
        setMoodboardLinkReport(reportEntries);
        setMoodboardLinkSummary(reportEntries.length > 0 ? buildMoodboardLinkSummary(reportEntries) : null);
        asStarted(() => syncShotsWithConceptReferences(nextReferences));
        setActivePhase('concept');
        if (linkedCount === 0 && createdCount === 0 && skippedCount > 0) {
            setError('No reliable mappings found. Check Auto-Link report and adjust references manually.');
        } else {
            setError(null);
        }
    } catch (error) {
        handleError(error);
    } finally {
        only(setMoodboardLinkProgress)(null);
        setIsLoading(false);
    }
};

export const handlePdfMoodboardExtract = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const { setError, setIsLoading } = messagesOfProject();
    const inProject = keepToProject();
    const { storyBible } = projectStore.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const asStarted = rememberStart();
    const file = e.target.files?.[0];
    if (!file) return;
    const isLargePdf = file.size > 25 * 1024 * 1024;
    const maxPages = isLargePdf ? 8 : 12;
    setIsLoading('Extracting PDF text and images...');
    try {
        const [scriptContent, pageImages] = await inProject(Promise.all([
            parsePdfScript(file, { maxPages: isLargePdf ? 12 : undefined }),
            extractPdfPageImages(file, {
                scale: 0.95,
                imageOnly: true,
                maxPages,
                concurrency: isLargePdf ? 4 : 3,
                maxDimension: 1280,
                outputFormat: 'image/jpeg',
                quality: 0.68,
                forcePortrait: true,
                onProgress: (processed, total) => {
                    setIsLoading(`Extracting PDF images ${processed}/${total}...`);
                },
            }),
        ]));

        const cleanedScript = scriptContent?.trim() || '';
        if (cleanedScript) {
            updateBible({
                script: cleanedScript,
                title: storyBible.title || file.name.replace(/\.[^/.]+$/, ""),
            });
            setScriptInputMode('paste');
            fetchStyleSuggestions(cleanedScript);
            if (!isLargePdf) {
                setIsLoading('Analyzing PDF content...');
                await asStarted(() => runScriptBreakdown(cleanedScript, {
                    syncSceneWall: canUseSceneWall && sceneWallEnabled,
                    sceneWallSourceName: file.name,
                }));
            }
        }

        if (pageImages.length > 0) {
            const stamp = Date.now();
            const additions = pageImages.map((item, index) => ({
                id: `pdf-mood-${stamp}-${index}`,
                url: item.dataUrl,
                label: `PDF Page ${item.page}`,
            }));
            addToBoard(additions);
            await asStarted(() => autoLinkMoodboardToConcept(additions.slice(0, maxPages)));
        }
    } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to extract PDF content.');
    } finally {
        setIsLoading(false);
        if (e.currentTarget) e.currentTarget.value = '';
    }
};

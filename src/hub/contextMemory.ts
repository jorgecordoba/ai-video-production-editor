import type { ShotPrompt } from '../types';
import { isGeminiEmbedding2Configured, suggestGeminiContextForShot, suggestGeminiFilmingContextForShot } from '../services/geminiEmbeddingService';
import { previousInScreenOrder, shotsBeforeInScreenOrder } from '../utils/shotOrder';
import { hub, setGeminiContextShotId, setGeminiFilmingContextShotId } from './state.ts';
import { hasOtherAges } from './wardrobe.ts';
import { referencesInShot } from '../utils/shotAge.ts';
import { alignShotToConcept } from './conceptMatch.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getPreviousShotMap } from './scenes.ts';

export const mergeShotContextReferences = (existing: ShotPrompt['contextReferences'], additions: ShotPrompt['contextReferences']) => {
    const next = [...(existing || [])];
    const seen = new Set(
        next.map((ref) => `${(ref.imageUrl || '').trim()}|${(ref.name || '').trim().toLowerCase()}`),
    );

    (additions || []).forEach((ref, index) => {
        const key = `${(ref.imageUrl || '').trim()}|${(ref.name || '').trim().toLowerCase()}`;
        if (seen.has(key)) return;
        seen.add(key);
        next.push({
            ...ref,
            id: ref.id || `ctx-${Date.now()}-${index}`,
        });
    });

    return next;
};

export const upsertGeminiContextNote = (notes: string[] | undefined, note: string) => {
    const cleaned = (notes || []).filter((entry) => !entry.startsWith('Gemini Context'));
    return [note, ...cleaned].slice(0, 6);
};

export const upsertGeminiFilmingContextNote = (notes: string[] | undefined, note: string) => {
    const cleaned = (notes || []).filter((entry) => !entry.startsWith('Gemini Filming Context'));
    return [note, ...cleaned].slice(0, 6);
};

export const upsertGeminiContinuityReviewNote = (notes: string[] | undefined, note: string) => {
    const cleaned = (notes || []).filter((entry) => !entry.startsWith('Gemini Continuity Review'));
    return [note, ...cleaned].slice(0, 7);
};

export const upsertContinuityAutoRefineNote = (notes: string[] | undefined, note: string) => {
    const cleaned = (notes || []).filter((entry) => !entry.startsWith('Continuity Auto-Refine'));
    return [note, ...cleaned].slice(0, 7);
};

export const upsertFilmingContinuityAutoRefineNote = (notes: string[] | undefined, note: string) => {
    const cleaned = (notes || []).filter((entry) => !entry.startsWith('Filming Continuity Auto-Refine'));
    return [note, ...cleaned].slice(0, 7);
};

export const handleSuggestGeminiContextForShot = async (shotNumber: number, options: { persist?: boolean } = {}) => {
    const { shotPrompts, storyBible, references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const persist = options.persist ?? true;
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    if (!shot) {
        throw new Error(`Shot ${shotNumber} was not found.`);
    }

    if (!isGeminiEmbedding2Configured()) {
        throw new Error('Add a Gemini API key in Settings to use Smart reference matching.');
    }

    const previousShot = previousInScreenOrder(shotPrompts, shotNumber);

    setGeminiContextShotId(shotNumber);
    try {
        const result = await suggestGeminiContextForShot({
            storyBible,
            references: referencesInShot(shot, references),
            shotPrompts: shotPrompts.filter((entry) => entry === shot || !hasOtherAges(entry, shot)),
            shot,
            previousShot: previousShot && !hasOtherAges(previousShot, shot) ? previousShot : null,
            castNames: alignShotToConcept(shot, references).characters,
            castOfShot: (entry) => alignShotToConcept(entry, references).characters,
        });

        if (!result.ok) {
            throw new Error(result.error || 'Smart reference matching failed.');
        }

        const mergedReferences = mergeShotContextReferences(shot.contextReferences, result.suggestions);
        const addedCount = Math.max(0, mergedReferences.length - (shot.contextReferences || []).length);
        const analysisNote = `Gemini Context (${result.model}): ${result.summary}`;

        // Automatic picks while generating are used for that image only and leave nothing on the
        // shot (#33: not even the note, so a cancelled review changes nothing); the button saves them.
        if (persist) {
            setShotPrompts((prev) => prev.map((entry) => {
                if (entry.shot !== shotNumber) return entry;
                return {
                    ...entry,
                    contextReferences: mergeShotContextReferences(entry.contextReferences, result.suggestions),
                    analysisNotes: upsertGeminiContextNote(entry.analysisNotes, analysisNote),
                };
            }));
        }

        return {
            addedCount,
            summary: result.summary,
            model: result.model,
            suggestions: result.suggestions,
        };
    } finally {
        setGeminiContextShotId(null);
    }
};

export const canAutoResolveFilmingMotionReference = (shot: ShotPrompt) => {
    const { useGeminiContextMemory } = hub.get();
    const { shotPrompts } = projectStore.get();
    if (!useGeminiContextMemory || !isGeminiEmbedding2Configured()) return false;
    return shotsBeforeInScreenOrder(shotPrompts, shot.shot).some((entry) => Boolean(entry.motionReferenceUrl || entry.videoUrl));
};

/**
 * Context memory for filming. `persist` (the manual button) saves the picks as the shot's Context
 * References; at film time they are used for that take only, so they never pile up behind the user's back.
 */
export const handleSuggestGeminiFilmingContextForShot = async (shotNumber: number, options: { persist?: boolean } = {}) => {
    const { shotPrompts, storyBible, references } = projectStore.get();
    const previousShotMap = getPreviousShotMap();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const persist = options.persist !== false;
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    if (!shot) {
        throw new Error(`Shot ${shotNumber} was not found.`);
    }

    if (!isGeminiEmbedding2Configured()) {
        throw new Error('Add a Gemini API key in Settings to enable Gemini Filming Context.');
    }

    const previousShot = previousShotMap.get(shotNumber) || null;
    setGeminiFilmingContextShotId(shotNumber);
    try {
        const result = await suggestGeminiFilmingContextForShot({
            storyBible,
            references: referencesInShot(shot, references),
            shotPrompts: shotPrompts.filter((entry) => entry === shot || !hasOtherAges(entry, shot)),
            shot,
            previousShot: previousShot && !hasOtherAges(previousShot, shot) ? previousShot : null,
            castNames: alignShotToConcept(shot, references).characters,
            castOfShot: (entry) => alignShotToConcept(entry, references).characters,
        });

        if (!result.ok) {
            throw new Error(result.error || 'Gemini Filming Context failed.');
        }

        const mergedReferences = mergeShotContextReferences(shot.contextReferences, result.imageSuggestions);
        const addedCount = Math.max(0, mergedReferences.length - (shot.contextReferences || []).length);
        const analysisNote = `Gemini Filming Context (${result.model}): ${result.summary}`;

        setShotPrompts((prev) => prev.map((entry) => {
            if (entry.shot !== shotNumber) return entry;
            return {
                ...entry,
                ...(persist ? { contextReferences: mergeShotContextReferences(entry.contextReferences, result.imageSuggestions) } : {}),
                analysisNotes: upsertGeminiFilmingContextNote(entry.analysisNotes, analysisNote),
            };
        }));

        return {
            ...result,
            addedCount,
        };
    } finally {
        setGeminiFilmingContextShotId(null);
    }
};

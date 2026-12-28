import type { CharacterOutfit, ReferenceItem } from '../types';
import type { SceneWallContextEntry } from '../data/sceneWallTypes';
import { analyzeScriptForReferences, analyzeScriptForSceneWallChunk, generateProductionGuidelines } from '../services/geminiService';
import { buildSceneWallFromProjectContext, parseSluglinesFromScript } from '../data/sceneWallTypes';
import { updateBible } from './storyBible.ts';
import { app, setSceneWallState } from '../app/appState.ts';
import { setActivePhase, setHubSceneNumber, setIsLoading, setShotFilter, setStoryboardSceneView, setStoryboardTab } from './state.ts';
import { buildContextReferencesFromConcept } from './conceptMatch.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters, keepToProject } from '../project/lifecycle/sessionWriters.ts';
import { handleError, messagesOfProject, setError } from './status.ts';
import { getSceneWallEnabled, getSceneWallFeatureAvailable } from '../app/access.ts';
import { getPostScriptPhase } from './phase.ts';
import { toggleSceneWallFeature } from '../app/sceneWall.ts';

export type ScriptBreakdownOptions = {
    syncSceneWall?: boolean;
    forceEnableSceneWall?: boolean;
    sceneWallSourceName?: string;
    chunkConcurrency?: number;
};

export const runScriptBreakdown = async (scriptText: string, options?: ScriptBreakdownOptions) => {
    const { setIsLoading } = messagesOfProject();
    const inProject = keepToProject();
    const { storyBible, references, shotPrompts } = projectStore.get();
    const { sceneWallState } = app.get();
    const setReferences = getSessionWriters().setReferences;
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const guidelines = await inProject(generateProductionGuidelines({ ...storyBible, script: scriptText }));
    updateBible({ productionGuidelines: guidelines });

    const OUTFIT_VARIANT_HINT_RE = /(outfit|wardrobe|look|clothes|clothing|costume|dress|jacket|casual|formal|date night|uniform|swimsuit|beachwear|business|evening|streetwear|athleisure|armor|suit)/i;
    const normalizeLabel = (value: string) => value.replace(/\s+/g, ' ').trim();
    const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mergeTags = (left?: string[], right?: string[]) =>
        Array.from(new Set([...(left || []), ...(right || [])].map((tag) => normalizeLabel(tag || '')).filter(Boolean)));
    const mergeDescriptions = (left?: string, right?: string) => {
        const a = normalizeLabel(left || '');
        const b = normalizeLabel(right || '');
        if (!a) return b;
        if (!b) return a;
        const lowerA = a.toLowerCase();
        const lowerB = b.toLowerCase();
        if (lowerA.includes(lowerB)) return a;
        if (lowerB.includes(lowerA)) return b;
        return `${a}; ${b}`;
    };
    const normalizeEnvironmentKey = (value: string) => {
        const normalized = normalizeLabel(value || '')
            .replace(/^(?:INT\.?|EXT\.?|INT\/EXT\.?|EST\.?|I\/E\.?)\s*/i, '')
            .replace(/\s*[-:–—]\s*(?:day|night|dawn|dusk|morning|evening|sunset|sunrise|noon)\b.*$/i, '')
            .trim()
            .toLowerCase();
        return normalized || normalizeLabel(value || '').toLowerCase();
    };
    const getReferenceKey = (type: ReferenceItem['type'], name: string) => {
        if (type === 'environment') return normalizeEnvironmentKey(name);
        return normalizeLabel(name || '').toLowerCase();
    };
    const parseCharacterIdentity = (rawName: string) => {
        const name = normalizeLabel(rawName || '');
        const trailingParentheses = name.match(/^(.*?)(?:\s*\(([^)]+)\))$/);
        if (trailingParentheses) {
            const baseName = normalizeLabel(trailingParentheses[1] || '');
            const variantLabel = normalizeLabel(trailingParentheses[2] || '');
            if (baseName && variantLabel && OUTFIT_VARIANT_HINT_RE.test(variantLabel)) {
                return { baseName, variantLabel };
            }
        }
        const separated = name.match(/^(.*?)(?:\s*[-:–—]\s*)(.+)$/);
        if (separated) {
            const baseName = normalizeLabel(separated[1] || '');
            const variantLabel = normalizeLabel(separated[2] || '');
            if (baseName && variantLabel && OUTFIT_VARIANT_HINT_RE.test(variantLabel)) {
                return { baseName, variantLabel };
            }
        }
        return { baseName: name, variantLabel: '' };
    };
    const stripVariantFromDescription = (description: string, variantLabel: string) => {
        const cleaned = normalizeLabel(description || '');
        if (!cleaned || !variantLabel) return cleaned;
        return normalizeLabel(cleaned.replace(new RegExp(escapeRegExp(variantLabel), 'ig'), ''));
    };
    const buildOutfitFromVariant = (variantLabel: string, sourceDescription: string, index: number): CharacterOutfit => ({
        id: `outfit-auto-${Date.now()}-${index}-${Math.random().toString(16).slice(2, 6)}`,
        name: variantLabel,
        description: 'Auto-extracted from script breakdown',
        prompt: [`Outfit: ${variantLabel}`, normalizeLabel(sourceDescription || '')].filter(Boolean).join('. '),
        isGenerating: false,
        isGeneratingAngles: false,
    });
    const mergeOutfitLists = (existing?: CharacterOutfit[], incoming?: CharacterOutfit[]) => {
        const merged = new Map<string, CharacterOutfit>();
        [...(existing || []), ...(incoming || [])].forEach((outfit) => {
            if (!outfit) return;
            const keyName = normalizeLabel(outfit.name || '').toLowerCase();
            const keyPrompt = normalizeLabel(outfit.prompt || '').toLowerCase();
            const key = keyName || keyPrompt;
            if (!key) return;
            const current = merged.get(key);
            if (!current) {
                merged.set(key, outfit);
                return;
            }
            merged.set(key, {
                ...current,
                ...outfit,
                name: current.name || outfit.name,
                prompt: current.prompt || outfit.prompt,
                description: current.description || outfit.description,
                imageUrl: current.imageUrl || outfit.imageUrl,
            });
        });
        return Array.from(merged.values());
    };
    const characterKey = (name: string) => parseCharacterIdentity(name).baseName.toLowerCase();

    const splitScriptForBreakdown = (text: string, maxChunkChars = 9000) => {
        if (text.length <= maxChunkChars) return [text];
        const sceneHeader = /^\s*(?:\[SCENE\]\s*)?(?:\d{1,4}[A-Z]?(?:[.)-])?\s+)?(INT\.?|EXT\.?|INT\/EXT\.?|EST\.?|I\/E\.?)/i;
        const lines = text.split(/\r?\n/);
        const scenes: string[] = [];
        let current: string[] = [];
        let hasSceneHeaders = false;

        lines.forEach((line) => {
            if (sceneHeader.test(line.trim())) {
                hasSceneHeaders = true;
                if (current.length) scenes.push(current.join('\n'));
                current = [line];
            } else {
                current.push(line);
            }
        });
        if (current.length) scenes.push(current.join('\n'));

        const chunks: string[] = [];
        const source = hasSceneHeaders ? scenes : text.split(/\n{2,}/);
        let buffer = '';

        const flush = () => {
            if (buffer.trim()) chunks.push(buffer.trim());
            buffer = '';
        };

        source.forEach((block) => {
            if (!block.trim()) return;
            if (!buffer) {
                buffer = block;
                return;
            }
            if ((buffer.length + block.length + 2) <= maxChunkChars) {
                buffer = `${buffer}\n\n${block}`;
                return;
            }
            flush();
            if (block.length > maxChunkChars) {
                for (let i = 0; i < block.length; i += maxChunkChars) {
                    chunks.push(block.slice(i, i + maxChunkChars));
                }
                buffer = '';
            } else {
                buffer = block;
            }
        });
        flush();
        return chunks.length ? chunks : [text.slice(0, maxChunkChars)];
    };

    const mergeAnalysisResult = (
        base: { characters: Array<{ name: string; description: string }>; environments: Array<{ name: string; description: string }>; products?: Array<{ name: string; description: string }> },
        part: { characters: Array<{ name: string; description: string }>; environments: Array<{ name: string; description: string }>; products?: Array<{ name: string; description: string }> },
    ) => ({
        characters: [...(base.characters || []), ...(part.characters || [])],
        environments: [...(base.environments || []), ...(part.environments || [])],
        products: [...(base.products || []), ...(part.products || [])],
    });

    const extractEnvironmentFromSlugline = (slugline: string) =>
        normalizeLabel(
            (slugline || '')
                .replace(/^\s*(INT\.|EXT\.|INT\/EXT\.|EXT\/INT\.|I\/E\.|E\/I\.)\s*/i, '')
                .replace(/\s*[-:–—]\s*(DAY|NIGHT|DAWN|DUSK|MORNING|EVENING|SUNSET|SUNRISE|NOON)\b.*$/i, '')
                .replace(/\s+/g, ' ')
                .trim(),
        );

    const extractCharacterSignalsFromChunk = (chunkText: string) => {
        const names = new Set<string>();
        chunkText
            .replace(/\r/g, '\n')
            .split('\n')
            .forEach((line) => {
                const match = line.match(/^\s*\[CHARACTER\]\s+(.+)$/i);
                if (!match) return;
                const cleaned = normalizeLabel(match[1] || '')
                    .replace(/\([^)]*\)/g, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (!cleaned) return;
                names.add(cleaned);
            });
        return Array.from(names);
    };

    const buildDeterministicReferenceFallback = (chunkText: string) => {
        const characterSignals = extractCharacterSignalsFromChunk(chunkText).map((name) => ({
            name,
            description: 'Extracted from screenplay character cue.',
        }));
        const environmentSignals = parseSluglinesFromScript(chunkText)
            .map((slugline) => extractEnvironmentFromSlugline(slugline))
            .filter(Boolean)
            .map((name) => ({
                name,
                description: 'Extracted from screenplay slugline.',
            }));
        return {
            characters: characterSignals,
            environments: environmentSignals,
            products: [] as Array<{ name: string; description: string }>,
        };
    };

    const analyzeChunkWithFallback = async (chunkText: string, chunkLabel: string) => {
        try {
            const result = await analyzeScriptForReferences(chunkText);
            return mergeAnalysisResult(result, buildDeterministicReferenceFallback(chunkText));
        } catch (error) {
            if (chunkText.length < 1800) {
                return buildDeterministicReferenceFallback(chunkText);
            }
            const fallbackChunks = splitScriptForBreakdown(chunkText, Math.max(2000, Math.floor(chunkText.length / 2)));
            if (fallbackChunks.length <= 1) {
                return buildDeterministicReferenceFallback(chunkText);
            }
            let merged = { characters: [], environments: [], products: [] as Array<{ name: string; description: string }> };
            for (let i = 0; i < fallbackChunks.length; i += 1) {
                try {
                    const partial = await analyzeScriptForReferences(fallbackChunks[i]);
                    merged = mergeAnalysisResult(merged, partial);
                } catch (chunkError) {
                    console.warn(`Script reference sub-chunk failed (${chunkLabel} · ${i + 1}/${fallbackChunks.length})`, chunkError);
                }
                merged = mergeAnalysisResult(merged, buildDeterministicReferenceFallback(fallbackChunks[i]));
            }
            return merged;
        }
    };

    const normalizeSceneWallSlugline = (value: string) =>
        value
            .replace(/\s+/g, ' ')
            .replace(/^\s+|\s+$/g, '')
            .toUpperCase();

    const mergeSceneWallEntries = (
        current: SceneWallContextEntry[],
        incoming: SceneWallContextEntry[],
    ) => {
        const next = [...current];
        incoming.forEach((entry) => {
            const slugline = normalizeSceneWallSlugline(entry.slugline || '');
            if (!slugline) return;
            const cleaned: SceneWallContextEntry = {
                slugline,
                summary: (entry.summary || '').trim(),
                characters: Array.from(new Set((entry.characters || []).map((name) => (name || '').trim()).filter(Boolean))).slice(0, 12),
                environments: Array.from(new Set((entry.environments || []).map((name) => (name || '').trim()).filter(Boolean))).slice(0, 8),
                shotHints: Array.from(new Set((entry.shotHints || []).map((hint) => (hint || '').trim()).filter(Boolean))).slice(0, 10),
            };

            const previous = next[next.length - 1];
            if (previous && normalizeSceneWallSlugline(previous.slugline) === slugline) {
                const mergedCharacters = Array.from(new Set([...(previous.characters || []), ...(cleaned.characters || [])]));
                const mergedEnvironments = Array.from(new Set([...(previous.environments || []), ...(cleaned.environments || [])]));
                const mergedHints = Array.from(new Set([...(previous.shotHints || []), ...(cleaned.shotHints || [])]));
                next[next.length - 1] = {
                    slugline: previous.slugline,
                    summary: previous.summary || cleaned.summary,
                    characters: mergedCharacters,
                    environments: mergedEnvironments,
                    shotHints: mergedHints,
                };
                return;
            }

            next.push(cleaned);
        });
        return next;
    };

    const ensureSceneWallSluglineCoverage = (
        extracted: SceneWallContextEntry[],
        parserSluglines: string[],
    ): SceneWallContextEntry[] => {
        if (parserSluglines.length === 0) return extracted;

        const extractedBySlug = new Map<string, SceneWallContextEntry[]>();
        extracted.forEach((entry) => {
            const key = normalizeSceneWallSlugline(entry.slugline || '');
            if (!key) return;
            const list = extractedBySlug.get(key) || [];
            list.push(entry);
            extractedBySlug.set(key, list);
        });

        const used = new Set<SceneWallContextEntry>();
        const aligned: SceneWallContextEntry[] = [];

        parserSluglines.forEach((slugline, index) => {
            const normalizedSlugline = normalizeSceneWallSlugline(slugline);
            const slugMatches = extractedBySlug.get(normalizedSlugline) || [];
            const bySlug = slugMatches.find((entry) => !used.has(entry));
            if (bySlug) {
                used.add(bySlug);
                aligned.push({ ...bySlug, slugline: normalizedSlugline });
                return;
            }

            const byIndex = extracted[index];
            if (byIndex && !used.has(byIndex)) {
                used.add(byIndex);
                aligned.push({ ...byIndex, slugline: normalizedSlugline });
                return;
            }

            aligned.push({ slugline: normalizedSlugline });
        });

        extracted.forEach((entry) => {
            if (!used.has(entry)) aligned.push(entry);
        });

        return aligned;
    };

    const analyzeSceneWallChunkWithFallback = async (chunkText: string, chunkLabel: string, depth = 0): Promise<SceneWallContextEntry[]> => {
        const sluglineFallback = parseSluglinesFromScript(chunkText).map((slugline) => ({ slugline }));
        try {
            const result = await analyzeScriptForSceneWallChunk(chunkText);
            const scenes = Array.isArray(result?.scenes) ? result.scenes : [];
            if (scenes.length > 0) return scenes;
            if (sluglineFallback.length > 0) return sluglineFallback;
            if (chunkText.length < 1800 || depth >= 2) return [];
        } catch (error) {
            if (chunkText.length < 1800 || depth >= 2) {
                if (sluglineFallback.length > 0) return sluglineFallback;
                throw error;
            }
        }

        const fallbackChunks = splitScriptForBreakdown(chunkText, Math.max(2000, Math.floor(chunkText.length / 2)));
        if (fallbackChunks.length <= 1) {
            return sluglineFallback;
        }
        let merged: SceneWallContextEntry[] = [];
        for (let i = 0; i < fallbackChunks.length; i += 1) {
            try {
                const partial = await analyzeSceneWallChunkWithFallback(
                    fallbackChunks[i],
                    `${chunkLabel}.${i + 1}`,
                    depth + 1,
                );
                merged = mergeSceneWallEntries(merged, partial);
            } catch (chunkError) {
                console.warn(`Scene wall sub-chunk failed (${chunkLabel} · ${i + 1}/${fallbackChunks.length})`, chunkError);
                const fallback = parseSluglinesFromScript(fallbackChunks[i]).map((slugline) => ({ slugline }));
                merged = mergeSceneWallEntries(merged, fallback);
            }
        }
        if (merged.length > 0) return merged;
        return sluglineFallback;
    };

    const analyzeSceneWallChunkSafe = async (chunkText: string, chunkLabel: string): Promise<SceneWallContextEntry[]> => {
        try {
            const analyzed = await analyzeSceneWallChunkWithFallback(chunkText, chunkLabel);
            if (analyzed.length > 0) return analyzed;
        } catch (sceneError) {
            console.warn(`Scene wall chunk analysis failed (${chunkLabel})`, sceneError);
        }
        return parseSluglinesFromScript(chunkText).map((slugline) => ({ slugline }));
    };

    const mergeChunkResultIntoReferences = (
        currentRefs: ReferenceItem[],
        chunkResult: { characters: Array<{ name: string; description: string }>; environments: Array<{ name: string; description: string }>; products?: Array<{ name: string; description: string }> },
        chunkIndex: number,
    ) => {
        const incomingCharacters = new Map<string, ReferenceItem>();
        chunkResult.characters.forEach((character, index) => {
            const parsed = parseCharacterIdentity(character.name || '');
            const baseName = parsed.baseName || normalizeLabel(character.name || '') || `Character ${index + 1}`;
            const description = stripVariantFromDescription(character.description || '', parsed.variantLabel) || normalizeLabel(character.description || '');
            const outfitVariant = parsed.variantLabel
                ? [buildOutfitFromVariant(parsed.variantLabel, character.description || '', index)]
                : [];
            const candidate: ReferenceItem = {
                id: `char-breakdown-${chunkIndex}-${Date.now()}-${index}`,
                type: 'character',
                name: baseName,
                description,
                prompt: '',
                imageUrl: null,
                isGenerating: false,
                tags: [],
                characterBackground: 'white',
                characterPerspective: 'full_body',
                outfits: outfitVariant.length > 0 ? outfitVariant : undefined,
            };
            const key = characterKey(baseName);
            const current = incomingCharacters.get(key);
            if (!current) {
                incomingCharacters.set(key, candidate);
                return;
            }
            const mergedOutfits = mergeOutfitLists(current.outfits, candidate.outfits);
            incomingCharacters.set(key, {
                ...current,
                description: mergeDescriptions(current.description, candidate.description),
                outfits: mergedOutfits.length > 0 ? mergedOutfits : current.outfits,
            });
        });

        const incomingOtherRefs: ReferenceItem[] = [
            ...chunkResult.environments.map((env, i) => ({
                id: `env-breakdown-${chunkIndex}-${Date.now()}-${i}`,
                type: 'environment' as const,
                name: normalizeLabel(env.name || '') || `Environment ${i + 1}`,
                description: normalizeLabel(env.description || ''),
                prompt: '',
                imageUrl: null,
                isGenerating: false,
                tags: [],
            })),
            ...(chunkResult.products || []).map((prod, i) => ({
                id: `prod-breakdown-${chunkIndex}-${Date.now()}-${i}`,
                type: 'product' as const,
                name: normalizeLabel(prod.name || '') || `Product ${i + 1}`,
                description: normalizeLabel(prod.description || ''),
                prompt: '',
                imageUrl: null,
                isGenerating: false,
                tags: [],
            })),
        ];

        const combined = [...currentRefs, ...Array.from(incomingCharacters.values()), ...incomingOtherRefs];
        const deduped: ReferenceItem[] = [];
        const dedupIndex = new Map<string, number>();

        combined.forEach((ref) => {
            const key = ref.type === 'character'
                ? `character:${characterKey(ref.name || '')}`
                : `${ref.type}:${getReferenceKey(ref.type, ref.name || '')}`;
            const existingIndex = dedupIndex.get(key);
            if (typeof existingIndex !== 'number') {
                dedupIndex.set(key, deduped.length);
                if (ref.type === 'character') {
                    deduped.push({ ...ref, name: parseCharacterIdentity(ref.name || '').baseName || ref.name });
                } else {
                    deduped.push(ref);
                }
                return;
            }

            const existing = deduped[existingIndex];
            if (existing.type === 'character' && ref.type === 'character') {
                const mergedOutfits = mergeOutfitLists(existing.outfits, ref.outfits);
                deduped[existingIndex] = {
                    ...existing,
                    name: parseCharacterIdentity(existing.name || ref.name).baseName || ref.name,
                    description: mergeDescriptions(existing.description, ref.description),
                    outfits: mergedOutfits.length > 0 ? mergedOutfits : existing.outfits,
                    tags: mergeTags(existing.tags, ref.tags),
                };
                return;
            }

            deduped[existingIndex] = {
                ...existing,
                description: mergeDescriptions(existing.description, ref.description),
                tags: mergeTags(existing.tags, ref.tags),
                prompt: existing.prompt || ref.prompt,
                imageUrl: existing.imageUrl || ref.imageUrl,
            };
        });

        return deduped;
    };

    const chunks = splitScriptForBreakdown(scriptText, 9000);
    const syncSceneWall = !!(options?.syncSceneWall && setSceneWallState);
    const requestedConcurrency = Number(options?.chunkConcurrency);
    const chunkConcurrency = Math.max(
        1,
        Math.min(
            Number.isFinite(requestedConcurrency)
                ? Math.floor(requestedConcurrency)
                : (syncSceneWall ? 2 : 3),
            4,
        ),
    );
    let mergedReferences = [...references];
    let sceneWallEntries: SceneWallContextEntry[] = [];
    let completedReferenceChunks = 0;
    let completedSceneChunks = 0;
    const updateBreakdownProgress = () => {
        if (syncSceneWall) {
            setIsLoading(
                `Analyzing script chunks (parallel x${chunkConcurrency}) · references ${completedReferenceChunks}/${chunks.length} · scene wall ${completedSceneChunks}/${chunks.length}...`
            );
            return;
        }
        setIsLoading(`Analyzing script chunks (parallel x${chunkConcurrency}) · references ${completedReferenceChunks}/${chunks.length}...`);
    };

    updateBreakdownProgress();
    for (let start = 0; start < chunks.length; start += chunkConcurrency) {
        const batchEnd = Math.min(start + chunkConcurrency, chunks.length);
        const indices = Array.from({ length: batchEnd - start }, (_, offset) => start + offset);
        const batchResults = await inProject(Promise.all(indices.map(async (chunkIndex) => {
            const chunkText = chunks[chunkIndex];
            const chunkLabel = `${chunkIndex + 1}/${chunks.length}`;

            const referencePromise = analyzeChunkWithFallback(chunkText, chunkLabel).then((result) => {
                completedReferenceChunks += 1;
                updateBreakdownProgress();
                return result;
            });

            const scenePromise = syncSceneWall
                ? analyzeSceneWallChunkSafe(chunkText, chunkLabel).then((result) => {
                    completedSceneChunks += 1;
                    updateBreakdownProgress();
                    return result;
                })
                : Promise.resolve([] as SceneWallContextEntry[]);

            const [chunkResult, sceneChunk] = await Promise.all([referencePromise, scenePromise]);
            return { chunkIndex, chunkResult, sceneChunk };
        })));

        batchResults
            .sort((a, b) => a.chunkIndex - b.chunkIndex)
            .forEach(({ chunkIndex, chunkResult, sceneChunk }) => {
                mergedReferences = mergeChunkResultIntoReferences(mergedReferences, chunkResult, chunkIndex);
                if (syncSceneWall) {
                    sceneWallEntries = mergeSceneWallEntries(sceneWallEntries, sceneChunk);
                }
            });

        setReferences(mergedReferences);
    }

    if (shotPrompts.length > 0 && mergedReferences.length > 0) {
        setShotPrompts(prev => prev.map(shot => ({
            ...shot,
            description: shot.description || shot.prompt || '',
            contextReferences: buildContextReferencesFromConcept(shot, mergedReferences),
        })));
    }

    if (syncSceneWall) {
        const parserSluglines = parseSluglinesFromScript(scriptText);
        const coveredEntries = ensureSceneWallSluglineCoverage(sceneWallEntries, parserSluglines);
        const hasExtractedEntries = coveredEntries.length > 0;
        const fallbackSluglines = hasExtractedEntries
            ? []
            : parserSluglines.map((slugline) => ({ slugline }));
        const nextSceneWall = buildSceneWallFromProjectContext({
            scriptText,
            sceneRecords: storyBible.scriptScenes,
            shotPrompts,
            references: mergedReferences,
            sceneEntries: hasExtractedEntries ? coveredEntries : fallbackSluglines,
            existing: sceneWallState || null,
            enabled: options.forceEnableSceneWall ? true : (sceneWallState?.enabled !== false),
            vfxPrefix: sceneWallState?.vfxPrefix,
            autoLinkStoryboard: sceneWallState?.autoLinkStoryboard,
            autoLinkConcept: sceneWallState?.autoLinkConcept,
            autoSyncFromScriptContext: sceneWallState?.autoSyncFromScriptContext,
            scriptSourceName: options.sceneWallSourceName || sceneWallState?.scriptSourceName || 'Script Analysis',
        });
        setSceneWallState(nextSceneWall);
    }
    return mergedReferences;
};

export const handleAnalyzeScript = async () => {
    const { setError, setIsLoading, handleError } = messagesOfProject();
    const { storyBible } = projectStore.get();
    const { sceneWallState } = app.get();
    const canUseSceneWall = getSceneWallFeatureAvailable();
    const sceneWallEnabled = getSceneWallEnabled();
    const postScriptPhase = getPostScriptPhase();
    if (!storyBible.script) return setError("No script to analyze.");
    setIsLoading("Analyzing Script for Breakdown...");
    try {
        await runScriptBreakdown(storyBible.script, {
            syncSceneWall: canUseSceneWall && sceneWallEnabled,
            sceneWallSourceName: sceneWallState?.scriptSourceName || 'Script Analysis',
        });
        setActivePhase(postScriptPhase);
    } catch (e) {
        handleError(e);
    } finally {
        setIsLoading(false);
    }
};

export const handleDeepSyncSceneWallFromScript = async (sourceName?: string) => {
    const { setError, setIsLoading, handleError } = messagesOfProject();
    const { storyBible } = projectStore.get();
    const { sceneWallState } = app.get();
    if (!storyBible.script?.trim()) {
        setError('Add or upload a script in Script phase first.');
        return;
    }
    setIsLoading('Running deep Scene Wall sync (chunked LLM analysis)...');
    try {
        await runScriptBreakdown(storyBible.script, {
            syncSceneWall: true,
            forceEnableSceneWall: true,
            sceneWallSourceName: sourceName || sceneWallState?.scriptSourceName || 'Script Analysis',
        });
        toggleSceneWallFeature?.(true);
        setActivePhase('scene_wall');
    } catch (e) {
        handleError(e);
    } finally {
        setIsLoading(false);
    }
};

export const handleOpenSceneInStoryboard = (sceneId: string) => {
    const { sceneWallState } = app.get();
    if (sceneId && setSceneWallState && sceneWallState) {
        setSceneWallState({
            ...sceneWallState,
            selectedSceneId: sceneId,
            updatedAt: new Date().toISOString(),
        });
    }
    const wallScene = sceneWallState?.scenes?.find((scene) => scene.id === sceneId);
    setHubSceneNumber(Number.isFinite(wallScene?.sceneNumber) ? Number(wallScene?.sceneNumber) : null);
    setStoryboardSceneView('selected');
    setShotFilter('all');
    setStoryboardTab('shots');
    setActivePhase('storyboard');
};

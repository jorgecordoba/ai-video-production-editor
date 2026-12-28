import type { CharacterOutfit, ReferenceItem, ShotPrompt } from '../types';
import type { ShotFilmingReference } from '../utils/filmingShotReferences';
import { splitScriptIntoScenes as splitScriptIntoSceneBlocks } from '../utils/directorScenes';
import { shotsBeforeInScreenOrder } from '../utils/shotOrder';
import { pickReferenceImageForYaw } from '../utils/environmentAngles';
import { characterAngleViews, viewText } from '../utils/characterAngleViews';
import { isPublicHttpsUrl } from '../utils/audioReferences';
import { isOfferableLibraryUrl } from '../utils/libraryImages';
import { buildAutoShotReferences } from '../utils/filmingShotReferences';
import { withoutCastIdentityCopies, withoutOffCastCharacters } from '../utils/shotCast';
import { derived } from '../state/store.ts';
import { alignShotToConcept, findRefByName, matchesRefName, normalizeSearchText, tokenize } from './conceptMatch.ts';
import { projectStore } from '../project/session.ts';
import { formatShotLabel } from './scenes.ts';
import { app } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

export const WARDROBE_KEYWORDS = [
    'wedding', 'funeral', 'gala', 'party', 'formal', 'casual', 'uniform', 'suit', 'dress',
    'armor', 'battle', 'school', 'office', 'court', 'hospital', 'lab', 'police', 'military',
    'beach', 'swim', 'rain', 'snow', 'winter', 'summer', 'night', 'day', 'desert', 'forest',
    'space', 'sci-fi', 'street', 'city', 'luxury', 'poor', 'rich', 'sport', 'training',
];

export const WARDROBE_GARMENT_NOUNS = [
    'uniform', 'suit', 'dress', 'gown', 'armor', 'armour', 'hoodie', 'jacket', 'coat', 'robe',
    'swimsuit', 'bikini', 'beachwear', 'streetwear', 'tuxedo', 'scrubs', 'apron', 'jersey',
    'kimono', 'cloak', 'mask', 'helmet', 'outfit', 'costume',
];

export const WARDROBE_CHANGE_HINT_RE = /\b(change(?:s|d)? into|changed into|puts on|putting on|now wear(?:ing|s)|switch(?:es|ed)? to|new outfit|wardrobe change|costume change|quick change|wearing a different|changes clothes)\b/i;

export const SCENE_TIME_SHIFT_HINT_RE = /\b(later that day|later that night|next morning|next night|next day|the following day|hours later)\b/i;

export const WARDROBE_ACTION_RE = /\b(?:wearing|wears|wore|dressed in|changes into|changed into|switches to|puts on|putting on|now in)\s+([^.;,\n]{3,120})/ig;

export const getWARDROBE_LOOK_RE = derived(() => {
    return new RegExp(`\\b((?:[a-z-]+\\s+){0,4}(?:${WARDROBE_GARMENT_NOUNS.join('|')}))\\b`, 'ig');
});

export const normalizeWardrobeLabel = (value: string) =>
        value
            .replace(/\b(?:a|an|the|his|her|their)\b/gi, ' ')
            .replace(/\b(?:very|still|just|now|then)\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/[.,;:!?]+$/g, '');

export const extractWardrobeLabelsFromText = (text: string) => {
    const WARDROBE_LOOK_RE = getWARDROBE_LOOK_RE();
    const labels = new Map<string, string>();
    const pushLabel = (raw: string) => {
        const cleaned = normalizeWardrobeLabel(raw);
        if (!cleaned) return;
        const normalized = normalizeSearchText(cleaned);
        if (!normalized) return;
        const tokenCount = normalized.split(' ').filter(Boolean).length;
        if (tokenCount === 0 || tokenCount > 6) return;
        labels.set(normalized, cleaned);
    };

    for (const match of text.matchAll(WARDROBE_ACTION_RE)) {
        const fragment = String(match[1] || '').split(/\b(?:while|as|when|before|after|and)\b/i)[0] || '';
        const nounMatch = fragment.match(new RegExp(`((?:[a-z-]+\\s+){0,4}(?:${WARDROBE_GARMENT_NOUNS.join('|')}))`, 'i'));
        pushLabel(nounMatch?.[1] || fragment);
    }

    for (const match of text.matchAll(WARDROBE_LOOK_RE)) {
        pushLabel(String(match[1] || ''));
    }

    return Array.from(labels.values());
};

export const extractCharacterWardrobeMomentsFromScript = (character: ReferenceItem) => {
    const { storyBible } = projectStore.get();
    const script = (storyBible.script || '').trim();
    if (!script) return [] as string[];

    const normalizedName = normalizeSearchText(character.name || '');
    if (!normalizedName) return [] as string[];

    const aliasSet = new Set<string>([normalizedName]);
    normalizedName.split(/\s+/).forEach((part) => {
        if (part.length >= 3) aliasSet.add(part);
    });
    const aliases = Array.from(aliasSet);
    const sceneBlocks = splitScriptIntoSceneBlocks(script);
    const searchableBlocks = sceneBlocks.length > 0 ? sceneBlocks : [{ sceneNumber: 1, slugline: '', text: script }];
    const looks = new Map<string, string>();

    searchableBlocks.forEach((block) => {
        const blockText = block.text || '';
        const normalizedBlock = normalizeSearchText(blockText);
        const mentionsCharacter = aliases.some((alias) => normalizedBlock.includes(alias));
        if (!mentionsCharacter) return;

        const extractedLooks = extractWardrobeLabelsFromText(blockText);
        extractedLooks.forEach((look) => {
            const normalizedLook = normalizeSearchText(look);
            if (!normalizedLook) return;
            if (!looks.has(normalizedLook)) {
                const scope = block.slugline ? `${look} - ${block.slugline}` : look;
                looks.set(normalizedLook, scope);
            }
        });
    });

    return Array.from(looks.values()).slice(0, 8);
};

export const extractSceneScriptContextForShot = (shot: ShotPrompt) => {
    const { storyBible } = projectStore.get();
    const script = storyBible.script || '';
    if (!script.trim()) return '';
    const slugline = shot.sceneSlugline?.trim();
    if (slugline) {
        const normalizedScript = script.toLowerCase();
        const normalizedSlug = slugline.toLowerCase();
        const start = normalizedScript.indexOf(normalizedSlug);
        if (start >= 0) {
            const afterStart = script.slice(start + slugline.length);
            const nextSceneMatch = afterStart.match(/\n\s*(?:int\.|ext\.|i\/e\.|interior|exterior)\b/i);
            const end = nextSceneMatch?.index !== undefined
                ? start + slugline.length + nextSceneMatch.index
                : Math.min(script.length, start + 1800);
            return script.slice(start, end).trim();
        }
    }
    const fallbackNeedle = [shot.description, shot.prompt]
        .map((value) => (value || '').trim())
        .find((value) => value.length >= 24);
    if (fallbackNeedle) {
        const excerpt = fallbackNeedle.slice(0, 60).toLowerCase();
        const start = script.toLowerCase().indexOf(excerpt);
        if (start >= 0) {
            return script.slice(Math.max(0, start - 180), Math.min(script.length, start + 900)).trim();
        }
    }
    return '';
};

export const buildShotWardrobeContext = (shot: ShotPrompt, scriptContext = '') => [
    shot.sceneSlugline,
    shot.description,
    shot.prompt,
    shot.environment,
    shot.cameraAngle,
    (shot.visualTriggers || []).join(' '),
    scriptContext,
].filter(Boolean).join(' ');

export const scoreOutfitForShot = (shotText: string, scriptText: string, outfit: CharacterOutfit) => {
    const shotTokens = new Set(tokenize(shotText));
    const scriptTokens = new Set(tokenize(scriptText));
    const outfitText = `${outfit.name} ${outfit.description || ''} ${outfit.prompt || ''}`;
    const outfitTokens = tokenize(outfitText);
    let score = outfitTokens.filter(token => shotTokens.has(token)).length * 2;
    score += outfitTokens.filter(token => scriptTokens.has(token)).length;
    const shotLower = normalizeSearchText(shotText);
    const scriptLower = normalizeSearchText(scriptText);
    const outfitLower = normalizeSearchText(outfitText);
    WARDROBE_KEYWORDS.forEach((keyword) => {
        if (shotLower.includes(keyword) && outfitLower.includes(keyword)) {
            score += 2;
        }
        if (scriptLower.includes(keyword) && outfitLower.includes(keyword)) {
            score += 1;
        }
    });
    return score;
};

export const pickContextOnlyOutfitForShot = (shot: ShotPrompt, character: ReferenceItem) => {
    const outfits = (character.outfits || []).filter(outfit => outfit.name || outfit.prompt || outfit.description);
    if (outfits.length === 0) return null;
    const scriptContext = extractSceneScriptContextForShot(shot);
    const shotText = buildShotWardrobeContext(shot, scriptContext);
    let best = outfits[0];
    let bestScore = -1;
    outfits.forEach((outfit) => {
        const score = scoreOutfitForShot(shotText, scriptContext, outfit);
        if (score > bestScore) {
            bestScore = score;
            best = outfit;
        }
    });
    return best;
};

export const getPreviousCharacterShotForContinuity = (shot: ShotPrompt, character: ReferenceItem) => {
    const { shotPrompts } = projectStore.get();
    const orderedShots = shotsBeforeInScreenOrder(shotPrompts, shot.shot);
    return orderedShots.find((entry) => (
        entry.characters || []
    ).some((name) => matchesRefName(name, character.name))) || null;
};

export const getAutoOutfitDecisionForShot = (shot: ShotPrompt, character: ReferenceItem) => {
    const outfits = (character.outfits || []).filter(outfit => outfit.name || outfit.prompt || outfit.description);
    if (outfits.length === 0) {
        return { outfit: null as CharacterOutfit | null, reason: '', previousShot: null as ShotPrompt | null };
    }

    const scriptContext = extractSceneScriptContextForShot(shot);
    const shotText = buildShotWardrobeContext(shot, scriptContext);
    const previousCharacterShot = getPreviousCharacterShotForContinuity(shot, character);
    const previousExplicitOutfitId = previousCharacterShot?.outfitSelections?.[character.id];
    const previousOutfit = previousExplicitOutfitId
        ? outfits.find((outfit) => outfit.id === previousExplicitOutfitId) || null
        : previousCharacterShot
            ? pickContextOnlyOutfitForShot(previousCharacterShot, character)
            : null;
    const sameScene = Boolean(
        previousCharacterShot
        && Number.isFinite(previousCharacterShot.sceneNumber)
        && Number.isFinite(shot.sceneNumber)
        && Number(previousCharacterShot.sceneNumber) === Number(shot.sceneNumber)
    );
    const sameEnvironment = Boolean(
        previousCharacterShot?.environment
        && shot.environment
        && matchesRefName(previousCharacterShot.environment, shot.environment)
    );
    const adjacentShot = previousCharacterShot?.shot === shot.shot - 1;
    const hasWardrobeChangeCue = WARDROBE_CHANGE_HINT_RE.test(shotText)
        || (!sameScene && SCENE_TIME_SHIFT_HINT_RE.test(shotText) && !sameEnvironment);
    const shouldCarryForward = Boolean(previousOutfit && !hasWardrobeChangeCue && (sameScene || sameEnvironment || adjacentShot));

    let best = outfits[0];
    let bestScore = Number.NEGATIVE_INFINITY;
    outfits.forEach((outfit) => {
        let score = scoreOutfitForShot(shotText, scriptContext, outfit);
        if (previousOutfit?.id === outfit.id) {
            score += shouldCarryForward ? 12 : 4;
        } else if (shouldCarryForward) {
            score -= 2;
        }
        if (hasWardrobeChangeCue && previousOutfit?.id === outfit.id) {
            score -= 8;
        }
        if (score > bestScore) {
            bestScore = score;
            best = outfit;
        }
    });

    const matchedKeywords = WARDROBE_KEYWORDS.filter((keyword) => {
        const normalizedKeyword = keyword.toLowerCase();
        const outfitText = normalizeSearchText(`${best.name} ${best.description || ''} ${best.prompt || ''}`);
        return (normalizeSearchText(shotText).includes(normalizedKeyword) || normalizeSearchText(scriptContext).includes(normalizedKeyword))
            && outfitText.includes(normalizedKeyword);
    }).slice(0, 3);

    let reason = 'Best fit for the current shot context.';
    if (previousOutfit?.id === best.id && shouldCarryForward && previousCharacterShot) {
        reason = `Carries over ${best.name} from Shot ${formatShotLabel(previousCharacterShot)} for continuity.`;
    } else if (matchedKeywords.length > 0) {
        reason = `Matches ${matchedKeywords.join(', ')} cues from the shot and scene context.`;
    } else if (previousCharacterShot) {
        reason = `Balances current scene cues against Shot ${formatShotLabel(previousCharacterShot)} continuity.`;
    }

    return { outfit: best, reason, previousShot: previousCharacterShot };
};

export const pickOutfitForShot = (shot: ShotPrompt, character: ReferenceItem) =>
        getAutoOutfitDecisionForShot(shot, character).outfit;

/**
 * The concept images a shot is generated with, most important first: each character, then their
 * chosen outfit, the location (the angle nearest the shot's camera yaw), then props and products.
 */
export const resolveShotReferenceImages = (
    shot: ShotPrompt,
    alignedShot: ShotPrompt,
    outfitSelections?: Record<string, string>,
) => {
    const { references } = projectStore.get();
    const items: Array<{ url: string; label: string; kind: 'character' | 'outfit' | 'environment' | 'prop' }> = [];
    const add = (url: string | null | undefined, label: string, kind: 'character' | 'outfit' | 'environment' | 'prop') => {
        if (url && !items.some((item) => item.url === url)) items.push({ url, label, kind });
    };
    (alignedShot.characters || []).forEach((name) => {
        const ref = findRefByName(references, name, (r) => r.type === 'character' && Boolean(r.imageUrl));
        if (!ref) return;
        // A three-view sheet carries identity, outfit and proportions better than a single image.
        add(ref.characterSheetUrl || ref.imageUrl, ref.characterSheetUrl ? `${ref.name} · reference sheet` : ref.name, 'character');
        const outfit = ref.outfits?.find((item) => item.id === outfitSelections?.[ref.id]);
        if (outfit?.imageUrl) add(outfit.imageUrl, `${ref.name} · ${outfit.name}`, 'outfit');
    });
    if (alignedShot.environment) {
        const env = references.find((r) => r.type === 'environment' && r.imageUrl && matchesRefName(r.name, alignedShot.environment || ''));
        if (env) add(pickReferenceImageForYaw(env, shot.cameraYaw), env.name, 'environment');
    }
    (alignedShot.products || []).forEach((name) => {
        const ref = references.find((r) => (r.type === 'product' || r.type === 'prop') && r.imageUrl && matchesRefName(r.name, name));
        if (ref) add(ref.imageUrl, ref.name, 'prop');
    });
    return items;
};

/**
 * The cast's views from Concept for a storyboard image (#66), labelled, one view per character in
 * turn so a model's limit does not keep only the first one's. A reference sheet already shows them.
 */
export const resolveShotCharacterViews = (alignedShot: ShotPrompt): Array<{ url: string; label: string }> => {
    const { references } = projectStore.get();
    const { projectPath } = app.get();
    const perCharacter = (alignedShot.characters || []).flatMap((name) => {
        const ref = findRefByName(references, name, (r) => r.type === 'character' && Boolean(r.imageUrl));
        return ref && !ref.characterSheetUrl ? [characterAngleViews(ref, (url) => isPublicHttpsUrl(url) || (!/^https:/i.test(url) && isOfferableLibraryUrl(url, projectPath ? 'recent' : 'current', projectPath))).map((view) => ({ url: view.url, label: `${viewText(ref.name, 80) || 'Character'} · ${view.label}` }))] : [];
    });
    const views: Array<{ url: string; label: string }> = [];
    const longest = Math.max(0, ...perCharacter.map((list) => list.length));
    for (let index = 0; index < longest; index += 1) {
        perCharacter.forEach((list) => { if (list[index]) views.push(list[index]); });
    }
    return views;
};

/** The shot's labelled reference list: its own edited list from the Advanced window, else the automatic one. */
export const resolveShotFilmingReferences = (shot: ShotPrompt): ShotFilmingReference[] =>
    {
    const { references } = projectStore.get();
    return shot.filmingReferences ?? buildAutoShotReferences({
            concept: resolveShotReferenceImages(shot, alignShotToConcept(shot, references), shot.outfitSelections),
            // Context References that name a character outside the shot's cast are not sent.
            // Nor the app's own identity copies of cast characters: Concept sends them (#66).
            context: (() => {
                const cast = alignShotToConcept(shot, references).characters;
                return withoutCastIdentityCopies(withoutOffCastCharacters(shot.contextReferences, references, cast), references, cast);
            })(),
            burst: shot.burstFrame?.prompt?.trim() ? shot.burstFrame.references : undefined,
        });
};

export const resolveOutfitSelectionsForShot = (shot: ShotPrompt, alignedShot: ShotPrompt) => {
    const { references } = projectStore.get();
    const shotForSelection = {
        ...shot,
        characters: alignedShot.characters,
        products: alignedShot.products,
        environment: alignedShot.environment,
        sceneSlugline: alignedShot.sceneSlugline || shot.sceneSlugline,
    };
    const existing = shot.outfitSelections || {};
    const selections: Record<string, string> = { ...existing };
    let changed = false;
    alignedShot.characters.forEach((charName) => {
        const characterRef = references.find(ref => ref.type === 'character' && matchesRefName(ref.name, charName));
        if (!characterRef || !characterRef.outfits || characterRef.outfits.length === 0) return;
        const currentId = selections[characterRef.id];
        const currentOutfit = currentId ? characterRef.outfits.find(outfit => outfit.id === currentId) : null;
        if (currentOutfit) return;
        const picked = pickOutfitForShot(shotForSelection, characterRef);
        if (picked) {
            selections[characterRef.id] = picked.id;
            changed = true;
        }
    });
    if (!changed) {
        const existingKeys = Object.keys(existing);
        if (existingKeys.length !== Object.keys(selections).length) {
            changed = true;
        } else if (existingKeys.some((key) => existing[key] !== selections[key])) {
            changed = true;
        }
    }
    return { selections, changed };
};

export const getWardrobeCandidatesForShot = (shot: ShotPrompt) => {
    const { references } = projectStore.get();
    const byCharacterId = new Map<string, {
        character: ReferenceItem;
        outfits: CharacterOutfit[];
        selectedOutfitId?: string;
        autoOutfitId?: string;
        autoReason?: string;
    }>();
    (shot.characters || []).forEach((charName) => {
        const character = references.find(ref => ref.type === 'character' && matchesRefName(ref.name, charName));
        if (!character) return;
        const outfits = (character.outfits || []).filter(outfit => outfit.name || outfit.prompt || outfit.description);
        if (outfits.length === 0) return;
        const explicitId = shot.outfitSelections?.[character.id];
        const explicitOutfit = explicitId ? outfits.find(outfit => outfit.id === explicitId) : null;
        const autoDecision = getAutoOutfitDecisionForShot(shot, character);
        const autoOutfit = autoDecision.outfit;
        byCharacterId.set(character.id, {
            character,
            outfits,
            selectedOutfitId: explicitOutfit?.id,
            autoOutfitId: autoOutfit?.id,
            autoReason: autoDecision.reason,
        });
    });
    return Array.from(byCharacterId.values());
};

export const updateShotWardrobeSelection = (shotNumber: number, characterId: string, outfitId?: string) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts(prev => prev.map((shot) => {
        if (shot.shot !== shotNumber) return shot;
        const nextSelections = { ...(shot.outfitSelections || {}) };
        if (outfitId) {
            nextSelections[characterId] = outfitId;
        } else {
            delete nextSelections[characterId];
        }
        const hasAnySelection = Object.keys(nextSelections).length > 0;
        return {
            ...shot,
            outfitSelections: hasAnySelection ? nextSelections : undefined,
        };
    }));
};

export const getOutfitLabelsForShot = (shot: ShotPrompt) => {
    const { references } = projectStore.get();
    const labels: string[] = [];
    const seenCharacters = new Set<string>();
    (shot.characters || []).forEach((charName) => {
        const character = references.find(ref => ref.type === 'character' && matchesRefName(ref.name, charName));
        if (!character || seenCharacters.has(character.id)) return;
        seenCharacters.add(character.id);
        const outfits = (character.outfits || []).filter(outfit => outfit.name || outfit.prompt || outfit.description);
        if (outfits.length === 0) return;
        const selectedOutfitId = shot.outfitSelections?.[character.id];
        const selectedOutfit = selectedOutfitId ? outfits.find(item => item.id === selectedOutfitId) : null;
        const autoOutfit = getAutoOutfitDecisionForShot(shot, character).outfit;
        const effectiveOutfit = selectedOutfit || autoOutfit;
        if (!effectiveOutfit) return;
        labels.push(`${character.name}: ${effectiveOutfit.name}${selectedOutfit ? '' : ' (auto)'}`);
    });
    return labels;
};

import type { ReferenceItem } from '../types';

// "kind" and "minor" alone are everyday English ("kind eyes", "a minor scar").
const CHILD_HINT_REGEX = /\b(child|children|kid|kids|(?:is|as) an? minor|underage|teen|teens|teenager|teenage|adolescent|toddler|baby|infant|tween|preteen|pre-teen|boy|girl|schoolboy|schoolgirl|schoolchild|(?:ein|das|kleines|junges) kind|kinder|junge|maedchen|mädchen|jugendlich|jugendliche|jugendlicher|minderjaehrig|minderjährig|niño|niña|menor de edad|adolescente)\b/i;
const ADULT_HINT_REGEX = /\b(adult|grown-up|grownup|man|woman|middle-aged|elderly|senior|mann|frau|hombre|mujer|adulto|adulta|anciano|anciana)\b/i;
const AGE_HINT_PATTERNS = [
    /\b(\d{1,2})\s*[- ]?\s*(?:year|yr)s?[- ]?old\b/gi,
    /\b(\d{1,2})\s*(?:yo|y\/o)\b/gi,
    /\b(?:age|aged)\s*(?:of|is)?\s*[:=]?\s*(\d{1,2})\b/gi,
    /\b(\d{1,2})\s*años\b(?!\s+de\s+(?!edad))/gi,
    /\bedad\s*[:=]?\s*(\d{1,2})\b/gi,
    /\balter\s*[:=]?\s*(\d{1,2})\b/gi,
    /\b(\d{1,2})\s*jahre?\s*alt\b/gi,
];

const agesIn = (text: string): number[] => AGE_HINT_PATTERNS
    .flatMap((pattern) => [...text.matchAll(pattern)].map((match) => Number.parseInt(match[1], 10)))
    .filter((age) => age > 0);

/** True or false when the text says so, null when it says nothing. */
const saysMinor = (parts: Array<string | undefined>): boolean | null => {
    const text = parts.filter(Boolean).join(' ').toLowerCase();
    const ages = agesIn(text);
    if (ages.length > 0) return ages.some((age) => age < 18);
    if (ADULT_HINT_REGEX.test(text)) return false;
    return CHILD_HINT_REGEX.test(text) ? true : null;
};

/**
 * Under 18 by the age of the image, or by an age or a word such as "teen" in the texts. The texts
 * about the character go first: a backstory also names relatives, so it only counts when they say nothing.
 */
export const isLikelyChildReference = (reference: ReferenceItem): boolean => {
    if (typeof reference.baseAge === 'number' && reference.baseAge > 0 && reference.baseAge < 18) return true;
    return saysMinor([reference.name, reference.description, reference.prompt, reference.designNotes, reference.consistencyNotes, ...(reference.tags || [])])
        ?? saysMinor([reference.backstory, reference.personalityNotes])
        ?? false;
};

/** No body base is made for them: it shows the character in swimwear. */
export const MINOR_BODY_BASE_NOTE = 'No AI body base for characters under 18. Outfits use the character image instead.';

const UNDRESS_REGEX = /\b(swim\w*|bikini|bathing suit|bathers|beachwear|trunks|underwear|undergarments?|lingerie|bra|panties|briefs|boxers|base[- ]layer|leotard|nude|naked|topless|shirtless|badeanzug|badehose|unterwäsche|bañador|traje de baño|ropa interior)\b/i;
/** The first outfit a character under 18 may wear on the studio base: never swimwear or underwear. */
export const baseOutfitForMinor = (outfits: ReferenceItem['outfits']) =>
    (outfits || []).find((outfit) => !UNDRESS_REGEX.test([outfit.name, outfit.description, outfit.prompt].filter(Boolean).join(' ')));

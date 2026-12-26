import type { ReferenceItem } from '../types';

/**
 * Whether a character is under 18, from the project's texts (English, German, Spanish). A doubt
 * counts as under 18: the cost is a missing button, and Base age (Concept → Ages) settles it.
 */

/** Nobody calls an adult this. "kind" and "minor" alone are everyday English ("kind eyes", "a minor scar"). */
const CHILD_REGEX = /\b(child|children|kid|kids|(?:is|as|he's|she's) an? minor|underage|teen|teens|teenager|teenagers|teenage|adolescent|toddler|infant|tween|preteen|pre-teen|schoolboy|schoolgirl|schoolchild|(?:high|middle|elementary|primary) school(?:er| student| pupil| boy| girl)|\d{1,2}(?:st|nd|rd|th)[ -]grader|(?:ein|das|kleines|junges) kind|kinder|kleinkind|schulkind|maedchen|mädchen|jugendlich|jugendliche|jugendlicher|minderjaehrig|minderjährig|niño|niña|niños|niñas|menor de edad|adolescente|colegial|colegiala)\b/;
/** Also said of adults: an adult age decides ("a 25-year-old girl"). */
const YOUNG_REGEX = /\b(boy|girl|baby(?! (?:blue|pink|face|doll|bump))|junge(?! (?:frau|dame|leute|erwachsene))|chico|chica)\b/;
const RELATIVE_REGEX = /\b(mother|father|mom|mum|dad|parents?|grandmother|grandfather|aunt|uncle|mutter|vater|eltern|madre|padre|padres|abuelo|abuela)\b/;
const ADULT_REGEX = /\b(adult|grown-up|grownup|man|woman|middle-aged|elderly|senior|mann|frau|hombre|mujer|adulto|adulta|anciano|anciana)\b/;

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const UNIDADES = ['un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve'];
// "twenty-five" and "treinta y cinco" first, so their last word is not read as the age.
const ZAHLEN = ['ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const NUMBER_WORDS = [UNITS, UNIDADES, ZAHLEN];
const TENS_REGEX = new RegExp(`\\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:${UNITS.slice(0, 9).join('|')}))?\\b|\\b(?:veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)(?: y (?:${UNIDADES.slice(0, 9).join('|')}|uno))?\\b`, 'g');
// JavaScript's \b does not know "ü", so the words are matched between spaces or punctuation.
const ANY_NUMBER = NUMBER_WORDS.flat().join('|');
const UNIT_REGEX = new RegExp(`(?<![\\p{L}\\d])(${ANY_NUMBER})(?=[- ](?:years?|yrs?|años?|jahre?)(?!\\p{L}))|(?<=\\b(?:age|aged|edad|alter) ?[:=]? ?)(${ANY_NUMBER})(?!\\p{L})`, 'gu');

/** One space at most between words, so no pattern below can be slow on a long run of them. */
const plain = (parts: Array<string | undefined>) => parts.filter(Boolean).join(' . ').slice(0, 20_000)
    .replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').replace(/ ?- ?/g, '-').toLowerCase()
    .replace(/dieciseis/g, 'dieciséis').replace(TENS_REGEX, '20')
    .replace(UNIT_REGEX, (word) => String(Math.max(...NUMBER_WORDS.map((words) => words.indexOf(word))) + 1));

const AGE_PATTERNS = [
    /\b(\d{1,2})[- ]?(?:years?|yrs?)[- ]?(?:old|of age)\b/g,
    /\b(\d{1,2}) ?(?:yo|y\/o|y\.o)\b/g,
    /\b(?:age|aged)(?: of| is)? ?[:=]? ?(\d{1,2})\b/g,
    /\b(\d{1,2}) ?años?\b(?! de (?!edad))/g,
    /\b(?:edad|alter) ?[:=]? ?(\d{1,2})\b/g,
    /\b(\d{1,2}) ?jahre? ?alt\b/g,
    /\b(\d{1,2})[- ]?(?:jährig|jaehrig)/g,
];
const agesIn = (text: string): number[] => AGE_PATTERNS
    .flatMap((pattern) => [...text.matchAll(pattern)].map((match) => Number.parseInt(match[1], 10)))
    .filter((age) => age > 0);

/** The texts about the character: a relative's age or "a man's coat" does not make a child an adult. */
const saysMinor = (text: string): boolean | null => {
    const ages = agesIn(text);
    if (ages.some((age) => age < 18) || CHILD_REGEX.test(text)) return true;
    // "A girl next to her 40-year-old mother": the adult age is the mother's.
    if (YOUNG_REGEX.test(text) && (ages.length === 0 || RELATIVE_REGEX.test(text))) return true;
    if (ages.length > 0) return false;
    return ADULT_REGEX.test(text) ? false : null;
};

/** A backstory tells an adult's childhood and names relatives, so it only counts when nothing in it is adult. */
const backstorySaysMinor = (text: string): boolean => agesIn(text).every((age) => age < 18)
    && !ADULT_REGEX.test(text)
    && (agesIn(text).length > 0 || CHILD_REGEX.test(text) || YOUNG_REGEX.test(text));

export const isLikelyChildReference = (reference: ReferenceItem): boolean => {
    if (typeof reference.baseAge === 'number' && reference.baseAge > 0) return reference.baseAge < 18;
    return saysMinor(plain([reference.name, reference.description, reference.prompt, reference.designNotes, reference.consistencyNotes, ...(reference.tags || [])]))
        ?? backstorySaysMinor(plain([reference.backstory, reference.personalityNotes]));
};

/** No body base is made for them: it shows the character in swimwear. */
export const MINOR_BODY_BASE_NOTE = 'No AI body base: this character reads as under 18. Outfits use the character image. An adult? Set Base age in Ages.';

const UNDRESS_REGEX = /\b(swim\w*|bikini|bathing suit|bathers|beachwear|trunks|underwear|undergarments?|lingerie|bra|panties|briefs|boxers|base[- ]layer|leotard|nude|naked|topless|shirtless|badeanzug|badehose|unterwäsche|bañador|traje de baño|ropa interior)\b/i;
/** The first outfit a character under 18 may wear on the studio base: never swimwear or underwear. */
export const baseOutfitForMinor = (outfits: ReferenceItem['outfits']) =>
    (outfits || []).find((outfit) => !UNDRESS_REGEX.test([outfit.name, outfit.description, outfit.prompt].filter(Boolean).join(' ')));

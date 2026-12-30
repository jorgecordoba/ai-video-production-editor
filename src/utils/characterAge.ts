import type { CharacterOutfit, ReferenceItem } from '../types';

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
    // AI may have written these: they can say a character is under 18, never that it is not.
    if (saysMinor(plain([reference.designNotes]))) return true;
    return saysMinor(plain([reference.name, reference.description, reference.prompt, reference.consistencyNotes, ...(reference.tags || [])]))
        ?? backstorySaysMinor(plain([reference.backstory, reference.personalityNotes]));
};

/**
 * Only Base age says it, never the texts: AI writes some, and "son of the 40-year-old captain" is not 40.
 * Without it no image shows the character in underwear or swimwear.
 */
export const isKnownAdult = (reference: ReferenceItem): boolean => typeof reference.baseAge === 'number' && reference.baseAge >= 18;

/** Why no body base is made (it shows the character in swimwear), or ''. */
export const bodyBaseProblem = (reference: ReferenceItem) => (isLikelyChildReference(reference) ? MINOR_BODY_BASE_NOTE : isKnownAdult(reference) ? '' : 'No AI body base without an age: set Age in Portrait & Prompt, 18 or more. Until then outfits use the character image.');
const MINOR_BODY_BASE_NOTE = 'No AI body base: this character reads as under 18. Outfits use the character image. An adult? Set Age in Portrait & Prompt.';

const UNDRESS_REGEX = /(?<!\p{L})(swim(?:suits?|wear)|swim(?:ming)?[- ]?(?:suits?|costumes?|trunks|shorts|briefs)|(?:mono|tan)?[- ]?kinis?|bikinis?|bath(?:ing)?[- ](?:suits?|costumes?|trunks)|bathers|beachwear|(?<=(?<!\p{L})(?:in|wears|wearing)(?: \p{L}+){0,2} )(?<!(?:tree|elephant|pine|palm|oak|steamer|car|travel) )(?:trunks|boxers)|board[- ]?shorts|underwear|underpants|undergarments?|undies|lingerie|bras?|brassieres?|panty|panties|(?<!(?:legal|mission|case|news|policy|press|design|creative|carrying|reading) )briefs(?! (?:the|him|her|them|his|on|about)(?!\p{L}))|boxer[- ](?:shorts|briefs)|(?<!leather )thongs?(?! of)|g-strings?|jockstraps?|speedos?|(?<!thermal )base[- ]layers?|leotards?|nude(?![- ](?:lip|heel|shoe|pump|make-?up|nail|polish|tone|colou?r|shade))|nudity|naked(?! (?:eye|blade|sword|steel|flame|light|bulb|truth|branch))|undressed|unclothed|topless|shirtless|bare[- ]?chest(?:ed)?|budgie smugglers|costum[ei] da bagno|badeanz(?:ug|üge)|badehosen?|bademode|unterwäsche|unterhosen?|nackte?[nrs]?|oberkörperfrei|bañador(?:es)?|trajes? de baño|ropa interior|calzoncillos|bragas|sujetador(?:es)?|desnud[oa]s?|sin camiseta)(?!\p{L})/iu;
/** The same words however they are written: hyphens, invisible characters, spaces. */
const showsSwimwear = (words: Array<string | undefined>): boolean => UNDRESS_REGEX.test(words.filter(Boolean).join(' . ').normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' '));

/** The first outfit a character not known to be an adult may wear on the studio base: never swimwear or underwear. */
export const baseOutfitForMinor = (outfits: ReferenceItem['outfits']) =>
    (outfits || []).find((outfit) => !showsSwimwear([outfit.name, outfit.description, outfit.prompt]));

/** Why a text that shows swimwear or underwear is not sent for this character, or ''. `isMinor`: the image shows them under 18, whatever their own age. */
export const swimwearProblem = (character: ReferenceItem, text: string, isMinor = false): string => (!['environment', 'prop', 'product'].includes(character.type) && (isMinor || !isKnownAdult(character)) && showsSwimwear([text])
    ? `The image of ${character.name || 'this character'} was not made: its text mentions swimwear or underwear, ${isMinor ? 'and it shows them under 18. Take it out of the prompt' : 'which needs an age of 18 or more (Portrait & Prompt). Set it, or take it out of the prompt'}.`
    : '');

/** Why this outfit is not made for the character, or ''. `text` is what would be sent. */
export const outfitProblem = (character: ReferenceItem, outfit: CharacterOutfit, text = ''): string => (!isKnownAdult(character)
    && showsSwimwear([outfit.name, outfit.description, outfit.prompt, ...(outfit.garmentPieces || []).flatMap((piece) => [piece?.name, piece?.prompt]), text])
    || (!isKnownAdult(character) && (outfit.garmentPieces || []).some((piece) => piece?.hasSwimwearPicture && piece.referenceUrls?.some(Boolean)))
    ? `"${outfit.name}" was not made: it mentions or shows swimwear or underwear, which needs an age of 18 or more (Portrait & Prompt).`
    : '');

/** Whether a picture of an outfit made from this text may only be used for an adult. */
export const showsAdultOutfit = (outfit: CharacterOutfit, text = ''): boolean => showsSwimwear([outfit.name, outfit.description, outfit.prompt, text]);

/** Why no picture of this outfit is chosen or turned for the character, or '': one may show swimwear although its text no longer says it. */
export const outfitPictureProblem = (character: ReferenceItem, outfit: CharacterOutfit): string => outfitProblem(character, outfit)
    || (outfit.hasSwimwearPicture && !isKnownAdult(character) ? `The pictures of "${outfit.name}" are not used: one was made with swimwear or underwear, which needs an age of 18 or more (Portrait & Prompt).` : '');

/** The same for the picture of one piece. */
export const showsAdultGarment = (texts: Array<string | undefined>): boolean => showsSwimwear(texts);

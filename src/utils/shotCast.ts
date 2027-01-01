/**
 * Which characters belong to a shot, and the rule that keeps other characters out of what a shot
 * sends: a character image or name only goes with a shot whose cast lists that character.
 *
 * The cast is the shot's `characters` (resolved against Concept), plus characters whose NAME appears
 * in the shot's own text. Loose matches on a character's description words or tags no longer add a
 * character: they pulled people into shots that do not show them.
 */

export type NamedReference = { name: string; type: string };

export const normalizeCastName = (value?: string) => (typeof value === 'string' ? value.slice(0, 300).trim().toLowerCase() : '');

const nameWords = (value?: string) => normalizeCastName(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Same person: equal names, or every word of the shorter name is a word of the longer one
 * ("Mara" = "Mara Ellison"). Whole words only, so "Anna" is not "Annabel" and "Bar" is not "Barbara".
 */
export const castNamesMatch = (a?: string, b?: string) => {
  const left = nameWords(a);
  const right = nameWords(b);
  if (left.length === 0 || right.length === 0) return false;
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  return shorter.every((word) => longer.includes(word));
};

const STOP_TOKENS = new Set([
  'the', 'and', 'with', 'from', 'shot', 'scene', 'camera', 'light', 'lighting', 'wide',
  'close', 'medium', 'angle', 'back', 'front', 'side', 'left', 'right', 'day', 'night',
  'sun', 'sunset', 'sunrise', 'interior', 'exterior', 'room', 'street', 'city', 'man',
  'woman', 'person', 'people', 'crowd', 'style', 'mood', 'tone', 'color', 'palette',
  'background', 'foreground', 'closeup', 'close-up', 'over', 'under', 'low', 'high',
]);

const normalizeSearchText = (value?: string) =>
  value?.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim() || '';

export const tokenizeForMatching = (value?: string) =>
  normalizeSearchText(value)
    .split(' ')
    .filter((token) => token.length >= 4 && !STOP_TOKENS.has(token));

/** Words that open names but are not names ("The Stranger", "Old Man", "Dr Ruiz"). */
const NOT_A_FIRST_NAME = new Set([
  'the', 'a', 'an', 'old', 'young', 'little', 'big', 'tall', 'small', 'red', 'black', 'white', 'blue',
  'green', 'grey', 'gray', 'dark', 'mr', 'mrs', 'ms', 'miss', 'mister', 'dr', 'doctor', 'sir', 'lady',
  'lord', 'king', 'queen', 'prince', 'princess', 'captain', 'officer', 'agent', 'detective', 'uncle',
  'aunt', 'father', 'mother', 'brother', 'sister', 'man', 'woman', 'boy', 'girl', 'first', 'second',
]);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A character's name in the text: a multi-word name in any case ("the stranger"); a one-word name
 * only as a capitalised proper noun, so "will" and "ray" in prose do not cast Will or Ray; or the
 * first name of a longer name as a proper noun ("Mara opens…"), never "The", "Old", "Dr."…
 */
const characterNameMatch = (text: string, name: string): 'full' | 'first' | null => {
  const full = name.trim().replace(/\s+/g, ' ');
  const words = full.split(' ').filter(Boolean);
  if (words.length === 0) return null;
  const wholeWord = (value: string, flags: string) => new RegExp(`(^|[^\\p{L}])${escapeRegExp(value).replace(/ /g, '\\s+')}($|[^\\p{L}])`, flags).test(text);
  if (words.length >= 2) {
    if (wholeWord(full, 'iu')) return 'full';
    const first = firstNameOf(full);
    return first.length >= 3 && /^\p{Lu}/u.test(first) && !NOT_A_FIRST_NAME.has(first.toLowerCase()) && wholeWord(first, 'u') ? 'first' : null;
  }
  return full.length >= 3 && /^\p{Lu}/u.test(full) && wholeWord(full, 'u') ? 'full' : null;
};

const firstNameOf = (name: string) => (name.trim().split(/\s+/)[0] || '').replace(/[^\p{L}\p{N}]+/gu, '');

const characterNameInText = (text: string, name: string) => characterNameMatch(text, name) !== null;

/**
 * The characters named in a text. A name only counts where it is not part of a longer character
 * name that the text names in full: "Mara Ellison opens…" is neither "Mara" nor "Mara Chen".
 */
export const charactersNamedInText = <T extends { name: string }>(text: string, characters: T[]): T[] => {
  const wordCount = (name: string) => name.trim().split(/\s+/).filter(Boolean).length;
  const fullMatches = characters.filter((ref) => characterNameMatch(text, ref.name) === 'full');
  return characters.filter((ref) => {
    const kind = characterNameMatch(text, ref.name);
    if (!kind) return false;
    // A full name hides the shorter names inside it; a first-name match is hidden by any full name.
    const reduced = fullMatches
      .filter((other) => other !== ref && (kind === 'first' || wordCount(other.name) > wordCount(ref.name)))
      .reduce((value, other) => value.replace(new RegExp(escapeRegExp(other.name.trim()).replace(/\s+/g, '\\s+'), 'giu'), ' '), text);
    return characterNameMatch(reduced, ref.name) !== null;
  });
};

/**
 * The reference's name appears in the text. Characters: see characterNameInText. Others: 80 % of a
 * multi-word name, or a single word of 6+ letters.
 */
export const referenceNameInText = (text: string, ref: { name: string; type?: string }) => {
  if (ref.type === 'character') return characterNameInText(text, ref.name);
  const textTokens = new Set(tokenizeForMatching(text));
  const nameTokens = tokenizeForMatching(ref.name);
  const nameMatches = nameTokens.filter((token) => textTokens.has(token)).length;
  if (nameTokens.length >= 2 && nameMatches >= Math.max(2, Math.ceil(nameTokens.length * 0.8))) return true;
  if (nameTokens.length === 1 && nameTokens[0].length >= 6 && nameMatches >= 1) return true;
  return false;
};

/**
 * Name, or (for props, products and locations only) 3 tag or 3 description words in the text.
 * Characters match by name only.
 */
export const referenceMatchesText = (
  text: string,
  ref: { name: string; type: string; tags?: string[]; description?: string },
) => {
  if (referenceNameInText(text, ref)) return true;
  if (ref.type === 'character') return false;
  const textTokens = new Set(tokenizeForMatching(text));
  if (textTokens.size === 0) return false;
  const count = (tokens: string[]) => tokens.filter((token) => textTokens.has(token)).length;
  const tagTokens = (ref.tags || []).flatMap((tag) => tokenizeForMatching(tag));
  if (tagTokens.length >= 3 && count(tagTokens) >= 3) return true;
  const descTokens = tokenizeForMatching(ref.description || '');
  return descTokens.length >= 4 && count(descTokens) >= 3;
};

/** "Mara · Raincoat", "Mara (wardrobe)", "Mara - sheet" → "Mara": the part that names the person. */
export const leadingName = (value?: string) => (typeof value === 'string' ? value.slice(0, 300) : '').split(/\s+[·|(\-–—]\s*|\s*\(/)[0].trim();

/**
 * The character references a name points at: the character with exactly that name (also for
 * labels like "Mara · Raincoat"), else the characters whose name STARTS with it ("Mara" for
 * "Mara Ellison"). "Anna" is not "Anna Maria" when both exist; "Rose Garden" is not Rose; a
 * location or prop with exactly this name is not a person.
 */
export const findCharacterReferences = <T extends NamedReference>(references: T[], name?: string): T[] => {
  if (!name?.trim()) return [];
  if (references.some((ref) => ref.type !== 'character' && normalizeCastName(ref.name) === normalizeCastName(name))) return [];
  const characters = references.filter((ref) => ref.type === 'character');
  const lead = leadingName(name) || name.trim();
  const exact = characters.filter((ref) => [name, lead].some((value) => normalizeCastName(value) === normalizeCastName(ref.name)));
  if (exact.length > 0) return exact;
  const leadWords = nameWords(lead);
  if (leadWords.length === 0) return [];
  return characters.filter((ref) => {
    const refWords = nameWords(ref.name);
    return leadWords.length < refWords.length && leadWords.every((word, index) => refWords[index] === word);
  });
};

/** The character reference a name points at, if any. */
export const findCharacterReference = <T extends NamedReference>(references: T[], name?: string): T | undefined =>
  findCharacterReferences(references, name)[0];

/**
 * An earlier shot fits as a continuity anchor only when everyone in it is also in this shot's cast.
 * With `references`, names resolve to Concept characters first, so "Anna" and "Anna Maria" differ.
 */
export const castFitsShot = (otherShotCharacters: string[] | undefined, cast: string[], references?: NamedReference[]) =>
  (otherShotCharacters || []).every((name) => (references && findCharacterReferences(references, name).length > 0
    ? !isOffCastCharacter(name, references, cast)
    : cast.some((member) => castNamesMatch(member, name))));

/**
 * True when `name` is a Concept character that is NOT in `cast`. Names that are not characters
 * (locations, props, moodboard, earlier shots) are never off-cast.
 */
export const isOffCastCharacter = (name: string | undefined, references: NamedReference[], cast: string[]) => {
  const characters = findCharacterReferences(references, name);
  if (characters.length === 0) return false;
  const inCast = (character: NamedReference) => cast.some((member) => {
    const resolved = findCharacterReferences(references, member);
    return resolved.length > 0 ? resolved.includes(character) : castNamesMatch(member, character.name);
  });
  return !characters.some(inCast);
};

/** Drops references (Context References, context-memory picks) that name a character outside the cast. */
export const withoutOffCastCharacters = <T extends { name?: string }>(items: T[] | undefined, references: NamedReference[], cast: string[]): T[] =>
  (items || []).filter((item) => !isOffCastCharacter(item.name, references, cast));

/** Purposes the app writes on Context References it makes itself for a character (Concept match, Gemini context memory, to which earlier versions added "Multimodal similarity N%."). */
const AUTO_IDENTITY_PURPOSES = ['match character identity/wardrobe.', 'identity, wardrobe, and recurring facial features.'];

/**
 * Drops the app's own identity copies of cast characters from a shot's Context References (#66):
 * the Concept identity image is sent for them already, and these copies keep the image URL of the
 * day they were made, so a character was sent several times, sometimes with an old picture.
 * References the user made or edited (another purpose) stay.
 */
export const withoutCastIdentityCopies = <T extends { name?: string; purpose?: string; userImage?: boolean }>(
  items: T[] | undefined,
  references: Array<NamedReference & { imageUrl?: string | null }>,
  cast: string[],
): T[] =>
  (Array.isArray(items) ? items : []).filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (item.userImage) return true;
    const purpose = (typeof item.purpose === 'string' ? item.purpose : '').trim().toLowerCase();
    // Exactly the app's text, or Gemini's with its similarity note; a purpose the user wrote stays.
    if (!AUTO_IDENTITY_PURPOSES.some((auto) => purpose === auto || purpose.startsWith(`${auto} multimodal similarity`))) return true;
    // Only when Concept sends this character's image instead; otherwise the copy is all there is.
    const characters = findCharacterReferences(references, item.name).filter((character) => Boolean(character.imageUrl));
    if (characters.length === 0) return true;
    return !cast.some((member) => findCharacterReferences(references, member).some((character) => characters.includes(character)));
  });

/**
 * Removes the "Continuity anchors: preserve … across the shot." clause that earlier versions wrote
 * into a shot's saved video prompt (it named context picks, sometimes characters not in the shot).
 */
export const stripContinuityAnchorClauses = (prompt: string) =>
  // What comes before it is removed in a second step: looked for from each of its dots, a long run of them takes minutes (#278).
  prompt.split(/Continuity anchors: preserve [^\n]{0,5000}? across the shot\./)
    .map((part, index, parts) => (index < parts.length - 1 ? part.trimEnd().replace(/(?<!\.)\.+$/, '') : part)).join('.').replace(/^\.\s*/, '').trim();

/**
 * The prompt already tells the model about the end frame (#27): the sentence Filming adds, in
 * either form, or the user's own copy of it. Filming then does not add it a second time.
 */
export const promptHasEndFrameNote = (prompt: string) =>
  /(^|[^a-z])the end frame reference image is the final frame; match its composition|(^|[.!?]\s*)end frame reference provided; match the final frame composition/im.test(prompt);

/**
 * The cast after the shot's script lines change: the Concept characters who speak in the lines added,
 * or are named in their action lines, join it; those who were there only because of lines taken away leave it. Anyone
 * else stays (a character added by hand, or one the shot shows without a line).
 */
export const castForPassages = (
  cast: string[],
  before: Array<{ text: string; speaker?: string }> | undefined,
  after: Array<{ text: string; speaker?: string }>,
  references: NamedReference[],
): string[] => {
  // Screenplays introduce people in capitals ("STROGOS enters"): read those words as names.
  const titleCase = (text: string) => text.replace(/\p{Lu}{3,}/gu, (word) => word[0] + word.slice(1).toLowerCase());
  const characters = references.filter((ref) => ref.type === 'character');
  const people = (passages: Array<{ text: string; speaker?: string }>) => {
    const found: NamedReference[] = [];
    for (const passage of passages) {
      const speaking = passage.speaker?.trim();
      // A cue that fits two characters ("MARA" for Mara Ellison and Mara Chen) names no one.
      const speakers = speaking ? findCharacterReferences(references, speaking) : [];
      // A name inside dialogue is someone spoken to or about, not someone on screen: only action lines name the cast.
      for (const ref of speaking ? (speakers.length === 1 ? speakers : []) : [...charactersNamedInText(passage.text, characters), ...charactersNamedInText(titleCase(passage.text), characters)]) {
        if (!found.includes(ref)) found.push(ref);
      }
    }
    return found;
  };
  const was = people(before || []);
  const now = people(after);
  const gone = was.filter((ref) => !now.includes(ref));
  // Only lines new to the shot bring people in: one taken out by hand stays out while other lines change.
  const joining = now.filter((ref) => !was.includes(ref));
  const pointsAt = (member: string, ref: NamedReference) => {
    const resolved = findCharacterReferences(references, member);
    return resolved.length > 0 ? resolved.includes(ref) : normalizeCastName(leadingName(member) || member) === normalizeCastName(ref.name);
  };
  const kept = cast.filter((member) => !gone.some((ref) => pointsAt(member, ref)));
  const added: string[] = [];
  for (const ref of joining) {
    const name = ref.name.trim();
    if (!kept.some((member) => pointsAt(member, ref)) && !added.some((other) => normalizeCastName(other) === normalizeCastName(name))) added.push(name);
  }
  return [...kept, ...added];
};

/**
 * What a character says in the shot's script lines, in order (#59): the dialogue whose cue points at
 * exactly this character. Parentheticals ("(whispering)") are not spoken. Empty when they have no line.
 */
export const linesSpokenBy = <T extends NamedReference>(
  passages: Array<{ text: string; speaker?: string }> | undefined,
  references: T[],
  character: T,
): string => (Array.isArray(passages) ? passages.slice(0, 200) : [])
  .filter((passage) => {
    // A malformed passage (not from readPassages) is skipped, not thrown on (#67 security review).
    if (!passage || typeof passage.text !== 'string' || (passage.speaker !== undefined && typeof passage.speaker !== 'string')) return false;
    const speaker = passage.speaker?.slice(0, 200).trim();
    const speakers = speaker ? findCharacterReferences(references, speaker) : [];
    return speakers.length === 1 && speakers[0] === character;
  })
  .map((passage) => passage.text.slice(0, 5000).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim())
  .filter(Boolean)
  .join(' ');

/**
 * The shot's characters, then those who speak in its script lines without being in its cast (#67),
 * each once: a speaker whose cue points at exactly one character has a line to say there.
 */
export const castAndSpeakers = <T extends NamedReference>(
  cast: string[] | undefined,
  passages: Array<{ text: string; speaker?: string }> | undefined,
  references: T[],
): T[] => {
  const fromCast = (Array.isArray(cast) ? cast.slice(0, 200) : []).flatMap((name) => {
    const ref = typeof name === 'string' ? findCharacterReference(references, name.slice(0, 200)) : undefined;
    return ref ? [ref] : [];
  });
  const speakers = (Array.isArray(passages) ? passages.slice(0, 200) : []).flatMap((passage) => {
    const speaker = passage && typeof passage.speaker === 'string' ? passage.speaker.slice(0, 200).trim() : '';
    const found = speaker ? findCharacterReferences(references, speaker) : [];
    return found.length === 1 ? found : [];
  });
  return [...fromCast, ...speakers].filter((ref, index, all) => all.indexOf(ref) === index);
};

/** A short, stable fingerprint of a text (FNV-1a), for keys that must stay small in project files. */
export const textFingerprint = (text: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}-${hash.toString(36)}`;
};

/** The part of a script-line clip's voiceKey that names its words (#59): `line:<fingerprint>`. */
export const lineKeyPart = (text: string) => `line:${textFingerprint(text)}`;

/** The words part of a script-line voiceKey (its first element, from voiceTestKey), or null (#64 security review). */
export const voiceKeyLinePart = (voiceKey?: string): string | null => {
  if (!voiceKey || !voiceKey.startsWith('["line:')) return null;
  try {
    const parsed: unknown = JSON.parse(voiceKey);
    return Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].startsWith('line:') ? parsed[0] : null;
  } catch {
    return null;
  }
};

/**
 * Script-line clips whose character no longer says those words in `passages` (or no longer speaks)
 * are unticked and marked outdated (#59): the model is told they are exactly the character's line.
 */
export const outdatedLineClipsUnticked = <C extends { source: string; character?: string; voiceKey?: string; enabled?: boolean; label: string }, R extends NamedReference>(
  clips: C[] | undefined,
  passages: Array<{ text: string; speaker?: string }>,
  references: R[],
): C[] | undefined => clips?.map((clip) => {
  const keyPart = voiceKeyLinePart(clip.voiceKey);
  if (clip.source !== 'voiceover' || !clip.character || !keyPart) return clip;
  const character = findCharacterReference(references, clip.character);
  const text = character ? linesSpokenBy(passages, references, character).slice(0, 2000) : '';
  if (text && keyPart === lineKeyPart(text)) return clip;
  // Already unticked and marked: the same clip, so callers can tell nothing changed.
  if (clip.enabled === false && clip.label.startsWith('Outdated')) return clip;
  const label = clip.label.startsWith('Outdated') ? clip.label : `Outdated (the script lines changed) · ${clip.label}`.slice(0, 200);
  return { ...clip, enabled: false, label };
});

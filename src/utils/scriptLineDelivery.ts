/**
 * Directed script lines (#64): a character's line from the script is spoken *as acted*, not read
 * flat. The words never change; only bracketed delivery tags (`[shouting] [breathless]`) are added,
 * the voice gets expressive settings, and the lines around it go along as context where the speech
 * model takes it. Pure, so the window, the request and the tests share one definition.
 */
import { SPEECH_CONTEXT_MODELS, type CharacterVoice, type RunwayTtsModel, type SpeechContext, type VoiceSettings } from './characterVoice.ts';
import { findCharacterReference, findCharacterReferences, voiceKeyLinePart, type NamedReference } from './shotCast.ts';

/** Speech models that act from bracketed tags (Runway's and ElevenLabs' Eleven v3 / v4 / v4 Turbo). */
const EXPRESSIVE_MODELS = ['eleven_v4', 'eleven_v4_turbo', 'eleven_v3'] as const;
export const LINE_SPEECH_FALLBACK_MODEL: RunwayTtsModel = 'eleven_v4';

/** Longest tag list kept per line, and per tag. */
const MAX_TAGS = 4;
const MAX_TAG_LENGTH = 40;
const MAX_CONTEXT = 1000;

export type DialogueTurn = { speaker: string; words: string; cue: string };

/** The shot's dialogue in the order it is spoken: words without parentheticals, the parentheticals as a cue. */
export const shotDialogueTurns = (passages: Array<{ text: string; speaker?: string }> | undefined): DialogueTurn[] =>
  // A project file is not trusted: only well-formed passages, at most 200, each at most 5,000 characters.
  (Array.isArray(passages) ? passages.slice(0, 200) : []).flatMap((passage) => {
    if (!passage || typeof passage.text !== 'string') return [];
    const speaker = typeof passage.speaker === 'string' ? passage.speaker.trim().slice(0, 200) : '';
    const text = passage.text.slice(0, 5000);
    const cue = Array.from(text.matchAll(/\(([^)]*)\)/g), (match) => match[1].trim()).filter(Boolean).join(', ');
    const words = text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    return speaker && words ? [{ speaker, words, cue }] : [];
  });

/** Is this turn spoken by `character` (the same rule as linesSpokenBy)? */
const spokenBy = <T extends NamedReference>(turn: DialogueTurn, references: T[], character: T) => {
  const speakers = findCharacterReferences(references, turn.speaker);
  return speakers.length === 1 && speakers[0] === character;
};

/** Words a tag may hold: letters, spaces, apostrophes, commas, hyphens (no instructions such as "say: …"). */
const TAG_WORDS = /^[\p{L}\p{M} ',-]+$/u;

/** NFC, without format characters (bidi, zero-width) or control characters: what is compared and what is spoken. */
const plain = (text: string) => text.normalize('NFC').replace(/\p{Cf}/gu, '').replace(/[\p{Cc}\u2028\u2029]/gu, ' ');

/** The words without delivery tags, spaces collapsed: what must match the script exactly. */
export const stripDeliveryTags = (text: string) => plain(text).replace(/\[[^\][]*\]/g, ' ').replace(/\s+/g, ' ').trim();

export type DirectedLineCheck = { text: string | null; problem: string | null };

const TAG_RULE = `Tags may hold only words (letters, spaces, apostrophes, commas, hyphens), up to ${MAX_TAG_LENGTH} characters each, at most ${MAX_TAGS} tags.`;

/**
 * The tagged line to speak, or why not (#64). The words must stay exactly as in the script; only
 * bracketed delivery tags may be added. `strict` (the user's own edit) refuses a tag that would be
 * dropped, so what is on screen is what is spoken; otherwise (an AI proposal) such tags are dropped.
 */
export const checkDirectedLine = (tagged: string, words: string, opts: { strict?: boolean } = {}): DirectedLineCheck => {
  // Bounded before any work: the words plus room for the tags.
  const input = plain(tagged.slice(0, words.length + 2000)).replace(/^```[a-z]*\n?|```$/g, '').trim();
  const script = plain(words).replace(/\s+/g, ' ').trim();
  if (!input || !script) return { text: null, problem: 'The line is empty.' };
  // Brackets in the script's own words would read as tags: such a line is spoken exactly as written.
  if (/[\][]/.test(script)) {
    return input.replace(/\s+/g, ' ') === script ? { text: script, problem: null } : { text: null, problem: 'This line has [brackets] in the script, so it is spoken exactly as written, without tags.' };
  }
  const attempt = (text: string): DirectedLineCheck => {
    let count = 0;
    let refused = false;
    const clean = text.replace(/\[([^\][]*)\]/g, (_, inner: string) => {
      const tag = inner.replace(/\s+/g, ' ').trim();
      count += 1;
      if (!tag || !TAG_WORDS.test(tag) || tag.length > MAX_TAG_LENGTH || count > MAX_TAGS) {
        refused = true;
        return ' ';
      }
      return `[${tag}]`;
    }).replace(/\s+/g, ' ').trim();
    if (stripDeliveryTags(clean) !== stripDeliveryTags(script)) return { text: null, problem: `The words must match the script: "${script}". Change only the [tags].` };
    if (refused && opts.strict) return { text: null, problem: TAG_RULE };
    return { text: clean, problem: null };
  };
  const first = attempt(input);
  // An AI answer wrapped in quotes: unwrap a matching pair only when the words do not already match.
  const wrapped = input.match(/^["“](.*)["”]$/s);
  return first.text || !wrapped ? first : attempt(wrapped[1].trim()).text ? attempt(wrapped[1].trim()) : first;
};

/** The tagged line (invalid tags dropped), or null when the words changed: see checkDirectedLine. */
export const validDirectedLine = (tagged: string, words: string): string | null => checkDirectedLine(tagged, words).text;

/**
 * The line as first proposed without the text AI: each turn's script parenthetical as a tag before
 * its words ("(furious)" → "[furious] …").
 */
export const fallbackDirectedLine = <T extends NamedReference>(turns: DialogueTurn[], references: T[], character: T): string =>
  turns.filter((turn) => spokenBy(turn, references, character))
    .map((turn) => {
      // A cue that is not plain delivery words (e.g. "(V.O.)", "(to Ivo: quietly)") is left out.
      const cue = turn.cue.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
      return cue && /^[\p{L}\p{M} ',-]+$/u.test(cue) ? `[${cue}] ${turn.words}` : turn.words;
    })
    .join(' ');

/** The other lines around the character's: what is said before their first turn and after their last. */
export const lineContext = <T extends NamedReference>(turns: DialogueTurn[], references: T[], character: T): SpeechContext => {
  const own = turns.map((turn, index) => (spokenBy(turn, references, character) ? index : -1)).filter((index) => index >= 0);
  if (own.length === 0) return {};
  // The other lines as plain words: no format characters, and no [brackets] a speech model would read as tags.
  const join = (list: DialogueTurn[]) => plain(list.map((turn) => turn.words).join(' ')).replace(/[\][]/g, ' ').replace(/\s+/g, ' ').trim();
  const previousText = join(turns.slice(0, own[0])).slice(-MAX_CONTEXT);
  const nextText = join(turns.slice(own[own.length - 1] + 1)).slice(0, MAX_CONTEXT);
  return { ...(previousText ? { previousText } : {}), ...(nextText ? { nextText } : {}) };
};

/** The speech model a line is spoken with: the voice's own when it acts from tags, else Eleven v4. */
export const lineSpeechModel = (voice: Pick<CharacterVoice, 'modelId'>): RunwayTtsModel =>
  (EXPRESSIVE_MODELS as readonly string[]).includes(voice.modelId || '') ? voice.modelId as RunwayTtsModel : LINE_SPEECH_FALLBACK_MODEL;

/** Does the model take the surrounding lines (previousText / nextText)? */
export const lineModelTakesContext = (modelId: string) => SPEECH_CONTEXT_MODELS.has(modelId);

/**
 * Expressive settings for an acted line: stability at most 0.35 (broader emotional range), style at
 * least 0.45; the voice's own similarity, speed and language are kept.
 */
export const lineVoiceSettings = (settings?: VoiceSettings): VoiceSettings => {
  const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
  // Only the known settings (a project file may carry anything else).
  return {
    ...(finite(settings?.similarityBoost) !== undefined ? { similarityBoost: settings!.similarityBoost } : {}),
    ...(finite(settings?.speed) !== undefined ? { speed: settings!.speed } : {}),
    ...(typeof settings?.languageCode === 'string' ? { languageCode: settings.languageCode } : {}),
    stability: Math.min(finite(settings?.stability) ?? 0.5, 0.35),
    style: Math.max(finite(settings?.style) ?? 0, 0.45),
  };
};

/** The voice used to speak a line: same voice and provider, an expressive model and settings. */
export const lineSpeechVoice = (voice: CharacterVoice): CharacterVoice => ({
  ...voice,
  modelId: lineSpeechModel(voice),
  settings: lineVoiceSettings(voice.settings),
});

/** What the speech request carries besides the text: the context lines, only where the model takes them. */

/** The character a passage speaker names, for callers that hold a name rather than a reference. */
export const dialogueCharacter = <T extends NamedReference>(references: T[], name: string) => findCharacterReference(references, name);

/**
 * Script-line clips in the order their characters first speak in the shot (#64), so Audio 1 is the
 * first line said. Other clips keep their places; the same array comes back when nothing moves.
 */
export const scriptLineClipsInDialogueOrder = <C extends { source: string; character?: string; voiceKey?: string }, T extends NamedReference>(
  clips: C[] | undefined,
  passages: Array<{ text: string; speaker?: string }> | undefined,
  references: T[],
): C[] | undefined => {
  if (!clips || clips.length < 2) return clips;
  const turns = shotDialogueTurns(passages);
  const isLine = (clip: C) => clip.source === 'voiceover' && Boolean(clip.character) && Boolean(voiceKeyLinePart(clip.voiceKey));
  const firstTurn = (clip: C) => {
    const character = findCharacterReference(references, clip.character || '');
    const index = character ? turns.findIndex((turn) => spokenBy(turn, references, character)) : -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const slots = clips.map((clip, index) => (isLine(clip) ? index : -1)).filter((index) => index >= 0);
  if (slots.length < 2) return clips;
  const sorted = slots.map((index) => clips[index]).map((clip, order) => ({ clip, order, turn: firstTurn(clip) }))
    .sort((a, b) => a.turn - b.turn || a.order - b.order).map((entry) => entry.clip);
  if (sorted.every((clip, order) => clip === clips[slots[order]])) return clips;
  const next = [...clips];
  slots.forEach((slot, order) => { next[slot] = sorted[order]; });
  return next;
};

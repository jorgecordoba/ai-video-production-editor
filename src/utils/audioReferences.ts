/**
 * Reference audio clips for Runway video models (#58): voice samples, dialogue or sound the video
 * should follow. Shared by Create → Video and Project Hub → Filming. Pure, except readAudioDuration.
 */
import { unknownFieldsOf } from './unknownFields.ts';
import { runwayAudioProblem, runwayUsesReferenceAudio, RUNWAY_VIDEO_SPECS, type RunwayAudioInput, type RunwayImageMode, type RunwayVideoModel } from '../services/runwayVideoRequest.ts';
import { isRunwayVideoModel, RUNWAY_API_MODEL } from '../services/runwayVideoOptions.ts';
import { VIDEO_MODELS } from '../services/videoModels.ts';
import { modelTable } from './modelTable.ts';
import { isPublicHttpsUrl } from './publicUrl.ts';
import { lineKeyPart, voiceKeyLinePart } from './shotCast.ts';

export { isPublicHttpsUrl };

export type AudioReference = {
  id: string;
  /** Object URL of an upload, a Library or project file URL, or an https URL. */
  url: string;
  label: string;
  /** Measured length in seconds (NaN when it could not be read). */
  durationSecs: number;
  /** 'voice': a sample of a Concept character's assigned voice (#59). */
  source: 'upload' | 'library' | 'voiceover' | 'voice';
  /** Voice samples: the character it belongs to, named in the prompt's REFERENCE AUDIO line. */
  character?: string;
  /** Voice samples: which voice and settings (voiceTestKey), so another shot reuses the sample instead of paying again. */
  voiceKey?: string;
  /** Script-line clips: the words spoken (without delivery tags), named in the REFERENCE AUDIO map (#64). */
  line?: string;
  /** Unticked = kept on the shot but not sent. */
  enabled?: boolean;
};

export type AudioReferencePlan = {
  /** Sent, in order. */
  sent: AudioReference[];
  /** Why each other clip is not sent, by id. */
  notSent: Record<string, string>;
};

/**
 * Which ticked clips this model and mode send, and why the others are not: the model takes no audio,
 * Keyframes mode, a clip of a length the model refuses, or over the count or total length (the first
 * clips that fit are sent, in order).
 */
export const planAudioReferences = (
  clips: AudioReference[] | undefined,
  model: RunwayVideoModel | null,
  mode: RunwayImageMode,
  imageReferences: number,
  isOnRunway = true,
): AudioReferencePlan => {
  const plan: AudioReferencePlan = { sent: [], notSent: {} };
  const ticked = (clips || []).filter((clip) => clip.enabled !== false);
  const spec = model ? RUNWAY_VIDEO_SPECS[model] : undefined;
  const whole = (reason: string) => {
    for (const clip of ticked) plan.notSent[clip.id] = reason;
    return plan;
  };
  if (!model || !spec?.referenceAudio) return whole("Not sent: this model doesn't take reference audio.");
  if (!runwayUsesReferenceAudio(model, mode)) return whole('Not sent: reference audio goes only in References mode.');
  if (spec.referenceAudio.needsImageReference && imageReferences === 0) return whole(`Not sent: ${spec.label} needs a reference image with it.`);
  for (const clip of ticked) {
    if (isOnRunway && [clip.label, clip.url].some((name) => /\.(ogg|oga|opus|webm)$/i.test(name.split(/[?#]/)[0]))) {
      plan.notSent[clip.id] = 'Not sent: Runway takes MP3, WAV, FLAC, M4A or AAC. Convert this file first.';
      continue;
    }
    const alone = runwayAudioProblem(model, [clip], { keyframes: false, imageReferences });
    if (alone) {
      plan.notSent[clip.id] = `Not sent: ${alone}`;
      continue;
    }
    if (runwayAudioProblem(model, [...plan.sent, clip], { keyframes: false, imageReferences })) {
      plan.notSent[clip.id] = "Not sent: over this model's audio limit.";
      continue;
    }
    plan.sent.push(clip);
  }
  return plan;
};

/**
 * The same plan for a Filming model id ("runway-seedance25", "auto", "veo"…): only Runway models take
 * reference audio.
 */
export const planShotAudioReferences = (
  clips: AudioReference[] | undefined,
  filmingModel: string,
  mode: RunwayImageMode,
  imageReferences: number,
): AudioReferencePlan => {
  // fal's Seedance Omni models are the same ByteDance models as on Runway, references only (#59).
  const omni = FAL_OMNI_AUDIO_MODELS[filmingModel];
  if (omni) {
    // Same limits, but the reasons name the model the user picked (fal), not Runway.
    const plan = planAudioReferences(clips, omni, 'references', Math.max(1, imageReferences), false);
    for (const id of Object.keys(plan.notSent)) plan.notSent[id] = plan.notSent[id].replace(/Runway Seedance/g, 'Seedance');
    return plan;
  }
  return planAudioReferences(clips, isRunwayVideoModel(filmingModel) ? RUNWAY_API_MODEL[filmingModel] : null, mode, imageReferences);
};

/** fal reference-to-video models that take `audio_urls`, with the limits of the same model on Runway. */
export const FAL_OMNI_AUDIO_MODELS: Record<string, RunwayVideoModel> = modelTable(Object.fromEntries(
  VIDEO_MODELS.flatMap((spec) => (spec.audioLimitsOf ? [[spec.id, spec.audioLimitsOf]] : []))));

/** The limit line for a Filming model, or null when it takes no reference audio. */
export const filmingAudioLimitText = (filmingModel: string) =>
  audioReferenceLimitText(FAL_OMNI_AUDIO_MODELS[filmingModel] || (isRunwayVideoModel(filmingModel) ? RUNWAY_API_MODEL[filmingModel] : null));

/** Does this Filming model take reference audio at all (in some mode)? */
export const filmingModelTakesAudio = (filmingModel: string) =>
  Boolean(FAL_OMNI_AUDIO_MODELS[filmingModel]) || (isRunwayVideoModel(filmingModel) && Boolean(RUNWAY_VIDEO_SPECS[RUNWAY_API_MODEL[filmingModel]].referenceAudio));

/**
 * "REFERENCE AUDIO: Audio 1 = Mara's voice (use it whenever Mara speaks); Audio 2 = reference audio." so the
 * model knows which voice belongs to which character (#59). Empty without clips.
 */
/** Words quoted in the prompt: one line, no quotes or brackets that could end the quote, at most 300 characters. */
const quotedWords = (text: string) => {
  // Control, format (bidi, zero-width) and quote characters out: the words cannot hide text or end the quote.
  const words = text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/["“”„«»\[\]]/g, '').replace(/\s+/g, ' ').trim();
  // Short enough that a few lines fit models with small prompt limits (Grok Imagine 1.5: 2,500).
  return words.length > 200 ? `${words.slice(0, 197).trimEnd()}…` : words;
};

/** How a clip is described to the model: voices by character, anything else neutrally (filenames stay private). */
const describeClipForModel = (clip: Pick<AudioReference, 'source' | 'character' | 'line' | 'voiceKey'>, onScreen?: (character: string) => boolean): string => {
  const name = clip.source === 'voice' && clip.character ? safeSpeakerName(clip.character) : '';
  if (name) return `${name}'s voice only (how ${name} sounds, not words to say; use this voice whenever ${name} speaks)`;
  // A character's own line from the script, spoken in their voice: the dialogue itself, as acted.
  const speaker = clip.source === 'voiceover' && clip.character ? safeSpeakerName(clip.character) : '';
  // Quoted only when they are the words the clip was spoken from (its voiceKey fingerprint), so a stored
  // `line` cannot say something the clip does not.
  const words = speaker && clip.line && voiceKeyLinePart(clip.voiceKey) === lineKeyPart(clip.line.slice(0, 2000)) ? quotedWords(clip.line) : '';
  // A speaker who is not in the shot's cast is heard, not seen (#67): nobody on screen lip-syncs it.
  if (speaker && onScreen && !onScreen(clip.character!)) {
    return `${speaker}'s line${words ? ` "${words}"` : ' from the script'}, heard off screen in ${speaker}'s voice (${speaker} is not in the picture: no one on screen lip-syncs it)`;
  }
  if (words) return `${speaker} speaking ${speaker}'s line "${words}" (only ${speaker} says these words, in this voice and with this delivery; lip-sync ${speaker}'s mouth to it)`;
  if (speaker) return `${speaker}'s line from the script, in ${speaker}'s voice (only ${speaker} says these words, lip-synced)`;
  if (clip.source === 'voiceover') return "the shot's voiceover";
  return 'reference audio';
};

/**
 * The REFERENCE AUDIO map, one clip per line in the order they are sent (#59, #64):
 * "Audio 1 = Samir speaking Samir's line "…" (…)". Empty without clips.
 */
export const buildReferenceAudioLine = (
  clips: Array<Pick<AudioReference, 'source' | 'character' | 'line' | 'voiceKey'>>,
  /** Is this character in the picture? Lines of those who are not are heard off screen (#67). */
  onScreen?: (character: string) => boolean,
): string =>
  clips.length === 0
    ? ''
    : ['REFERENCE AUDIO (who each audio clip belongs to):', ...clips.map((clip, index) => `- Audio ${index + 1} = ${describeClipForModel(clip, onScreen)}.`)].join('\n');

/** "3 clips, up to 15 s in total" for the model, or null when it takes none. */
export const audioReferenceLimitText = (model: RunwayVideoModel | null): string | null => {
  const rules = model ? RUNWAY_VIDEO_SPECS[model]?.referenceAudio : undefined;
  if (!rules) return null;
  const each = rules.clipSeconds ? `, each between ${rules.clipSeconds.min} and ${rules.clipSeconds.max} s long` : '';
  return `Up to ${rules.maxItems} clip${rules.maxItems === 1 ? '' : 's'}, ${rules.totalExclusive ? 'under' : 'up to'} ${rules.maxTotalSeconds} s in total${each}.`;
};

export const formatClipLength = (seconds: number) => (Number.isFinite(seconds) && seconds > 0 ? `${Math.round(seconds * 10) / 10} s` : 'length unknown');

/**
 * Clips read back from a project: well formed, and (with `allowedUrl`) only URLs the project may
 * send, so a hand-edited project file cannot point a clip at any file on this computer.
 */
export const sanitizeAudioReferences = (value: unknown, allowedUrl?: (url: string) => boolean): AudioReference[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const clips = value.slice(0, 50).flatMap((entry): AudioReference[] => {
    if (!entry || typeof entry !== 'object') return [];
    const clip = entry as Record<string, unknown>;
    if (typeof clip.id !== 'string' || !clip.id || typeof clip.url !== 'string' || !clip.url) return [];
    if (allowedUrl && !allowedUrl(clip.url)) return [];
    const source = clip.source === 'library' || clip.source === 'voiceover' || clip.source === 'voice' ? clip.source : 'upload';
    return [{
      ...unknownFieldsOf(clip, ['id', 'url', 'path', 'label', 'durationSecs', 'source', 'character', 'voiceKey', 'line', 'enabled']),
      id: clip.id.slice(0, 100),
      url: clip.url,
      label: typeof clip.label === 'string' ? cleanAudioLabel(clip.label) : 'Audio',
      durationSecs: typeof clip.durationSecs === 'number' && clip.durationSecs > 0 ? clip.durationSecs : Number.NaN,
      source,
      ...(typeof clip.character === 'string' && clip.character.trim() ? { character: cleanAudioLabel(clip.character).slice(0, 100) } : {}),
      ...(typeof clip.voiceKey === 'string' && clip.voiceKey.length <= 2000 ? { voiceKey: clip.voiceKey } : {}),
      ...(source === 'voiceover' && typeof clip.character === 'string' && clip.character.trim() && typeof clip.line === 'string' && clip.line.trim()
        // Kept as stored (its fingerprint must still match voiceKey); cleaned where it is quoted.
        ? { line: clip.line.slice(0, 2000) } : {}),
      ...(clip.enabled === false ? { enabled: false } : {}),
    }];
  });
  return clips;
};

const AUDIO_TYPES: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm' };

/** A clip name as shown: no control or direction-override characters, at most 200 characters. */
export const cleanAudioLabel = (label: string) => label.replace(/[\p{Cc}\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu, '').trim().slice(0, 200) || 'Audio';

/** Of a sound at a provider, from its address. */
export const soundExtension = (url: string) => /\.(mp3|wav|m4a|ogg|flac|aac)$/i.exec(URL.canParse(url) ? new URL(url).pathname : '')?.[1].toLowerCase() ?? 'mp3';

/** The file extension to save a clip with: an audio extension from its type or name, mp3 otherwise. */
export const audioFileExtension = (name: string, mimeType?: string) => {
  const fromType = Object.entries(AUDIO_TYPES).find(([, type]) => type === (mimeType || '').split(';')[0].trim().toLowerCase())?.[0];
  const fromName = (name.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  return AUDIO_TYPES[fromName] ? fromName : fromType || 'mp3';
};

export const hasAudioExtension = (name: string) => Boolean(AUDIO_TYPES[(name.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()]);

/** Largest audio file read for a clip: Runway takes data URIs up to about 3.9 MB of audio. */
export const AUDIO_REFERENCE_MAX_BYTES = Math.floor(5_242_880 * 3 / 4) - 64;

/** The audio MIME type from a file name or URL ("take.WAV?x=1" → audio/wav), audio/mpeg when unknown. */
export const audioMimeFromName = (name: string) => AUDIO_TYPES[(name.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()] || 'audio/mpeg';

/**
 * The clips as request inputs: each read as base64 (a local or Library file has no type when read
 * from disk, so the name gives it).
 */
export const audioReferencePayloads = (
  clips: AudioReference[],
  read: (url: string) => Promise<{ base64: string; mimeType: string }>,
): Promise<RunwayAudioInput[]> => Promise.all(clips.map(async (clip) => {
  const payload = await read(clip.url);
  // A file read from disk has no type: only a name ending in an audio extension stands in for it.
  const named = [clip.label, clip.url].map((name) => (hasAudioExtension(name) ? audioMimeFromName(name) : null)).find(Boolean);
  // "audio/ogg; codecs=opus" → audio/ogg: Runway's data URIs take no parameters.
  const readType = (payload.mimeType || '').split(';')[0].trim().toLowerCase();
  const mimeType = /^audio\/[\w.+-]+$/.test(readType) ? readType : !readType && named ? named : null;
  if (!mimeType) throw new Error(`${clip.label || 'An audio clip'} is not an audio file (${readType || 'unknown type'}). Nothing was sent.`);
  if (!payload.base64 || payload.base64.replace(/^data:[^,]*,/, '').length === 0) throw new Error(`${clip.label || 'An audio clip'} is empty. Nothing was sent.`);
  return { audio: { base64: payload.base64, mimeType }, durationSecs: clip.durationSecs, label: clip.label };
}));

/** Length of an audio file in seconds (browser only); NaN when it can't be read within 15 s. */
export const readAudioDuration = (url: string): Promise<number> => new Promise((resolve) => {
  if (typeof Audio === 'undefined') {
    resolve(Number.NaN);
    return;
  }
  const audio = new Audio();
  const done = (value: number) => {
    clearTimeout(timer);
    audio.onloadedmetadata = null;
    audio.onerror = null;
    audio.removeAttribute('src');
    resolve(value);
  };
  const timer = setTimeout(() => done(Number.NaN), 15_000);
  audio.preload = 'metadata';
  audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : Number.NaN);
  audio.onerror = () => done(Number.NaN);
  audio.src = url;
});

/** A character name fit for a prompt or a dialog: one line, no control or bidi characters, no prompt punctuation, short. */
export const safeSpeakerName = (name: string) =>
  name.replace(/[\p{Cc}\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu, ' ').replace(/[;:()[\]{}"<>=]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/** A voice from a project file is only spoken when it is well formed (#59): a known provider and a plain id. */
export const isSafeVoiceForSample = (voice: { provider?: unknown; id?: unknown }) =>
  (voice.provider === 'runway' || voice.provider === 'elevenlabs') && typeof voice.id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(voice.id);

/**
 * A voice sample copied in as a data: URL (#59), so the project keeps the sound and never a path
 * on this computer or a provider link that can change: audio only, within the size Runway takes,
 * and no redirects.
 */
export const audioUrlAsData = async (url: string, fetcher: typeof fetch = fetch, maxBytes = AUDIO_REFERENCE_MAX_BYTES): Promise<string> => {
  const response = await fetcher(url, { redirect: 'error' });
  if (!response.ok) throw new Error(`the sample could not be read (${response.status}).`);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error('the sample is too large.');
  const blob = await response.blob();
  if (blob.size === 0 || blob.size > maxBytes) throw new Error('the sample is empty or too large.');
  const type = (blob.type || '').split(';')[0].trim().toLowerCase();
  const mime = type || (hasAudioExtension(url.split(/[?#]/)[0]) ? audioMimeFromName(url) : '');
  if (!/^audio\/[\w.+-]+$/.test(mime)) throw new Error('the sample is not audio.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(binary)}`;
};

export { textFingerprint } from './shotCast.ts';

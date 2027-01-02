/**
 * A character's voice: which provider speaks it (ElevenLabs or Runway) and which voice. An
 * ElevenLabs voice id does not work on Runway (Runway only takes its presets and the custom voices
 * created in your Runway organization), so the provider and the id always travel together.
 * Pure, so the Concept card, the voice window and Filming share one definition.
 */

export type VoiceProvider = 'elevenlabs' | 'runway';

export type RunwayTtsModel = 'eleven_v4' | 'eleven_v4_turbo' | 'eleven_v3' | 'eleven_multilingual_v2';

export type VoiceSettings = {
  stability?: number;
  similarityBoost?: number;
  style?: number;
  speed?: number;
  languageCode?: string;
};

export type CharacterVoice = {
  provider: VoiceProvider;
  /** ElevenLabs voice_id; Runway preset name (e.g. "Maya") or custom voice uuid. */
  id: string;
  /** Runway only: a built-in preset or a custom voice of your organization. */
  kind?: 'preset' | 'custom';
  name?: string;
  /** ElevenLabs: model id and output format (empty = service defaults). Runway: the TTS model. */
  modelId?: string;
  outputFormat?: string;
  /** Runway models that accept them (eleven_v4, eleven_v4_turbo, eleven_v3). */
  settings?: VoiceSettings;
};

export const VOICE_PROVIDER_LABELS: Record<VoiceProvider, string> = { elevenlabs: 'ElevenLabs', runway: 'Runway' };

/** Built-in Runway voices (the `presetId` enum of POST /v1/text_to_speech, 2026-12-08). */
export const RUNWAY_PRESET_VOICES = [
  'Maya', 'Arjun', 'Serene', 'Bernard', 'Billy', 'Mark', 'Clint', 'Mabel', 'Chad', 'Leslie', 'Eleanor', 'Elias', 'Elliot',
  'Grungle', 'Brodie', 'Sandra', 'Kirk', 'Kylie', 'Lara', 'Lisa', 'Malachi', 'Marlene', 'Martin', 'Miriam', 'Monster',
  'Paula', 'Pip', 'Rusty', 'Ragnar', 'Xylar', 'Maggie', 'Jack', 'Katie', 'Noah', 'James', 'Rina', 'Ella', 'Mariah',
  'Frank', 'Claudia', 'Niki', 'Vincent', 'Kendrick', 'Myrna', 'Tom', 'Wanda', 'Benjamin', 'Kiana', 'Rachel',
] as const;

/** Runway's ElevenLabs speech models that take a preset or custom voice, with their limits and prices. */
export const RUNWAY_TTS_MODELS: Array<{ id: RunwayTtsModel; label: string; maxChars?: number; settings: boolean; creditsPer1000Chars: number }> = [
  // 2.2 credits per 1,000 characters until 2026-10-12 PT, then 5 (pricing page, 2026-12-08).
  { id: 'eleven_v4', label: 'Eleven v4 (most expressive)', maxChars: 2500, settings: true, creditsPer1000Chars: 5 },
  { id: 'eleven_v4_turbo', label: 'Eleven v4 Turbo (faster)', maxChars: 2500, settings: true, creditsPer1000Chars: 3 },
  { id: 'eleven_v3', label: 'Eleven v3', maxChars: 5000, settings: true, creditsPer1000Chars: 20 },
  { id: 'eleven_multilingual_v2', label: 'Eleven Multilingual v2', maxChars: 1000, settings: false, creditsPer1000Chars: 20 },
];
export const DEFAULT_RUNWAY_TTS_MODEL: RunwayTtsModel = 'eleven_v4';

const runwayModel = (id?: string) => RUNWAY_TTS_MODELS.find((model) => model.id === id) || RUNWAY_TTS_MODELS[0];

/** Runway credits for speaking `text` (every model has a 1-credit minimum). */
export const estimateRunwaySpeechCredits = (text: string, modelId?: string) =>
  Math.max(1, Math.ceil((text.length / 1000) * runwayModel(modelId).creditsPer1000Chars));

/** The short line spoken to sample a Runway preset (fits the 1-credit minimum). */
export const presetSampleLine = (name: string) => `Hi, I'm ${name}. This is how I sound when I tell your story.`;

/** Legacy fields kept on characters before voices had a provider. */
type LegacyVoiceFields = { voice?: CharacterVoice; elevenLabsVoiceId?: string; elevenLabsModelId?: string; elevenLabsOutputFormat?: string };

/** The character's voice: the new field, else one built from the old ElevenLabs fields, else none. */
export const resolveCharacterVoice = (ref?: LegacyVoiceFields | null): CharacterVoice | undefined => {
  if (!ref) return undefined;
  if (ref.voice?.id) return ref.voice;
  const id = ref.elevenLabsVoiceId?.trim();
  if (!id) return undefined;
  return { provider: 'elevenlabs', id, modelId: ref.elevenLabsModelId || undefined, outputFormat: ref.elevenLabsOutputFormat || undefined };
};

/**
 * The patch that assigns a voice to a character. ElevenLabs voices also fill the old fields so the
 * rest of the app keeps reading them; any other voice (or none) clears them.
 */
export const characterVoicePatch = (voice: CharacterVoice | undefined): Required<Pick<LegacyVoiceFields, 'voice'>> & Omit<LegacyVoiceFields, 'voice'> => {
  if (voice?.provider === 'elevenlabs') {
    return { voice, elevenLabsVoiceId: voice.id, elevenLabsModelId: voice.modelId || undefined, elevenLabsOutputFormat: voice.outputFormat || undefined };
  }
  return { voice: voice as CharacterVoice, elevenLabsVoiceId: undefined, elevenLabsModelId: undefined, elevenLabsOutputFormat: undefined };
};

/** "Rachel · Runway preset", "Anna · ElevenLabs". */
export const describeVoice = (voice?: CharacterVoice) => {
  if (!voice) return 'No voice';
  const name = voice.name || voice.id;
  if (voice.provider === 'runway') return `${name} · Runway ${voice.kind === 'custom' ? 'voice' : 'preset'}`;
  return `${name} · ElevenLabs`;
};

const clamp = (value: number | undefined, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined;

/** An ISO 639 language code ("es", "pt-BR"), or undefined: a project file cannot put anything else in a request. */
const validLanguageCode = (value?: unknown) => {
  const code = typeof value !== 'string' ? undefined : value.trim().replace(/^[A-Za-z]{2,3}/, (primary) => primary.toLowerCase());
  return code && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(code) ? code : undefined;
};

/** Speech models that take the lines around the spoken text (`previousText` / `nextText`) for continuity (#64). */
export const SPEECH_CONTEXT_MODELS = new Set<string>(['eleven_v4', 'eleven_v4_turbo']);

/** The lines said before and after the spoken text (a script line's dialogue partners, #64). */
export type SpeechContext = { previousText?: string; nextText?: string };

/** A context line as sent: plain text, at most 1,000 characters (the end of what came before, the start of what follows). */
const contextText = (value: unknown, keep: 'start' | 'end') => {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\p{Cf}/gu, '').replace(/[\p{Cc}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim();
  return keep === 'end' ? text.slice(-1000).trim() : text.slice(0, 1000).trim();
};

/** Body for POST /v1/text_to_speech. Throws when the text is too long for the model. */
export const buildRunwaySpeechBody = (text: string, voice: Pick<CharacterVoice, 'id' | 'kind' | 'modelId' | 'settings'>, context?: SpeechContext): Record<string, unknown> => {
  const promptText = text.trim();
  if (!promptText) throw new Error('Add the words to speak.');
  if (!voice.id) throw new Error('Choose a Runway voice.');
  const model = runwayModel(voice.modelId);
  if (model.maxChars && promptText.length > model.maxChars) {
    throw new Error(`${model.label} speaks at most ${model.maxChars} characters per request (this text has ${promptText.length}).`);
  }
  const body: Record<string, unknown> = {
    model: model.id,
    promptText,
    voice: voice.kind === 'custom' ? { type: 'custom', id: voice.id } : { type: 'runway-preset', presetId: voice.id },
  };
  if (model.settings && voice.settings) {
    const { stability, similarityBoost, style, speed, languageCode } = voice.settings;
    const values: Record<string, unknown> = {
      stability: clamp(stability, 0, 1),
      similarityBoost: clamp(similarityBoost, 0, 1),
      style: clamp(style, 0, 1),
      speed: clamp(speed, 0.7, 1.2),
      languageCode: validLanguageCode(languageCode),
    };
    for (const [key, value] of Object.entries(values)) if (value !== undefined) body[key] = value;
  }
  if (SPEECH_CONTEXT_MODELS.has(model.id)) {
    const previousText = contextText(context?.previousText, 'end');
    const nextText = contextText(context?.nextText, 'start');
    if (previousText) body.previousText = previousText;
    if (nextText) body.nextText = nextText;
  }
  return body;
};

/** Goes in the address (`?output_format=`): in the body, ElevenLabs does not read it. */
export const elevenLabsOutputFormat = (value: unknown): string => (typeof value === 'string' && /^[a-z0-9_]{3,40}$/.test(value) ? value : 'mp3_44100_128');

/**
 * Body for ElevenLabs' POST /v1/text-to-speech/{voice_id}. Voice settings only when given (a directed
 * script line, #64); the surrounding lines only for the models that take them.
 */
export const buildElevenLabsSpeechBody = (
  text: string,
  opts: { modelId: string; settings?: VoiceSettings; context?: SpeechContext },
): Record<string, unknown> => {
  // A model id from a project file: only an id-shaped value, else the service default.
  const modelId = typeof opts.modelId === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(opts.modelId) ? opts.modelId : 'eleven_v4';
  const body: Record<string, unknown> = { text, model_id: modelId };
  if (opts.settings) {
    const { stability, similarityBoost, style, speed, languageCode } = opts.settings;
    const voiceSettings: Record<string, unknown> = {
      stability: clamp(stability, 0, 1),
      similarity_boost: clamp(similarityBoost, 0, 1),
      style: clamp(style, 0, 1),
      speed: clamp(speed, 0.7, 1.2),
    };
    for (const key of Object.keys(voiceSettings)) if (voiceSettings[key] === undefined) delete voiceSettings[key];
    if (Object.keys(voiceSettings).length > 0) body.voice_settings = voiceSettings;
    // ElevenLabs ignores a language code on Multilingual v2 models and documents it as unsupported there.
    const language = validLanguageCode(languageCode);
    if (language && !modelId.startsWith('eleven_multilingual')) body.language_code = language;
  }
  if (SPEECH_CONTEXT_MODELS.has(modelId)) {
    const previousText = contextText(opts.context?.previousText, 'end');
    const nextText = contextText(opts.context?.nextText, 'start');
    if (previousText) body.previous_text = previousText;
    if (nextText) body.next_text = nextText;
  }
  return body;
};

/** One row of the voice window, for either provider. */
export type VoiceOption = {
  provider: VoiceProvider;
  id: string;
  kind?: 'preset' | 'custom';
  name: string;
  description?: string;
  labels?: string[];
  previewUrl?: string;
  status?: 'ready' | 'processing' | 'failed';
};

export const normalizeElevenLabsVoices = (voices: Array<{ voice_id: string; name: string; category?: string; description?: string; labels?: Record<string, string>; preview_url?: string }>): VoiceOption[] =>
  voices.map((voice) => ({
    provider: 'elevenlabs',
    id: voice.voice_id,
    name: voice.name,
    description: voice.description || undefined,
    labels: [voice.category, ...Object.values(voice.labels || {})].filter((label): label is string => Boolean(label)),
    previewUrl: voice.preview_url || undefined,
    status: 'ready',
  }));

export type RunwayVoiceRecord = { id: string; name: string; description?: string | null; status: 'READY' | 'PROCESSING' | 'FAILED'; previewUrl?: string | null; failureReason?: string };

export const normalizeRunwayVoices = (custom: RunwayVoiceRecord[]): VoiceOption[] => [
  ...custom.map((voice): VoiceOption => ({
    provider: 'runway',
    id: voice.id,
    kind: 'custom',
    name: voice.name,
    description: voice.status === 'FAILED' ? voice.failureReason || 'Failed' : voice.description || undefined,
    previewUrl: voice.previewUrl || undefined,
    status: voice.status === 'READY' ? 'ready' : voice.status === 'PROCESSING' ? 'processing' : 'failed',
  })),
  ...RUNWAY_PRESET_VOICES.map((name): VoiceOption => ({ provider: 'runway', id: name, kind: 'preset', name, status: 'ready' })),
];

/**
 * Identity of a test line: the same text with the same voice and settings sounds the same, so the
 * voice picker replays it instead of paying for it again (review 4, L4).
 */
export const voiceTestKey = (text: string, voice: CharacterVoice) => JSON.stringify([
  text.trim(),
  voice.provider,
  voice.id,
  voice.modelId ?? null,
  voice.outputFormat ?? null,
  voice.settings ? Object.keys(voice.settings).sort().map((key) => [key, (voice.settings as Record<string, unknown>)[key]]) : null,
]);

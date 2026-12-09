import type { VoiceProvider } from './characterVoice';

/**
 * Creating voices with ElevenLabs or Runway: design one from a description, or clone one from an
 * audio sample. Pure checks and request bodies; the calls live in elevenLabsService/runwayService.
 *
 * Limits come from the providers' API references (2026-12-08):
 * - Runway POST /v1/voices: name 1–100, description ≤ 1024, prompt 20–1000 characters; audio sample
 *   10 s – 5 min, a data URI of at most 5,242,880 characters (about 3.9 MB of audio once base64-encoded). Models eleven_ttv_v3 (latest) and eleven_multilingual_ttv_v2.
 * - ElevenLabs POST /v1/text-to-voice/design: voice_description, model_id (same two models), optional
 *   preview text of 100–1000 characters or auto_generate_text. Cloning: POST /v1/voices/add.
 */

export type VoiceDesignModel = 'eleven_ttv_v3' | 'eleven_multilingual_ttv_v2';

export const VOICE_DESIGN_MODELS: Array<{ id: VoiceDesignModel; label: string }> = [
  { id: 'eleven_ttv_v3', label: 'Eleven TTV v3 (latest)' },
  { id: 'eleven_multilingual_ttv_v2', label: 'Eleven Multilingual TTV v2' },
];

export const VOICE_LIMITS = {
  nameMax: 100,
  descriptionMax: 1024,
  promptMin: 20,
  promptMax: 1000,
  previewTextMin: 100,
  previewTextMax: 1000,
  runwaySampleMinSecs: 10,
  runwaySampleMaxSecs: 300,
  /** Runway's limit on the inline data URI the sample is sent as (characters, not bytes). */
  runwaySampleMaxDataUriChars: 5_242_880,
} as const;

/** Length of `data:<mime>;base64,<payload>` for a file of `bytes` bytes. */
export const dataUriLength = (bytes: number, mimeType = 'audio/mpeg') => `data:${mimeType};base64,`.length + 4 * Math.ceil(bytes / 3);

export type VoiceDesignInput = {
  provider: VoiceProvider;
  name: string;
  prompt: string;
  /** ElevenLabs only: text the previews speak (empty = generated automatically). */
  previewText?: string;
};

/** The first problem with a design request, or null when it can be sent. */
export const voiceDesignProblem = (input: VoiceDesignInput, opts: { forPreview?: boolean } = {}): string | null => {
  const prompt = input.prompt.trim();
  if (!opts.forPreview && !input.name.trim()) return 'Give the voice a name.';
  if (input.name.trim().length > VOICE_LIMITS.nameMax) return `The name can be at most ${VOICE_LIMITS.nameMax} characters.`;
  if (prompt.length < VOICE_LIMITS.promptMin) return `Describe the voice in at least ${VOICE_LIMITS.promptMin} characters.`;
  if (prompt.length > VOICE_LIMITS.promptMax) return `The description can be at most ${VOICE_LIMITS.promptMax} characters.`;
  const text = input.previewText?.trim() || '';
  if (input.provider === 'elevenlabs' && text && (text.length < VOICE_LIMITS.previewTextMin || text.length > VOICE_LIMITS.previewTextMax)) {
    return `The preview text must be ${VOICE_LIMITS.previewTextMin}–${VOICE_LIMITS.previewTextMax} characters, or empty to generate one.`;
  }
  return null;
};

export type CloneSample = { name: string; bytes: number; durationSecs?: number; mimeType?: string };

/** The first problem with a clone request, or null. */
export const voiceCloneProblem = (input: { provider: VoiceProvider; name: string; samples: CloneSample[]; consent: boolean }): string | null => {
  if (!input.name.trim()) return 'Give the voice a name.';
  if (input.name.trim().length > VOICE_LIMITS.nameMax) return `The name can be at most ${VOICE_LIMITS.nameMax} characters.`;
  if (input.samples.length === 0) return 'Add an audio sample of the voice.';
  if (input.samples.some((sample) => sample.mimeType && !sample.mimeType.startsWith('audio/'))) return 'Samples must be audio files.';
  if (input.provider === 'runway') {
    if (input.samples.length > 1) return 'Runway clones from one sample: keep a single file.';
    const [sample] = input.samples;
    // The sample travels as a base64 data URI, a third larger than the file itself.
    if (dataUriLength(sample.bytes, sample.mimeType) > VOICE_LIMITS.runwaySampleMaxDataUriChars) return 'Runway takes samples up to about 3.9 MB here: use a shorter or more compressed file (e.g. MP3).';
    if (typeof sample.durationSecs === 'number') {
      if (sample.durationSecs < VOICE_LIMITS.runwaySampleMinSecs) return `Runway needs at least ${VOICE_LIMITS.runwaySampleMinSecs} seconds of speech (this sample is ${Math.round(sample.durationSecs)} s).`;
      if (sample.durationSecs > VOICE_LIMITS.runwaySampleMaxSecs) return 'Runway takes samples up to 5 minutes long.';
    }
  }
  if (!input.consent) return 'Confirm that you have the right to clone this voice.';
  return null;
};

/** Body for Runway POST /v1/voices from a description. */
export const buildRunwayVoiceFromText = (input: { name: string; description?: string; prompt: string; model: VoiceDesignModel }) => ({
  name: input.name.trim(),
  description: input.description?.trim() || null,
  from: { type: 'text', prompt: input.prompt.trim(), model: input.model },
});

/** Body for Runway POST /v1/voices from an audio sample (data URI or https URL). */
export const buildRunwayVoiceFromAudio = (input: { name: string; description?: string; audio: string }) => ({
  name: input.name.trim(),
  description: input.description?.trim() || null,
  from: { type: 'audio', audio: input.audio },
});

/** Body for ElevenLabs POST /v1/text-to-voice/design. */
export const buildElevenLabsDesignBody = (input: { prompt: string; model: VoiceDesignModel; previewText?: string }) => {
  const text = input.previewText?.trim();
  return text
    ? { voice_description: input.prompt.trim(), model_id: input.model, text }
    : { voice_description: input.prompt.trim(), model_id: input.model, auto_generate_text: true };
};

/** ElevenLabs voices that belong to the account (as opposed to the premade library). */
export const isOwnElevenLabsVoice = (category?: string) => category === 'cloned' || category === 'generated' || category === 'professional';

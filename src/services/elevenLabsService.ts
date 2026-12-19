import { MediaItem } from '../types';
import { getVideoDuration } from '../utils/helpers';
import { recordUsage } from '../utils/usageTracker';
import { byokProxyBinaryUrl, byokProxyJson, shouldUseByokProxy } from './byokProxyClient';
import { buildElevenLabsSpeechBody, type SpeechContext, type VoiceSettings } from '../utils/characterVoice';

const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io/v1';
const DEFAULT_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb';
// Eleven v4: the most expressive model, 90+ languages, up to 10k characters per request.
const DEFAULT_MODEL_ID = 'eleven_v4';
const DEFAULT_OUTPUT_FORMAT = 'mp3_44100_128';

const getElevenLabsKeyOptional = () => localStorage.getItem('elevenlabs_api_key');

export type ElevenLabsVoice = {
  voice_id: string;
  name: string;
  category?: string;
  description?: string;
  labels?: Record<string, string>;
  preview_url?: string;
};

export const fetchElevenLabsVoices = async (): Promise<ElevenLabsVoice[]> => {
  const key = getElevenLabsKeyOptional();
  if (!key && shouldUseByokProxy('elevenlabs')) {
    const data = await byokProxyJson<{ voices?: ElevenLabsVoice[] }>({
      provider: 'elevenlabs',
      url: `${ELEVENLABS_API_BASE}/voices`,
      method: 'GET',
      usage: {
        kind: 'other',
        model: 'elevenlabs/voices',
        units: 1,
      },
      meta: {
        billable: false,
        note: 'ElevenLabs voice list',
      },
    });
    return (data?.voices || []) as ElevenLabsVoice[];
  }
  if (!key) {
    throw new Error('ElevenLabs API Key is missing. Please add it in settings.');
  }

  const response = await fetch(`${ELEVENLABS_API_BASE}/voices`, {
    headers: {
      'xi-api-key': key,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`ElevenLabs Voice List Error (${response.status}): ${body || response.statusText}`);
  }

  const data = await response.json();
  return (data?.voices || []) as ElevenLabsVoice[];
};

export const generateSpeechWithElevenLabs = async (
  text: string,
  opts?: { voiceId?: string; modelId?: string; outputFormat?: string; settings?: VoiceSettings; context?: SpeechContext },
): Promise<MediaItem> => {
  const key = getElevenLabsKeyOptional();
  const voiceId = opts?.voiceId || DEFAULT_VOICE_ID;
  const modelId = opts?.modelId || DEFAULT_MODEL_ID;
  const outputFormat = opts?.outputFormat || DEFAULT_OUTPUT_FORMAT;
  const requestBody = buildElevenLabsSpeechBody(text, { modelId, outputFormat, settings: opts?.settings, context: opts?.context });

  if (!key && shouldUseByokProxy('elevenlabs')) {
    const audioUrl = await byokProxyBinaryUrl({
      provider: 'elevenlabs',
      url: `${ELEVENLABS_API_BASE}/text-to-speech/${encodeURIComponent(voiceId)}`,
      method: 'POST',
      headers: {
        Accept: 'audio/mpeg',
      },
      body: requestBody,
      usage: {
        kind: 'audio',
        model: modelId,
        units: Math.max(1, Math.ceil(text.length / 900)),
      },
      meta: {
        billable: true,
        note: 'ElevenLabs TTS generation',
      },
    });

    let duration: number | undefined;
    try {
      duration = await getVideoDuration(audioUrl);
    } catch (e) {
      duration = 5;
    }

    recordUsage({
      provider: 'elevenlabs',
      model: modelId,
      kind: 'audio',
      units: Math.max(0.01, (duration || 0) / 60),
      unitLabel: 'minute',
      note: 'ElevenLabs TTS',
    });

    return {
      id: `elevenlabs-${Date.now()}`,
      name: `elevenlabs_${text.slice(0, 15)}.mp3`,
      type: 'audio',
      url: audioUrl,
      source: 'generated',
      duration,
    };
  }
  if (!key) {
    throw new Error('ElevenLabs API Key is missing. Please add it in settings.');
  }

  const response = await fetch(`${ELEVENLABS_API_BASE}/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: 'POST',
    headers: {
      'xi-api-key': key,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`ElevenLabs API Error (${response.status}): ${body || response.statusText}`);
  }

  const audioBlob = await response.blob();
  const audioUrl = URL.createObjectURL(audioBlob);

  let duration: number | undefined;
  try {
    duration = await getVideoDuration(audioUrl);
  } catch (e) {
    duration = 5;
  }

  recordUsage({
    provider: 'elevenlabs',
    model: modelId,
    kind: 'audio',
    units: Math.max(0.01, (duration || 0) / 60),
    unitLabel: 'minute',
    note: 'ElevenLabs TTS',
  });

  return {
    id: `elevenlabs-${Date.now()}`,
    name: `elevenlabs_${text.slice(0, 15)}.mp3`,
    type: 'audio',
    url: audioUrl,
    source: 'generated',
    duration,
  };
};

// --- Creating voices (Voice Design, Instant Voice Cloning). These need the user's own key. ---

const requireElevenLabsKey = () => {
  const key = getElevenLabsKeyOptional();
  if (!key) throw new Error('Add your ElevenLabs API key in Settings to create voices.');
  return key;
};

const elevenLabsRequest = async <T>(path: string, init: RequestInit): Promise<T> => {
  const response = await fetch(`${ELEVENLABS_API_BASE}${path}`, {
    ...init,
    headers: { 'xi-api-key': requireElevenLabsKey(), ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(init.headers || {}) },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`ElevenLabs error (${response.status}): ${body || response.statusText}`);
  }
  return response.json() as Promise<T>;
};

export type ElevenLabsVoicePreview = { generatedVoiceId: string; audioUrl: string; durationSecs: number; language?: string | null };

/** POST /v1/text-to-voice/design (body from buildElevenLabsDesignBody): a few previews of the described voice. */
export const designElevenLabsVoice = async (body: Record<string, unknown>): Promise<{ previews: ElevenLabsVoicePreview[]; text: string }> => {
  const data = await elevenLabsRequest<{ previews?: Array<{ audio_base_64: string; generated_voice_id: string; media_type?: string; duration_secs?: number; language?: string | null }>; text?: string }>(
    '/text-to-voice/design',
    { method: 'POST', body: JSON.stringify(body) },
  );
  recordUsage({ provider: 'elevenlabs', model: String(body.model_id || 'voice-design'), kind: 'audio', units: 1, unitLabel: 'request', note: 'ElevenLabs Voice Design previews' });
  return {
    text: data.text || '',
    previews: (data.previews || []).map((preview) => ({
      generatedVoiceId: preview.generated_voice_id,
      audioUrl: `data:${preview.media_type || 'audio/mpeg'};base64,${preview.audio_base_64}`,
      durationSecs: preview.duration_secs || 0,
      language: preview.language,
    })),
  };
};

/** POST /v1/text-to-voice: save a designed preview as a voice. */
export const createElevenLabsVoiceFromPreview = async (input: { name: string; description: string; generatedVoiceId: string }): Promise<string> => {
  const data = await elevenLabsRequest<{ voice_id?: string }>('/text-to-voice', {
    method: 'POST',
    body: JSON.stringify({ voice_name: input.name.trim(), voice_description: input.description.trim(), generated_voice_id: input.generatedVoiceId }),
  });
  if (!data.voice_id) throw new Error('ElevenLabs did not return a voice id.');
  return data.voice_id;
};

/** POST /v1/voices/add (Instant Voice Cloning) from one or more audio samples. */
export const cloneElevenLabsVoice = async (input: { name: string; description?: string; files: Array<{ blob: Blob; name: string }>; removeBackgroundNoise?: boolean }): Promise<{ voiceId: string; requiresVerification: boolean }> => {
  const form = new FormData();
  form.append('name', input.name.trim());
  if (input.description?.trim()) form.append('description', input.description.trim());
  if (input.removeBackgroundNoise) form.append('remove_background_noise', 'true');
  input.files.forEach((file) => form.append('files', file.blob, file.name));
  const data = await elevenLabsRequest<{ voice_id?: string; requires_verification?: boolean }>('/voices/add', { method: 'POST', body: form });
  if (!data.voice_id) throw new Error('ElevenLabs did not return a voice id.');
  recordUsage({ provider: 'elevenlabs', model: 'instant-voice-clone', kind: 'audio', units: 1, unitLabel: 'request', note: 'ElevenLabs voice clone' });
  return { voiceId: data.voice_id, requiresVerification: Boolean(data.requires_verification) };
};

/** POST /v1/voices/{id}/edit: rename (ElevenLabs requires the name on every edit). */
export const renameElevenLabsVoice = async (voiceId: string, name: string, description?: string): Promise<void> => {
  const form = new FormData();
  form.append('name', name.trim());
  if (description !== undefined) form.append('description', description);
  await elevenLabsRequest(`/voices/${encodeURIComponent(voiceId)}/edit`, { method: 'POST', body: form });
};

export const deleteElevenLabsVoice = async (voiceId: string): Promise<void> => {
  await elevenLabsRequest(`/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE' });
};

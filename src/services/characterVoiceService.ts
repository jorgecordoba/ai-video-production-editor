import type { MediaItem } from '../types';
import {
  buildRunwaySpeechBody,
  DEFAULT_RUNWAY_TTS_MODEL,
  normalizeElevenLabsVoices,
  normalizeRunwayVoices,
  presetSampleLine,
  type CharacterVoice,
  type VoiceOption,
  type VoiceProvider,
} from '../utils/characterVoice';
import { shouldUseByokProxy } from './byokProxyClient';
import { fetchElevenLabsVoices, generateSpeechWithElevenLabs } from './elevenLabsService';
import { generateSpeechWithRunway, hasRunwayApiKey, listRunwayVoices } from './runwayService';
import { keepRunwayVideo } from './runwayVideoModels';

/**
 * Character voices for either provider: list the voices a key can use, and speak a line with a
 * character's voice. Runway output URLs expire, so Runway speech is copied into the project (or a
 * session blob URL when no project folder is open).
 */

export const hasVoiceProviderKey = (provider: VoiceProvider) =>
  provider === 'runway'
    ? hasRunwayApiKey()
    : Boolean(localStorage.getItem('elevenlabs_api_key')) || shouldUseByokProxy('elevenlabs');

export const listVoices = async (provider: VoiceProvider): Promise<VoiceOption[]> =>
  provider === 'runway'
    ? normalizeRunwayVoices(await listRunwayVoices())
    : normalizeElevenLabsVoices(await fetchElevenLabsVoices());

/** Speak `text` with a voice; no voice = ElevenLabs' default voice, as before voices had a provider. */
export const speakWithVoice = async (
  text: string,
  voice: CharacterVoice | undefined,
  opts?: { projectPath?: string | null; label?: string; onStatus?: (message: string) => void },
): Promise<MediaItem> => {
  if (voice?.provider === 'runway') {
    const item = await generateSpeechWithRunway(buildRunwaySpeechBody(text, voice), { label: opts?.label, onStatus: opts?.onStatus });
    return keepRunwayVideo(item, opts?.projectPath);
  }
  return generateSpeechWithElevenLabs(text, { voiceId: voice?.id, modelId: voice?.modelId, outputFormat: voice?.outputFormat });
};

const SAMPLE_STORAGE_KEY = 'runway_preset_voice_samples';
const sessionSamples = new Map<string, string>();

const storedSamples = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(SAMPLE_STORAGE_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
};

/** A sample of a Runway preset made earlier (this session, or saved in a project folder). */
export const cachedPresetSample = (name: string): string | undefined => sessionSamples.get(name) || storedSamples()[name];

/** Speak a short line with a Runway preset (1 credit) and remember it. */
export const generatePresetSample = async (name: string, projectPath?: string | null): Promise<string> => {
  const item = await speakWithVoice(presetSampleLine(name), { provider: 'runway', id: name, kind: 'preset', modelId: DEFAULT_RUNWAY_TTS_MODEL }, {
    projectPath,
    label: `Runway voice sample: ${name}`,
  });
  sessionSamples.set(name, item.url);
  // Blob URLs die with the session; project files survive, so only those are remembered.
  if (!item.url.startsWith('blob:')) {
    try {
      localStorage.setItem(SAMPLE_STORAGE_KEY, JSON.stringify({ ...storedSamples(), [name]: item.url }));
    } catch {
      // Storage full: the session cache still works.
    }
  }
  return item.url;
};

/** Drop a remembered sample whose file no longer plays. */
export const forgetPresetSample = (name: string) => {
  sessionSamples.delete(name);
  const samples = storedSamples();
  if (!(name in samples)) return;
  delete samples[name];
  try {
    localStorage.setItem(SAMPLE_STORAGE_KEY, JSON.stringify(samples));
  } catch {
    // ignore
  }
};

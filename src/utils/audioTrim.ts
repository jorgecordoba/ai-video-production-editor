import { readableToSend } from './outsideFiles.ts';

/**
 * Voice samples for reference audio (#59) are cut to a few seconds: a provider's "preview" of a
 * custom voice can be the whole recording it was made from (minutes), which no video model takes.
 */

/** Longest voice sample sent as reference audio: enough to recognise a voice, and two fit in Seedance's 15 s. */
export const VOICE_SAMPLE_MAX_SECONDS = 6;

/** Largest recording read before cutting (a custom voice's whole source recording can be several MB). */
export const VOICE_SOURCE_MAX_BYTES = 50 * 1024 * 1024;

/** 16-bit PCM WAV from channel data. Pure. */
export const encodeWav = (channels: Float32Array[], sampleRate: number): Uint8Array => {
  const channelCount = Math.max(1, channels.length);
  const frames = channels[0]?.length || 0;
  const dataBytes = frames * channelCount * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * 2, true);
  view.setUint16(32, channelCount * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel]?.[frame] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
};

/** The first `maxSeconds` of the channels, with a short fade-out so the cut does not click. Pure. */
export const firstSeconds = (channels: Float32Array[], sampleRate: number, maxSeconds: number): Float32Array[] => {
  const length = channels[0]?.length || 0;
  const keep = Math.min(length, Math.floor(sampleRate * maxSeconds));
  // Fade only where the sound is cut.
  const fade = keep < length ? Math.min(keep, Math.floor(sampleRate * 0.05)) : 0;
  return channels.map((data) => {
    const cut = data.slice(0, keep);
    for (let i = 0; i < fade; i += 1) cut[keep - 1 - i] *= i / fade;
    return cut;
  });
};

const toBase64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/**
 * The sample as it will be sent: unchanged when it is short enough, else its first `maxSeconds`
 * as WAV (mono, to stay small). `trimmedFrom` is the original length when it was cut.
 */
export const trimVoiceSample = async (url: string, maxSeconds = VOICE_SAMPLE_MAX_SECONDS): Promise<{ url: string; trimmedFrom?: number }> => {
  const bytes = await (await fetch(readableToSend(url))).arrayBuffer();
  const AudioContextClass = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return { url };
  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(bytes.slice(0));
    if (decoded.duration <= maxSeconds + 0.05) return { url };
    // Mono, and only the part kept (a long recording is not mixed whole).
    const keep = Math.min(decoded.length, Math.floor(decoded.sampleRate * maxSeconds) + 1);
    const mono = new Float32Array(keep);
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const data = decoded.getChannelData(channel);
      for (let i = 0; i < keep; i += 1) mono[i] += data[i] / decoded.numberOfChannels;
    }
    const wav = encodeWav(firstSeconds([mono], decoded.sampleRate, maxSeconds), decoded.sampleRate);
    return { url: `data:audio/wav;base64,${toBase64(wav)}`, trimmedFrom: decoded.duration };
  } finally {
    void context.close().catch(() => undefined);
  }
};

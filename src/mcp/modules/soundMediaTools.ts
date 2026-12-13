/**
 * MCP tools for the Sound browser: AI voice / music / SFX generation (Lyria 2
 * from text, Mirelo SFX 1.5 from video), stem separation (Demucs; SAM Audio by
 * prompt), the local mastering pipeline and project/library audio.
 *
 * Paid tools (provider credits) carry `cost: 'paid'` and refuse to run
 * without `confirm: true`. Results land in the media pool and, unless
 * `placeOnTimeline: false`, on the timeline (a free audio track at the given
 * time or the playhead), routed to the matching stem bus.
 */
import { registerStudioToolModule, str, type JsonSchema, type StudioTool, type StudioToolContext } from '../toolModules.ts';
import { invokeLiveCommand } from '../liveCommands.ts';
import type { MediaItem, TimelineClip, TimelineTrack } from '../../types.ts';
import { getSoundAudioServices, type AudioPayload } from '../../workspaces/sound-pro/audioServices.ts';
import { runSoundCommand } from '../../workspaces/sound-pro/commands.ts';
import type { StemRole } from '../../workspaces/sound-pro/model.ts';
import { ENGINE_SAMPLE_RATE, sourceCache } from '../../workspaces/sound-pro/engine/runtime.ts';
import { applySoundPatchToContext, readSoundMix } from './soundTools.ts';
import { resolveSamAudioPrompt, samAudioRoleForPrompt } from '../../services/falAudioHelpers.ts';

const requireConfirm = (args: Record<string, unknown>, what: string) => {
  if (args.confirm !== true) {
    throw new Error(`${what} spends provider credits. Ask the user, then call again with confirm: true.`);
  }
};

const CONFIRM: JsonSchema = { type: 'boolean', description: 'Must be true (spends provider credits).' };
const PLACE_PROPS: Record<string, JsonSchema> = {
  placeOnTimeline: { type: 'boolean', description: 'Put the result on the timeline (default: yes)' },
  trackId: { type: 'string', description: 'optional: target track (default: a free audio track, otherwise a new track)' },
  start: { type: 'number', description: 'optional: start time in seconds (default: playhead)' },
};

/** Media duration in seconds: from the item, else by decoding, else 5 s. */
const mediaDuration = async (item: MediaItem): Promise<number> => {
  if (typeof item.duration === 'number' && item.duration > 0) return item.duration;
  await sourceCache.ensure([item]);
  const src = sourceCache.get(item.id);
  return src ? src.channels[0].length / (src.sampleRate || ENGINE_SAMPLE_RATE) : 5;
};

/** Puts media on the timeline: given track, else a free unlocked audio track, else a new audio track. */
export const placeOnTimeline = async (
  ctx: StudioToolContext,
  item: MediaItem,
  opts: { trackId?: string; start?: number; role?: StemRole | null },
): Promise<{ clipId: string; trackId: string; start: number; end: number }> => {
  const state = ctx.getState();
  const start = Math.max(0, typeof opts.start === 'number' && Number.isFinite(opts.start) ? opts.start : state.playheadPosition);
  const length = await mediaDuration(item);
  const end = start + length;
  const free = (track: TimelineTrack) => !track.isLocked && !state.timelineClips.some((c) => c.trackId === track.id && c.start < end && c.end > start);
  let tracks = state.timelineTracks;
  let track: TimelineTrack | undefined;
  if (opts.trackId) {
    track = tracks.find((t) => t.id === opts.trackId);
    if (!track) throw new Error(`Track "${opts.trackId}" does not exist.`);
    if (track.isLocked) throw new Error(`Track "${track.name ?? track.id}" is locked.`);
  } else {
    track = tracks.find((t) => t.type === 'audio' && free(t));
  }
  if (!track) {
    const count = tracks.filter((t) => t.type === 'audio').length + 1;
    track = { id: `audio-${Date.now().toString(36)}-${count}`, name: `A${count}`, type: 'audio', isLocked: false, isMuted: false };
    tracks = [...tracks, track];
    ctx.actions.setTimelineTracks(tracks);
  }
  const clip: TimelineClip = {
    id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    mediaId: item.id,
    trackId: track.id,
    start,
    end,
    duration: length,
    speed: 1,
    sourceIn: 0,
    sourceOut: length,
    volume: 1,
    effect: null,
  };
  ctx.actions.setTimelineClips([...ctx.getState().timelineClips, clip]);
  if (opts.role) {
    const s = ctx.getState();
    const outcome = runSoundCommand({ mix: readSoundMix(ctx), clips: s.timelineClips, tracks: s.timelineTracks, media: s.mediaItems, playhead: s.playheadPosition }, 'mixer.setRole', { trackId: track.id, role: opts.role });
    if (outcome.ok && 'patch' in outcome) await applySoundPatchToContext(ctx, outcome.patch);
  }
  return { clipId: clip.id, trackId: track.id, start, end };
};

/** Adds generated media to the pool and optionally to the timeline. */
const deliver = async (ctx: StudioToolContext, items: MediaItem[], args: Record<string, unknown>, role: StemRole | null, label: string) => {
  const placed: Array<Record<string, unknown>> = [];
  let start = typeof args.start === 'number' ? args.start : undefined;
  for (const raw of items) {
    const item: MediaItem = { ...raw, generatedBy: raw.generatedBy || label };
    ctx.actions.addMediaItem(item);
    if (args.placeOnTimeline !== false) {
      const where = await placeOnTimeline(ctx, item, { trackId: typeof args.trackId === 'string' && items.length === 1 ? args.trackId : undefined, start, role });
      placed.push({ mediaId: item.id, ...where });
      start = where.start; // stems line up at the same start, each on its own free track
    } else {
      placed.push({ mediaId: item.id, name: item.name });
    }
  }
  return { media: items.map((m) => ({ id: m.id, name: m.name, duration: m.duration ?? null })), placed };
};

/** Resolves an audio source given as clipId, mediaId, assetId (library), url or filePath. */
const resolveSource = async (ctx: StudioToolContext, args: Record<string, unknown>): Promise<{ name: string; url: string; payload: () => Promise<AudioPayload>; startAt?: number }> => {
  const state = ctx.getState();
  const services = getSoundAudioServices();
  if (typeof args.clipId === 'string') {
    const clip = state.timelineClips.find((c) => c.id === args.clipId);
    if (!clip) throw new Error(`Clip "${args.clipId}" does not exist.`);
    const media = state.mediaItems.find((m) => m.id === clip.mediaId);
    if (!media || (media.type !== 'audio' && media.type !== 'video')) throw new Error('The clip has no audio.');
    return { name: media.name, url: media.url, payload: () => services.urlToPayload(media.url), startAt: clip.start };
  }
  if (typeof args.mediaId === 'string') {
    const media = state.mediaItems.find((m) => m.id === args.mediaId);
    if (!media) throw new Error(`Media item "${args.mediaId}" does not exist.`);
    return { name: media.name, url: media.url, payload: () => services.urlToPayload(media.url) };
  }
  if (typeof args.assetId === 'string') {
    const assets = await listLibraryAudio(ctx);
    const asset = assets.find((a) => a.id === args.assetId);
    if (!asset?.url) throw new Error(`Library asset "${args.assetId}" does not exist (sound_library_list).`);
    return { name: asset.name, url: asset.url, payload: () => services.urlToPayload(asset.url as string) };
  }
  // the MCP server turns *Path args into file:// URLs; both keys are accepted
  const url = typeof args.url === 'string' ? args.url : typeof args.filePath === 'string' ? (args.filePath.startsWith('/') ? `file://${args.filePath}` : args.filePath) : null;
  if (url) return { name: url.split('/').pop() || 'audio', url, payload: () => services.urlToPayload(url) };
  throw new Error('Source missing: pass clipId, mediaId, assetId, url or filePath.');
};

type LibraryAudio = { id: string; name: string; url?: string | null; duration?: number; projectName: string; origin: string; generatedBy?: string };

/** Library audio comes from the Sound page (it loads recent projects); opens the page if needed. */
const listLibraryAudio = async (ctx: StudioToolContext): Promise<LibraryAudio[]> => {
  const result = await invokeLiveCommand('sound.library.list', {}, { openWorkspace: () => ctx.actions.setActiveWorkspace('SOUND'), workspace: 'SOUND' }) as { assets?: LibraryAudio[] };
  return Array.isArray(result?.assets) ? result.assets : [];
};

const SOURCE_PROPS: Record<string, JsonSchema> = {
  clipId: { type: 'string', description: 'Timeline clip as the source' },
  mediaId: { type: 'string', description: 'Media item from the media pool' },
  assetId: { type: 'string', description: 'Audio from the library (sound_library_list)' },
  url: { type: 'string', description: 'https, file or data URL' },
  filePath: { type: 'string', description: 'local file path' },
};

/** Video source for Mirelo SFX: clipId (offset/length from the clip), mediaId, videoUrl or videoPath. */
const resolveVideoSource = (ctx: StudioToolContext, args: Record<string, unknown>): { name: string; url: string; startAt?: number; startOffset?: number; length?: number } | null => {
  const state = ctx.getState();
  if (typeof args.clipId === 'string') {
    const clip = state.timelineClips.find((c) => c.id === args.clipId);
    if (!clip) throw new Error(`Clip "${args.clipId}" does not exist.`);
    const media = state.mediaItems.find((m) => m.id === clip.mediaId);
    if (!media || media.type !== 'video') throw new Error('Mirelo SFX needs a video clip.');
    const sourceLength = typeof clip.sourceOut === 'number' && typeof clip.sourceIn === 'number' ? clip.sourceOut - clip.sourceIn : clip.end - clip.start;
    return { name: media.name, url: media.url, startAt: clip.start, startOffset: Math.max(0, clip.sourceIn ?? 0), length: sourceLength > 0 ? sourceLength : undefined };
  }
  if (typeof args.mediaId === 'string') {
    const media = state.mediaItems.find((m) => m.id === args.mediaId);
    if (!media) throw new Error(`Media item "${args.mediaId}" does not exist.`);
    if (media.type !== 'video') throw new Error('Mirelo SFX needs a video.');
    return { name: media.name, url: media.url, length: media.duration };
  }
  // the MCP server turns *Path args into file:// URLs; plain paths are accepted too
  const raw = typeof args.videoUrl === 'string' ? args.videoUrl : typeof args.videoPath === 'string' ? args.videoPath : null;
  if (!raw) return null;
  const url = raw.startsWith('/') ? `file://${raw}` : raw;
  return { name: url.split(/[?#]/)[0].split('/').pop() || 'video', url };
};

const clampNumber = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined;

const tools: StudioTool[] = [
  {
    name: 'sound_generate_voice',
    description: 'Generates speech from text (ElevenLabs or MiniMax Speech 02 HD), puts it in the media pool and at the playhead on a free audio track (dialog role). Spends credits: confirm: true required.',
    writes: true,
    cost: 'paid',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What the voice says' },
        provider: { type: 'string', enum: ['elevenlabs', 'minimax'], description: 'Default: elevenlabs' },
        voiceId: { type: 'string', description: 'ElevenLabs: voice id' },
        modelId: { type: 'string', description: 'ElevenLabs: model (default eleven_v4; also eleven_v4_turbo, eleven_v3, eleven_multilingual_v2, eleven_flash_v2_5)' },
        outputFormat: { type: 'string', description: 'ElevenLabs: e.g. mp3_44100_128' },
        voice: { type: 'string', description: 'MiniMax: voice' },
        speed: { type: 'number', minimum: 0.5, maximum: 1.5, description: 'MiniMax: speed' },
        ...PLACE_PROPS,
        confirm: CONFIRM,
      },
      required: ['text', 'confirm'],
    },
    handler: async (args, ctx) => {
      const text = str(args, 'text');
      requireConfirm(args, 'Speech generation');
      const s = getSoundAudioServices();
      const provider = args.provider === 'minimax' ? 'minimax' : 'elevenlabs';
      const item = provider === 'minimax'
        ? await s.minimaxSpeech(text, { voice: typeof args.voice === 'string' ? args.voice : undefined, speed: typeof args.speed === 'number' ? Math.min(1.5, Math.max(0.5, args.speed)) : undefined })
        : await s.elevenLabsSpeech(text, { voiceId: typeof args.voiceId === 'string' ? args.voiceId : undefined, modelId: typeof args.modelId === 'string' ? args.modelId : undefined, outputFormat: typeof args.outputFormat === 'string' ? args.outputFormat : undefined });
      return { provider, ...(await deliver(ctx, [item], args, 'dialog', provider === 'minimax' ? 'Minimax Speech 02 HD' : 'ElevenLabs Voiceover')) };
    },
  },
  {
    name: 'sound_generate_music',
    description: 'Generates music (Lyria 2: short cue with a duration; Sonauto v3: full song, optionally instrumental), puts it in the media pool and on a free audio track (music role). Spends credits: confirm: true required.',
    writes: true,
    cost: 'paid',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Style, tempo, mood, instruments' },
        provider: { type: 'string', enum: ['lyria2', 'sonauto-v3'], description: 'Default: lyria2' },
        duration: { type: 'number', minimum: 4, maximum: 120, description: 'Lyria 2: seconds (default 20)' },
        instrumental: { type: 'boolean', description: 'Sonauto: no vocals (default: yes)' },
        ...PLACE_PROPS,
        confirm: CONFIRM,
      },
      required: ['prompt', 'confirm'],
    },
    handler: async (args, ctx) => {
      const prompt = str(args, 'prompt');
      requireConfirm(args, 'Music generation');
      const s = getSoundAudioServices();
      const provider = args.provider === 'sonauto-v3' ? 'sonauto-v3' : 'lyria2';
      if (provider === 'sonauto-v3' && !(await s.sonautoAvailable())) throw new Error('The Sonauto API key is missing (Settings).');
      const item = provider === 'sonauto-v3'
        ? await s.sonautoMusic(prompt, { instrumental: args.instrumental !== false })
        : await s.lyriaMusic(prompt, { duration: typeof args.duration === 'number' ? Math.min(120, Math.max(4, args.duration)) : 20 });
      return { provider, ...(await deliver(ctx, [item], args, 'music', provider === 'sonauto-v3' ? 'Sonauto v3 Music' : 'Lyria 2 Music')) };
    },
  },
  {
    name: 'sound_generate_sfx',
    description: 'Generates sound effects and puts them in the media pool and on a free audio track (effects role). model lyria2: from a description (prompt). model mirelo (Mirelo SFX 1.5, video-to-audio): matching the picture of a video (clipId, mediaId, videoUrl or videoPath), prompt optional, max. 10 s from startOffset, 2–8 variants; with clipId the clip range and clip start apply. Without model, mirelo is used for a video source. Spends credits: confirm: true required.',
    writes: true,
    cost: 'paid',
    parameters: {
      type: 'object',
      properties: {
        model: { type: 'string', enum: ['lyria2', 'mirelo'], description: 'Default: lyria2, mirelo for a video source' },
        prompt: { type: 'string', description: 'e.g. "whoosh, impact, rain on a tin roof" (lyria2: required; mirelo: optional guidance)' },
        duration: { type: 'number', minimum: 1, maximum: 60, description: 'Seconds (lyria2: 2–60, default 6; mirelo: 1–10, default clip length or 10)' },
        clipId: { type: 'string', description: 'mirelo: video clip on the timeline' },
        mediaId: { type: 'string', description: 'mirelo: video from the media pool' },
        videoUrl: { type: 'string', description: 'mirelo: https, file or data URL of the video' },
        videoPath: { type: 'string', description: 'mirelo: local video path' },
        startOffset: { type: 'number', minimum: 0, description: 'mirelo: start in the video in seconds (with clipId, default: clip in point)' },
        numSamples: { type: 'number', minimum: 2, maximum: 8, description: 'mirelo: number of variants (default 2)' },
        seed: { type: 'number', minimum: 1, description: 'mirelo: optional seed' },
        placeAllCandidates: { type: 'boolean', description: 'mirelo: put every variant on its own track (default: only the first, the rest go to the media pool)' },
        ...PLACE_PROPS,
        confirm: CONFIRM,
      },
      required: ['confirm'],
    },
    handler: async (args, ctx) => {
      const video = args.model === 'lyria2' ? null : resolveVideoSource(ctx, args);
      const model = args.model === 'mirelo' || (args.model !== 'lyria2' && video) ? 'mirelo' : 'lyria2';
      if (model === 'lyria2') {
        const prompt = str(args, 'prompt');
        requireConfirm(args, 'SFX generation');
        const item = await getSoundAudioServices().lyriaMusic(prompt, { duration: typeof args.duration === 'number' ? Math.min(60, Math.max(2, args.duration)) : 6 });
        return { provider: 'lyria2', ...(await deliver(ctx, [item], args, 'effects', 'Lyria 2 SFX')) };
      }
      if (!video) throw new Error('Mirelo SFX needs a video: pass clipId, mediaId, videoUrl or videoPath.');
      requireConfirm(args, 'SFX generation (Mirelo)');
      const duration = clampNumber(args.duration, 1, 10) ?? clampNumber(video.length, 1, 10) ?? 10;
      const startOffset = clampNumber(args.startOffset, 0, Number.MAX_SAFE_INTEGER) ?? video.startOffset ?? 0;
      const items = await getSoundAudioServices().mireloSfx(video.url, {
        textPrompt: typeof args.prompt === 'string' ? args.prompt : undefined,
        startOffset,
        duration,
        numSamples: clampNumber(args.numSamples, 2, 8),
        seed: clampNumber(args.seed, 1, Number.MAX_SAFE_INTEGER),
        sourceName: video.name,
      });
      if (!items.length) throw new Error('Mirelo SFX returned no audio.');
      const at = { ...args, start: typeof args.start === 'number' ? args.start : video.startAt };
      const label = 'Mirelo SFX 1.5';
      if (args.placeAllCandidates === true) {
        return { provider: 'mirelo', source: video.name, startOffset, duration, ...(await deliver(ctx, items, at, 'effects', label)) };
      }
      const first = await deliver(ctx, [items[0]], at, 'effects', label);
      const rest = items.length > 1 ? await deliver(ctx, items.slice(1), { ...at, placeOnTimeline: false }, 'effects', label) : { media: [], placed: [] };
      return { provider: 'mirelo', source: video.name, startOffset, duration, media: [...first.media, ...rest.media], placed: [...first.placed, ...rest.placed] };
    },
  },
  {
    name: 'sound_stems_separate',
    description: 'Separates audio into stems. model demucs (default): vocals, drums, bass, other. model sam-audio (Meta SAM Audio): isolates one sound by prompt (music, sfx, dialogue or a free description such as "footsteps") and also returns the rest (residual), e.g. to separate the music, effects and dialogue of a Seedance/Veo clip; video sources work too (the audio track is extracted). Source: clipId, mediaId, assetId (library), url or filePath. Results go to the media pool and, with placeOnTimeline, each onto its own free track from the clip start. Spends credits: confirm: true required.',
    writes: true,
    cost: 'paid',
    parameters: {
      type: 'object',
      properties: {
        ...SOURCE_PROPS,
        model: { type: 'string', enum: ['demucs', 'sam-audio'], description: 'Default: demucs, sam-audio with a prompt' },
        prompt: { type: 'string', description: 'sam-audio: music, sfx, dialogue or a free description of the sound' },
        includeResidual: { type: 'boolean', description: 'sam-audio: also return the rest (everything except the prompt) (default: yes)' },
        acceleration: { type: 'string', enum: ['fast', 'balanced', 'quality'], description: 'sam-audio: default balanced' },
        predictSpans: { type: 'boolean', description: 'sam-audio: detect the time ranges of the sound automatically (default: no)' },
        rerankingCandidates: { type: 'number', minimum: 1, maximum: 7, description: 'sam-audio: candidates for reranking (default 1; more = better, more expensive)' },
        ...PLACE_PROPS,
        confirm: CONFIRM,
      },
      required: ['confirm'],
    },
    handler: async (args, ctx) => {
      const source = await resolveSource(ctx, args);
      const model = args.model === 'sam-audio' || (args.model !== 'demucs' && typeof args.prompt === 'string' && args.prompt.trim()) ? 'sam-audio' : 'demucs';
      if (model === 'sam-audio') {
        const prompt = resolveSamAudioPrompt(typeof args.prompt === 'string' ? args.prompt : '');
        requireConfirm(args, 'Stem separation (SAM Audio)');
        const items = await getSoundAudioServices().samAudio(source.url, String(args.prompt), {
          includeResidual: args.includeResidual !== false,
          acceleration: args.acceleration === 'fast' || args.acceleration === 'quality' || args.acceleration === 'balanced' ? args.acceleration : undefined,
          predictSpans: typeof args.predictSpans === 'boolean' ? args.predictSpans : undefined,
          rerankingCandidates: clampNumber(args.rerankingCandidates, 1, 7),
          sourceName: source.name,
        });
        if (!items.length) throw new Error('SAM Audio returned no track.');
        const at = { ...args, start: typeof args.start === 'number' ? args.start : source.startAt, trackId: undefined };
        const target = await deliver(ctx, [items[0]], at, samAudioRoleForPrompt(String(args.prompt)), 'SAM Audio');
        const firstStart = (target.placed[0] as { start?: number } | undefined)?.start;
        const residual = items.length > 1 ? await deliver(ctx, items.slice(1), { ...at, start: typeof firstStart === 'number' ? firstStart : at.start }, null, 'SAM Audio (residual)') : { media: [], placed: [] };
        return { source: source.name, model, prompt, media: [...target.media, ...residual.media], placed: [...target.placed, ...residual.placed] };
      }
      requireConfirm(args, 'Stem separation');
      const stems = await getSoundAudioServices().demucs(await source.payload());
      if (!stems.length) throw new Error('Demucs returned no stems.');
      const result = await deliver(ctx, stems, { ...args, start: typeof args.start === 'number' ? args.start : source.startAt, trackId: undefined }, null, 'Demucs Stem');
      return { source: source.name, model, ...result };
    },
  },
  {
    name: 'sound_mastering_status',
    description: 'Checks the local mastering environment (Python, pyloudnorm …): ready, available, paths, version, errors.',
    parameters: { type: 'object', properties: {} },
    handler: async () => ({ status: await getSoundAudioServices().masteringStatus() }),
  },
  {
    name: 'sound_mastering_setup',
    description: 'Sets up the local mastering environment (creates a Python environment and installs the packages; takes a few minutes, no credits).',
    writes: true,
    parameters: { type: 'object', properties: {} },
    handler: async () => ({ status: await getSoundAudioServices().masteringSetup() }),
  },
  {
    name: 'sound_mastering_run',
    description: 'Masters an audio file locally: mode manual (EQ match to a reference, multiband compression, stereo width, limiter, target LUFS) or spotify_auto (automatic streaming profile). Source as in sound_stems_separate, reference optional via referenceClipId/referenceMediaId/referenceUrl. Result (24-bit WAV) goes to the media pool, optionally onto the timeline. No credits.',
    writes: true,
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['manual', 'spotify_auto'], description: 'Default: manual' },
        ...SOURCE_PROPS,
        referenceClipId: { type: 'string', description: 'optional: reference clip' },
        referenceMediaId: { type: 'string', description: 'optional: reference media item' },
        referenceUrl: { type: 'string', description: 'optional: reference URL' },
        compressionStrength: { type: 'number', minimum: 0, maximum: 10, description: 'Default 5' },
        stereoWidthPercent: { type: 'number', minimum: 0, maximum: 200, description: 'Default 100' },
        targetLufs: { type: 'number', minimum: -30, maximum: -6, description: 'Default −14' },
        eqMatchAmount: { type: 'number', minimum: 0, maximum: 1, description: 'optional' },
        limiterCeilingDbtp: { type: 'number', minimum: -6, maximum: 0, description: 'optional' },
        lowMidCrossoverHz: { type: 'number', description: 'optional' },
        midHighCrossoverHz: { type: 'number', description: 'optional' },
        placeOnTimeline: { type: 'boolean', description: 'Put the result on the timeline (default: no)' },
        trackId: PLACE_PROPS.trackId,
        start: PLACE_PROPS.start,
      },
    },
    handler: async (args, ctx) => {
      const s = getSoundAudioServices();
      const status = await s.masteringStatus();
      if (!status.ready) throw new Error(`Mastering environment not ready${status.error ? `: ${status.error}` : ''}. Run sound_mastering_setup first.`);
      const target = await resolveSource(ctx, args);
      const refArgs = { clipId: args.referenceClipId, mediaId: args.referenceMediaId, url: args.referenceUrl };
      const reference = refArgs.clipId || refArgs.mediaId || refArgs.url ? await resolveSource(ctx, refArgs) : null;
      const mode = args.mode === 'spotify_auto' ? 'spotify_auto' : 'manual';
      const n = (key: string, fallback: number, min: number, max: number) => (typeof args[key] === 'number' && Number.isFinite(args[key]) ? Math.min(max, Math.max(min, args[key] as number)) : fallback);
      const opt = (key: string) => (typeof args[key] === 'number' && Number.isFinite(args[key]) ? (args[key] as number) : undefined);
      const result = await s.masteringRun({
        provider: 'local',
        mode,
        target: { ...(await target.payload()), name: target.name },
        reference: reference ? { ...(await reference.payload()), name: reference.name } : null,
        compressionStrength: n('compressionStrength', 5, 0, 10),
        stereoWidthPercent: n('stereoWidthPercent', 100, 0, 200),
        targetLufs: n('targetLufs', -14, -30, -6),
        advanced: { eqMatchAmount: opt('eqMatchAmount'), limiterCeilingDbtp: opt('limiterCeilingDbtp'), lowMidCrossoverHz: opt('lowMidCrossoverHz'), midHighCrossoverHz: opt('midHighCrossoverHz') },
        projectPath: ctx.getState().projectPath,
      });
      const item: MediaItem = {
        id: `audio-mastering-${Date.now()}`,
        name: result.outputName,
        type: 'audio',
        url: result.url,
        source: 'generated',
        generatedBy: mode === 'spotify_auto' ? 'Spotify Auto Master' : 'Custom DSP Mastering',
        prompt: `Song: ${target.name}; Reference: ${reference?.name || 'None'}`,
        originProjectPath: ctx.getState().projectPath,
      };
      const delivered = await deliver(ctx, [item], { ...args, placeOnTimeline: args.placeOnTimeline === true }, null, item.generatedBy as string);
      return {
        mode,
        outputName: result.outputName,
        beforeLufs: result.beforeLufs, afterLufs: result.afterLufs,
        beforeTruePeakDbtp: result.beforeTruePeakDbtp, afterTruePeakDbtp: result.afterTruePeakDbtp,
        spotifyReady: result.spotifyReady ?? null,
        warnings: result.warnings ?? [],
        ...delivered,
      };
    },
  },
  {
    name: 'sound_library_list',
    description: 'Lists audio from the project (media pool) and from the library (recent projects): id/assetId, name, duration, project, origin. Filter with query.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'optional: search text (name or project)' },
        scope: { type: 'string', enum: ['project', 'library', 'all'], description: 'Default: all' },
      },
    },
    handler: async (args, ctx) => {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const match = (...fields: Array<string | undefined>) => !q || fields.some((f) => f?.toLowerCase().includes(q));
      const scope = args.scope === 'project' || args.scope === 'library' ? args.scope : 'all';
      const project = scope === 'library' ? [] : ctx.getState().mediaItems
        .filter((m) => m.type === 'audio' && match(m.name, m.generatedBy))
        .map((m) => ({ mediaId: m.id, name: m.name, duration: m.duration ?? null, generatedBy: m.generatedBy ?? null, onTimeline: ctx.getState().timelineClips.some((c) => c.mediaId === m.id) }));
      const library = scope === 'project' ? [] : (await listLibraryAudio(ctx))
        .filter((a) => a.url && match(a.name, a.projectName))
        .map((a) => ({ assetId: a.id, name: a.name, duration: a.duration ?? null, project: a.projectName, origin: a.origin }));
      return { project, library };
    },
  },
  {
    name: 'sound_library_add_to_timeline',
    description: 'Puts project audio (mediaId) or library audio (assetId, copied into the media pool for this) on the timeline: target track or a free audio track, start or playhead, optionally with a stem role.',
    writes: true,
    parameters: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: 'Media item from the media pool' },
        assetId: { type: 'string', description: 'Audio from the library' },
        role: { type: 'string', enum: ['dialog', 'music', 'effects', 'ambience'], description: 'optional: stem role of the target track' },
        trackId: PLACE_PROPS.trackId,
        start: PLACE_PROPS.start,
      },
    },
    handler: async (args, ctx) => {
      let item: MediaItem | undefined;
      if (typeof args.mediaId === 'string') {
        item = ctx.getState().mediaItems.find((m) => m.id === args.mediaId);
        if (!item) throw new Error(`Media item "${args.mediaId}" does not exist.`);
      } else if (typeof args.assetId === 'string') {
        const asset = (await listLibraryAudio(ctx)).find((a) => a.id === args.assetId);
        if (!asset?.url) throw new Error(`Library asset "${args.assetId}" does not exist (sound_library_list).`);
        item = ctx.getState().mediaItems.find((m) => m.url === asset.url);
        if (!item) {
          item = { id: `media-lib-${Date.now().toString(36)}`, name: asset.name, type: 'audio', url: asset.url, source: 'upload', duration: asset.duration, generatedBy: asset.generatedBy, originProjectPath: null };
          ctx.actions.addMediaItem(item);
        }
      } else throw new Error('Pass mediaId or assetId.');
      if (item.type !== 'audio' && item.type !== 'video') throw new Error('The media item has no audio.');
      const role = typeof args.role === 'string' && ['dialog', 'music', 'effects', 'ambience'].includes(args.role) ? (args.role as StemRole) : null;
      return { mediaId: item.id, ...(await placeOnTimeline(ctx, item, { trackId: typeof args.trackId === 'string' ? args.trackId : undefined, start: typeof args.start === 'number' ? args.start : undefined, role })) };
    },
  },
];

export const SOUND_MEDIA_TOOLS = tools;

registerStudioToolModule({ id: 'sound-media', label: 'Sound: generation, stems, mastering, library', tools });

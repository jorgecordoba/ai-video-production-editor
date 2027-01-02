import { askToUse } from '../services/projectService';
import { readableToSend } from '../utils/outsideFiles.ts';
import React, { useEffect, useRef, useState } from 'react';
import type { MediaItem, ReferenceItem, StoryBible } from '../types';
import {
  VOICE_PROVIDER_LABELS,
  characterVoicePatch,
  normalizeElevenLabsVoices,
  normalizeRunwayVoices,
  resolveCharacterVoice,
  type CharacterVoice,
  type VoiceOption,
  type VoiceProvider,
} from '../utils/characterVoice';
import {
  VOICE_DESIGN_MODELS,
  buildElevenLabsDesignBody,
  buildRunwayVoiceFromAudio,
  buildRunwayVoiceFromText,
  isOwnElevenLabsVoice,
  voiceCloneProblem,
  voiceDesignProblem,
  type CloneSample,
  type VoiceDesignModel,
} from '../utils/voiceCreation';
import { hasVoiceProviderKey } from '../services/characterVoiceService';
import {
  cloneElevenLabsVoice,
  createElevenLabsVoiceFromPreview,
  deleteElevenLabsVoice,
  designElevenLabsVoice,
  fetchElevenLabsVoices,
  renameElevenLabsVoice,
  type ElevenLabsVoicePreview,
} from '../services/elevenLabsService';
import {
  createRunwayVoice,
  deleteRunwayVoice,
  listRunwayVoices,
  previewRunwayVoice,
  updateRunwayVoice,
  waitForRunwayVoice,
  RunwayVoiceUnconfirmedError,
} from '../services/runwayService';

/**
 * Make Voice: create voices with ElevenLabs or Runway (design one from a description, or clone one
 * from an audio sample), manage your own voices (play, rename, delete) and assign them to the
 * project's characters or as the project voice.
 */

type Props = {
  references: ReferenceItem[];
  setReferences: React.Dispatch<React.SetStateAction<ReferenceItem[]>>;
  storyBible: StoryBible;
  setStoryBible: React.Dispatch<React.SetStateAction<StoryBible>>;
  mediaItems: MediaItem[];
};

type Sample = CloneSample & { id: string; blob: Blob };

const INPUT = 'w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500 focus:outline-none';
const LABEL = 'text-[10px] uppercase tracking-wide text-gray-500';
const PANEL = 'rounded-lg border border-gray-800 bg-gray-900/60 p-4';
const BUTTON = 'rounded px-3 py-1.5 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed';

const readDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error || new Error('Could not read the audio.'));
  reader.readAsDataURL(blob);
});

const readDuration = (blob: Blob) => new Promise<number | undefined>((resolve) => {
  const url = URL.createObjectURL(blob);
  const audio = new Audio();
  const done = (value?: number) => { URL.revokeObjectURL(url); resolve(value); };
  audio.preload = 'metadata';
  audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : undefined);
  audio.onerror = () => done(undefined);
  audio.src = url;
});

const formatSecs = (secs?: number) => (typeof secs === 'number' ? `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')}` : '?');
const formatMb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const VoiceWorkspace: React.FC<Props> = ({ references, setReferences, storyBible, setStoryBible, mediaItems }) => {
  const [provider, setProvider] = useState<VoiceProvider>('runway');
  const [method, setMethod] = useState<'design' | 'clone'>('design');
  const hasKey = hasVoiceProviderKey(provider);

  // Design
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [designModel, setDesignModel] = useState<VoiceDesignModel>('eleven_ttv_v3');
  const [previewText, setPreviewText] = useState('');
  const [runwayPreview, setRunwayPreview] = useState<string | null>(null);
  const [elevenPreviews, setElevenPreviews] = useState<ElevenLabsVoicePreview[]>([]);
  const [chosenPreview, setChosenPreview] = useState<string | null>(null);

  // Clone
  const [description, setDescription] = useState('');
  const [samples, setSamples] = useState<Sample[]>([]);
  const [removeNoise, setRemoveNoise] = useState(true);
  const [consent, setConsent] = useState(false);

  // Actions running now. One list, not one value: an action that ends (rename, library pick) must
  // not re-enable Create while a voice is still being created (review 4, #14).
  const [busy, setBusy] = useState<string[]>([]);
  const creatingRef = useRef(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CharacterVoice | null>(null);

  // Library
  const [library, setLibrary] = useState<Record<VoiceProvider, { status: 'idle' | 'loading' | 'ready' | 'error'; items: VoiceOption[]; error?: string }>>({
    elevenlabs: { status: 'idle', items: [] },
    runway: { status: 'idle', items: [] },
  });
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const characters = references.filter((ref) => ref.type === 'character');

  const loadLibrary = async (target: VoiceProvider) => {
    if (!hasVoiceProviderKey(target)) return;
    setLibrary((prev) => ({ ...prev, [target]: { ...prev[target], status: 'loading', error: undefined } }));
    try {
      const items = target === 'runway'
        ? normalizeRunwayVoices(await listRunwayVoices()).filter((voice) => voice.kind === 'custom')
        : normalizeElevenLabsVoices((await fetchElevenLabsVoices()).filter((voice) => isOwnElevenLabsVoice(voice.category)));
      setLibrary((prev) => ({ ...prev, [target]: { status: 'ready', items } }));
    } catch (loadError) {
      setLibrary((prev) => ({ ...prev, [target]: { ...prev[target], status: 'error', error: loadError instanceof Error ? loadError.message : String(loadError) } }));
    }
  };

  useEffect(() => {
    if (library[provider].status === 'idle') void loadLibrary(provider);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  /** A blob: URL play() created for a local sample; revoked when that audio stops or is replaced. */
  const ownedUrlRef = useRef<string | null>(null);
  const releaseOwnedUrl = () => {
    if (ownedUrlRef.current) URL.revokeObjectURL(ownedUrlRef.current);
    ownedUrlRef.current = null;
  };
  useEffect(() => () => { audioRef.current?.pause(); releaseOwnedUrl(); }, []);

  /** url: a URL, or a Blob to play through a blob: URL that is revoked afterwards. */
  const play = (key: string, source: string | Blob) => {
    audioRef.current?.pause();
    releaseOwnedUrl();
    if (playing === key) { setPlaying(null); return; }
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    if (typeof source !== 'string') ownedUrlRef.current = url;
    const audio = new Audio(url);
    audioRef.current = audio;
    setPlaying(key);
    audio.onended = () => setPlaying((current) => (current === key ? null : current));
    audio.onerror = () => { setPlaying(null); setError('Could not play this audio.'); };
    void audio.play().catch(() => undefined);
  };

  const run = async (label: string, task: () => Promise<void>) => {
    // A second Create before the first re-render would create (and pay for) the voice twice.
    if (label === 'create') {
      if (creatingRef.current) return;
      creatingRef.current = true;
    }
    setBusy((prev) => [...prev, label]);
    setError(null);
    setStatus(null);
    try {
      await task();
    } catch (taskError) {
      setError(taskError instanceof Error ? taskError.message : String(taskError));
      // A failed Create may still have made the voice (it exists but is unconfirmed, or the request
      // got no answer): reload the list so it shows instead of inviting a second, paid Create
      // (review 6, L14). Listing voices costs nothing.
      if (label === 'create') void loadLibrary(taskError instanceof RunwayVoiceUnconfirmedError ? 'runway' : provider);
    } finally {
      if (label === 'create') creatingRef.current = false;
      setBusy((prev) => {
        const index = prev.indexOf(label);
        return index < 0 ? prev : [...prev.slice(0, index), ...prev.slice(index + 1)];
      });
    }
  };

  const switchProvider = (next: VoiceProvider) => {
    setProvider(next);
    setRunwayPreview(null);
    setElevenPreviews([]);
    setChosenPreview(null);
    setError(null);
    setStatus(null);
    setConsent(false);
    if (next === 'runway' && samples.length > 1) setSamples((prev) => prev.slice(0, 1));
  };

  // ----- Design -----
  const designInput = { provider, name, prompt, previewText };
  const previewProblem = voiceDesignProblem(designInput, { forPreview: true });
  const designProblem = voiceDesignProblem(designInput) || (provider === 'elevenlabs' && !chosenPreview ? 'Preview the voice and pick one of the previews first.' : null);

  const onPreview = () => run('preview', async () => {
    if (provider === 'runway') {
      const preview = await previewRunwayVoice(prompt.trim(), designModel);
      setRunwayPreview(preview.url);
      play('preview', preview.url);
    } else {
      const result = await designElevenLabsVoice(buildElevenLabsDesignBody({ prompt, model: designModel, previewText }));
      setElevenPreviews(result.previews);
      setChosenPreview(result.previews[0]?.generatedVoiceId || null);
      if (result.text && !previewText.trim()) setPreviewText(result.text);
    }
  });

  const finishCreate = async (voice: CharacterVoice) => {
    setCreated(voice);
    setStatus(`Created ${voice.name}.`);
    await loadLibrary(voice.provider);
  };

  const onCreateDesigned = () => run('create', async () => {
    if (provider === 'runway') {
      setStatus('Creating the voice on Runway…');
      const id = await createRunwayVoice(buildRunwayVoiceFromText({ name, prompt, model: designModel }));
      const ready = await waitForRunwayVoice(id, { onStatus: setStatus });
      await finishCreate({ provider: 'runway', id, kind: 'custom', name: ready.name, modelId: 'eleven_v4' });
    } else {
      const id = await createElevenLabsVoiceFromPreview({ name, description: prompt, generatedVoiceId: chosenPreview as string });
      await finishCreate({ provider: 'elevenlabs', id, name: name.trim() });
    }
  });

  // ----- Clone -----
  const addSample = async (blob: Blob, sampleName: string) => {
    const sample: Sample = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: sampleName, bytes: blob.size, mimeType: blob.type || undefined, blob, durationSecs: await readDuration(blob) };
    setSamples((prev) => (provider === 'runway' ? [sample] : [...prev, sample]));
    // Consent is for the exact recordings being cloned.
    setConsent(false);
  };

  const onUpload = (files: FileList | null) => {
    if (!files) return;
    Array.from(provider === 'runway' ? [files[0]] : files).forEach((file) => { void addSample(file, file.name); });
  };

  const onPickLibrary = (id: string) => run('library', async () => {
    const item = mediaItems.find((entry) => entry.id === id);
    if (!item || !askToUse(item.url)) return;
    const response = await fetch(readableToSend(item.url));
    if (!response.ok) throw new Error(`Could not read ${item.name}.`);
    await addSample(await response.blob(), item.name);
  });

  const cloneProblem = voiceCloneProblem({ provider, name, samples, consent });

  const onCreateClone = () => run('create', async () => {
    if (provider === 'runway') {
      setStatus('Uploading the sample to Runway…');
      const audio = await readDataUrl(samples[0].blob);
      const id = await createRunwayVoice(buildRunwayVoiceFromAudio({ name, description, audio }));
      const ready = await waitForRunwayVoice(id, { onStatus: setStatus });
      await finishCreate({ provider: 'runway', id, kind: 'custom', name: ready.name, modelId: 'eleven_v4' });
    } else {
      const result = await cloneElevenLabsVoice({ name, description, files: samples.map((sample) => ({ blob: sample.blob, name: sample.name })), removeBackgroundNoise: removeNoise });
      await finishCreate({ provider: 'elevenlabs', id: result.voiceId, name: name.trim() });
      if (result.requiresVerification) setStatus(`Created ${name.trim()}. ElevenLabs asks you to verify this voice in your ElevenLabs account before it can be used.`);
    }
  });

  // ----- Library actions -----
  const voiceFromOption = (option: VoiceOption): CharacterVoice => (option.provider === 'runway'
    ? { provider: 'runway', id: option.id, kind: 'custom', name: option.name, modelId: 'eleven_v4' }
    : { provider: 'elevenlabs', id: option.id, name: option.name });

  const usersOf = (voice: { provider: VoiceProvider; id: string }) => [
    ...(storyBible.defaultVoice?.provider === voice.provider && storyBible.defaultVoice.id === voice.id ? ['Project voice'] : []),
    ...characters.filter((ref) => { const own = resolveCharacterVoice(ref); return own?.provider === voice.provider && own.id === voice.id; }).map((ref) => ref.name),
  ];

  const assign = (voice: CharacterVoice, target: string) => {
    if (!target) return;
    if (target === 'project') setStoryBible((prev) => ({ ...prev, defaultVoice: voice }));
    else setReferences((prev) => prev.map((ref) => (ref.id === target ? { ...ref, ...characterVoicePatch(voice) } : ref)));
    setStatus(`${voice.name || voice.id} assigned to ${target === 'project' ? 'the project voice' : characters.find((ref) => ref.id === target)?.name}.`);
  };

  const onRename = (option: VoiceOption) => run(`rename:${option.id}`, async () => {
    const nextName = renaming?.name.trim();
    if (!nextName) return;
    if (option.provider === 'runway') await updateRunwayVoice(option.id, { name: nextName });
    else await renameElevenLabsVoice(option.id, nextName);
    // Keep the names shown on characters and the project voice in step.
    const rename = (voice?: CharacterVoice) => (voice && voice.provider === option.provider && voice.id === option.id ? { ...voice, name: nextName } : voice);
    setStoryBible((prev) => (prev.defaultVoice ? { ...prev, defaultVoice: rename(prev.defaultVoice) } : prev));
    setReferences((prev) => prev.map((ref) => (ref.voice?.id === option.id && ref.voice.provider === option.provider ? { ...ref, voice: rename(ref.voice) } : ref)));
    setRenaming(null);
    await loadLibrary(option.provider);
  });

  const onDelete = (option: VoiceOption) => run(`delete:${option.id}`, async () => {
    setConfirmDelete(null);
    if (option.provider === 'runway') await deleteRunwayVoice(option.id);
    else await deleteElevenLabsVoice(option.id);
    // Characters and the project stop pointing at a voice that no longer exists.
    const gone = (voice?: CharacterVoice) => Boolean(voice && voice.provider === option.provider && voice.id === option.id);
    setStoryBible((prev) => (gone(prev.defaultVoice) ? { ...prev, defaultVoice: undefined } : prev));
    setReferences((prev) => prev.map((ref) => (gone(resolveCharacterVoice(ref)) ? { ...ref, ...characterVoicePatch(undefined) } : ref)));
    if (created && gone(created)) setCreated(null);
    setStatus(`Deleted ${option.name}.`);
    await loadLibrary(option.provider);
  });

  const AssignSelect: React.FC<{ voice: CharacterVoice; testId?: string }> = ({ voice, testId }) => (
    <select data-testid={testId} className="bg-gray-800 text-white text-[11px] rounded border border-gray-700 px-1.5 py-1" value="" onChange={(event) => assign(voice, event.target.value)}>
      <option value="">Assign to…</option>
      <option value="project">Project voice</option>
      {characters.map((ref) => <option key={ref.id} value={ref.id}>{ref.name}</option>)}
    </select>
  );

  const libraryState = library[provider];
  const audioMedia = mediaItems.filter((item) => item.type === 'audio');

  return (
    <div className="studio-workspace h-full overflow-y-auto p-6" data-testid="voice-workspace">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-white">Voices</h1>
            <p className="text-sm text-gray-400">Design a voice from a description or clone one from a recording, then give it to a character.</p>
          </div>
          <div className="flex rounded-lg border border-gray-700 bg-gray-900 p-0.5">
            {(['runway', 'elevenlabs'] as VoiceProvider[]).map((id) => (
              <button key={id} type="button" data-testid={`voice-provider-${id}`} onClick={() => switchProvider(id)} className={`${BUTTON} ${provider === id ? 'bg-indigo-600 text-white' : 'text-gray-300 hover:text-white'}`}>
                {VOICE_PROVIDER_LABELS[id]}
              </button>
            ))}
          </div>
        </div>

        {!hasKey && (
          <div className="rounded border border-amber-700/50 bg-amber-900/20 p-3 text-sm text-amber-200">
            Add your {VOICE_PROVIDER_LABELS[provider]} API key in Settings to create and list voices.
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_1fr]">
          {/* Create */}
          <section className={`${PANEL} space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Create a {VOICE_PROVIDER_LABELS[provider]} voice</h2>
              <div className="flex gap-1">
                {([['design', 'From a description'], ['clone', 'From a recording']] as const).map(([id, label]) => (
                  <button key={id} type="button" data-testid={`voice-method-${id}`} onClick={() => { setMethod(id); setError(null); }} className={`${BUTTON} ${method === id ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-white'}`}>{label}</button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className={LABEL}>Name</span>
              <input data-testid="voice-name" className={INPUT} value={name} maxLength={100} placeholder="e.g. Mara (harbor pilot)" onChange={(event) => setName(event.target.value)} />
            </label>

            {method === 'design' ? (
              <>
                <label className="block space-y-1">
                  <span className={LABEL}>Describe the voice ({prompt.trim().length}/1000, at least 20)</span>
                  <textarea data-testid="voice-prompt" className={INPUT} rows={4} maxLength={1000} value={prompt} placeholder="A weathered woman in her fifties, low and warm, slight Scottish accent, speaks slowly and calmly." onChange={(event) => { setPrompt(event.target.value); setRunwayPreview(null); setElevenPreviews([]); setChosenPreview(null); }} />
                </label>
                <label className="block space-y-1">
                  <span className={LABEL}>Model</span>
                  <select className={INPUT} value={designModel} onChange={(event) => setDesignModel(event.target.value as VoiceDesignModel)}>
                    {VOICE_DESIGN_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                  </select>
                </label>
                {provider === 'elevenlabs' && (
                  <label className="block space-y-1">
                    <span className={LABEL}>Preview text (optional, 100–1000 characters; empty = ElevenLabs writes one)</span>
                    <textarea className={INPUT} rows={2} value={previewText} onChange={(event) => setPreviewText(event.target.value)} />
                  </label>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" data-testid="voice-preview" className={`${BUTTON} bg-gray-700 text-white hover:bg-gray-600`} disabled={!hasKey || Boolean(previewProblem) || busy.length > 0} onClick={() => { void onPreview(); }}>
                    {busy.includes('preview') ? 'Generating preview…' : 'Preview'}
                  </button>
                  <button type="button" data-testid="voice-create" className={`${BUTTON} bg-indigo-600 text-white hover:bg-indigo-500`} disabled={!hasKey || Boolean(designProblem) || busy.length > 0} onClick={() => { void onCreateDesigned(); }}>
                    {busy.includes('create') ? 'Creating…' : 'Create voice'}
                  </button>
                  <span className="text-[11px] text-gray-500">{previewProblem || designProblem || ''}</span>
                </div>
                {runwayPreview && provider === 'runway' && (
                  <div className="space-y-1">
                    <span className={LABEL}>Preview (link valid 24 hours)</span>
                    <audio data-testid="voice-runway-preview" controls src={runwayPreview} className="h-8 w-full" />
                  </div>
                )}
                {elevenPreviews.length > 0 && provider === 'elevenlabs' && (
                  <div className="space-y-1">
                    <span className={LABEL}>Pick a preview to save</span>
                    {elevenPreviews.map((preview, index) => (
                      <label key={preview.generatedVoiceId} data-testid="voice-eleven-preview" className={`flex items-center gap-2 rounded border px-2 py-1 ${chosenPreview === preview.generatedVoiceId ? 'border-indigo-500 bg-indigo-950/40' : 'border-gray-800'}`}>
                        <input type="radio" name="eleven-preview" checked={chosenPreview === preview.generatedVoiceId} onChange={() => setChosenPreview(preview.generatedVoiceId)} />
                        <button type="button" className="h-6 w-6 rounded-full border border-gray-600 text-[10px]" onClick={() => play(`eleven-${index}`, preview.audioUrl)}>{playing === `eleven-${index}` ? '■' : '▶'}</button>
                        <span className="text-xs">Preview {index + 1} · {formatSecs(preview.durationSecs)}{preview.language ? ` · ${preview.language}` : ''}</span>
                      </label>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-gray-500">
                  {provider === 'runway'
                    ? 'Runway does not list a price for previews or new voices; check your Runway usage.'
                    : 'Previews and new voices count against your ElevenLabs plan.'}
                </p>
              </>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className={LABEL}>Description (optional)</span>
                  <input className={INPUT} value={description} maxLength={1024} placeholder="What this voice is for" onChange={(event) => setDescription(event.target.value)} />
                </label>
                <div className="space-y-1">
                  <span className={LABEL}>{provider === 'runway' ? 'Sample: one recording, 10 seconds to 5 minutes, up to about 3.9 MB' : 'Samples: one or more recordings of the same speaker'}</span>
                  <div className="flex flex-wrap gap-2">
                    <label className={`${BUTTON} cursor-pointer bg-gray-700 text-white hover:bg-gray-600`}>
                      Upload audio
                      <input data-testid="voice-sample-upload" type="file" accept="audio/*" multiple={provider === 'elevenlabs'} className="hidden" onChange={(event) => { onUpload(event.target.files); event.target.value = ''; }} />
                    </label>
                    <select data-testid="voice-sample-library" className="bg-gray-800 text-white text-xs rounded border border-gray-700 px-2" value="" disabled={audioMedia.length === 0} onChange={(event) => { void onPickLibrary(event.target.value); }}>
                      <option value="">{audioMedia.length ? 'From the media library…' : 'No audio in the media library'}</option>
                      {audioMedia.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </div>
                  {samples.map((sample) => (
                    <div key={sample.id} data-testid="voice-sample" className="flex items-center gap-2 rounded border border-gray-800 px-2 py-1 text-xs">
                      <button type="button" className="h-6 w-6 rounded-full border border-gray-600 text-[10px]" onClick={() => play(`sample-${sample.id}`, sample.blob)}>{playing === `sample-${sample.id}` ? '■' : '▶'}</button>
                      <span className="min-w-0 flex-1 truncate">{sample.name}</span>
                      <span className="text-gray-400">{formatSecs(sample.durationSecs)} · {formatMb(sample.bytes)}</span>
                      <button type="button" className="text-red-300 hover:text-red-200" onClick={() => { setSamples((prev) => prev.filter((entry) => entry.id !== sample.id)); setConsent(false); }}>Remove</button>
                    </div>
                  ))}
                  <p className="text-[11px] text-gray-500">Clean speech from one person, without music or other voices, gives the best result.</p>
                </div>
                {provider === 'elevenlabs' && (
                  <label className="flex items-center gap-2 text-xs text-gray-300">
                    <input type="checkbox" checked={removeNoise} onChange={(event) => setRemoveNoise(event.target.checked)} /> Remove background noise
                  </label>
                )}
                <label className="flex items-start gap-2 rounded border border-gray-800 bg-gray-950/50 p-2 text-xs text-gray-300">
                  <input data-testid="voice-consent" type="checkbox" className="mt-0.5" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                  <span>I have the right to clone this voice: it is my own voice, or the speaker has given permission. {VOICE_PROVIDER_LABELS[provider]}'s terms apply.</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" data-testid="voice-create" className={`${BUTTON} bg-indigo-600 text-white hover:bg-indigo-500`} disabled={!hasKey || Boolean(cloneProblem) || busy.length > 0} onClick={() => { void onCreateClone(); }}>
                    {busy.includes('create') ? 'Creating…' : 'Create voice'}
                  </button>
                  <span className="text-[11px] text-gray-500">{cloneProblem || ''}</span>
                </div>
              </>
            )}

            {status && <div data-testid="voice-status" className="text-xs text-emerald-300">{status}</div>}
            {error && <div data-testid="voice-error" className="text-xs text-red-300">{error}</div>}
            {created && (
              <div data-testid="voice-created" className="flex flex-wrap items-center gap-2 rounded border border-emerald-700/50 bg-emerald-900/20 p-2 text-xs">
                <span className="text-emerald-200">New {VOICE_PROVIDER_LABELS[created.provider]} voice: {created.name}</span>
                <AssignSelect voice={created} testId="voice-created-assign" />
              </div>
            )}
          </section>

          {/* Library */}
          <section className={`${PANEL} space-y-2`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Your {VOICE_PROVIDER_LABELS[provider]} voices</h2>
              <button type="button" className="text-[11px] text-indigo-300 hover:text-indigo-200" disabled={!hasKey} onClick={() => { void loadLibrary(provider); }}>
                {libraryState.status === 'loading' ? 'Loading…' : 'Refresh'}
              </button>
            </div>
            {libraryState.error && <div className="text-xs text-red-300">{libraryState.error}</div>}
            {libraryState.status === 'ready' && libraryState.items.length === 0 && (
              <div className="text-xs text-gray-500">{provider === 'runway' ? 'No custom voices yet. Presets are in the character voice window.' : 'No voices of your own yet (premade voices are in the character voice window).'}</div>
            )}
            <div className="space-y-1.5">
              {libraryState.items.map((option) => {
                const voice = voiceFromOption(option);
                const users = usersOf(voice);
                const ready = option.status === 'ready';
                return (
                  <div key={option.id} data-testid="voice-library-row" className="space-y-1 rounded border border-gray-800 bg-gray-950/40 p-2">
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={!option.previewUrl} className="h-7 w-7 shrink-0 rounded-full border border-gray-600 text-[11px] disabled:opacity-40" onClick={() => option.previewUrl && play(option.id, option.previewUrl)}>{playing === option.id ? '■' : '▶'}</button>
                      {renaming?.id === option.id ? (
                        <input className={INPUT} value={renaming.name} maxLength={100} autoFocus onChange={(event) => setRenaming({ id: option.id, name: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') void onRename(option); if (event.key === 'Escape') setRenaming(null); }} />
                      ) : (
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold">{option.name}</div>
                          <div className="truncate text-[10px] text-gray-400">
                            {option.status === 'processing' ? 'Processing…' : option.status === 'failed' ? `Failed: ${option.description || ''}` : [option.description, ...(option.labels || [])].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      )}
                      {renaming?.id === option.id ? (
                        <>
                          <button type="button" className="text-[11px] text-indigo-300" onClick={() => { void onRename(option); }}>{busy.includes(`rename:${option.id}`) ? 'Saving…' : 'Save'}</button>
                          <button type="button" className="text-[11px] text-gray-400" onClick={() => setRenaming(null)}>Cancel</button>
                        </>
                      ) : (
                        <>
                          {ready && <AssignSelect voice={voice} />}
                          <button type="button" data-testid="voice-rename" className="text-[11px] text-gray-300 hover:text-white" onClick={() => setRenaming({ id: option.id, name: option.name })}>Rename</button>
                          <button type="button" data-testid="voice-delete" className="text-[11px] text-red-300 hover:text-red-200" onClick={() => setConfirmDelete(option.id)}>Delete</button>
                        </>
                      )}
                    </div>
                    {users.length > 0 && <div className="pl-9 text-[10px] text-indigo-300">Used by: {users.join(', ')}</div>}
                    {confirmDelete === option.id && (
                      <div data-testid="voice-delete-confirm" className="ml-9 rounded border border-red-700/50 bg-red-900/20 p-2 text-[11px] text-red-100">
                        Delete {option.name} from your {VOICE_PROVIDER_LABELS[provider]} account? This cannot be undone.
                        {users.some((user) => user !== 'Project voice') && ` ${users.filter((user) => user !== 'Project voice').join(', ')} will use the project voice.`}
                        {users.includes('Project voice') && ' The project voice goes back to the ElevenLabs default.'}
                        <div className="mt-1.5 flex gap-2">
                          <button type="button" className="rounded bg-red-600 px-2 py-0.5 text-white" onClick={() => { void onDelete(option); }}>Yes, delete</button>
                          <button type="button" className="rounded bg-gray-700 px-2 py-0.5 text-white" onClick={() => setConfirmDelete(null)}>No</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default VoiceWorkspace;

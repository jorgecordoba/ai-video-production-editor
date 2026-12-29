import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPaidTaskGuard } from '../../utils/paidTaskGuard';
import {
  DEFAULT_RUNWAY_TTS_MODEL,
  RUNWAY_TTS_MODELS,
  VOICE_PROVIDER_LABELS,
  describeVoice,
  estimateRunwaySpeechCredits,
  type CharacterVoice,
  type VoiceOption,
  type VoiceProvider,
  voiceTestKey,
} from '../../utils/characterVoice';
import {
  cachedPresetSample,
  forgetPresetSample,
  generatePresetSample,
  hasVoiceProviderKey,
  listVoices,
  speakWithVoice,
} from '../../services/characterVoiceService';

/**
 * Choose a voice for a character (or the project default): list the voices of ElevenLabs or Runway
 * with that provider's key, play them, tune the model and settings, try a line, and assign the
 * provider + voice id.
 */

type Props = {
  title: string;
  value?: CharacterVoice;
  /** Label of the button that removes the voice ("Clear voice", "Use no project voice"). */
  clearLabel?: string;
  onAssign: (voice: CharacterVoice | undefined) => void;
  onClose: () => void;
};

type ListState = { status: 'idle' | 'loading' | 'ready' | 'error'; items: VoiceOption[]; error?: string };

const PROVIDERS: VoiceProvider[] = ['elevenlabs', 'runway'];
const INPUT = 'w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500 focus:outline-none';
const LABEL = 'text-[10px] uppercase tracking-wide text-gray-500';
const DEFAULT_TEST_LINE = 'The tide is turning. If we leave now, we can still make it before dawn.';

const VoicePickerModal: React.FC<Props> = ({ title, value, clearLabel = 'Clear voice', onAssign, onClose }) => {
  const [provider, setProvider] = useState<VoiceProvider>(value?.provider || 'elevenlabs');
  const [lists, setLists] = useState<Record<VoiceProvider, ListState>>({ elevenlabs: { status: 'idle', items: [] }, runway: { status: 'idle', items: [] } });
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<CharacterVoice | undefined>(value);
  const [playing, setPlaying] = useState<string | null>(null);
  // Every paid job in flight (a sample per voice, the test line), not one shared value (review 6, L15).
  const guardRef = useRef(createPaidTaskGuard<string>());
  const [busyJobs, setBusyJobs] = useState<string[]>([]);
  const isBusy = (key: string) => busyJobs.includes(key);
  const startJob = (key: string) => {
    if (!guardRef.current.claim(key)) return false;
    setBusyJobs(guardRef.current.list());
    return true;
  };
  const endJob = (key: string) => {
    guardRef.current.release(key);
    setBusyJobs(guardRef.current.list());
  };
  const [message, setMessage] = useState<string | null>(null);
  const [confirmSample, setConfirmSample] = useState<string | null>(null);
  const [samples, setSamples] = useState<Record<string, string>>({});
  const [testLine, setTestLine] = useState(DEFAULT_TEST_LINE);
  const [testUrl, setTestUrl] = useState<string | null>(null);
  /** The last test line, kept in memory (not in the project) to replay it unchanged for free. */
  const lastTest = useRef<{ key: string; url: string } | null>(null);
  const releaseTest = () => {
    if (lastTest.current?.url.startsWith('blob:')) URL.revokeObjectURL(lastTest.current.url);
    lastTest.current = null;
  };
  useEffect(() => releaseTest, []);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const hasKey = hasVoiceProviderKey(provider);
  const list = lists[provider];

  const load = async (target: VoiceProvider) => {
    if (!hasVoiceProviderKey(target)) return;
    setLists((prev) => ({ ...prev, [target]: { ...prev[target], status: 'loading', error: undefined } }));
    try {
      const items = await listVoices(target);
      setLists((prev) => ({ ...prev, [target]: { status: 'ready', items } }));
    } catch (error) {
      setLists((prev) => ({ ...prev, [target]: { status: 'error', items: prev[target].items, error: error instanceof Error ? error.message : String(error) } }));
    }
  };

  useEffect(() => {
    if (list.status === 'idle') void load(provider);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      audioRef.current?.pause();
    };
  }, [onClose]);

  const stop = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
  };

  const play = (key: string, url: string, onFail?: () => void) => {
    stop();
    const audio = new Audio(url);
    audioRef.current = audio;
    setPlaying(key);
    audio.onended = () => setPlaying((current) => (current === key ? null : current));
    audio.onerror = () => {
      setPlaying(null);
      if (onFail) onFail();
      else setMessage('Could not play this sample.');
    };
    void audio.play().catch(() => undefined);
  };

  const sampleFor = (option: VoiceOption) =>
    option.previewUrl || (option.kind === 'preset' ? samples[option.id] || cachedPresetSample(option.id) : undefined);

  const onPlay = (option: VoiceOption) => {
    const key = `${option.provider}:${option.id}`;
    if (playing === key) { stop(); return; }
    const url = sampleFor(option);
    if (url) {
      play(key, url, option.kind === 'preset' ? () => {
        forgetPresetSample(option.id);
        setSamples((prev) => { const next = { ...prev }; delete next[option.id]; return next; });
        setMessage(`The saved sample of ${option.name} is gone. Press play again to make a new one.`);
      } : undefined);
      return;
    }
    if (option.kind === 'preset') setConfirmSample(option.id);
    else setMessage('This voice has no sample yet.');
  };

  const makeSample = async (name: string) => {
    setConfirmSample(null);
    const job = `sample:${name}`;
    if (!startJob(job)) return;
    setMessage(null);
    try {
      const url = await generatePresetSample(name);
      setSamples((prev) => ({ ...prev, [name]: url }));
      play(`runway:${name}`, url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      endJob(job);
    }
  };

  const select = (option: VoiceOption) => {
    if (option.status && option.status !== 'ready') return;
    setTestUrl(null);
    setDraft((prev) => {
      const sameProvider = prev?.provider === option.provider;
      return {
        provider: option.provider,
        id: option.id,
        kind: option.kind,
        name: option.name,
        modelId: sameProvider ? prev?.modelId : option.provider === 'runway' ? DEFAULT_RUNWAY_TTS_MODEL : undefined,
        outputFormat: sameProvider ? prev?.outputFormat : undefined,
        settings: sameProvider ? prev?.settings : undefined,
      };
    });
  };

  const patchDraft = (patch: Partial<CharacterVoice>) => setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  const patchSettings = (patch: Partial<NonNullable<CharacterVoice['settings']>>) =>
    setDraft((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));

  const runTest = async () => {
    if (!draft) return;
    if (!startJob('test')) return;
    setMessage(null);
    try {
      const key = voiceTestKey(testLine, draft);
      if (lastTest.current?.key === key) {
        setTestUrl(lastTest.current.url);
        play('test', lastTest.current.url);
        return;
      }
      // No project path: a test line is played from memory, not written into the project on
      // every press (review 4, L4).
      const item = await speakWithVoice(testLine, draft, { projectPath: null, isSample: true, label: `Voice test: ${draft.name || draft.id}` });
      releaseTest();
      lastTest.current = { key, url: item.url };
      setTestUrl(item.url);
      play('test', item.url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      endJob('test');
    }
  };

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return list.items;
    return list.items.filter((item) => [item.name, item.description, ...(item.labels || [])].some((text) => text?.toLowerCase().includes(needle)));
  }, [list.items, search]);
  const groups = provider === 'runway'
    ? [
      { title: 'Your Runway voices', items: filtered.filter((item) => item.kind === 'custom'), empty: 'No custom voices in your Runway organization yet.' },
      { title: 'Runway presets', items: filtered.filter((item) => item.kind === 'preset'), empty: 'No preset matches.' },
    ]
    : [{ title: 'ElevenLabs voices', items: filtered, empty: list.status === 'ready' ? 'No voice matches.' : '' }];

  const runwayModel = RUNWAY_TTS_MODELS.find((model) => model.id === (draft?.modelId || DEFAULT_RUNWAY_TTS_MODEL)) || RUNWAY_TTS_MODELS[0];
  const draftIsSelected = (option: VoiceOption) => draft?.provider === option.provider && draft.id === option.id;

  return (
    <div className="studio-workspace fixed inset-0 z-[90] flex items-center justify-center bg-black/60" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      {/* Inline background: the Project Hub theme turns .bg-gray-900.border-gray-700 into a translucent card. */}
      <div data-testid="voice-picker" className="flex max-h-[88vh] w-[min(900px,95vw)] flex-col rounded-lg border border-gray-700 shadow-2xl" style={{ backgroundColor: 'var(--app-panel, #111827)' }}>
        <div className="flex items-center justify-between border-b border-gray-700 px-4 py-2">
          <div>
            <div className="text-sm font-semibold text-white">{title}</div>
            <div className="text-[11px] text-gray-400">Current: {describeVoice(value)}</div>
          </div>
          <button type="button" className="text-gray-400 hover:text-white text-lg leading-none" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="flex gap-1 border-b border-gray-800 px-4 pt-2">
          {PROVIDERS.map((id) => (
            <button
              key={id}
              type="button"
              data-testid={`voice-tab-${id}`}
              onClick={() => { setProvider(id); setSearch(''); setMessage(null); setConfirmSample(null); }}
              className={`px-3 py-1.5 text-xs rounded-t ${provider === id ? 'bg-gray-800 text-white font-semibold' : 'text-gray-400 hover:text-white'}`}
            >
              {VOICE_PROVIDER_LABELS[id]}
            </button>
          ))}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-4 md:grid-cols-[1.3fr_1fr]">
          {/* Voice list */}
          <div className="flex min-h-0 flex-col gap-2">
            {!hasKey ? (
              <div className="rounded border border-amber-700/50 bg-amber-900/20 p-3 text-xs text-amber-200">
                Add your {VOICE_PROVIDER_LABELS[provider]} API key in Settings to list its voices.
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <input className={INPUT} placeholder="Search voices" value={search} onChange={(event) => setSearch(event.target.value)} />
                  <button type="button" className="shrink-0 rounded bg-gray-800 px-2 text-[11px] text-gray-200 hover:bg-gray-700" onClick={() => { void load(provider); }}>
                    {list.status === 'loading' ? 'Loading…' : 'Refresh'}
                  </button>
                </div>
                {list.error && <div className="text-[11px] text-red-300">{list.error}</div>}
                {confirmSample && (
                  <div data-testid="voice-sample-confirm" className="rounded border border-amber-600/60 bg-amber-900/30 p-2 text-xs text-amber-100">
                    This will spend one Runway credit to generate a sample of {confirmSample}. Are you sure?
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="rounded bg-amber-600 px-3 py-1 text-white hover:bg-amber-500" onClick={() => { void makeSample(confirmSample); }}>Yes</button>
                      <button type="button" className="rounded bg-gray-700 px-3 py-1 text-gray-100 hover:bg-gray-600" onClick={() => setConfirmSample(null)}>No</button>
                    </div>
                  </div>
                )}
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" style={{ maxHeight: '52vh' }}>
                  {list.status === 'loading' && list.items.length === 0 && <div className="text-xs text-gray-400">Loading voices…</div>}
                  {groups.map((group) => (
                    <div key={group.title}>
                      <div className={`${LABEL} mb-1`}>{group.title}</div>
                      {group.items.length === 0 && group.empty && list.status !== 'loading' && <div className="text-[11px] text-gray-500">{group.empty}</div>}
                      <div className="space-y-1">
                        {group.items.map((option) => {
                          const key = `${option.provider}:${option.id}`;
                          const selected = draftIsSelected(option);
                          const unavailable = option.status && option.status !== 'ready';
                          const hasSample = Boolean(sampleFor(option));
                          return (
                            <div
                              key={key}
                              data-testid="voice-option"
                              role="button"
                              tabIndex={0}
                              onClick={() => select(option)}
                              onKeyDown={(event) => { if (event.key === 'Enter') select(option); }}
                              className={`flex items-center gap-2 rounded border px-2 py-1.5 ${selected ? 'border-indigo-500 bg-indigo-950/50' : 'border-gray-800 bg-gray-800/40 hover:border-gray-600'} ${unavailable ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                            >
                              <button
                                type="button"
                                title={hasSample ? 'Play' : option.kind === 'preset' ? 'Generate a sample (1 Runway credit)' : 'No sample'}
                                data-testid="voice-play"
                                disabled={isBusy(`sample:${option.id}`)}
                                onClick={(event) => { event.stopPropagation(); onPlay(option); }}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-600 text-[11px] text-gray-200 hover:border-indigo-400 disabled:opacity-50"
                              >
                                {isBusy(`sample:${option.id}`) ? '…' : playing === key ? '■' : '▶'}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-semibold text-gray-100">
                                  {option.name}
                                  {option.kind === 'preset' && !hasSample && <span className="ml-1 font-normal text-[10px] text-gray-500">(sample: 1 credit)</span>}
                                </div>
                                <div className="truncate text-[10px] text-gray-400">
                                  {unavailable ? (option.status === 'processing' ? 'Processing…' : `Failed: ${option.description || ''}`) : [option.description, ...(option.labels || [])].filter(Boolean).join(' · ')}
                                </div>
                              </div>
                              {selected && <span className="text-[10px] font-semibold text-indigo-300">Selected</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            {message && <div className="text-[11px] text-amber-200">{message}</div>}
          </div>

          {/* Selected voice */}
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded border border-gray-800 bg-gray-950/40 p-3">
            <div className={LABEL}>Selected voice</div>
            <div data-testid="voice-selected" className="text-sm font-semibold text-white">{draft ? describeVoice(draft) : 'None'}</div>
            <label className="space-y-1">
              <span className={LABEL}>{VOICE_PROVIDER_LABELS[provider]} voice id</span>
              <input
                className={INPUT}
                value={draft?.provider === provider ? draft.id : ''}
                placeholder={provider === 'runway' ? 'Preset name (e.g. Maya) or custom voice id' : 'ElevenLabs voice id (e.g. JBFqnCBsd6RMkjVDRZzb)'}
                onChange={(event) => {
                  const id = event.target.value.trim();
                  if (!id) { setDraft(undefined); return; }
                  const known = list.items.find((item) => item.id === id);
                  setDraft((prev) => ({
                    ...(prev?.provider === provider ? prev : {}),
                    provider,
                    id,
                    kind: provider === 'runway' ? known?.kind || (/^[0-9a-f-]{36}$/i.test(id) ? 'custom' : 'preset') : undefined,
                    name: known?.name,
                    modelId: prev?.provider === provider ? prev.modelId : provider === 'runway' ? DEFAULT_RUNWAY_TTS_MODEL : undefined,
                  }));
                }}
              />
            </label>

            {draft?.provider === 'elevenlabs' && (
              <>
                <label className="space-y-1">
                  <span className={LABEL}>Model id</span>
                  <input className={INPUT} value={draft.modelId || ''} placeholder="Default eleven_v4" onChange={(event) => patchDraft({ modelId: event.target.value || undefined })} />
                </label>
                <label className="space-y-1">
                  <span className={LABEL}>Output format</span>
                  <input className={INPUT} value={draft.outputFormat || ''} placeholder="Default mp3_44100_128" onChange={(event) => patchDraft({ outputFormat: event.target.value || undefined })} />
                </label>
              </>
            )}

            {draft?.provider === 'runway' && (
              <>
                <label className="space-y-1">
                  <span className={LABEL}>Model</span>
                  <select className={INPUT} value={runwayModel.id} onChange={(event) => patchDraft({ modelId: event.target.value })}>
                    {RUNWAY_TTS_MODELS.map((model) => (
                      <option key={model.id} value={model.id}>{model.label}{model.maxChars ? ` · up to ${model.maxChars} characters` : ''}</option>
                    ))}
                  </select>
                </label>
                {runwayModel.settings && (
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      ['stability', 'Stability', 0, 1, 0.05],
                      ['similarityBoost', 'Similarity', 0, 1, 0.05],
                      ['style', 'Style', 0, 1, 0.05],
                      ['speed', 'Speed', 0.7, 1.2, 0.05],
                    ] as const).map(([key, label, min, max, step]) => (
                      <label key={key} className="space-y-1">
                        <span className={LABEL}>{label}{draft.settings?.[key] === undefined ? ' (default)' : `: ${draft.settings[key]}`}</span>
                        <input type="range" min={min} max={max} step={step} className="w-full" value={draft.settings?.[key] ?? (key === 'speed' ? 1 : 0.5)} onChange={(event) => patchSettings({ [key]: Number(event.target.value) })} />
                      </label>
                    ))}
                    <label className="col-span-2 space-y-1">
                      <span className={LABEL}>Language code</span>
                      <input className={INPUT} value={draft.settings?.languageCode || ''} placeholder="Automatic (e.g. en, es, pt)" onChange={(event) => patchSettings({ languageCode: event.target.value || undefined })} />
                    </label>
                    {draft.settings && (
                      <button type="button" className="col-span-2 text-left text-[10px] text-indigo-300 hover:text-indigo-200" onClick={() => patchDraft({ settings: undefined })}>Reset settings to the model defaults</button>
                    )}
                  </div>
                )}
              </>
            )}

            {draft && (
              <div className="space-y-1 border-t border-gray-800 pt-2">
                <span className={LABEL}>Try a line</span>
                <textarea className={INPUT} rows={2} value={testLine} onChange={(event) => setTestLine(event.target.value)} />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="voice-test"
                    disabled={!testLine.trim() || isBusy('test') || !hasVoiceProviderKey(draft.provider)}
                    onClick={() => { void runTest(); }}
                    className="rounded bg-gray-700 px-3 py-1 text-xs text-white hover:bg-gray-600 disabled:opacity-50"
                  >
                    {isBusy('test') ? 'Generating…' : 'Play test line'}
                  </button>
                  <span className="text-[10px] text-gray-400">
                    {draft.provider === 'runway' ? `About ${estimateRunwaySpeechCredits(testLine, draft.modelId)} Runway credit${estimateRunwaySpeechCredits(testLine, draft.modelId) === 1 ? '' : 's'}` : 'Uses your ElevenLabs characters'}
                  </span>
                </div>
                {testUrl && <audio controls src={testUrl} className="h-8 w-full" />}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-700 px-4 py-2">
          {value && (
            <button type="button" data-testid="voice-clear" className="mr-auto text-xs text-red-300 hover:text-red-200" onClick={() => { onAssign(undefined); onClose(); }}>{clearLabel}</button>
          )}
          <button type="button" className="rounded bg-gray-800 px-3 py-1.5 text-xs text-gray-200 hover:bg-gray-700" onClick={onClose}>Cancel</button>
          <button
            type="button"
            data-testid="voice-assign"
            disabled={!draft?.id}
            onClick={() => { if (draft) { onAssign(draft); onClose(); } }}
            className="rounded bg-indigo-600 px-3 py-1.5 text-xs text-white hover:bg-indigo-500 disabled:bg-gray-700 disabled:text-gray-400"
          >
            Assign voice
          </button>
        </div>
      </div>
    </div>
  );
};

export default VoicePickerModal;

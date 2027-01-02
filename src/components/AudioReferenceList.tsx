import { askToUse } from '../services/projectService';
import React, { useEffect, useRef, useState } from 'react';
import { AUDIO_REFERENCE_MAX_BYTES, cleanAudioLabel, formatClipLength, hasAudioExtension, readAudioDuration, type AudioReference, type AudioReferencePlan } from '../utils/audioReferences';

export type LibraryAudio = { id: string; name: string; url: string };

type Props = {
  clips: AudioReference[];
  onChange: (clips: AudioReference[]) => void;
  /** What this model and mode send; the others show why not. */
  plan: AudioReferencePlan;
  /** "Up to 3 clips, up to 15 s in total." or null when the model takes none. */
  limitText: string | null;
  libraryAudio: LibraryAudio[];
  /** An upload as a URL that lasts as long as it must (object URL, or a data URI to save in a project). */
  readUpload?: (file: File) => Promise<string>;
  /** The shot's own voiceover, offered as a clip. */
  voiceover?: { url: string; label: string };
  /**
   * Cast members with a Concept voice (#59): "Add Mara's voice" asks the caller for a sample (an
   * existing one, or one it may pay for after asking); null = nothing to add.
   */
  castVoices?: Array<{
    character: string;
    voiceKey: string;
    /** Absent for a speaker outside the shot's cast (#67): only their line is offered. */
    pick?: () => Promise<{ url: string; label: string } | null>;
    /** The character's own lines in the shot's script, spoken with their voice (a voiceover clip). */
    line?: { voiceKey: string; pick: () => Promise<{ url: string; label: string; line?: string } | null> };
  }>;
  /** A Send checkbox per clip (Filming); without it a clip is sent or removed. */
  sendToggle?: boolean;
  testIdPrefix: string;
};

const newId = () => `audio-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** What each clip is, shown on its row. */
const AUDIO_KIND_LABEL: Record<AudioReference['source'], string> = { voice: 'Voice sample', voiceover: 'Voiceover', upload: 'Upload', library: 'Library' };

/** Reference audio clips for Runway (#58): add, listen, tick, remove, with the reason a clip is not sent. */
export const AudioReferenceList: React.FC<Props> = ({ clips, onChange, plan, limitText, libraryAudio, readUpload, voiceover, castVoices, sendToggle, testIdPrefix }) => {
  const fileInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The list as the user last changed it: two adds in a row must not drop the first.
  const latest = useRef(clips);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  latest.current = clips;

  const add = async (url: string, label: string, source: AudioReference['source'], extra: Pick<AudioReference, 'character' | 'voiceKey' | 'line'> = {}) => {
    // Ticks and the review go by URL: the same sound twice (two characters sharing one voice) is refused.
    const same = latest.current.find((clip) => clip.url === url);
    if (same) {
      setError(same.source === 'voice' && source === 'voice' && same.character !== extra?.character
        ? `${cleanAudioLabel(extra?.character || '')} uses the same voice as ${same.character}; that clip is already in the list.`
        : `${cleanAudioLabel(label)} is already in the list.`);
      return;
    }
    setAdding(true);
    setError(null);
    try {
      // A Library or voiceover file too large for Runway is refused now, not when filming.
      if (source !== 'upload') {
        const bytes = await fetch(url).then((response) => response.blob()).then((blob) => blob.size).catch(() => 0);
        if (bytes > AUDIO_REFERENCE_MAX_BYTES) {
          setError(`${cleanAudioLabel(label)} is ${(bytes / 1_048_576).toFixed(1)} MB; Runway takes audio clips up to about 3.9 MB.`);
          return;
        }
      }
      const durationSecs = await readAudioDuration(url);
      // Its length decides what Runway takes: a file that does not play as audio is not added.
      if (!Number.isFinite(durationSecs) || durationSecs <= 0) {
        if (source === 'upload' && !readUpload && url.startsWith('blob:')) URL.revokeObjectURL(url);
        setError(`${cleanAudioLabel(label)} could not be read as audio, so it was not added.`);
        return;
      }
      if (!mounted.current) return; // The window closed (or another shot or project opened) meanwhile.
      const character = extra?.character ? cleanAudioLabel(extra.character).slice(0, 100) : undefined;
      onChange([...latest.current, { id: newId(), url, label: cleanAudioLabel(label), durationSecs, source, ...extra, ...(character ? { character } : {}) }]);
    } finally {
      setAdding(false);
    }
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    // Windows often gives .m4a, .ogg or .flac no audio type: the extension says it is audio.
    if (!file.type.startsWith('audio/') && !hasAudioExtension(file.name)) {
      setError(`${file.name} is not an audio file.`);
      return;
    }
    if (file.size > AUDIO_REFERENCE_MAX_BYTES) {
      setError(`${file.name} is ${(file.size / 1_048_576).toFixed(1)} MB; Runway takes audio clips up to about 3.9 MB. Trim or compress it first.`);
      return;
    }
    let url: string;
    try {
      url = readUpload ? await readUpload(file) : URL.createObjectURL(file);
    } catch {
      setError(`${file.name} could not be read.`);
      return;
    }
    await add(url, file.name, 'upload');
  };
  const update = (id: string, patch: Partial<AudioReference>) => onChange(latest.current.map((clip) => (clip.id === id ? { ...clip, ...patch } : clip)));
  const sentIds = new Set(plan.sent.map((clip) => clip.id));
  const unusedLibrary = libraryAudio.filter((item) => !clips.some((clip) => clip.url === item.url));

  return (
    <div className="space-y-2" data-testid={`${testIdPrefix}`}>
      <p className="text-[11px] text-gray-500">
        Reference audio: voice, dialogue or sound for the video to follow, sent as audio references to the models that take it (Runway in References mode, Seedance Omni).
        {castVoices?.length ? " A character's voice sample tells the model how that character sounds (cut to its first 6 s; not the dialogue). A character's line from the script is their dialogue in this shot, acted with their voice (you check the delivery before paying), for the video to lip-sync." : ''}
        {limitText ? ` ${limitText}` : ''}
      </p>
      {clips.length > 0 && (
        <ul className="space-y-2">
          {clips.map((clip) => {
            const note = clip.enabled === false ? 'Not sent: unticked.' : plan.notSent[clip.id];
            return (
              <li key={clip.id} className="rounded border border-gray-700 p-2 text-xs" data-testid={`${testIdPrefix}.clip`}>
                <div className="flex items-center gap-2">
                  {sendToggle && (
                    <input type="checkbox" checked={clip.enabled !== false} aria-label={`Send ${clip.label}`}
                      onChange={(event) => update(clip.id, { enabled: event.target.checked })} />
                  )}
                  <span className="shrink-0 whitespace-nowrap rounded bg-gray-700 px-1 text-[9px] uppercase tracking-wide text-gray-300" data-testid={`${testIdPrefix}.kind`}>{clip.source === 'voiceover' && clip.character ? 'Script line' : AUDIO_KIND_LABEL[clip.source] || 'Audio'}</span>
                  <span className="min-w-0 flex-1 truncate text-gray-200" title={clip.label}>{clip.label}</span>
                  <span className="text-[10px] text-gray-400">{formatClipLength(clip.durationSecs)}</span>
                  <button type="button" className="text-[10px] text-red-300 hover:text-red-200" aria-label={`Remove ${clip.label}`}
                    onClick={() => {
                      // Only an object URL this list made for an upload is its own to free (Library ones are shared).
                      if (clip.source === 'upload' && !readUpload && clip.url.startsWith('blob:')) URL.revokeObjectURL(clip.url);
                      onChange(latest.current.filter((entry) => entry.id !== clip.id));
                    }}>Remove</button>
                </div>
                <audio controls preload="none" src={clip.url} className="mt-1 h-8 w-full" />
                <p className={`mt-1 text-[10px] ${sentIds.has(clip.id) ? 'text-emerald-300' : 'text-amber-300'}`} data-testid={`${testIdPrefix}.note`}>
                  {sentIds.has(clip.id) ? `Sent as audio ${plan.sent.findIndex((entry) => entry.id === clip.id) + 1}.` : note || 'Not sent.'}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={adding} onClick={() => fileInput.current?.click()} data-testid={`${testIdPrefix}.upload`}
          className="rounded bg-gray-700 px-2 py-1 text-[11px] text-gray-100 hover:bg-gray-600 disabled:opacity-50">Upload audio</button>
        <input ref={fileInput} type="file" accept="audio/*" className="hidden" data-testid={`${testIdPrefix}.file`}
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void onFile(file); }} />
        {unusedLibrary.length > 0 && (
          <select value="" disabled={adding} aria-label="Add audio from the Library" data-testid={`${testIdPrefix}.library`}
            className="rounded border border-gray-700 bg-gray-800 px-2 py-1 text-[11px] text-gray-200"
            onChange={(event) => { const item = unusedLibrary.find((entry) => entry.id === event.target.value); if (item && askToUse(item.url)) void add(item.url, item.name, 'library'); }}>
            <option value="">From library…</option>
            {unusedLibrary.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        )}
        {voiceover && !clips.some((clip) => clip.url === voiceover.url) && (
          <button type="button" disabled={adding} onClick={() => void add(voiceover.url, voiceover.label, 'voiceover')} data-testid={`${testIdPrefix}.voiceover`}
            className="rounded bg-gray-700 px-2 py-1 text-[11px] text-gray-100 hover:bg-gray-600 disabled:opacity-50">Add the shot's voiceover</button>
        )}
        {(castVoices || []).flatMap((voice) => [
          ...(voice.line && !clips.some((clip) => clip.character === voice.character && clip.voiceKey === voice.line!.voiceKey)
            ? [{ key: `${voice.character}-line`, text: `Add ${voice.character}'s line from the script`, testId: `${testIdPrefix}.cast-line`, voiceKey: voice.line.voiceKey, pick: voice.line.pick, source: 'voiceover' as const, voice }]
            : []),
          // Once the character's own line is listed (ticked), a separate voice sample would only use up the audio limit.
          ...(voice.pick && !clips.some((clip) => clip.character === voice.character && (clip.voiceKey === voice.voiceKey || (clip.source === 'voiceover' && clip.enabled !== false)))
            ? [{ key: `${voice.character}-voice`, text: `Add ${voice.character}'s voice sample`, testId: `${testIdPrefix}.cast-voice`, voiceKey: voice.voiceKey, pick: voice.pick, source: 'voice' as const, voice }]
            : []),
        ]).map((entry) => (
          <button key={entry.key} type="button" disabled={adding} data-testid={entry.testId}
            className="rounded bg-gray-700 px-2 py-1 text-[11px] text-gray-100 hover:bg-gray-600 disabled:opacity-50"
            onClick={async () => {
              setAdding(true);
              setError(null);
              let picked: { url: string; label: string; line?: string } | null = null;
              try {
                picked = await entry.pick();
              } catch (problem) {
                if (mounted.current) setError(`Nothing added for ${entry.voice.character}: ${problem instanceof Error ? problem.message : String(problem)}`);
              }
              // Stays busy until the clip is in the list, so a second click can't start another paid call.
              if (picked && mounted.current) await add(picked.url, picked.label, entry.source, { character: entry.voice.character, voiceKey: entry.voiceKey, ...(picked.line ? { line: picked.line } : {}) });
              if (mounted.current) setAdding(false);
            }}>{entry.text}</button>
        ))}
        {adding && <span className="text-[10px] text-gray-400">Working…</span>}
      </div>
      {error && <p className="text-[10px] text-amber-300" role="status">{error}</p>}
    </div>
  );
};

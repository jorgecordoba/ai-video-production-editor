/**
 * Filming → Advanced: a floating window with everything one shot sends to the video model,
 * prefilled from the project (toolbar model and settings, Concept references, frames, prompts).
 * Changes are stored on the shot (filmingOverride, filmingReferences) and only differences from
 * the project defaults are kept. The Final prompt is read-only and mirrors what Filming sends.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PromptRefiner, VideoPromptHints } from './PromptRefiner';
import type { ShotPrompt } from '../../types';
import {
  filmingModelFlags,
  filmingSettingControls,
  mergeFilmingSettings,
  pruneFilmingOverride,
  type FilmingModelSettings,
  type FilmingSettingControl,
} from '../../utils/filmingShotSettings';
import {
  FILMING_REFERENCE_ROLES,
  purposeForReference,
  type FilmingReferenceRole,
  type LabelledFilmingImage,
  type ShotFilmingReference,
} from '../../utils/filmingShotReferences';
import { shownRunwayAspectRatio, shownRunwayResolution } from '../../services/runwayVideoOptions';
import { GEMINI_OMNI_FLASH_MODEL, geminiOmniShotAudioWarning } from '../../services/geminiOmniVideo';
import { groupVideoModels, type VideoHostEnv } from '../../utils/videoModelHosts';
import { useModelTogglesVersion } from '../useModelTogglesVersion';

export type { LibraryImage } from '../../utils/libraryImages';
import type { LibraryImage } from '../../utils/libraryImages';
import { LibraryImagePicker } from '../LibraryImagePicker';
import { AudioReferenceList, type LibraryAudio } from '../AudioReferenceList';
import { filmingAudioLimitText, filmingModelTakesAudio, planShotAudioReferences } from '../../utils/audioReferences';

type Props = {
  shot: ShotPrompt;
  shotLabel: string;
  globalSettings: FilmingModelSettings;
  modelOptions: Array<{ id: string; label: string; provider: string }>;
  /** Groups the models by the provider that runs them and hides providers without a key. */
  getModelEnv?: () => VideoHostEnv;
  durationConfig: (model: string) => { supported: boolean; options: number[]; fallback: number };
  runwayResolutions: (model: string) => string[];
  /** The automatic reference list (Concept, Context and Burst references) for this shot. */
  autoReferences: ShotFilmingReference[];
  cameraPresets: Array<{ id: string; label: string }>;
  /** Concept images and the project's media library, for "Library" pickers. */
  libraryImages: LibraryImage[];
  /** Audio in the project's Library, for reference audio (#58). */
  libraryAudio?: LibraryAudio[];
  /** The shot's cast members with a Concept voice, to add as voice samples (#59). */
  castVoices?: React.ComponentProps<typeof AudioReferenceList>['castVoices'];
  /** Final prompt and the labelled images, computed by Filming for the current shot state. */
  preview: { prompt: string; images: LabelledFilmingImage[] };
  /** Notes about what is added only at film time (continuity anchors, Gemini references). */
  previewNotes: string[];
  canFilm: boolean;
  /** Why Film / Re-Film is disabled and what to do (#27); shown next to the button. */
  filmBlockedReason?: string;
  /** Discard the shown take (#27); asks first. */
  onDiscardTake?: () => void;
  /** Delete the whole shot (asks first; #42). */
  onDeleteShot?: () => void;
  onChange: (patch: Partial<ShotPrompt>) => void;
  onCameraPreset: (presetId: string) => void;
  onGenerateMotionPrompt?: () => void;
  /** "Refine with AI": a proposal for the video or frame prompt (nothing is saved until Accept). */
  onRefinePrompt?: (kind: 'video' | 'frame', instruction: string) => Promise<string>;
  /** Cast size, dialogue and duration for the video prompt hints. */
  promptHintContext?: { hasDialogue?: boolean; characters?: number; durationSeconds?: number; dialogueLines?: string[] };
  onFilm: () => void;
  /** The shown take is a Runway Seedance draft: its state and the upscale action. */
  draft?: { state: 'ready' | 'upscaling' | 'upscaled' | 'expired'; onUpscale: () => void };
  /** The voice the shot's voiceover is generated with ("Maya · Runway preset"). */
  voiceLabel?: string;
  onClose: () => void;
};

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error || new Error('Could not read the file.'));
  reader.readAsDataURL(file);
});

const pickFile = (accept: string) => new Promise<File | null>((resolve) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = () => resolve(input.files?.[0] || null);
  input.click();
});

const SECTION = 'rounded-lg border border-gray-700/70 bg-gray-900/60 p-3 space-y-2';
const LABEL = 'text-[10px] uppercase tracking-wider text-gray-500';
const INPUT = 'w-full bg-gray-950 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500';
const LINK = 'text-[10px] font-semibold text-indigo-300 hover:text-indigo-200 disabled:text-gray-600';

/** Grid of library images (the shared picker, with search); picking one calls onPick. */
const LibraryPicker: React.FC<{ images: LibraryImage[]; onPick: (image: LibraryImage) => void; onClose: () => void }> = ({ images, onPick, onClose }) => (
  <LibraryImagePicker images={images} onPick={onPick} onClose={onClose} emptyText="No images in Concept or the media library yet." testId="filming-library-picker" />
);

/** One image slot (start frame, end frame): preview, upload, library, clear. */
const FrameSlot: React.FC<{
  title: string;
  url?: string;
  note?: string;
  /** False when the image is the storyboard frame, which is not cleared from here. */
  clearable?: boolean;
  libraryImages: LibraryImage[];
  onSet: (url: string | undefined) => void;
}> = ({ title, url, note, clearable = true, libraryImages, onSet }) => {
  const [picking, setPicking] = useState(false);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-gray-400">{title}</span>
        <span className="flex gap-2">
          <button type="button" className={LINK} onClick={async () => { const file = await pickFile('image/*'); if (file) onSet(await readAsDataUrl(file)); }}>Upload</button>
          <button type="button" className={LINK} onClick={() => setPicking((value) => !value)}>Library</button>
          {url && clearable && <button type="button" className="text-[10px] text-gray-400 hover:text-gray-200" onClick={() => onSet(undefined)}>Clear</button>}
        </span>
      </div>
      {url
        ? <img src={url} alt={title} className="h-24 w-full rounded border border-gray-700 object-cover" />
        : <div className="h-24 w-full rounded border border-dashed border-gray-700 text-[10px] text-gray-500 flex items-center justify-center">No {title.toLowerCase()}</div>}
      {note && <div className="text-[10px] text-amber-300/80">{note}</div>}
      {picking && <LibraryPicker images={libraryImages} onClose={() => setPicking(false)} onPick={(image) => { onSet(image.url); setPicking(false); }} />}
    </div>
  );
};

const SettingControl: React.FC<{ control: FilmingSettingControl; value: unknown; overridden: boolean; onChange: (value: unknown) => void }> = ({ control, value, overridden, onChange }) => {
  const label = (
    <span className={`${LABEL} flex items-center gap-1`}>
      {control.label}
      {overridden && <span className="text-indigo-300 normal-case tracking-normal">· this shot</span>}
    </span>
  );
  if (control.type === 'toggle') {
    return (
      <label className="flex items-center gap-2 text-xs text-gray-200">
        <input type="checkbox" checked={Boolean(value)} onChange={(event) => onChange(event.target.checked)} />
        {label}
      </label>
    );
  }
  if (control.type === 'select') {
    return (
      <label className="block space-y-1">
        {label}
        <select className={INPUT} value={String(value ?? '')} onChange={(event) => {
          const option = control.options.find((item) => String(item.value) === event.target.value);
          onChange(option ? option.value : event.target.value);
        }}>
          {control.options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
        </select>
      </label>
    );
  }
  if (control.type === 'number') {
    return (
      <label className="block space-y-1">
        {label}
        <input type="number" className={INPUT} min={control.min} max={control.max} step={control.step} value={Number(value ?? 0)} onChange={(event) => onChange(Number(event.target.value))} />
      </label>
    );
  }
  return (
    <label className="block space-y-1">
      {label}
      {control.multiline
        ? <textarea className={INPUT} rows={2} value={String(value ?? '')} placeholder={control.placeholder} onChange={(event) => onChange(event.target.value)} />
        : <input className={INPUT} value={String(value ?? '')} placeholder={control.placeholder} onChange={(event) => onChange(event.target.value)} />}
    </label>
  );
};

export const ShotAdvancedWindow: React.FC<Props> = (props) => {
  const { shot, globalSettings } = props;
  const settings = mergeFilmingSettings(globalSettings, shot.filmingOverride);
  const flags = filmingModelFlags(settings.videoModel, settings);
  const omniAudioWarning = settings.videoModel === GEMINI_OMNI_FLASH_MODEL ? geminiOmniShotAudioWarning(shot) : null;
  const controls = filmingSettingControls(settings.videoModel, props.runwayResolutions(settings.videoModel));
  const duration = props.durationConfig(settings.videoModel);
  const references = shot.filmingReferences ?? props.autoReferences;
  const customReferences = Boolean(shot.filmingReferences);
  useModelTogglesVersion(); // the model list follows Settings → Models while the window is open
  const [position, setPosition] = useState(() => ({ x: Math.max(16, window.innerWidth - 760), y: 64 }));
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // A narrower browser window must not leave this one outside of the page.
  useEffect(() => {
    const keepInside = () => setPosition((at) => {
      const x = Math.max(8, Math.min(at.x, window.innerWidth - (box.current?.offsetWidth ?? 0) - 8));
      const y = Math.max(8, Math.min(at.y, window.innerHeight - (box.current?.offsetHeight ?? 0) - 8));
      return x === at.x && y === at.y ? at : { x, y };
    });
    keepInside();
    window.addEventListener('resize', keepInside);
    return () => window.removeEventListener('resize', keepInside);
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!drag.current) return;
      setPosition({
        x: Math.min(Math.max(0, event.clientX - drag.current.dx), window.innerWidth - 120),
        y: Math.min(Math.max(0, event.clientY - drag.current.dy), window.innerHeight - 60),
      });
    };
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, []);

  useEffect(() => {
    // An Escape already handled inside the window (the Refine with AI box) does not close it.
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) props.onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose]);

  const setOverride = (patch: Partial<FilmingModelSettings>) => {
    const next = { ...(shot.filmingOverride || {}), ...patch };
    (Object.keys(patch) as Array<keyof FilmingModelSettings>).forEach((key) => { if (patch[key] === undefined) delete next[key]; });
    props.onChange({ filmingOverride: pruneFilmingOverride(globalSettings, next) });
  };
  const setReferences = (next: ShotFilmingReference[]) => props.onChange({ filmingReferences: next });
  const updateReference = (id: string, patch: Partial<ShotFilmingReference>) =>
    setReferences(references.map((ref) => (ref.id === id ? { ...ref, ...patch } : ref)));
  const addReference = (url: string, label: string, source: ShotFilmingReference['source']) =>
    setReferences([...references, { id: `${source}-${Date.now()}`, url, label, role: 'other', source }]);

  const sentUrls = new Set(props.preview.images.map((image) => image.url));
  const modelLabel = props.modelOptions.find((option) => option.id === settings.videoModel)?.label || settings.videoModel;
  const modelEnv = props.getModelEnv ? props.getModelEnv() : null;
  // groupVideoModels also knows when Auto has nothing to pick from.
  const projectModelProblem = modelEnv ? groupVideoModels(props.modelOptions, globalSettings.videoModel, modelEnv).selectedUnavailable?.reason || null : null;
  // Without an env (tests, other hosts) every model is listed, grouped by its display provider.
  const modelGroups = modelEnv
    ? groupVideoModels(props.modelOptions, shot.filmingOverride?.videoModel, modelEnv)
    : {
      selectedUnavailable: null,
      groups: Array.from(new Set(props.modelOptions.map((option) => option.provider))).map((provider) => ({
        host: provider,
        label: provider,
        options: props.modelOptions.filter((option) => option.provider === provider),
      })),
    };
  const projectModelLabel = props.modelOptions.find((option) => option.id === globalSettings.videoModel)?.label || globalSettings.videoModel;
  const usesMotionReference = Boolean(flags.followsVideo);
  // End frame alone (Runway Seedance 2.x/2.5, HappyWan): the start frame stays on the shot but is not sent.
  // A Burst Frame prompt sends its own frames, so the option does not apply then (as in Filming).
  const hasBurstPrompt = Boolean(shot.burstFrame?.prompt?.trim());
  const endFrameOnly = Boolean(shot.filmingEndFrameOnly === true && shot.endFrameUrl && flags.filmsFromEndFrameAlone && !hasBurstPrompt);
  const startFrameUrl = shot.startFrameUrl || shot.imageUrl;

  // Rendered on <body>: inside the shot card it sat under the sticky Principal Photography bar.
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={`Advanced filming settings for shot ${props.shotLabel}`}
      data-testid="shot-advanced-window"
      className="studio-workspace fixed z-[200] w-[min(740px,calc(100vw-16px))] max-h-[88vh] flex flex-col rounded-xl border border-indigo-500/40 bg-[var(--app-bg)] shadow-2xl shadow-black/60"
      style={{ left: position.x, top: position.y }}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-2 border-b border-gray-700 cursor-move select-none"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          drag.current = { dx: event.clientX - position.x, dy: event.clientY - position.y };
        }}
      >
        <div>
          <div className="text-sm font-bold text-white">Shot {props.shotLabel} · Advanced</div>
          <div className="text-[10px] text-gray-400">{modelLabel}{shot.filmingOverride?.videoModel ? ' (this shot)' : ' (project model)'}</div>
        </div>
        <button type="button" aria-label="Close" className="text-gray-400 hover:text-white text-lg leading-none px-2" onClick={props.onClose}>×</button>
      </div>

      <div className="overflow-y-auto p-4 space-y-3">
        {/* Model */}
        <section className={SECTION}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className={LABEL}>Video model</span>
              <select className={INPUT} data-testid="advanced-model" value={shot.filmingOverride?.videoModel || ''} onChange={(event) => setOverride({ videoModel: event.target.value || undefined })}>
                <option value="">Project model ({projectModelLabel}){projectModelProblem ? ` · ${projectModelProblem}` : ''}</option>
                {modelGroups.selectedUnavailable && (
                  <optgroup label="Selected, cannot run">
                    <option value={modelGroups.selectedUnavailable.option.id}>{modelGroups.selectedUnavailable.option.label} ({modelGroups.selectedUnavailable.reason})</option>
                  </optgroup>
                )}
                {modelGroups.groups.map((group) => (
                  <optgroup key={group.host} label={group.label}>
                    {group.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className={LABEL}>Duration {shot.filmingOverride?.durationSeconds !== undefined && <span className="text-indigo-300 normal-case tracking-normal">· this shot</span>}</span>
              {duration.supported ? (
                <select className={INPUT} value={String(settings.durationSeconds)} onChange={(event) => setOverride({ durationSeconds: Number(event.target.value) })}>
                  {!duration.options.includes(settings.durationSeconds) && <option value={String(settings.durationSeconds)}>{settings.durationSeconds} s (snaps to {duration.options.reduce((best, value) => (Math.abs(value - settings.durationSeconds) < Math.abs(best - settings.durationSeconds) ? value : best), duration.options[0])} s)</option>}
                  {duration.options.map((seconds) => <option key={seconds} value={seconds}>{seconds} s</option>)}
                </select>
              ) : <div className="text-xs text-gray-400 py-2">Fixed by the model ({duration.fallback} s)</div>}
            </label>
          </div>
          {controls.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {controls.map((control) => (
                <SettingControl key={control.key} control={control} value={control.key === 'runwayResolution' ? shownRunwayResolution(settings.videoModel, String(settings.runwayResolution)) : control.key === 'runwayAspectRatio' ? shownRunwayAspectRatio(settings.videoModel, String(settings.runwayAspectRatio)) : settings[control.key]} overridden={shot.filmingOverride?.[control.key] !== undefined}
                  onChange={(value) => setOverride({ [control.key]: value } as Partial<FilmingModelSettings>)} />
              ))}
            </div>
          )}
          {shot.filmingOverride && (
            <button type="button" className={LINK} onClick={() => props.onChange({ filmingOverride: undefined })}>Use the project model and settings</button>
          )}
        </section>

        {/* Prompts */}
        <section className={SECTION}>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={LABEL}>Frame prompt (storyboard image)</span>
              {props.onRefinePrompt && (
                <PromptRefiner testId="advanced-frame-refine" current={shot.prompt || ''} onRefine={(instruction) => props.onRefinePrompt!('frame', instruction)}
                  onAccept={(text) => props.onChange({ prompt: text, continuityRefinedPrompt: undefined, continuityRefinementSummary: undefined, continuityRefinementPasses: undefined, continuityReview: undefined })} />
              )}
            </div>
            <textarea className={`${INPUT} font-mono text-indigo-200`} rows={2} data-testid="advanced-frame-prompt" value={shot.prompt}
              onChange={(event) => props.onChange({ prompt: event.target.value, continuityRefinedPrompt: undefined, continuityRefinementSummary: undefined, continuityRefinementPasses: undefined, continuityReview: undefined })} />
            <div className="text-[10px] text-gray-500">Generates the storyboard image. Not sent to the video model; Generate reads it when writing the video prompt.</div>
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={LABEL}>Video prompt</span>
              <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
                {props.onRefinePrompt && (
                  <PromptRefiner testId="advanced-video-refine" current={shot.motionPrompt || ''} onRefine={(instruction) => props.onRefinePrompt!('video', instruction)}
                    onAccept={(text) => props.onChange({ motionPrompt: text, filmingContinuityRefinedPrompt: undefined, filmingContinuityRefinementSummary: undefined, filmingContinuityRefinementPasses: undefined, continuityReview: undefined })} />
                )}
                {props.onGenerateMotionPrompt && (
                  <button type="button" className={LINK} disabled={shot.motionPromptIsGenerating} onClick={props.onGenerateMotionPrompt}>
                    {shot.motionPromptIsGenerating ? 'Generating…' : shot.motionPrompt ? 'Regenerate' : 'Generate'}
                  </button>
                )}
              </div>
            </div>
            <textarea className={INPUT} rows={4} data-testid="advanced-motion-prompt" value={shot.motionPrompt || ''} placeholder="Written automatically when you film; Generate writes it now."
              onChange={(event) => props.onChange({ motionPrompt: event.target.value, filmingContinuityRefinedPrompt: undefined, filmingContinuityRefinementSummary: undefined, filmingContinuityRefinementPasses: undefined, continuityReview: undefined })} />
            <div className="text-[10px] text-gray-500">What the video model reads. Filming adds the camera move, style and framing (see Final prompt below); your text is not changed.</div>
            <VideoPromptHints prompt={shot.motionPrompt || ''} context={props.promptHintContext} testId="advanced-video-hints" />
            {shot.filmingContinuityRefinedPrompt && <div className="text-[10px] text-fuchsia-300">A continuity rewrite of this prompt is in use (see Final prompt); editing the video prompt clears it.</div>}
          </div>
          <label className="block space-y-1">
            <span className={LABEL}>Camera movement preset</span>
            <select className={INPUT} value={shot.cameraMovementPreset || 'none'} onChange={(event) => props.onCameraPreset(event.target.value)}>
              {props.cameraPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
            </select>
          </label>
          {shot.burstFrame?.prompt?.trim() && <div className="text-[10px] text-amber-300">This shot has a Burst Frame prompt: Filming sends it verbatim instead of the video prompt.</div>}
        </section>

        {/* Frames */}
        <section className={SECTION}>
          <div className="flex items-center justify-between">
            <span className={LABEL}>Frames</span>
            {flags.isTextOnlyVideoModel && <span className="text-[10px] text-gray-500">Text-only model: frames are not sent</span>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FrameSlot title="Start frame" url={startFrameUrl} clearable={Boolean(shot.startFrameUrl)} libraryImages={props.libraryImages}
              note={endFrameOnly ? 'Not sent: this shot films from its end frame alone.' : !flags.isTextOnlyVideoModel && !flags.usesStartFrame && startFrameUrl ? 'References mode: sent as Image 1, not as a keyframe.' : shot.startFrameUrl ? undefined : shot.imageUrl ? 'Storyboard frame' : undefined}
              onSet={(url) => props.onChange({ startFrameUrl: url, edgeAges: shot.endFrameUrl ? shot.edgeAges : undefined })} />
            <FrameSlot title="End frame" url={shot.endFrameUrl} libraryImages={props.libraryImages}
              note={shot.endFrameUrl && !flags.usesEndFrame ? 'This model or mode does not send an end frame.'
                : shot.endFrameUrl && settings.videoModel === GEMINI_OMNI_FLASH_MODEL && !startFrameUrl ? 'Not sent: Gemini Omni Flash takes an end frame only with a start frame.' : undefined}
              onSet={(url) => props.onChange({ endFrameUrl: url, edgeAges: shot.startFrameUrl ? shot.edgeAges : undefined })} />
          </div>
          {flags.filmsFromEndFrameAlone && (
            <label className="flex items-start gap-2 text-[11px] text-gray-300" data-testid="advanced.end-frame-only"
              title="The video ends on the end frame and starts wherever the model chooses. Your start frame and storyboard image stay on the shot.">
              <input type="checkbox" className="mt-0.5" checked={shot.filmingEndFrameOnly === true} disabled={!shot.endFrameUrl || hasBurstPrompt}
                onChange={(event) => props.onChange({ filmingEndFrameOnly: event.target.checked || undefined })} />
              <span>
                No start frame: film from the end frame alone
                {!shot.endFrameUrl && <span className="block text-[10px] text-gray-500">Set an end frame first.</span>}
                {shot.endFrameUrl && hasBurstPrompt && <span className="block text-[10px] text-gray-500">Not used while the shot has a Burst Frame prompt (Burst sends its own frames).</span>}
              </span>
            </label>
          )}
          {usesMotionReference && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-gray-400">Motion / reference video</span>
                <span className="flex gap-2">
                  <button type="button" className={LINK} onClick={async () => { const file = await pickFile('video/*'); if (file) props.onChange({ motionReferenceUrl: URL.createObjectURL(file) }); }}>Upload</button>
                  {shot.motionReferenceUrl && <button type="button" className="text-[10px] text-gray-400 hover:text-gray-200" onClick={() => props.onChange({ motionReferenceUrl: undefined })}>Clear</button>}
                </span>
              </div>
              {shot.motionReferenceUrl && <video src={shot.motionReferenceUrl} controls className="h-24 w-full rounded border border-gray-700 object-cover" />}
            </div>
          )}
        </section>

        {/* References */}
        <section className={SECTION}>
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL}>Reference images {customReferences ? '(edited for this shot)' : '(from Concept and Context)'}</span>
            <span className="flex gap-2">
              <button type="button" className={LINK} onClick={async () => { const file = await pickFile('image/*'); if (file) addReference(await readAsDataUrl(file), file.name.replace(/\.[^.]+$/, ''), 'upload'); }}>Upload</button>
              <button type="button" className={LINK} onClick={() => setPickingFor(pickingFor === 'add' ? null : 'add')}>Add from library</button>
              {customReferences && <button type="button" className="text-[10px] text-gray-400 hover:text-gray-200" onClick={() => props.onChange({ filmingReferences: undefined })}>Reset to automatic</button>}
            </span>
          </div>
          <div className="text-[10px] text-gray-400">
            {flags.referenceImageLimit > 0
              ? `${modelLabel} takes up to ${flags.referenceImageLimit} reference images${flags.runwayChoosesImageMode ? ' in references mode' : ''}${settings.videoModel === GEMINI_OMNI_FLASH_MODEL ? ', the start and end frames included' : ''}. The label and purpose tell the model what each image is for.`
              : flags.runwayChoosesImageMode
                ? 'Keyframes mode: references are not sent. Switch Images to References above to send them.'
                : `${modelLabel} does not take separate reference images; the list is kept for models that do.`}
          </div>
          {pickingFor === 'add' && <LibraryPicker images={props.libraryImages} onClose={() => setPickingFor(null)} onPick={(image) => { addReference(image.url, image.label, 'library'); setPickingFor(null); }} />}
          {references.length === 0 && <div className="text-[10px] text-gray-500">No references: add cast, locations or props in Concept, or upload here.</div>}
          <div className="space-y-2">
            {references.map((ref) => {
              const sentIndex = props.preview.images.findIndex((image) => image.url === ref.url);
              return (
                <div key={ref.id} data-testid="advanced-reference" className={`flex gap-2 rounded border p-2 ${ref.enabled === false ? 'border-gray-800 opacity-60' : 'border-gray-700'}`}>
                  <img src={ref.url} alt={ref.label} className="h-16 w-16 flex-shrink-0 rounded object-cover border border-gray-700" />
                  <div className="flex-grow space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <input type="checkbox" aria-label={`Send ${ref.label}`} checked={ref.enabled !== false} onChange={(event) => updateReference(ref.id, { enabled: event.target.checked })} />
                      <input className={`${INPUT} py-1`} value={ref.label} aria-label="Label" onChange={(event) => updateReference(ref.id, { label: event.target.value })} />
                      <select className={`${INPUT} py-1 w-32`} value={ref.role} aria-label="Role" onChange={(event) => updateReference(ref.id, { role: event.target.value as FilmingReferenceRole })}>
                        {FILMING_REFERENCE_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                      </select>
                    </div>
                    <input className={`${INPUT} py-1`} value={ref.purpose ?? ''} placeholder={purposeForReference({ role: ref.role })} aria-label="Purpose" onChange={(event) => updateReference(ref.id, { purpose: event.target.value || undefined })} />
                    <div className="flex items-center gap-3 text-[10px]">
                      <span className="text-gray-500">{ref.source}</span>
                      {sentIndex >= 0 ? <span className="text-emerald-300">sent as Image {sentIndex + 1}</span> : ref.enabled !== false && flags.referenceImageLimit > 0 && <span className="text-amber-300">over the limit, not sent</span>}
                      <button type="button" className={LINK} onClick={async () => { const file = await pickFile('image/*'); if (file) updateReference(ref.id, { url: await readAsDataUrl(file), source: 'upload' }); }}>Replace</button>
                      <button type="button" className={LINK} onClick={() => setPickingFor(pickingFor === ref.id ? null : ref.id)}>Library</button>
                      <button type="button" className="text-gray-400 hover:text-red-300" onClick={() => setReferences(references.filter((item) => item.id !== ref.id))}>Remove</button>
                    </div>
                    {pickingFor === ref.id && <LibraryPicker images={props.libraryImages} onClose={() => setPickingFor(null)} onPick={(image) => { updateReference(ref.id, { url: image.url, source: 'library' }); setPickingFor(null); }} />}
                  </div>
                </div>
              );
            })}
          </div>
          {sentUrls.size > 0 && props.preview.images[0]?.isStartFrame && <div className="text-[10px] text-gray-400">Image 1 is the start frame.</div>}
        </section>

        {omniAudioWarning && <div role="alert" className="rounded border border-amber-400/60 p-2 text-[11px] text-amber-300" data-testid="shot-advanced.omni-audio-warning">{omniAudioWarning}</div>}

        {/* Reference audio (Runway, #58) */}
        {(filmingAudioLimitText(settings.videoModel) || (shot.filmingAudioReferences?.length || 0) > 0) && (
          <section className={SECTION} data-testid="shot-advanced.reference-audio">
            <span className={LABEL}>Reference audio</span>
            <AudioReferenceList
              clips={shot.filmingAudioReferences || []}
              onChange={(next) => props.onChange({ filmingAudioReferences: next.length ? next : undefined })}
              plan={planShotAudioReferences(shot.burstFrame?.prompt?.trim() ? [] : shot.filmingAudioReferences, settings.videoModel, settings.runwayImageMode,
                // Before a video prompt exists the preview lists no images: count what would be sent.
                props.preview.images.length || (references.filter((ref) => ref.enabled !== false).length + (shot.startFrameUrl || shot.imageUrl ? 1 : 0)))}
              limitText={filmingAudioLimitText(settings.videoModel)}
              libraryAudio={props.libraryAudio || []}
              readUpload={readAsDataUrl}
              voiceover={shot.voiceoverUrl ? { url: shot.voiceoverUrl, label: `Voiceover · Shot ${props.shotLabel}` } : undefined}
              castVoices={props.castVoices}
              sendToggle
              testIdPrefix="shot-advanced.reference-audio"
            />
          </section>
        )}

        {/* Voiceover */}
        {(shot.voiceoverUrl || flags.requiresShotAudio) && (
          <section className={SECTION}>
            <span className={LABEL}>Voiceover{props.voiceLabel ? ` · ${props.voiceLabel}` : ''}</span>
            {shot.voiceoverUrl ? <audio src={shot.voiceoverUrl} controls className="w-full h-8" /> : <div className="text-[10px] text-red-300">This model needs the shot's voiceover; add it in Voice.</div>}
            <div className="text-[10px] text-gray-400">{!flags.supportsAudioDrivenFilmingModel ? 'Not sent to this model.'
              : filmingModelTakesAudio(settings.videoModel) && (shot.filmingAudioReferences || []).length > 0
                ? 'Not sent on its own: the Reference audio list decides (add the voiceover there).'
                : 'Sent to the model with the shot.'}</div>
          </section>
        )}

        {/* Final prompt */}
        <section className={SECTION}>
          <div className="flex items-center justify-between">
            <span className={LABEL}>Final prompt (read-only)</span>
            <button type="button" className={LINK} disabled={!props.preview.prompt} onClick={() => { void navigator.clipboard?.writeText(props.preview.prompt); setCopied(true); window.setTimeout(() => setCopied(false), 1200); }}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <textarea readOnly data-testid="advanced-final-prompt" className={`${INPUT} font-mono text-[11px] text-gray-200`} rows={8} value={props.preview.prompt || 'No video prompt yet: Filming writes one when you film, or press Generate above.'} />
          {props.previewNotes.map((note) => <div key={note} className="text-[10px] text-gray-500">{note}</div>)}
        </section>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-gray-700 px-4 py-2">
        {props.onDeleteShot && !shot.isFilming && (
          <button type="button" data-testid="advanced-delete-shot" className={`text-xs px-3 py-1.5 rounded bg-gray-800 text-red-300 hover:bg-red-900/60 ${props.draft || (shot.videoUrl && props.onDiscardTake) ? '' : 'mr-auto'}`} onClick={props.onDeleteShot}
            title="Delete this shot with its frames and takes (asks first; Ctrl+Z brings it back)">
            Delete shot
          </button>
        )}
        {props.draft && (
          <button type="button" data-testid="advanced-upscale-draft" className="text-xs px-3 py-1.5 rounded bg-emerald-700 text-white hover:bg-emerald-600 disabled:bg-gray-700 disabled:text-gray-400 mr-auto" disabled={props.draft.state !== 'ready'} onClick={props.draft.onUpscale}
            title="Runway re-renders this 480p draft at 1080p (billed separately, within 14 days of the draft)">
            {props.draft.state === 'upscaling' ? 'Upscaling…' : props.draft.state === 'upscaled' ? 'Draft upscaled to 1080p' : props.draft.state === 'expired' ? 'Draft expired (14 days)' : 'Upscale draft to 1080p'}
          </button>
        )}
        {shot.videoUrl && props.onDiscardTake && !shot.isFilming && (
          <button type="button" data-testid="advanced-discard-take" className={`text-xs px-3 py-1.5 rounded bg-gray-800 text-red-300 hover:bg-red-900/60 ${props.draft ? '' : 'mr-auto'}`} onClick={props.onDiscardTake}
            title="Remove the shown take from this shot (it moves to the Library; nothing is deleted)">
            Discard take
          </button>
        )}
        {!props.canFilm && !shot.isFilming && props.filmBlockedReason && (
          <span data-testid="advanced-film-blocked" className="text-[10px] text-amber-300 max-w-[300px] text-right">{props.filmBlockedReason}</span>
        )}
        <button type="button" className="text-xs px-3 py-1.5 rounded bg-gray-800 text-gray-200 hover:bg-gray-700" onClick={props.onClose}>Close</button>
        <button type="button" data-testid="advanced-film" className="text-xs px-3 py-1.5 rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:bg-gray-700 disabled:text-gray-400" disabled={!props.canFilm || shot.isFilming} onClick={props.onFilm}
          title={!props.canFilm ? props.filmBlockedReason : undefined}>
          {shot.isFilming ? 'Filming…' : `${shot.videoUrl ? 'Re-Film' : 'Film'} ${settings.videoModel === 'runway-seedance25' && settings.runwayDraft ? 'draft (480p)' : 'shot'}`}
        </button>
      </div>
    </div>,
    document.body,
  );
};

export default ShotAdvancedWindow;

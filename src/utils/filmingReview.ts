/**
 * "What will be sent" before a paid Filming render, and the record of what was sent on each take.
 * Project Hub builds the request from the same values the render uses (final text after
 * composition and per-model shaping, the model Auto picks, frames and references with their
 * roles), shows it, and applies the user's decision: an edited text is sent exactly, unticked
 * images are left out.
 */
import { flatName, quotedName } from './quotedName.ts';
import type { FilmingModelSettings } from './filmingShotSettings.ts';

/** What a review was asked for, to say what it costs with another model (#285). */
export type ReviewedTake = { model: string; filming: FilmingModelSettings; seconds: number; images: ReadonlyArray<{ kind: string; url: string }>; files: { hasAudio?: boolean; audioSeconds?: number; videoSeconds?: number }; hasClip: boolean; isBurst: boolean; audioUrls: readonly string[]; aspectRatio: string };

export type FilmingReviewImage = {
  url: string;
  label: string;
  purpose: string;
  /** 'composition' = a storyboard sketch or pose map (#33): always sent, not removable. */
  kind: 'start' | 'end' | 'reference' | 'composition';
  /** Where the reference comes from (Concept, Context, Burst, Library, upload, context memory). */
  source?: string;
};

/** A reference audio clip (#58): sent unless unticked, or `notSent` says why the model won't take it. */
export type FilmingReviewAudio = {
  url: string;
  label: string;
  /** "6.2 s". */
  length: string;
  notSent?: string;
};

export type FilmingReviewRequest = {
  /** 'image': a storyboard image (#33): output instead of duration, "Generate" instead of "Film". */
  variant?: 'video' | 'image';
  /** Image variant: aspect, size and count ("16:9 · 2K · 1 image"). */
  output?: string;
  shotLabel: string;
  /** The model the shot asks for ("auto" or an id) and the one that will run. */
  requestedModel: string;
  model: string;
  modelLabel: string;
  durationSeconds: number;
  /** In place of the seconds, when a file decides them. */
  durationLabel?: string;
  /** The final text the model reads for pass 1. */
  prompt: string;
  /** The same text with some references unticked (their REFERENCE IMAGES entries go). */
  promptFor?: (excludedUrls: string[]) => string;
  /** A reason the request cannot be sent with these ticks and this text (Generate is disabled; #34). */
  problemFor?: (excludedUrls: string[], text: string) => string | null;
  /** Image variant: the output line with some references unticked (a model may switch to text-to-image). */
  outputFor?: (excludedUrls: string[]) => string;
  /** The image URLs the model actually receives with these ticks (per-model limits; #33). */
  sentFor?: (excludedUrls: string[]) => string[];
  images: FilmingReviewImage[];
  /** Reference audio clips (Runway, #58). */
  audio?: FilmingReviewAudio[];
  /** Motion reference videos and Kling element bindings, by name. */
  motionReferences: string[];
  boundElements: string[];
  /** Continuity self-refine may film up to this many extra paid takes. */
  extraPasses: number;
  /** Price of one take, when the app knows it ("12 Runway credits (≈ $0.12)"). */
  costPerTake: string | null;
  /** Hover text of the cost: whose price it is and the day it was read (#39). */
  costTitle?: string;
  /** The price with some references unticked (Runway models that bill per image). */
  costFor?: (excludedUrls: string[]) => string | null;
  /** What decides its price with another model, to offer one that costs less (#285). */
  take?: ReviewedTake & { shotNumber: number };
  notes: string[];
  /** A warning shown first, for the text as it stands (Gemini Omni Flash takes no audio, #70). Filming stays possible. */
  warningFor?: (text: string) => string | null;
  /** Reference URLs that start unticked (Concept: the previous version on Generate again; #54). */
  initiallyExcluded?: string[];
  /** Title instead of "Shot <label>" (Concept: "Character · Marta"). */
  subject?: string;
  /** The line under the text about what an edit changes, instead of the shot wording. */
  editNote?: string;
  /** The same line once the user has edited the text. */
  editedNote?: string;
  /** Why the text cannot be edited here; it is then shown read-only (#38). */
  lockedText?: string;
};

/** One confirmation for several renders ("Film all", "Generate all"). */
export type FilmingBatchSummary = {
  headline: string;
  cost: string;
  costTitle?: string;
  lines: string[];
  /** The text each line sends, in the same order (#38). */
  texts?: string[];
  note?: string;
  warnings?: string[];
};

export type FilmingReviewDecision =
  | { approved: false }
  | { approved: true; prompt: string; excludedUrls: string[]; dontAskAgain: boolean; edited?: boolean };

/** The text to send verbatim when the user changed it in the review, else null. */
export const reviewPromptOverride = (request: Pick<FilmingReviewRequest, 'prompt'>, decision: FilmingReviewDecision): string | null => {
  if (!decision.approved) return null;
  const edited = decision.prompt.trim();
  // The panel says whether the user typed (its baseline follows unticked references).
  if (decision.edited !== undefined) return decision.edited && edited ? edited : null;
  return edited && edited !== request.prompt.trim() ? edited : null;
};

/** Keeps the items (and their parallel payloads) whose URL the user left ticked. */
export const withoutExcluded = <T extends { url: string }, P>(items: T[], payloads: P[], excludedUrls: string[]) => {
  const excluded = new Set(excludedUrls);
  const keep = items.map((item) => !excluded.has(item.url));
  return {
    items: items.filter((_, index) => keep[index]),
    payloads: payloads.filter((_, index) => keep[index]),
  };
};

/** Only references (images and audio) can be unticked; the start and end frames are the shot's own frames. */
export const excludableUrls = (request: Pick<FilmingReviewRequest, 'images' | 'audio'>, urls: string[]) => {
  const allowed = new Set([
    ...request.images.filter((image) => image.kind === 'reference').map((image) => image.url),
    ...(request.audio || []).filter((clip) => !clip.notSent).map((clip) => clip.url),
  ]);
  return urls.filter((url) => allowed.has(url));
};

export type FilmingTakeRecord = {
  at: string;
  model: string;
  modelLabel: string;
  durationSeconds: number;
  /** The exact text the model read. */
  prompt: string;
  /** The video prompt this take was composed from ("Reuse this prompt" puts it back). */
  basePrompt: string;
  /** 1 for the first pass, 2+ for continuity self-refine passes. */
  pass: number;
  /** True when the user edited the final text in the review and it was sent as written. */
  exactText?: boolean;
  /** 'image' for a storyboard image (#33); absent for a video take. */
  variant?: 'image';
  images: Array<{ label: string; purpose: string; kind: FilmingReviewImage['kind'] }>;
  /** Reference audio clips sent, by name (#58). */
  audio?: string[];
  /** The ages chosen in the shot (#242); missing: the main ones. */
  ages?: Record<string, string>;
};

/** Image URLs are not kept on the record (they can be large data URLs); labels and roles are. */
export const filmingTakeRecord = (input: Omit<FilmingTakeRecord, 'images'> & { images: FilmingReviewImage[] }): FilmingTakeRecord => ({
  ...input,
  images: input.images.map((image) => ({ label: image.label, purpose: image.purpose, kind: image.kind })),
});

/** Keeps the records of the takes that still exist on the shot, newest last, at most `limit`. */
export const withTakeRecords = (
  current: Record<string, FilmingTakeRecord> | undefined,
  added: Array<[string, FilmingTakeRecord]>,
  takeUrls: string[],
  limit = 500,
): Record<string, FilmingTakeRecord> => {
  const entries = Object.entries({ ...(current || {}), ...Object.fromEntries(added) })
    .filter(([url]) => takeUrls.includes(url));
  return Object.fromEntries(entries.slice(-limit));
};

/** `credits`: Runway credits; `usd`: a US$ list price (#22, #171). */
export type FilmingBatchLine = { shotLabel: string; modelLabel: string; /** Null: as long as a file that was not measured. */ durationSeconds: number | null; credits?: number | null; usd?: number | null; /** When only a part of the price is known. */ priceText?: string; references?: string[] };

/** "Film all": one confirmation listing every shot, with the known Runway credits and US$ prices. */
export const filmingBatchSummary = (lines: FilmingBatchLine[], extraPasses: number) => {
  const withCredits = lines.filter((line) => typeof line.credits === 'number');
  const withUsd = lines.filter((line) => typeof line.credits !== 'number' && typeof line.usd === 'number');
  const credits = withCredits.reduce((sum, line) => sum + (line.credits || 0), 0);
  const usd = withUsd.reduce((sum, line) => sum + (line.usd || 0), 0);
  const inPart = lines.filter((line) => line.priceText).length;
  const unknown = lines.length - withCredits.length - withUsd.length - inPart;
  const headline = `${lines.length} shot${lines.length === 1 ? '' : 's'} will be filmed, one paid take each${extraPasses > 0 ? `, plus up to ${extraPasses} extra paid take${extraPasses === 1 ? '' : 's'} per shot if one drifts` : ''}.`;
  const plural = (count: number) => `${count} shot${count === 1 ? '' : 's'}`;
  const parts = [
    ...(withCredits.length ? [`${credits} Runway credit${credits === 1 ? '' : 's'} for ${plural(withCredits.length)}`] : []),
    ...(withUsd.length ? [`about US$ ${usd.toFixed(2)} for ${plural(withUsd.length)}`] : []),
  ];
  const cost = parts.length
    ? `Known cost: ${parts.join(' and ')}${extraPasses > 0 ? ' per pass' : ''}${inPart ? `; ${plural(inPart)} not added, see ${inPart === 1 ? 'its line' : 'their lines'}` : ''}${unknown ? `; ${plural(unknown)} on models without a price in the app` : ''}.`
    : inPart ? `The whole price is not known: see the line of ${inPart === 1 ? 'the shot' : 'each shot'}.${unknown ? ` ${plural(unknown)} on models without a price in the app.` : ''}`
    : 'The app has no price for these models; the providers bill them.';
  return {
    headline,
    cost,
    lines: lines.map((line) => `${flatName(line.shotLabel)} · ${line.modelLabel}${line.durationSeconds === null || line.priceText ? '' : ` · ${Number(line.durationSeconds.toFixed(1))} s`}${line.priceText ? ` · ${line.priceText}` : typeof line.credits === 'number' ? ` · ${line.credits} credits` : typeof line.usd === 'number' ? ` · about US$ ${line.usd.toFixed(2)}` : ''}${line.references?.length ? ` · reference images: ${line.references.map(quotedName).join(', ')}` : ''}`),
  };
};

/**
 * Records are keyed by the take's URL, which changes when the project is saved (the take becomes
 * a project file) and loaded again. On save, a take saved as a file is keyed by its path; on load
 * the path becomes the take's URL again. Data URLs are never written as keys.
 */
const SAVED_TAKE_PREFIX = 'project-file:';
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isString = (value: unknown): value is string => typeof value === 'string';

/** A record read from a project file, or null when its shape is wrong (a hand-edited or old file). */
export const sanitizeTakeRecord = (value: unknown): FilmingTakeRecord | null => {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!isString(record.at) || !isString(record.model) || !isString(record.modelLabel) || !isString(record.prompt) || !isString(record.basePrompt)) return null;
  if (typeof record.durationSeconds !== 'number' || typeof record.pass !== 'number' || !Array.isArray(record.images)) return null;
  const images = record.images.flatMap((image): FilmingTakeRecord['images'] => {
    if (!image || typeof image !== 'object') return [];
    const { label, purpose, kind, ...rest } = image as Record<string, unknown>;
    return isString(label) && isString(purpose) && (kind === 'start' || kind === 'end' || kind === 'reference' || kind === 'composition') ? [{ ...rest, label, purpose, kind }] : [];
  });
  const { exactText: _exactText, variant: _variant, audio: _audio, ...rest } = record;
  return {
    ...rest,
    at: record.at,
    model: record.model,
    modelLabel: record.modelLabel,
    durationSeconds: record.durationSeconds,
    prompt: record.prompt,
    basePrompt: record.basePrompt,
    pass: record.pass,
    ...(record.exactText === true ? { exactText: true } : {}),
    ...(record.variant === 'image' ? { variant: 'image' as const } : {}),
    images,
    ...(Array.isArray(record.audio) && record.audio.some(isString) ? { audio: record.audio.filter(isString).map((name) => name.slice(0, 200)) } : {}),
  };
};

/** The record of one take (own keys only). */
export const takeRecordFor = (records: Record<string, FilmingTakeRecord> | undefined, url: string | undefined) =>
  (records && url && Object.prototype.hasOwnProperty.call(records, url) ? records[url] : undefined);

/** A saved path stays inside the project folder: relative, no "..", no scheme. */
export const isProjectRelativePath = (path: string) => Boolean(path)
  && !/^[a-z][a-z0-9+.-]*:/i.test(path) && !path.startsWith('/') && !path.startsWith('\\')
  && !path.split(/[\\/]/).includes('..');

export const takeRecordsForSave = (
  records: Record<string, FilmingTakeRecord> | undefined,
  savedPathByUrl: Map<string, string>,
): Record<string, FilmingTakeRecord> | undefined => {
  if (!records) return undefined;
  const entries = Object.entries(records).flatMap(([url, record]): Array<[string, FilmingTakeRecord]> => {
    const path = savedPathByUrl.get(url);
    if (path) return [[`${SAVED_TAKE_PREFIX}${path}`, record]];
    // Data and blob URLs do not outlive the session (and data URLs would copy the media).
    return /^(data|blob):/i.test(url) ? [] : [[url, record]];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
};

export const takeRecordsFromSave = (
  records: Record<string, FilmingTakeRecord> | undefined,
  resolve: (path: string) => string | null | undefined,
): Record<string, FilmingTakeRecord> | undefined => {
  if (!records || typeof records !== 'object' || Array.isArray(records)) return undefined;
  const entries = Object.entries(records).flatMap(([key, value]): Array<[string, FilmingTakeRecord]> => {
    const record = sanitizeTakeRecord(value);
    if (!record || UNSAFE_KEYS.has(key)) return [];
    if (!key.startsWith(SAVED_TAKE_PREFIX)) return /^(data|blob):/i.test(key) ? [] : [[key, record]];
    const path = key.slice(SAVED_TAKE_PREFIX.length);
    const url = isProjectRelativePath(path) ? resolve(path) : null;
    return url ? [[url, record]] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
};

/**
 * Reviews open one at a time: a second request waits until the first is decided. `cancelAll`
 * (the workspace closing) settles the open one and every waiting one as cancelled, so a shot's
 * filming guard is always released. After `cancelAll`, new requests are cancelled at once.
 */
export const createReviewQueue = () => {
  let chain: Promise<unknown> = Promise.resolve();
  let closed = false;
  // cancelAll starts a new generation: a request from before it never opens, even when its turn
  // came just before the cancel and it opens only after reopen().
  let generation = 0;
  const cancels = new Set<() => void>();
  const ask = <T>(open: (settle: (value: T) => void) => void, cancelled: T, close: () => void): Promise<T> => {
    const askedIn = generation;
    let cancelWaiting: (() => void) | null = null;
    const waiting = new Promise<void>((resolve, reject) => {
      cancelWaiting = () => reject(new Error('cancelled'));
      cancels.add(cancelWaiting);
      chain.then(() => resolve(), () => resolve());
    });
    const run = waiting.then(
      () => new Promise<T>((resolve) => {
        cancels.delete(cancelWaiting!);
        let settled = false;
        const settle = (value: T) => {
          if (settled) return;
          settled = true;
          cancels.delete(cancel);
          // Always close the panel: after a project switch the workspace is still mounted.
          close();
          resolve(value);
        };
        const cancel = () => settle(cancelled);
        if (closed || askedIn !== generation) { cancel(); return; }
        cancels.add(cancel);
        open(settle);
      }),
      () => { cancels.delete(cancelWaiting!); return cancelled; },
    );
    chain = run.catch(() => undefined);
    return run;
  };
  const cancelAll = () => {
    closed = true;
    generation += 1;
    [...cancels].forEach((cancel) => cancel());
  };
  const reopen = () => { closed = false; };
  return { ask, cancelAll, reopen };
};

/**
 * The batch shots still to film after its summary was approved: a shot filmed (new take) or being
 * filmed while the summary was open is left out, so it is not paid for twice.
 */
export const shotsStillReady = <S extends { shot: number; videoUrl?: string }>(
  ready: S[],
  latest: Array<{ shot: number; videoUrl?: string }>,
  isFilming: (shot: number) => boolean,
): S[] => ready.filter((shot) => {
  const now = latest.find((entry) => entry.shot === shot.shot);
  return Boolean(now) && !isFilming(shot.shot) && (now!.videoUrl || '') === (shot.videoUrl || '');
});

/** The source of an image that is sent only because context memory picked it. */
export const CONTEXT_MEMORY = 'reference matching';

/** What the review says about the images of context memory: only those that go with the take were added (#200). */
export const contextMemoryNote = (suggested: Array<{ imageUrl?: string }>, sent: Array<{ source?: string }>): string[] => {
  if (!suggested.length) return [];
  const added = sent.filter((image) => image.source === CONTEXT_MEMORY).length;
  const images = (count: number) => `${count} image${count === 1 ? '' : 's'}`;
  return [added
    ? `Smart reference matching added ${images(added)} for this take (marked "${CONTEXT_MEMORY}").`
    : `Smart reference matching found ${images(suggested.length)}, but this take sends none of them.`];
};

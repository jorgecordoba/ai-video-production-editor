import React, { useEffect, useMemo, useRef, useState } from 'react';
import { shortPrice } from '../../utils/takePrice.ts';
import { createPortal } from 'react-dom';
import type { FilmingBatchSummary, FilmingReviewDecision, FilmingReviewRequest, FilmingTakeRecord } from '../../utils/filmingReview';

const LABEL = 'text-[10px] uppercase tracking-wider text-gray-500';

const useEscape = (onEscape: () => void) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[data-takes-escape]')) return;
      event.preventDefault();
      onEscape();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onEscape]);
};

const FOCUSABLE = 'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tab and Shift+Tab stay inside the dialog (the shots behind it have their own Film buttons). */
const trapTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
  if (event.key !== 'Tab') return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (!event.currentTarget.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
};

/** For half a second after the window opens, Enter and Space do nothing: they were meant for what was there before.
 * Also when they are let go: that is when Space presses a button. */
const useKeyShield = () => {
  const openedAt = useRef(performance.now());
  return (event: React.KeyboardEvent) => {
    if ((event.key === 'Enter' || event.key === ' ') && (event.repeat || performance.now() - openedAt.current < 500) && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
  };
};

const ShellFrame: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const shield = useKeyShield();
  return <div role="dialog" aria-modal="true" aria-label={title} onKeyDownCapture={shield} onKeyUpCapture={shield} onKeyDown={trapTab} className="flex max-h-[90vh] w-[min(92vw,860px)] flex-col rounded-lg border border-gray-700 bg-gray-900 shadow-2xl">{children}</div>;
};

const Shell: React.FC<{ title: string; testId: string; children: React.ReactNode; footer: React.ReactNode }> = ({ title, testId, children, footer }) => createPortal(
  <div className="studio-workspace fixed inset-0 z-[220] flex items-center justify-center bg-black/70 p-4" data-testid={testId}>
    <ShellFrame title={title}>
      <div className="border-b border-gray-700 px-4 py-2 text-sm font-semibold text-white">{title}</div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs text-gray-200">{children}</div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-700 px-4 py-2">{footer}</div>
    </ShellFrame>
  </div>,
  document.body,
);

/** Review of one shot's paid render: model, final text (editable), images, duration and cost. */
export const FilmingReviewPanel: React.FC<{
  request: FilmingReviewRequest;
  onDecide: (decision: FilmingReviewDecision) => void;
  /** Under the cost, with the references left out: what the same costs elsewhere. */
  comparison?: (excludedUrls: string[]) => React.ReactNode;
}> = ({ request, onDecide, comparison }) => {
  const [excluded, setExcluded] = useState<string[]>(() => [...(request.initiallyExcluded || [])]);
  // The text as the app would send it with the current ticks; the user's own text once they type.
  const baseline = useMemo(() => (request.promptFor ? request.promptFor(excluded) : request.prompt), [request, excluded]);
  const [typed, setTyped] = useState<string | null>(null);
  const prompt = typed ?? baseline;
  const setPrompt = (text: string | null) => setTyped(text);
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const cancelButton = useRef<HTMLButtonElement | null>(null);
  useEscape(() => onDecide({ approved: false }));
  const edited = typed !== null && typed.trim() !== baseline.trim();
  const empty = prompt.trim().length === 0;
  const problem = !empty && request.problemFor ? request.problemFor(excluded, prompt) : null;
  const warning = request.warningFor?.(prompt) || null;
  // Enter must not pay: Cancel has the focus (#235).
  useEffect(() => { cancelButton.current?.focus(); }, []);
  const cost = request.costFor ? request.costFor(excluded) : request.costPerTake;
  const frames = request.images.filter((image) => image.kind !== 'reference');
  const refs = request.images.filter((image) => image.kind === 'reference');
  // Ticked is not always sent: a model may take fewer images, or none (#33).
  const sentUrls = useMemo(() => (request.sentFor ? new Set(request.sentFor(excluded)) : null), [request, excluded]);
  const isSent = (url: string) => !excluded.includes(url) && (!sentUrls || sentUrls.has(url));
  const sentRefs = refs.filter((image) => isSent(image.url)).length;
  const isImage = request.variant === 'image';
  const action = isImage ? 'Generate' : 'Film';

  return (
    <Shell
      title={`Review before ${isImage ? 'generating the image' : 'filming'} · ${request.subject || `Shot ${request.shotLabel}`}`}
      testId={isImage ? 'image-review' : 'filming-review'}
      footer={(
        <>
          <label className="mr-auto inline-flex items-center gap-2 text-[11px] text-gray-400">
            <input type="checkbox" checked={dontAskAgain} data-testid="filming-review.dont-ask" onChange={(event) => setDontAskAgain(event.target.checked)} />
            Don't ask again for this project
          </label>
          <button ref={cancelButton} type="button" className="app-button app-secondary" data-testid="filming-review.cancel" onClick={() => onDecide({ approved: false })}>Cancel</button>
          <button type="button" className="app-button app-primary" data-testid="filming-review.film" disabled={empty || Boolean(problem)}
            title={empty ? 'The text is empty: type a prompt or undo your edits' : problem || undefined}
            onClick={() => onDecide({ approved: true, prompt, excludedUrls: excluded, dontAskAgain, edited })}>
            {action}{cost ? ` · ${shortPrice(cost)}` : ''}
          </button>
        </>
      )}
    >
      {warning && <div role="alert" className="rounded border border-amber-400/60 p-2 text-xs font-semibold text-amber-300" data-testid="filming-review.warning">{warning}</div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div><div className={LABEL}>Model</div><div data-testid="filming-review.model">{request.modelLabel}{request.requestedModel === 'auto' ? ' (picked by Auto)' : ''}</div></div>
        {isImage
          ? <div><div className={LABEL}>Output</div><div data-testid="filming-review.output">{request.outputFor ? request.outputFor(excluded) : request.output}</div></div>
          : <div><div className={LABEL}>Duration</div><div data-testid="filming-review.duration">{request.durationLabel ?? `${request.durationSeconds} s`}</div></div>}
        <div><div className={LABEL}>{isImage ? 'Cost per image' : 'Cost per take'}</div><div data-testid="filming-review.cost" title={cost ? request.costTitle : undefined}>{cost || 'No price in the app; the provider bills it'}</div></div>
        <div><div className={LABEL}>{isImage ? 'Paid images' : 'Paid takes'}</div><div data-testid="filming-review.passes">{request.extraPasses > 0 ? `1, up to ${1 + request.extraPasses} if it drifts` : '1'}</div></div>
      </div>
      {comparison && <div className="flex flex-col gap-1">{comparison(excluded)}</div>}

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className={LABEL}>Final text the model reads</span>
          {edited && <button type="button" className="text-[10px] font-semibold text-indigo-300 hover:text-indigo-200" onClick={() => setPrompt(null)}>Undo my edits</button>}
        </div>
        <textarea className="w-full rounded border border-gray-700 bg-gray-950 p-2 font-mono text-[11px] text-gray-100 focus:border-indigo-500" rows={8}
          readOnly={Boolean(request.lockedText)} value={prompt} data-testid="filming-review.prompt" onChange={(event) => setPrompt(event.target.value)} />
        {problem && <div role="alert" className="rounded border border-amber-400/60 p-2 text-xs font-semibold text-amber-300" data-testid="filming-review.problem">{problem}</div>}
        <div className="text-[10px] text-gray-500">
          {empty
            ? 'The text is empty. Type a prompt or undo your edits.'
            : request.lockedText
            ? request.lockedText
            : edited && request.editedNote
            ? request.editedNote
            : edited
            ? (isImage
              ? 'Your edited text is sent as written, for this image only, and auto-retry on drift is off for it. Unticking a reference no longer changes it: check the lines that mention it.'
              : 'Your edited text is sent exactly as written, for this take only, and auto re-film on drift is off for it. Unticking a reference no longer changes it: check the line that lists its images.')
            : request.editNote
            ? request.editNote
            : isImage
            ? 'Edit it to send your text for this image. The shot\'s frame prompt is not changed.'
            : 'Edit it to send exactly your text for this take. The shot\'s video prompt is not changed.'}
        </div>
      </div>

      {frames.length > 0 && (
        <div className="space-y-1">
          <div className={LABEL}>{isImage ? 'Composition' : 'Frames'}</div>
          <div className="flex flex-wrap gap-2">
            {frames.map((image) => (
              <figure key={`${image.kind}-${image.url}`} className="w-36">
                <img src={image.url} alt={image.label} className="h-20 w-36 rounded bg-black object-contain" />
                <figcaption className="mt-0.5 text-[10px] text-gray-400">{image.kind === 'start' ? 'Start frame' : image.kind === 'end' ? 'End frame' : image.label}
                  {sentUrls && !sentUrls.has(image.url) && <span className="block text-amber-300" data-testid="filming-review.not-sent">Not sent: this model doesn't take it</span>}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1">
        <div className={LABEL}>Reference images{refs.length > 0 && ` (${sentRefs} of ${refs.length} sent)`}</div>
        {refs.length === 0 ? <div className="text-[11px] text-gray-500">None for this model{request.subject ? '' : ' and shot'}.</div> : (
          <div className="flex flex-wrap gap-2">
            {refs.map((image) => {
              const on = !excluded.includes(image.url);
              return (
                <label key={image.url} className={`w-36 cursor-pointer rounded border p-1 ${on ? 'border-indigo-500/40' : 'border-gray-700 opacity-50'}`} data-testid="filming-review.reference">
                  <img src={image.url} alt={image.label} className="h-20 w-full rounded bg-black object-contain" />
                  <span className="mt-0.5 flex items-start gap-1 text-[10px]">
                    <input type="checkbox" checked={on} onChange={() => setExcluded((list) => (on ? [...list, image.url] : list.filter((url) => url !== image.url)))} />
                    <span><span className="text-gray-100">{image.label}</span><br /><span className="text-gray-500">{image.purpose}{image.source ? ` · ${image.source}` : ''}</span>
                      {on && !isSent(image.url) && <><br /><span className="text-amber-300" data-testid="filming-review.not-sent">{sentUrls && sentUrls.size === 0 ? 'Not sent: this model doesn\'t take these images' : 'Not sent: over this model\'s limit'}</span></>}</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {request.audio && request.audio.length > 0 && (
        <div className="space-y-1" data-testid="filming-review.audio">
          <div className={LABEL}>Reference audio ({request.audio.filter((clip) => !clip.notSent && !excluded.includes(clip.url)).length} of {request.audio.length} sent)</div>
          <ul className="space-y-1">
            {request.audio.map((clip) => {
              const on = !clip.notSent && !excluded.includes(clip.url);
              return (
                <li key={`${clip.url.slice(-64)}-${clip.label}`} className={`flex items-start gap-2 rounded border p-1 text-[10px] ${on ? 'border-indigo-500/40' : 'border-gray-700 opacity-60'}`} data-testid="filming-review.audio-clip">
                  <input type="checkbox" checked={on} disabled={Boolean(clip.notSent)} aria-label={`Send ${clip.label}`}
                    onChange={() => setExcluded((list) => (on ? [...list, clip.url] : list.filter((url) => url !== clip.url)))} />
                  <span><span className="text-gray-100">{clip.label}</span> <span className="text-gray-500">· {clip.length}</span>
                    {clip.notSent && <><br /><span className="text-amber-300" data-testid="filming-review.not-sent">{clip.notSent}</span></>}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(request.motionReferences.length > 0 || request.boundElements.length > 0) && (
        <div className="space-y-1 text-[11px]">
          {request.motionReferences.length > 0 && <div><span className={LABEL}>Motion references</span> {request.motionReferences.join(', ')}</div>}
          {request.boundElements.length > 0 && <div><span className={LABEL}>Bound elements</span> {request.boundElements.join(', ')}</div>}
        </div>
      )}
      {request.notes.map((note) => <div key={note} className="text-[10px] text-amber-300">{note}</div>)}
    </Shell>
  );
};

/** "Film all": one confirmation for the whole batch. */
export const FilmingBatchReviewPanel: React.FC<{
  summary: FilmingBatchSummary;
  onDecide: (approved: boolean) => void;
  /** 'image': "Generate all" for storyboard images (#33). */
  variant?: 'video' | 'image';
}> = ({ summary, onDecide, variant }) => {
  useEscape(() => onDecide(false));
  const isImage = variant === 'image';
  return (
    <Shell
      title={isImage ? 'Review before generating images' : 'Review before filming'}
      testId={isImage ? 'image-batch-review' : 'filming-batch-review'}
      footer={(
        <>
          <button type="button" className="app-button app-secondary" data-testid="filming-batch-review.cancel" onClick={() => onDecide(false)} autoFocus>Cancel</button>
          <button type="button" className="app-button app-primary" data-testid="filming-batch-review.film" onClick={() => onDecide(true)}>{isImage ? 'Generate all' : 'Film all'}</button>
        </>
      )}
    >
      <div className="text-sm text-white">{summary.headline}</div>
      {summary.warnings?.map((warning) => <div key={warning} role="alert" className="rounded border border-amber-400/60 p-2 text-xs font-semibold text-amber-300" data-testid="filming-batch-review.warning">{warning}</div>)}
      <div className="text-[11px] text-gray-300" data-testid="filming-batch-review.cost" title={summary.costTitle}>{summary.cost}</div>
      <ul className="space-y-0.5 font-mono text-[11px] text-gray-300">
        {summary.lines.map((line, index) => (
          <li key={`${index}-${line}`}>
            {line}
            {summary.texts?.[index] && (
              <details data-testid="filming-batch-review.text">
                <summary className="cursor-pointer text-[10px] text-indigo-300">Text sent</summary>
                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded bg-gray-950 p-2 text-[10px]">{summary.texts[index]}</pre>
              </details>
            )}
          </li>
        ))}
      </ul>
      <div className="text-[10px] text-gray-500">{summary.note ? summary.note : isImage
        ? 'Each shot uses the storyboard model and its composed prompt, with the suggested references applied. Generate a single shot to review and change what it sends.'
        : 'Each shot is filmed with its own model and its composed prompt (see each shot\'s Advanced window, Final prompt).'}</div>
    </Shell>
  );
};

/** What the shown take was filmed with (saved on the shot), and a way to reuse its prompt. */
export const TakeSentDetails: React.FC<{
  record: FilmingTakeRecord | undefined;
  currentPrompt: string;
  onReuse: (prompt: string) => void;
  testId: string;
}> = ({ record, currentPrompt, onReuse, testId }) => {
  if (!record) return null;
  const reusable = record.basePrompt.trim().length > 0 && record.basePrompt.trim() !== currentPrompt.trim();
  return (
    <details className="rounded border border-gray-700 bg-gray-950/60 px-2 py-1 text-[11px] text-gray-300" data-testid={testId}>
      <summary className="cursor-pointer text-gray-400">
        What was sent for the shown {record.variant === 'image' ? 'image' : 'take'} · {record.modelLabel}{record.variant === 'image' ? '' : ` · ${record.durationSeconds} s`}{record.pass > 1 ? ` · retry on drift, pass ${record.pass}` : ''}
      </summary>
      <div className="mt-1 space-y-1">
        <div className={LABEL}>Text the model read{record.exactText ? ' (edited in the review, sent as written)' : ''}</div>
        <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded bg-gray-900 p-2 font-mono text-[11px]" data-testid={`${testId}.prompt`}>{record.prompt}</pre>
        {record.images.length > 0 && (
          <div>
            <div className={LABEL}>Images</div>
            <ul>{record.images.map((image, index) => <li key={`${image.label}-${index}`}>{image.kind === 'reference' ? 'Reference' : image.kind === 'start' ? 'Start frame' : image.kind === 'end' ? 'End frame' : 'Composition'}: {image.label} ({image.purpose})</li>)}</ul>
          </div>
        )}
        {record.audio && record.audio.length > 0 && (
          <div>
            <div className={LABEL}>Reference audio</div>
            <ul>{record.audio.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}</ul>
          </div>
        )}
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-500">{record.variant === 'image' ? 'Generated' : 'Filmed'} {new Date(record.at).toLocaleString()}</span>
          <button type="button" className="text-[10px] font-semibold text-gray-300 hover:text-white" data-testid={`${testId}.copy`}
            title="Copy the exact text the model read"
            onClick={() => { void navigator.clipboard?.writeText(record.prompt).catch(() => undefined); }}>
            Copy sent text
          </button>
          {reusable && (
            <button type="button" className="ml-auto text-[10px] font-semibold text-indigo-300 hover:text-indigo-200" data-testid={`${testId}.reuse`}
              title={record.variant === 'image'
                ? 'Put the frame prompt this image was made from back into the Frame prompt field'
                : record.exactText ? 'Put the video prompt this take was composed from back (the text you edited in the review is under Copy sent text)' : 'Put the video prompt this take was made from back into the Video prompt field'}
              onClick={() => onReuse(record.basePrompt)}>
              Reuse this prompt
            </button>
          )}
        </div>
      </div>
    </details>
  );
};

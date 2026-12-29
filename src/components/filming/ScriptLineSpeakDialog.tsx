import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { checkDirectedLine, validDirectedLine } from '../../utils/scriptLineDelivery';

export type ScriptLineSpeakChoice = { kind: 'speak'; text: string } | { kind: 'reuse' } | null;

export type ScriptLineSpeakRequest = {
  /** Identifies this request (the window's React key). */
  id: string;
  speaker: string;
  /** "Rachel · Runway preset". */
  voiceLabel: string;
  /** The speech model the line is spoken with, and whether it was swapped for an expressive one. */
  modelLabel: string;
  /** The words from the script, without tags. */
  words: string;
  /** The line with the script's parentheticals as tags: the starting point. */
  fallback: string;
  /** "about 1 Runway credit(s), about 3 s of audio"; recomputed for the edited text. */
  cost: (text: string) => string;
  /** Do the lines around this one go with the request? */
  contextNote: string;
  /** A take of the same words and voice another shot already has. */
  existingTake?: string;
  /** Why "Speak" cannot be used (e.g. no key for the voice's provider); reuse and cancel still work. */
  speakBlocked?: string;
  /** Delivery tags proposed by the text AI (the words are checked here). */
  suggest: () => Promise<string>;
  resolve: (choice: ScriptLineSpeakChoice) => void;
};

/**
 * Before a script line is spoken (#64): the words with delivery tags, editable, and what it costs.
 * Nothing is paid until "Speak"; the text AI is asked only on "Suggest delivery with AI"; the words
 * themselves cannot be changed here, only the [tags].
 */
export const ScriptLineSpeakDialog: React.FC<{ request: ScriptLineSpeakRequest }> = ({ request }) => {
  const [text, setText] = useState(request.fallback);
  const [suggesting, setSuggesting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const done = useRef(false);
  const mounted = useRef(true);
  const edited = useRef(false);
  // Set on every mount (React StrictMode mounts twice in development).
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const finish = (choice: ScriptLineSpeakChoice) => {
    if (done.current) return;
    done.current = true;
    request.resolve(choice);
  };

  const suggest = async () => {
    setSuggesting(true);
    setNote(null);
    edited.current = false;
    try {
      const proposal = validDirectedLine(await request.suggest(), request.words);
      if (!mounted.current) return;
      if (proposal) {
        // An edit made while the AI was working is not overwritten by the proposal.
        if (!edited.current) setText(proposal);
        else setNote(`AI proposal (not applied, you edited the line): ${proposal}`);
      } else {
        setNote('The AI proposal changed the words, so it was not used. Add [tags] by hand or try again.');
      }
    } catch (problem) {
      if (mounted.current) setNote(`No AI proposal (${problem instanceof Error ? problem.message : String(problem)}). Add [tags] by hand if needed.`);
    } finally {
      if (mounted.current) setSuggesting(false);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const check = checkDirectedLine(text, request.words, { strict: true });
  const dialog = (
    <div className="studio-workspace fixed inset-0 z-[400] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={`Speak ${request.speaker}'s line`} data-testid="script-line-dialog">
      <div className="flex w-[min(620px,100%)] flex-col gap-3 rounded-xl border border-indigo-500/40 bg-gray-900 p-4 text-sm text-gray-100 shadow-2xl">
        <div>
          <h2 className="text-base font-semibold">Speak {request.speaker}'s line</h2>
          <p className="text-[11px] text-gray-400">{request.voiceLabel} · {request.modelLabel}</p>
        </div>
        <label className="flex flex-col gap-1 text-[11px] text-gray-300">
          Line with delivery tags such as [shouting] [breathless] (only the [tags] can change; the words stay as in the script)
          <textarea value={text} rows={4} data-testid="script-line-dialog.text"
            onChange={(event) => { edited.current = true; setText(event.target.value); }}
            className="rounded border border-gray-700 bg-gray-800 p-2 font-mono text-[12px] text-gray-100" />
        </label>
        {check.problem && <p className="text-[11px] text-amber-300" role="status" data-testid="script-line-dialog.invalid">{check.problem}</p>}
        {note && <p className="text-[11px] text-gray-300" role="status" data-testid="script-line-dialog.note">{note}</p>}
        <p className="text-[11px] text-gray-400">
          {request.contextNote} Paid text-to-speech: {request.cost(check.text || request.words)}.
          {' '}"Suggest delivery with AI" sends the shot's video prompt and dialogue to the text AI.
        </p>
        {request.speakBlocked && <p className="text-[11px] text-amber-300" role="status" data-testid="script-line-dialog.blocked">{request.speakBlocked}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={suggesting} onClick={() => void suggest()} data-testid="script-line-dialog.suggest"
            className="rounded bg-gray-700 px-2 py-1 text-[11px] hover:bg-gray-600 disabled:opacity-50">{suggesting ? 'Directing…' : 'Suggest delivery with AI'}</button>
          <button type="button" onClick={() => { edited.current = true; setText(request.fallback); }} data-testid="script-line-dialog.cues"
            className="rounded bg-gray-700 px-2 py-1 text-[11px] hover:bg-gray-600">Use the script's cues</button>
          <span className="flex-1" />
          {request.existingTake && (
            <button type="button" onClick={() => finish({ kind: 'reuse' })} data-testid="script-line-dialog.reuse" title={request.existingTake}
              className="rounded bg-gray-700 px-2 py-1 text-[11px] hover:bg-gray-600">Use the existing take</button>
          )}
          <button type="button" onClick={() => finish(null)} data-testid="script-line-dialog.cancel"
            className="rounded bg-gray-700 px-2 py-1 text-[11px] hover:bg-gray-600">Cancel</button>
          <button type="button" disabled={!check.text || Boolean(request.speakBlocked)} onClick={() => check.text && finish({ kind: 'speak', text: check.text })} data-testid="script-line-dialog.speak"
            className="rounded bg-indigo-600 px-3 py-1 text-[11px] font-semibold hover:bg-indigo-500 disabled:opacity-50">Speak (paid)</button>
        </div>
      </div>
    </div>
  );
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_REFINE_INSTRUCTION, lintShotVideoPrompt, type ShotPromptIssue } from '../../utils/shotVideoPrompt';

const LINK = 'edit-text-btn edit-text-btn--outline';
const INPUT = 'app-input min-w-0 flex-1 text-xs';

/**
 * "Refine with AI" for one prompt field: the user types what to change, Gemini returns a proposal,
 * and nothing replaces the prompt until Accept.
 */
export const PromptRefiner: React.FC<{
  testId: string;
  /** The prompt as it is now (the proposal says when it changed while refining). */
  current: string;
  onRefine: (instruction: string) => Promise<string>;
  onAccept: (text: string) => void;
  disabled?: boolean;
  /** What the field has, for the messages. */
  what?: string;
  placeholder?: string;
  /** False where AI can improve the text without being told how. */
  needsInstruction?: boolean;
  /** Stops a request that is still running, when it can be: the box was closed. */
  onStop?: () => void;
  /** What to look at in this proposal before accepting it. */
  warn?: (text: string) => string;
}> = ({ testId, current, onRefine, onAccept, disabled, what = 'prompt', placeholder, needsInstruction = true, onStop, warn }) => {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<{ text: string; basedOn: string } | null>(null);

  // One request at a time (a ref, so a double Enter in the same tick cannot start two paid calls);
  // closing the box drops the answer of a request still running.
  const inFlight = useRef(false);
  const session = useRef(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const stopRef = useRef(onStop);
  stopRef.current = onStop;
  const close = () => { session.current += 1; stopRef.current?.(); setOpen(false); setProposal(null); setError(''); };
  // While open, Escape closes this box only, wherever the focus is (the Advanced window listens on
  // window in the bubble phase and skips events already handled).
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A modal opened on top (Library picker) gets this Escape first.
      const modal = Array.from(document.querySelectorAll('[aria-modal="true"]')).find((node) => !node.contains(boxRef.current));
      if (modal) return;
      event.preventDefault();
      session.current += 1;
      stopRef.current?.();
      setOpen(false);
      setProposal(null);
      setError('');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  const refine = async () => {
    const asked = instruction.trim();
    if ((needsInstruction && !asked) || inFlight.current) return;
    inFlight.current = true;
    const mine = session.current;
    setBusy(true);
    setError('');
    const basedOn = current;
    try {
      const text = (await onRefine(asked)).trim();
      if (session.current !== mine) return;
      if (!text) setError(`The AI returned no ${what}. Nothing was changed.`);
      else setProposal({ text, basedOn });
    } catch (refineError) {
      if (session.current === mine) setError(refineError instanceof Error ? refineError.message : String(refineError));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className={LINK} disabled={disabled} data-testid={`${testId}.open`} onClick={() => setOpen(true)}>
        Refine with AI
      </button>
    );
  }
  return (
    <div ref={boxRef} className="w-full basis-full space-y-1 prompt-refiner" data-testid={testId}>
      <div className="flex items-center gap-2">
        <input
          className={INPUT}
          value={instruction}
          maxLength={MAX_REFINE_INSTRUCTION}
          autoFocus
          placeholder={placeholder ?? (current.trim() ? 'What should change? e.g. slower, handheld, no dialogue' : 'Describe the prompt to write')}
          aria-label="What should change"
          data-testid={`${testId}.instruction`}
          onChange={(event) => setInstruction(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); void refine(); }
          }}
        />
        <button type="button" className={LINK} disabled={busy || (needsInstruction && !instruction.trim())} data-testid={`${testId}.run`} onClick={() => { void refine(); }}>
          {busy ? 'Refining…' : 'Refine'}
        </button>
        <button type="button" className={LINK} onClick={close} data-testid={`${testId}.close`}>{busy && onStop ? 'Stop' : 'Close'}</button>
      </div>
      {error && <div className="prompt-refiner__error" role="alert">{error}</div>}
      {proposal && (
        <div className="space-y-1">
          <div className="prompt-refiner__title">Proposal (not applied yet)</div>
          <textarea className="app-textarea text-xs" rows={4} readOnly value={proposal.text} data-testid={`${testId}.proposal`} />
          {proposal.basedOn.trim() !== current.trim() && (
            <div className="prompt-refiner__warn">The text changed while it was being refined; Accept replaces your newer text.</div>
          )}
          {warn?.(proposal.text) && <div className="prompt-refiner__warn" role="status">{warn(proposal.text)}</div>}
          <div className="flex gap-2">
            <button type="button" className="app-button app-primary text-[10px] px-2" data-testid={`${testId}.accept`} onClick={() => { onAccept(proposal.text); close(); setInstruction(''); }}>
              Accept
            </button>
            <button type="button" className={LINK} data-testid={`${testId}.discard`} onClick={() => setProposal(null)}>Discard</button>
          </div>
        </div>
      )}
    </div>
  );
};

/** The guide's checks for a written video prompt, as short hints under the field. */
export const VideoPromptHints: React.FC<{
  prompt: string;
  context?: Parameters<typeof lintShotVideoPrompt>[1];
  testId?: string;
}> = ({ prompt, context, testId }) => {
  const [open, setOpen] = useState(false);
  // Worked out again only when the prompt or what it is checked against changes (not on every render).
  const hasPrompt = Boolean(prompt.trim());
  const contextKey = hasPrompt ? JSON.stringify(context ?? null) : '';
  const issues: ShotPromptIssue[] = useMemo(() => (hasPrompt ? lintShotVideoPrompt(prompt, context) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prompt, contextKey]);
  if (!hasPrompt) return null;
  if (issues.length === 0) return null;
  return (
    <div className="text-[10px] text-[var(--app-muted)]" data-testid={testId}>
      <button type="button" className="hover:text-[var(--app-text)]" onClick={() => setOpen((value) => !value)}>
        {open ? '▾' : '▸'} {issues.length} prompt hint{issues.length === 1 ? '' : 's'}
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 pl-3">
          {issues.map((issue) => (
            <li key={`${issue.rule}-${issue.message}`} className={issue.severity === 'high' ? 'prompt-refiner__warn' : ''}>{issue.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

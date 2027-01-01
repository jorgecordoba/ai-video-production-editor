import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { closeHelp } from './HelpTip';
import { setPaidAsker } from '../services/paidConsent.ts';
import type { BackendQuestion, BrowsedFolders, StudioBackendClient } from '../backend/client.ts';

/** A click meant for what was there before must not answer a question that has just appeared. */
const SETTLE_MS = 500;

/** One of this page itself has nobody else to tell the answer to. */
type OpenQuestion = BackendQuestion & { footer?: string; isRisky?: boolean; settle?: (answer: { accepted: boolean; remember?: boolean }) => void };

/**
 * What the local server asks the user (#116): its questions, and its folder
 * picker. The server writes them. Nothing else in the page answers them, and no tool of an agent can.
 */
export const BackendQuestions: React.FC<{ backend: Pick<StudioBackendClient, 'consent' | 'folders' | 'session'> }> = ({ backend }) => {
  const [questions, setQuestions] = useState<OpenQuestion[]>([]);
  const [ended, setEnded] = useState<{ reason?: string } | null>(null);
  useEffect(() => backend.consent!.onQuestion((question) => setQuestions((open) => [...open, question])), [backend]);
  useEffect(() => backend.session!.onEnd((reason) => { setQuestions((open) => open.filter(({ settle }) => settle)); setEnded({ reason }); }), [backend]); // nobody waits for the others now
  useEffect(() => setPaidAsker((question, signal) => new Promise((resolve) => {
    const entry: OpenQuestion = { ...question, questionId: crypto.randomUUID(), settle: resolve };
    setQuestions((open) => [...open, entry]);
    signal.addEventListener('abort', () => { setQuestions((open) => open.filter((other) => other !== entry)); resolve({ accepted: false }); }, { once: true });
  })), []);
  useEffect(() => backend.session!.onBack(() => setEnded(null)), [backend]);
  // Before any other of the page, as this is drawn first: the keys never reach what is behind the window.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const box = document.querySelector<HTMLElement>('[data-testid="backend-question"]');
      if (!box) return;
      event.stopImmediatePropagation();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') return; // copy what it says
      const parts = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]')];
      const isInside = box.contains(document.activeElement);
      if (event.key === 'Escape') { event.preventDefault(); box.querySelector<HTMLElement>('[data-cancel]')?.click(); return; }
      if (!isInside || (event.key === 'Tab' && document.activeElement === (event.shiftKey ? parts[0] : parts.at(-1)))) {
        event.preventDefault();
        // From outside, back to the no: never to a box that says yes for longer.
        (!isInside ? box.querySelector<HTMLElement>('[data-cancel]') : event.shiftKey ? parts.at(-1) : parts[0])?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  // A question is of the server that this page is coming back to.
  if (ended && !questions.length) {
    return (
      <Frame title="The app lost its session">
        {ended.reason ? <p className="whitespace-pre-line">{ended.reason}</p> : (
          <p>The server was started again, or this page is an old one. Open the address that the server printed when it started in another tab of this browser, and come back to this one: it goes on by itself.</p>
        )}
        <p>What was not saved is only in this page. Do not close it or reload it if you want to keep that.</p>
        <div className="flex justify-end"><button type="button" data-cancel className="app-button app-secondary text-xs" onClick={() => setEnded(null)}>Close</button></div>
      </Frame>
    );
  }
  const [question] = questions;
  if (!question) return null;
  return <Asked key={question.questionId} question={question} backend={backend} waiting={questions.length - 1} onDone={() => setQuestions((open) => open.filter((entry) => entry !== question))} />;
};

const Frame: React.FC<{ title: string; waiting?: number; describedBy?: string; children: React.ReactNode }> = ({ title, waiting = 0, describedBy, children }) => {
  useLayoutEffect(closeHelp, []);
  return (
    <div style={{ zIndex: 2147483002 }} // above all, also the start animation: nobody answers what they cannot see
      className="fixed inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-label={title} aria-describedby={describedBy} data-testid="backend-question" className="app-modal flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-hidden p-5 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-bold">{title}</h2>
          {waiting > 0 && <span className="app-muted flex-shrink-0 text-xs">{waiting} more waiting</span>}
        </div>
        {children}
      </div>
    </div>
  );
};

const Asked: React.FC<{ question: OpenQuestion; backend: Pick<StudioBackendClient, 'consent' | 'folders'>; waiting: number; onDone: () => void }> = ({ question, backend, waiting, onDone }) => {
  const { questionId, title, message, detail, footer, accept, cancel = 'Cancel', checkbox, pick, settle, isRisky } = question;
  const [isSettled, setIsSettled] = useState(false);
  const [remember, setRemember] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    cancelButton.current?.focus();
    const timer = setTimeout(() => setIsSettled(true), SETTLE_MS);
    return () => { clearTimeout(timer); if (before instanceof HTMLElement) before.focus(); };
  }, []);
  const answer = async (accepted: boolean) => {
    if (isSending) return;
    if (settle) { settle({ accepted, remember: accepted && remember }); return onDone(); }
    setIsSending(true);
    setError('');
    try {
      await backend.consent!.answer({ questionId, accepted, ...(accepted && checkbox ? { remember } : {}), ...(accepted && pick ? { path: chosen! } : {}) });
      onDone();
    } catch (reason) {
      const text = (reason as Error).message;
      if (!accepted || /not open any more/.test(text)) return onDone();
      setError(text);
      setIsSending(false);
    }
  };
  return (
    <Frame title={title} waiting={waiting} describedBy="question-message question-footer">
      <>
        {message && <p id="question-message" className="font-semibold [overflow-wrap:anywhere]">{message}</p>}
        {detail && <div tabIndex={0} role="region" aria-label="Details" className="min-h-0 overflow-y-auto whitespace-pre-wrap rounded-md border border-[var(--app-border)] p-2.5 text-[var(--app-text)] [overflow-wrap:anywhere]" data-testid="backend-question.detail">{detail.split('\n').map((line, index) => <div key={index} className={lineStyle(line)}>{line}</div>)}</div>}
        {footer && <p id="question-footer" className="font-semibold break-words">{footer}</p>}
        {pick && <FolderPicker question={question} folders={backend.folders!} onChoose={setChosen} />}
        {checkbox && <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={remember} onChange={(event) => setRemember(event.target.checked)} />{checkbox}</label>}
        {error && <p className="text-red-300" role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancelButton} type="button" data-cancel className="app-button app-secondary text-xs" onClick={() => { void answer(false); }} data-testid="backend-question.cancel">{cancel}</button>
          <button type="button" className={`app-button ${isRisky ? 'app-secondary' : 'app-primary'} text-xs`} disabled={!isSettled || isSending || (Boolean(pick) && !chosen)} onClick={() => { void answer(true); }} data-testid="backend-question.accept">{accept}</button>
        </div>
      </>
    </Frame>
  );
};

/** A step ("- "), what it has ("· "), and the words above a group of them. An empty line keeps its height. */
const lineStyle = (line: string) => (line.startsWith('- ') ? 'mt-1.5 font-medium' : line.startsWith('· ') ? 'pl-4 text-xs app-muted' : /^[^:]+:$/.test(line) ? 'mt-3 first:mt-0 font-semibold' : 'min-h-[1em]');

const LAST_FOLDER = 'studio-last-folder';
const lastFolder = () => { try { return localStorage.getItem(LAST_FOLDER) ?? undefined; } catch { return undefined; } };

const FolderPicker: React.FC<{ question: BackendQuestion; folders: NonNullable<StudioBackendClient['folders']>; onChoose: (path: string | null) => void }> = ({ question, folders, onChoose }) => {
  const { pick, extensions, startFolder, fileName = '' } = question;
  const [shown, setShown] = useState<BrowsedFolders | null>(null);
  const [file, setFile] = useState(pick === 'save' ? fileName : '');
  const [newName, setNewName] = useState<string | null>(null);
  const [error, setError] = useState('');
  const newest = useRef(0);
  const open = async (path?: string) => {
    const turn = ++newest.current;
    setError('');
    const found = await folders.browse({ path, ...(pick === 'folder' ? {} : { extensions }) }).catch((reason: Error) => { if (turn === newest.current) setError(reason.message); return null; });
    if (turn !== newest.current || !found) return Boolean(found);
    setShown(found);
    if (pick === 'file') setFile('');
    setNewName(null);
    if (found.path) try { localStorage.setItem(LAST_FOLDER, found.path); } catch { /* full */ }
    return true;
  };
  useEffect(() => { void (async () => { const first = startFolder ?? lastFolder(); if (!(first && await open(first))) await open(); })(); }, []);
  const folder = shown?.path ?? null;
  const separator = folder?.includes('\\') ? '\\' : '/';
  useEffect(() => {
    if (!folder) onChoose(null);
    else if (pick === 'folder') onChoose(folder);
    else onChoose(file.trim() ? `${folder.endsWith(separator) ? folder : folder + separator}${file.trim()}` : null);
  }, [folder, file, pick]);
  const create = async () => {
    try { await open((await folders.create({ path: folder!, name: newName! })).path); } catch (reason) { setError((reason as Error).message); }
  };
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2 text-xs">
        <button type="button" className="app-button app-secondary text-xs" disabled={!folder} onClick={() => { void open(shown?.parent ?? undefined); }}>Up</button>
        <span className="min-w-0 flex-1 break-all" data-testid="folder-picker.path">{folder ?? 'Approved folders'}</span>
        {folder && pick !== 'file' && <button type="button" className="app-button app-secondary text-xs" onClick={() => setNewName('')}>New folder</button>}
      </div>
      {newName !== null && (
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <input autoFocus aria-label="Name of the new folder" className="app-input flex-1 text-xs" value={newName} onChange={(event) => setNewName(event.target.value)} />
          <button type="submit" className="app-button app-secondary text-xs" disabled={!newName.trim()}>Create</button>
        </form>
      )}
      <ul className="h-64 overflow-y-auto rounded border border-gray-700" aria-label="Folders">
        {shown?.folders.map((entry) => (
          <li key={entry.path}>
            <button type="button" aria-pressed={entry.isFile ? file === entry.name : undefined} className={`w-full px-3 py-1.5 text-left text-xs hover:bg-white/5 ${entry.isFile && file === entry.name ? 'bg-white/10' : ''}`}
              onClick={() => { if (entry.isFile) setFile(entry.name); else void open(entry.path); }} data-testid="folder-picker.entry">
              {entry.isFile ? '📄' : '📁'} {entry.name}{entry.isProject && <span className="app-muted"> · project</span>}
            </button>
          </li>
        ))}
        {shown && !shown.folders.length && <li className="app-muted px-3 py-2 text-xs">No folders here.</li>}
        {shown?.isCut && <li className="app-muted px-3 py-2 text-xs">Too many entries: only the first ones are shown.</li>}
      </ul>
      {pick === 'save' && <label className="flex items-center gap-2 text-xs">Name<input className="app-input flex-1 text-xs" value={file} onChange={(event) => setFile(event.target.value)} /></label>}
      {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
    </div>
  );
};

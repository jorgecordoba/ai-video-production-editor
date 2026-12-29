import React, { useEffect, useRef, useState } from 'react';
import type { RecentProject } from '../types';
import { joinProjectFolder, projectFolderName } from '../utils/projectGate';

/**
 * Open or create a project (#31). In `start` mode it blocks the app: there is no way to close it
 * until a project is open. `new` and `saveAs` are the same form opened from the Project menu, and
 * can be cancelled.
 */
export type ProjectGateMode = 'start' | 'new' | 'saveAs';

type Props = {
  mode: ProjectGateMode;
  recentProjects: RecentProject[];
  /** "Opening …" while a project loads (start-up reopen included). */
  busyLabel?: string | null;
  error?: string | null;
  onOpenRecent: (path: string) => void;
  onOpenFromDisk: () => void;
  /** The folder the new project goes into (a subfolder named after it is created there). */
  onPickParentFolder: () => Promise<string | null>;
  onCreate: (name: string, parentFolder: string) => void;
  onCancel?: () => void;
  defaultName?: string;
};

const formatDate = (value?: string | null) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toLocaleString() : '';
};

const ProjectGate: React.FC<Props> = ({ mode, recentProjects, busyLabel, error, onOpenRecent, onOpenFromDisk, onPickParentFolder, onCreate, onCancel, defaultName }) => {
  const [name, setName] = useState(defaultName || '');
  const [parent, setParent] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const busy = Boolean(busyLabel);
  const folderName = projectFolderName(name);
  const target = parent && folderName ? joinProjectFolder(parent, folderName) : null;

  useEffect(() => {
    if (mode !== 'start') nameRef.current?.focus();
  }, [mode]);

  // The page behind stays out of reach of the keyboard: without a project, nothing done there could be kept (#166).
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const holds = (target: Element | null) => Boolean(target && (box.contains(target) || target.closest('[data-testid="backend-question"]')));
    const enter = () => { (box.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? box).focus(); };
    const keep = (event: FocusEvent) => { if (!holds(event.target as Element)) enter(); };
    if (!holds(document.activeElement)) enter();
    // With the focus nowhere (after the last Tab), a key would go to the page.
    const onKey = (event: KeyboardEvent) => { if (!holds(event.target as Element)) { event.stopImmediatePropagation(); if (event.key !== 'Tab') enter(); } };
    document.addEventListener('focusin', keep);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('focusin', keep); window.removeEventListener('keydown', onKey, true); };
  }, [mode, busy]);

  /** The shortcuts of the page listen on the window: none of them acts behind this one. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !busy) onCancel?.();
  };

  const title = mode === 'saveAs' ? 'Save project as' : mode === 'new' ? 'New project' : 'Open or create a project';
  const createLabel = mode === 'saveAs' ? 'Save here' : 'Create project';

  return (
    <div ref={boxRef} tabIndex={-1} onKeyDown={onKeyDown} className="fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center z-[300] p-4 outline-none" role="dialog" aria-modal="true" aria-label={title} data-testid="project-gate">
      <div className="app-modal w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <header className="flex justify-between items-start p-6 app-modal-header">
          <div>
            <h2 className="text-xl font-bold">{title}</h2>
            <p className="text-xs app-muted mt-1">
              {mode === 'start'
                ? 'Your work is always saved in a project folder on disk. Open a project or create a new one to start.'
                : mode === 'saveAs'
                  ? 'A copy of this project is written to a new folder, and you keep working there.'
                  : 'The project gets its own folder and is saved there straight away.'}
            </p>
          </div>
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy} className="app-muted hover:text-white text-xl leading-none" aria-label="Close" data-testid="project-gate.cancel">&times;</button>
          )}
        </header>

        <div className="p-6 space-y-6 overflow-y-auto">
          {busyLabel && <div className="app-card p-3 text-sm" data-testid="project-gate.busy">{busyLabel}</div>}
          {error && <div className="app-card p-3 text-sm text-red-300 whitespace-pre-wrap" role="alert" data-testid="project-gate.error">{error}</div>}

          {mode === 'start' && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Open a project</h3>
                <button type="button" className="app-button app-secondary" disabled={busy} onClick={onOpenFromDisk} data-testid="project-gate.open">Open from disk…</button>
              </div>
              {recentProjects.length ? (
                <ul className="space-y-1" data-testid="project-gate.recent">
                  {recentProjects.map((entry) => (
                    <li key={entry.path}>
                      <button type="button" disabled={busy} onClick={() => onOpenRecent(entry.path)} className="w-full text-left app-card px-3 py-2 hover:border-sky-400/60 disabled:opacity-50" title={entry.path}>
                        <div className="text-sm font-semibold truncate">{entry.name || 'Untitled Project'}</div>
                        <div className="text-[11px] app-muted truncate">{entry.path}</div>
                        {formatDate(entry.lastOpened) && <div className="text-[10px] app-muted">Opened {formatDate(entry.lastOpened)}</div>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs app-muted">No recent projects.</p>
              )}
            </section>
          )}

          {(
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">{mode === 'saveAs' ? 'New location' : mode === 'start' ? 'Or create a new project' : 'Name and location'}</h3>
              <label className="block text-xs space-y-1">
                <span className="app-muted">Project name</span>
                <input ref={nameRef} className="app-input w-full" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Harbour short" data-testid="project-gate.name" disabled={busy} />
              </label>
              <div className="flex items-center gap-2">
                <button type="button" className="app-button app-secondary" disabled={busy} data-testid="project-gate.pick-parent"
                  onClick={() => { void onPickParentFolder().then((folder) => { if (folder) setParent(folder); }); }}>
                  Choose location…
                </button>
                <span className="text-[11px] app-muted truncate" title={parent || undefined}>{parent || 'No folder chosen'}</span>
              </div>
              {target && <p className="text-[11px] app-muted" data-testid="project-gate.target">The project will be saved in <span className="font-mono">{target}</span></p>}
              {name.trim() && !folderName && <p className="text-[11px] text-amber-300">Use letters or numbers in the name.</p>}
              <div className="flex justify-end gap-2">
                {onCancel && <button type="button" className="app-button app-secondary" disabled={busy} onClick={onCancel}>Cancel</button>}
                <button type="button" className="app-button app-primary" disabled={busy || !target} data-testid="project-gate.create"
                  onClick={() => { if (parent && folderName) onCreate(name.trim(), parent); }}>
                  {createLabel}
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProjectGate;

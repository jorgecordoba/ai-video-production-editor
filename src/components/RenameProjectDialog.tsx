import React, { useState } from 'react';

/** The name of the open project (#189). Its folder keeps the one it has: other programs may use it. */
export const RenameProjectDialog: React.FC<{ name: string; onRename: (name: string) => void; onClose: () => void }> = ({ name, onRename, onClose }) => {
  const [value, setValue] = useState(name);
  /** The shortcuts of the page listen on the window: none of them acts behind this one, and Tab stays here. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape') onClose();
    if (event.key !== 'Tab') return;
    const parts = [...event.currentTarget.querySelectorAll<HTMLElement>('input, button:not(:disabled)')];
    const [from, to] = event.shiftKey ? [parts[0], parts.at(-1)] : [parts.at(-1), parts[0]];
    if (document.activeElement === from) { event.preventDefault(); to?.focus(); }
  };
  return (
    <div onKeyDown={onKeyDown} className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[300] p-4" role="dialog" aria-modal="true" aria-label="Rename project" data-testid="rename-project">
      <form className="app-modal w-full max-w-md p-6 space-y-4" onSubmit={(event) => { event.preventDefault(); if (value.trim()) onRename(value); }}>
        <h2 className="text-lg font-bold">Rename project</h2>
        <input className="app-input w-full" aria-label="Project name" value={value} maxLength={120} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setValue(event.target.value)} />
        <p className="text-xs app-muted">Only the name changes. The project stays in the same folder.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="app-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="app-button app-primary" disabled={!value.trim()}>Rename</button>
        </div>
      </form>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import type { ScriptRevision } from '../types';
import { readScriptRevisions, revisionChanges } from '../utils/scriptRevisions';

const MAX_ROWS = 500;

/** The saved versions of the script: read one, see what it changes and bring it back. */
export const ScriptRevisionsDialog: React.FC<{
    script: string;
    revisions?: ScriptRevision[];
    onRestore: (revision: ScriptRevision) => void;
    onClose: () => void;
}> = ({ script, revisions, onRestore, onClose }) => {
    const list = useMemo(() => readScriptRevisions(revisions).reverse(), [revisions]);
    const [openId, setOpenId] = useState<string | null>(() => (list.find((entry) => entry.script !== script) || list[0])?.id ?? null);
    const [all, setAll] = useState(false);
    const open = list.find((entry) => entry.id === openId) || null;
    const changes = useMemo(() => (open ? revisionChanges(script, open.script) : []), [open, script]);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="studio-workspace fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="script-revisions-title" data-testid="script-revisions-dialog" className="sync-dialog gap-3 text-sm" style={{ maxWidth: '56rem' }}>
                <h3 id="script-revisions-title" className="text-base font-bold">Script revisions</h3>
                {list.length === 0 ? <p className="text-xs text-gray-400">None yet. A revision is saved when Sync with script, deleting a scene or the Script Doctor changes the script.</p> : (
                    <div className="script-revisions">
                        <ul className="script-revisions__list" data-testid="script-revisions-list">
                            {(all ? list : list.slice(0, 50)).map((entry) => (
                                <li key={entry.id}>
                                    <button type="button" aria-pressed={entry.id === openId} onClick={() => setOpenId(entry.id)} data-testid="script-revision">
                                        <b>{entry.label}</b>{entry.script === script && <em>Current text</em>}
                                        <small>{Number.isNaN(Date.parse(entry.createdAt)) ? '' : new Date(entry.createdAt).toLocaleString()}</small>
                                        {entry.summary?.slice(0, 3).map((line, index) => <small key={index}>{line}</small>)}
                                    </button>
                                </li>
                            ))}
                            {!all && list.length > 50 && <li><button type="button" onClick={() => setAll(true)}>Show {list.length - 50} older ones</button></li>}
                        </ul>
                        {open && (
                            <div className="script-revisions__text" data-testid="script-revision-changes">
                                {changes.length === 0 ? <p className="text-gray-400">{open.script === script ? 'This is the script as it is now.' : 'Only blank lines or spaces differ.'}</p> : <>
                                    <p className="text-gray-400">Restoring it changes the script like this:</p>
                                    {changes.slice(0, MAX_ROWS).map((change, index) => <div key={index} className={change.kind === 'add' ? 'text-emerald-300' : 'text-red-300'}>{change.kind === 'add' ? '+' : '−'} {change.text}</div>)}
                                    {changes.length > MAX_ROWS && <p className="text-gray-400">…and {changes.length - MAX_ROWS} more lines.</p>}
                                </>}
                                <details><summary>Full text</summary><pre>{open.script}</pre></details>
                            </div>
                        )}
                    </div>
                )}
                <div className="flex items-center justify-end gap-2">
                    {open && open.script !== script && <p className="mr-auto text-xs text-gray-400">The script as it is now stays in this list.</p>}
                    <button type="button" autoFocus className="app-button app-secondary text-xs" onClick={onClose}>Close</button>
                    {open && <button type="button" className="app-button app-primary text-xs" disabled={open.script === script} onClick={() => onRestore(open)} data-testid="script-revision-restore">Restore this version</button>}
                </div>
            </div>
        </div>
    );
};

import React, { useId, useMemo, useState } from 'react';
import type { MediaItem, ShotPrompt } from '../../types';
import { screenOrder } from '../../utils/shotOrder';
import { FolderIcon } from '../icons';
import { cleanFolderName, cleanTag, slotOf, type AutoTag, type LibraryFolder } from '../../utils/libraryItems';

/** Tags of one item or of the selected ones: the app's own cannot be removed (#50). */
export const TagEditor: React.FC<{
    auto?: AutoTag[];
    tags: string[];
    /** Every tag of the user in this project, to pick from. */
    known: string[];
    onAdd: (tag: string) => void;
    onRemove: (tag: string) => void;
}> = ({ auto = [], tags, known, onAdd, onRemove }) => {
    const [text, setText] = useState('');
    const listId = useId();
    const add = () => { const tag = cleanTag(text); if (tag) onAdd(tag); setText(''); };
    return (
        <div className="lib-tags" data-testid="library-tags">
            <div className="lib-tags__list">
                {auto.map((tag) => <span key={tag.name} className="lib-tag lib-tag--auto" title="Set by the app">{tag.name}</span>)}
                {tags.map((tag) => <span key={tag} className="lib-tag">{tag}<button type="button" onClick={() => onRemove(tag)} aria-label={`Remove tag ${tag}`}>✕</button></span>)}
            </div>
            <form onSubmit={(event) => { event.preventDefault(); add(); }}>
                <input value={text} onChange={(event) => setText(event.target.value)} list={listId} maxLength={40} placeholder="Add a tag…" aria-label="Add a tag" className="app-input app-input--compact" data-testid="library-tag-input" />
                <button type="submit" className="app-button app-tertiary text-xs" disabled={!cleanTag(text)}>Add</button>
                <datalist id={listId}>{known.filter((tag) => !tags.includes(tag)).map((tag) => <option key={tag} value={tag} />)}</datalist>
            </form>
        </div>
    );
};

const PLACE: Record<string, string> = { frame: 'frame', take: 'take', 'start-frame': 'start frame', 'end-frame': 'end frame', sketch: 'sketch', pose: 'pose' };

/** Puts an image or a video back in its shot, in a new one or in another (#50). */
export const RestoreActions: React.FC<{
    item: MediaItem;
    shots: ShotPrompt[];
    onRestore: (target: number | 'new') => void;
}> = ({ item, shots, onRestore }) => {
    const ordered = useMemo(() => screenOrder(shots), [shots]);
    const [chosen, setChosen] = useState('');
    const slot = slotOf(item);
    if (!slot) return null;
    const own = item.archived && ordered.find((shot) => shot.shot === item.archived!.shot);
    const label = (shot: ShotPrompt) => shot.shotLabel || String(shot.shot);
    const single = slot !== 'frame' && slot !== 'take';
    return (
        <div className="lib-restore" data-testid="library-restore">
            {own && <button type="button" className="app-button app-primary text-xs" onClick={() => onRestore(own.shot)} data-testid="library-restore-own">Restore to shot {label(own)}</button>}
            {item.archived && <button type="button" className="app-button app-secondary text-xs" onClick={() => onRestore('new')} data-testid="library-restore-new">Restore as new shot</button>}
            {ordered.length > 0 && (
                <span className="lib-restore__assign"><select value={ordered.some((shot) => String(shot.shot) === chosen) ? chosen : ''} className="app-select app-select--compact" aria-label="Assign to shot" data-testid="library-assign" onChange={(event) => setChosen(event.target.value)}>
                    <option value="">Assign to shot…</option>
                    {ordered.map((shot) => <option key={shot.shot} value={shot.shot}>{`${label(shot)} · ${(shot.description || shot.prompt || 'Shot').slice(0, 60)}`}</option>)}
                </select>
                <button type="button" className="app-button app-secondary text-xs" disabled={!ordered.some((shot) => String(shot.shot) === chosen)} onClick={() => { onRestore(Number(chosen)); setChosen(''); }} data-testid="library-assign-apply">Assign</button></span>
            )}
            <p className="lib-note">{single ? `Goes in as its ${PLACE[slot]}; the one it replaces goes to Archived.` : `Goes in as a new ${slot === 'take' ? 'take' : 'frame version'}; the ones in the shot stay.`}</p>
        </div>
    );
};

/** The folder of one item or of the selected ones; undefined when they are in different ones (#51). */
export const FolderSelect: React.FC<{ folders: LibraryFolder[]; value: string | null | undefined; onMove: (folderId: string | null) => void }> = ({ folders, value, onMove }) => (
    <label className="lib-folder-select">
        <span>Folder</span>
        <select value={value === undefined ? '?' : value ?? ''} className="app-select app-select--compact" data-testid="library-move" onChange={(event) => onMove(event.target.value || null)}>
            {value === undefined && <option value="?" disabled>Several</option>}
            <option value="">No folder</option>
            {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </select>
    </label>
);

/** The user's folders in the sidebar; files are dropped on them (#51). */
export const FolderSidebar: React.FC<{
    folders: LibraryFolder[];
    counts: ReadonlyMap<string, number>;
    active: string | null;
    onOpen: (id: string) => void;
    /** Returns why it was not saved, or null. */
    onSave: (folder: LibraryFolder) => string | null;
    onDelete: (folder: LibraryFolder) => void;
    onDropItems: (folderId: string) => void;
}> = ({ folders, counts, active, onOpen, onSave, onDelete, onDropItems }) => {
    const [editing, setEditing] = useState<LibraryFolder | null>(null);
    const [problem, setProblem] = useState('');
    const [over, setOver] = useState<string | null>(null);
    const sorted = useMemo(() => [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), [folders]);
    const stop = () => { setEditing(null); setProblem(''); };
    const save = (leaving = false) => {
        if (!editing) return;
        if (!cleanFolderName(editing.name)) { stop(); return; }
        const failed = onSave(editing);
        // Leaving the box with a refused name drops it: the box must not stay open.
        if (failed && !leaving) setProblem(failed); else stop();
    };
    const field = editing && (
        <form className="lib-folder__form" onSubmit={(event) => { event.preventDefault(); save(); }}>
            <input autoFocus value={editing.name} maxLength={60} aria-label="Folder name" placeholder="Folder name" className="app-input app-input--compact" data-testid="library-folder-name"
                onChange={(event) => { setEditing({ ...editing, name: event.target.value }); setProblem(''); }}
                onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); stop(); } }} onBlur={() => save(true)} />
            {problem && <p className="lib-note lib-note--warn" role="alert">{problem}</p>}
        </form>
    );
    return (
        <>
            <div className="lib-sidebar__label lib-folder__head">Folders<button type="button" onClick={() => { setProblem(''); setEditing({ id: `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, name: '' }); }} aria-label="New folder" title="New folder" data-testid="library-new-folder">+</button></div>
            <ul className="lib-sidebar__list" role="list" data-testid="library-folders">
                {sorted.map((folder) => (editing?.id === folder.id ? <li key={folder.id}>{field}</li> : (
                    <li key={folder.id} className={`lib-folder ${over === folder.id ? 'lib-folder--over' : ''}`} data-testid="library-folder"
                        onDragOver={(event) => { if (event.dataTransfer.types.includes('application/x-library-items')) { event.preventDefault(); setOver(folder.id); } }}
                        onDragLeave={() => setOver((prev) => (prev === folder.id ? null : prev))}
                        onDrop={(event) => { event.preventDefault(); setOver(null); onDropItems(folder.id); }}>
                        <button type="button" className={`lib-sidebar__item ${active === folder.id ? 'lib-sidebar__item--active' : ''}`} onClick={() => onOpen(folder.id)} onDoubleClick={() => setEditing(folder)} title={folder.name}>
                            <FolderIcon className="lib-sidebar__icon" /><span className="lib-sidebar__text">{folder.name}</span><span className="lib-sidebar__count">{counts.get(folder.id) || 0}</span>
                        </button>
                        <span className="lib-folder__tools">
                            <button type="button" onClick={() => { setProblem(''); setEditing(folder); }} aria-label={`Rename folder ${folder.name}`} title="Rename" data-testid="library-folder-rename">✎</button>
                            <button type="button" onClick={() => onDelete(folder)} aria-label={`Delete folder ${folder.name}`} title="Delete the folder; its files stay in the Library" data-testid="library-folder-delete">✕</button>
                        </span>
                    </li>
                )))}
                {editing && !folders.some((folder) => folder.id === editing.id) && <li>{field}</li>}
                {folders.length === 0 && !editing && <li className="lib-folder__none">None yet. Files on disk are not moved.</li>}
            </ul>
        </>
    );
};

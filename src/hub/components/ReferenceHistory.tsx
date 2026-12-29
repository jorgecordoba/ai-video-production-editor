import { useState } from 'react';
import { hub, setActiveHistoryId, setFullResView } from '../state.ts';
import { patchReference } from '../references.ts';
import { buildVersionList, buildVersionNotes, getMainImageChange } from '../versions.ts';
import { imageDownload } from '../../utils/imageLink.ts';
import { projectStore } from '../../project/session.ts';
import { observer } from '../../state/observer.ts';
import type { ReferenceItem } from '../../types.ts';
import { DraftTextarea } from './DraftField.tsx';
import { HubWindow } from './HubWindow.tsx';

const History = ({ reference }: { reference: ReferenceItem }) => {
    const versions = buildVersionList(reference.imageVersions, reference.imageUrl);
    const current = versions.indexOf(reference.imageUrl ?? '');
    const [picked, setPicked] = useState<string>();
    const shown = picked && versions.includes(picked) ? versions.indexOf(picked) : Math.max(0, current);
    const url = versions[shown];
    const name = reference.name || 'Reference';
    const close = () => setActiveHistoryId(null);
    return (
        <HubWindow label={`History: ${name}`} className="max-w-5xl" onEscape={close} onClickOutside={close}>
            <div className="app-modal-header p-4 flex items-center justify-between">
                <div>
                    <div className="text-lg font-bold">History: {name}</div>
                    <div className="text-xs text-gray-400">Looking at an earlier image changes nothing until you make it the current one.</div>
                </div>
                <button type="button" onClick={close} className="text-gray-400 hover:text-white text-xl font-bold" aria-label="Close">&times;</button>
            </div>
            <div className="ref-history">
                <div className="ref-history__list" role="group" aria-label="Versions">
                    {versions.map((version, index) => ({ version, index })).reverse().map(({ version, index }) => (
                        <button key={`${index}-${version}`} type="button" aria-pressed={index === shown} onClick={() => setPicked(version)}>
                            <img src={version} alt="" />
                            <span>v{index + 1}{index === current ? ' · Current' : ''}</span>
                        </button>
                    ))}
                </div>
                {url && (
                    <div className="ref-history__view">
                        <img src={url} alt={`${name} v${shown + 1}`} />
                        <label className="pk-label" htmlFor="version-notes">Notes about v{shown + 1}</label>
                        <DraftTextarea
                            id="version-notes"
                            key={url}
                            value={buildVersionNotes(reference.imageVersionNotes, versions)[shown]}
                            onCommit={(text) => patchReference(reference.id, (now) => {
                                const list = buildVersionList(now.imageVersions, now.imageUrl);
                                return { imageVersionNotes: buildVersionNotes(now.imageVersionNotes, list).map((note, index) => (list[index] === url ? text : note)) };
                            })}
                            placeholder="What is good or wrong in it"
                            rows={2}
                            className="app-textarea"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className={`app-button ${shown === current ? 'app-secondary' : 'app-primary'}`} disabled={shown === current} onClick={() => patchReference(reference.id, (now) => getMainImageChange(now, url))}>
                                {shown === current ? `v${shown + 1} is the current one` : `Make v${shown + 1} the current one`}
                            </button>
                            <button type="button" className="app-button app-secondary" onClick={() => setFullResView({ url, title: `${name} v${shown + 1}` })}>Full view</button>
                            {imageDownload(url) && <a className="app-button app-secondary" {...imageDownload(url)}>Download</a>}
                        </div>
                    </div>
                )}
            </div>
        </HubWindow>
    );
};

/** The images a reference has had. It has one current image; the others are seen and brought back only here (#234). */
export const ReferenceHistory = observer(function ReferenceHistory() {
    const { activeHistoryId } = hub.get();
    const reference = activeHistoryId ? projectStore.get().references.find(({ id }) => id === activeHistoryId) : undefined;
    return reference ? <History key={reference.id} reference={reference} /> : null;
});

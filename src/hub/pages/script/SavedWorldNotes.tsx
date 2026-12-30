import { useId, useMemo, useState } from 'react';
import { STYLE_PRESETS } from '../../../data/styleData';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { downloadTextFile } from '../../../utils/fcpxmlExport.ts';
import { SETTING_FIELDS, SETTING_LIMITS, settingOf, type SettingField } from '../../../utils/setting.ts';
import { placesOfWorld, settingFromWorld, worldNotes, worldNotesText } from '../../../utils/worldNotes.ts';
import { HubWindow } from '../../components/HubWindow.tsx';
import { addReferenceSuggestions, getReferenceKey } from '../../references.ts';
import { updateSetting } from '../../setting.ts';
import { pushUiStatus } from '../../status.ts';

/** More in one list than anybody reads here would stop the page. */
const SHOWN = 200;
const Rest = ({ of }: { of: number }) => (of > SHOWN ? <p className="pk-hint">And {of - SHOWN} more: Copy all and Export JSON have them.</p> : null);

const styleLabel = (id: string) => STYLE_PRESETS.find((style) => style.id === id)?.label ?? id;

/** Setting as it would be with the notes: the text that is there first, and the user cuts it to size. */
const UseInSetting = ({ onClose }: { onClose: () => void }) => {
    const id = useId();
    const [texts, setTexts] = useState(() => {
        const { storyBible } = projectStore.now();
        const [now, saved] = [settingOf(storyBible), settingFromWorld(storyBible.worldbuilding)];
        const joined = (field: SettingField) => [now[field], now[field].includes(saved[field]) ? '' : saved[field]].filter(Boolean).join('\n');
        return { whenWhere: joined('whenWhere'), always: joined('always') };
    });
    const isTooLong = SETTING_FIELDS.some(({ id: field }) => texts[field].trim().length > SETTING_LIMITS[field]);
    return (
        <HubWindow label="Use in Setting" className="max-w-xl" onEscape={onClose}>
            <div className="app-modal-header p-4 flex items-start justify-between gap-3">
                <div>
                <h2 className="text-lg font-bold">Use in Setting</h2>
                <p className="pk-hint">From the era, the technology and the rules of your notes. Keep what is seen on screen. The notes stay as they are.</p>
                </div>
                <button type="button" className="edit-icon-btn" aria-label="Close" onClick={onClose}>×</button>
            </div>
            <div className="pk-stack setting-window">
                {SETTING_FIELDS.map(({ id: field, label, placeholder, rows }) => {
                    const over = texts[field].trim().length - SETTING_LIMITS[field];
                    return (
                        <div key={field} className="pk-field">
                            <label htmlFor={`${id}-${field}`} className="setting-box__label">{label}</label>
                            <textarea id={`${id}-${field}`} className="app-textarea" rows={rows + 2} value={texts[field]} placeholder={placeholder} aria-invalid={over > 0} aria-describedby={`${id}-${field}-count`}
                                onChange={(event) => setTexts({ ...texts, [field]: event.target.value })} />
                            <span id={`${id}-${field}-count`} className={`setting-box__count ${over > 0 ? 'setting-box__count--over' : ''}`}>{texts[field].trim().length} of {SETTING_LIMITS[field]}{over > 0 && ` · ${over} too many`}</span>
                        </div>
                    );
                })}
            </div>
            <div className="char-new__foot">
                <button type="button" className="app-button app-secondary" onClick={onClose}>Cancel</button>
                <button type="button" className="app-button app-primary" disabled={isTooLong} onClick={() => { updateSetting({ whenWhere: texts.whenWhere.trim(), always: texts.always.trim() }); onClose(); }}>Save in Setting</button>
            </div>
        </HubWindow>
    );
};

/** What the project has from the World step, to read and to take out (#245). Nothing here changes it. */
export const SavedWorldNotes = observer(function SavedWorldNotes() {
    const { storyBible: { worldbuilding }, references } = projectStore.get();
    const sections = useMemo(() => worldNotes(worldbuilding, styleLabel), [worldbuilding]);
    const places = useMemo(() => placesOfWorld(worldbuilding), [worldbuilding]);
    const [isOpen, setIsOpen] = useState(false);
    const [isUsing, setIsUsing] = useState(false);
    if (sections.length === 0) return null;
    const inConcept = new Set(references.map(getReferenceKey));
    const copyAll = async () => {
        try {
            await navigator.clipboard.writeText(worldNotesText(sections));
            pushUiStatus('World notes copied.');
        } catch {
            pushUiStatus('The browser did not let the app copy. Use Export JSON, or select the text.');
        }
    };
    return (
        <details className="script-section" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)} data-testid="world-notes">
            <summary className="script-section__summary"><span>Saved World notes</span><small>To read</small></summary>
            {isOpen && (
                <div className="world-notes">
                    <p className="pk-hint">The World step is gone. What you wrote there is here to read, and stays in the project file. No button of the app sends it to an AI; an agent that you connect can read it.</p>
                    <div className="world-notes__actions">
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => setIsUsing(true)}>Use in Setting…</button>
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => void copyAll()}>Copy all</button>
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => downloadTextFile('world-notes.json', JSON.stringify(worldbuilding, null, 2), 'application/json')}>Export JSON</button>
                    </div>
                    {sections.map(({ title, notes }) => (
                        <section key={title} aria-label={title}>
                            <h4>{title}</h4>
                            {notes.slice(0, SHOWN).map(({ name, lines }, index) => (
                                <div key={index} className="world-note">
                                    {name && <strong>{name}</strong>}
                                    {lines.length > 0 && <dl>{lines.map(([label, text], line) => <div key={line}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>}
                                </div>
                            ))}
                            <Rest of={notes.length} />
                        </section>
                    ))}
                    {places.length > 0 && (
                        <section aria-label="Places for Concept">
                            <h4>Places for Concept</h4>
                            {places.slice(0, SHOWN).map(({ name, description }, index) => {
                                const isThere = inConcept.has(getReferenceKey({ type: 'environment', name }));
                                return (
                                    <div key={index} className="world-notes__place">
                                        <span>{name}</span>
                                        <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isThere} aria-label={isThere ? `${name} is in Concept` : `Create ${name} in Concept`}
                                            onClick={() => { addReferenceSuggestions([{ type: 'environment', name, description }]); pushUiStatus(`${name} is in Concept › Environments, without an image.`); }}>{isThere ? 'In Concept' : 'Create place in Concept'}</button>
                                    </div>
                                );
                            })}
                            <Rest of={places.length} />
                        </section>
                    )}
                </div>
            )}
            {isUsing && <UseInSetting onClose={() => setIsUsing(false)} />}
        </details>
    );
});

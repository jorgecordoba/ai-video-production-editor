import { useId, useState } from 'react';
import type { ReferenceItem } from '../../../types';
import { HelpTip } from '../../../components/HelpTip.tsx';
import { observer } from '../../../state/observer.ts';
import { isKnownAdult } from '../../../utils/characterAge';
import { isCreatureReference } from '../../../utils/characterSheet';
import { isPartShown } from '../../castParts.ts';
import { composeCharacterImage } from '../../newCharacter.ts';
import { CHARACTER_PERSPECTIVE_OPTIONS } from '../../prompts/presets.ts';
import { resolveBaseReferenceMode } from '../../prompts/references.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { patchReference, type ReferenceChange } from '../../references.ts';
import { CameraAngleControl } from '../CameraAngleControl.tsx';
import { DraftTextarea } from '../DraftField.tsx';
import { PromptField } from '../PromptField.tsx';
import { BaseAgeField } from './BaseAgeField.tsx';
import { CharacterTypeSwitch } from './CharacterTypeSwitch.tsx';

const WARDROBES = [['auto', 'Auto'], ['neutral', 'Neutral'], ['outfit', 'Outfit']] as const;

/** What the main image is made from. */
export const CharacterPortraitTab = observer(function CharacterPortraitTab({ character }: { character: ReferenceItem }) {
    const id = useId();
    const [lock, setLock] = useState('');
    const update = (change: ReferenceChange) => patchReference(character.id, change);
    const wardrobe = character.baseReferenceMode || 'auto';
    const framing = character.characterPerspective || 'auto';
    const isAdult = isKnownAdult(character);
    const locks = character.consistencyLocks || [];
    // Auto that picks the neutral base (underwear or swimwear) is said, and can be changed.
    const usesWardrobe = wardrobe !== 'auto' || resolveBaseReferenceMode(character) === 'neutral';
    const usesFraming = framing !== 'auto' && framing !== 'full_body'; // the one every new character has, the same as Auto
    const usesType = isCreatureReference(character) || (character.isCreature === false && isCreatureReference({ ...character, isCreature: undefined }));
    /** What was in use when it opened stays until it closes, also when it is emptied here. */
    const [used] = useState({ wardrobe: usesWardrobe, framing: usesFraming, creature: usesType, locks: locks.length > 0, notes: Boolean(character.consistencyNotes) });
    const addLock = () => {
        const text = lock.trim();
        if (!text) return;
        update((now) => ({ consistencyLocks: [...new Set([...(now.consistencyLocks || []), text])] }));
        setLock('');
    };
    return (
        <div className="pk-stack char-form">
            <label className="pk-field">
                <span>Brief description</span>
                <DraftTextarea value={character.description} onCommit={(text) => update({ description: text })} placeholder="Who they are and what they look like" rows={2} className="app-textarea" />
            </label>
            <PromptField reference={character} compose={composeCharacterImage} />
            <div className="char-form__row">
                {isPartShown(used.wardrobe || usesWardrobe) && <div className="pk-field" role="group" aria-label="Base wardrobe">
                    <span className="help-pair">
                        Base wardrobe{wardrobe === 'auto' ? ` · auto: ${resolveBaseReferenceMode(character)}` : ''}
                        <HelpTip about="Base wardrobe">
                            <p>What the main image wears.</p>
                            <p><strong>Neutral:</strong> a plain base layer, so Outfits change cleanly. Only from 18.</p>
                            <p><strong>Outfit:</strong> their first outfit.</p>
                            <p><strong>Auto:</strong> Neutral for adults; Outfit for creatures, uniforms, armour, children, or when no age is set.</p>
                        </HelpTip>
                    </span>
                    <div className="pk-seg" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                        {WARDROBES.map(([mode, label]) => {
                            const isRefused = mode === 'neutral' && !isAdult;
                            return <button key={mode} type="button" disabled={isRefused} title={isRefused ? 'Only for adults: set the age, 18 or more' : undefined} aria-pressed={wardrobe === mode} onClick={() => update({ baseReferenceMode: mode })}>{label}</button>;
                        })}
                    </div>
                </div>}
                {isPartShown(used.framing || usesFraming) && <label className="pk-field">
                    <span>Framing</span>
                    <select value={framing} onChange={(event) => update({ characterPerspective: event.target.value as ReferenceItem['characterPerspective'] })} className="app-select">
                        {CHARACTER_PERSPECTIVE_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>}
                {isPartShown(used.creature || usesType) && <CharacterTypeSwitch character={character} onPick={(isCreature) => update({ isCreature })} />}
                <BaseAgeField age={character.baseAge} onPick={(baseAge) => update({ baseAge })} hint="The age the main image shows. The other ages are made from it." />
            </div>
            {getIsMultiAngleModel() && <CameraAngleControl yaw={character.cameraYaw} pitch={character.cameraPitch} onChange={(next) => update(next)} />}
            {isPartShown(used.locks || locks.length) && <div className="pk-field">
                <label className="char-form__label" htmlFor={id}>Consistency locks <small>short traits sent to Portrait, Angles, 3-View Sheet &amp; reference matching</small></label>
                <form className="char-form__add" onSubmit={(event) => { event.preventDefault(); addLock(); }}>
                    <input id={id} value={lock} onChange={(event) => setLock(event.target.value)} placeholder="e.g. dark wavy hair" className="app-input" />
                    <button type="submit" className="edit-text-btn edit-text-btn--outline" disabled={!lock.trim()}>Add</button>
                </form>
                {locks.length > 0 && (
                    <div className="pk-chips">
                        {locks.map((text) => (
                            <button key={text} type="button" className="pk-chip pk-chip--accent" aria-label={`Remove the lock ${text}`} onClick={() => update((now) => ({ consistencyLocks: (now.consistencyLocks || []).filter((item) => item !== text) }))}>{text} ×</button>
                        ))}
                    </div>
                )}
            </div>}
            {isPartShown(used.notes || character.consistencyNotes) && <label className="pk-field">
                <span>Consistency notes <small>one more sentence for Portrait, 3-View Sheet &amp; reference matching</small></span>
                <DraftTextarea value={character.consistencyNotes} onCommit={(text) => update({ consistencyNotes: text })} placeholder="Notes that must stay true in every version" rows={2} className="app-textarea" />
            </label>}
        </div>
    );
});

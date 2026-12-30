import type { CharacterAgeVariant, ReferenceItem } from '../../../types';
import { isRecord } from '../../../utils/savedLists.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { addAgeVariant, AGE_PRESETS, generateAgeVariant, generateAllAgeVariants, removeAgeVariant } from '../../ageVariants.ts';
import { patchReference } from '../../references.ts';
import { setFullResView } from '../../state.ts';
import { BaseAgeField } from './BaseAgeField.tsx';

/** The ages of one character: in the tab Ages of the cast and in the sheet. */
export const CharacterAgesPanel = observer(function CharacterAgesPanel({ character }: { character: ReferenceItem }) {
    const { id, name, imageUrl, baseAge } = character;
    const variants = (Array.isArray(character.ageVariants) ? character.ageVariants : []).filter(isRecord) as CharacterAgeVariant[];
    const pending = variants.filter((variant) => !variant.imageUrl && !variant.isGenerating).length;
    const remove = (variant: CharacterAgeVariant) => {
        const shots = projectStore.now().shotPrompts.filter(({ ageSelections }) => ageSelections?.[id] === variant.id).length;
        if (shots && !window.confirm(`Remove "${variant.label}"? ${shots} shot${shots === 1 ? ' uses' : 's use'} it; the next pictures show the main age. Undo brings it back.`)) return;
        removeAgeVariant(id, variant.id);
    };
    return (
        <>
            <div className="char-form__bar">
                <div className="char-form__age"><BaseAgeField label="Base age" age={baseAge} onPick={(years) => patchReference(id, { baseAge: years })} hint="The age the main image shows" /></div>
                {pending > 0 && <button type="button" className="edit-text-btn edit-text-btn--primary" onClick={() => void generateAllAgeVariants(id)} disabled={!imageUrl}>Generate {pending} missing</button>}
            </div>
            {!imageUrl && <div className="pk-alert pk-alert--warn">Generate the main image first: the ages are made from it.</div>}
            <div className="pk-chips">
                {AGE_PRESETS.filter(({ age }) => age !== baseAge && !variants.some((variant) => variant.age === age)).map(({ age, label }) => (
                    <button key={age} type="button" className="pk-chip" onClick={() => addAgeVariant(id, age, label)}>+ {label} · {age}</button>
                ))}
                <form className="pk-inline" onSubmit={(event) => { event.preventDefault(); const input = event.currentTarget.elements.namedItem('age') as HTMLInputElement; const age = Number(input.value); if (age > 0) { addAgeVariant(id, age); input.value = ''; } }}>
                    <input name="age" type="number" min={1} max={110} placeholder="Other age" aria-label="Other age" className="char-form__other-age" />
                    <button type="submit" className="edit-text-btn edit-text-btn--outline">Add</button>
                </form>
            </div>
            {variants.length > 0 && (
                <div className="fx-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(7.5rem, 1fr))' }}>
                    {variants.map((variant) => (
                        <div key={variant.id} className="fx-tile fx-tile--div" role="group" aria-label={`${name} at ${variant.age}`}>
                            <div className="fx-tile__thumb fx-tile__thumb--square" style={{ aspectRatio: '3 / 4' }}>
                                {variant.imageUrl ? <img src={variant.imageUrl} alt="" draggable={false} /> : <div className="fx-tile__placeholder" style={{ opacity: 0.35 }} />}
                                {variant.isGenerating && <div className="fx-tile__shimmer" />}
                                <span className="fx-tile__badge fx-tile__badge--left">{variant.age}</span>
                                <div className="fx-tile__actions">
                                    <button type="button" className="fx-tile__action fx-tile__action--primary" onClick={() => void generateAgeVariant(id, variant.id)} disabled={variant.isGenerating || !imageUrl} title={variant.imageUrl ? 'Generate again' : undefined} aria-label={variant.imageUrl ? 'Generate again' : undefined}>{variant.imageUrl ? 'Again' : 'Generate'}</button>
                                    {variant.imageUrl && <button type="button" className="fx-tile__action" onClick={() => setFullResView({ url: variant.imageUrl!, title: `${name} · ${variant.age}` })}>View</button>}
                                    <button type="button" className="fx-tile__action" onClick={() => remove(variant)} title="Remove this age">×</button>
                                </div>
                            </div>
                            <span className="fx-tile__name">{variant.label}</span>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
});

import { hub, setFullResView } from '../../state.ts';
import { addAgeVariant, AGE_PRESETS, generateAgeVariant, generateAllAgeVariants, removeAgeVariant } from '../../ageVariants.ts';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../../state/observer.ts';

/** The ages of every character. */
export const CharacterAges = observer(function CharacterAges() {
    const { conceptCharacterSubtab } = hub.get();
    const { references } = projectStore.get();
    const setReferences = getSessionWriters().setReferences;
    return (
        conceptCharacterSubtab === 'ages' && (
            <div className="pk-stack">
                <p className="pk-hint">One base age per character; every other age is derived from that base so identity stays locked. Pick a preset or type an age, then generate. Under-18 variants are always rendered fully clothed.</p>
                {references.filter(r => r.type === 'character').length === 0 && (
                    <div className="pk-empty"><strong>No characters yet</strong><span>Add a character in Base Ref first.</span></div>
                )}
                {references.filter(r => r.type === 'character').map((ref) => {
                    const variants = ref.ageVariants || [];
                    const pending = variants.filter((v) => !v.imageUrl && !v.isGenerating).length;
                    return (
                        <section key={`ages-${ref.id}`} className="pk-card">
                            <div className="pk-card__head">
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="w-12 h-12 rounded-md overflow-hidden flex-shrink-0" style={{ background: 'var(--edit-control-bg)' }}>
                                        {ref.imageUrl && <img src={ref.imageUrl} alt="" className="w-full h-full object-cover" />}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="pk-card__title">{ref.name}</div>
                                        <label className="pk-inline">Base age
                                            <input type="number" min={1} max={110} value={ref.baseAge ?? ''} placeholder="e.g. 32" onChange={(e) => setReferences(prev => prev.map(r => r.id === ref.id ? { ...r, baseAge: e.target.value ? Number(e.target.value) : undefined } : r))} />
                                        </label>
                                    </div>
                                </div>
                                <span className="pk-actions">
                                    {pending > 0 && <button type="button" className="edit-text-btn edit-text-btn--primary" onClick={() => { void generateAllAgeVariants(ref.id); }} disabled={!ref.imageUrl}>Generate {pending} missing</button>}
                                </span>
                            </div>
                            {!ref.imageUrl && <div className="pk-alert pk-alert--warn">Generate the base reference first — ages are derived from it.</div>}
                            <div className="pk-chips">
                                {AGE_PRESETS.filter((preset) => !variants.some((v) => v.age === preset.age) && preset.age !== ref.baseAge).map((preset) => (
                                    <button key={preset.age} type="button" className="pk-chip" onClick={() => addAgeVariant(ref.id, preset.age, preset.label)}>+ {preset.label} · {preset.age}</button>
                                ))}
                                <form className="pk-inline" onSubmit={(e) => { e.preventDefault(); const input = (e.currentTarget.elements.namedItem('age') as HTMLInputElement); const value = Number(input.value); if (value > 0) { addAgeVariant(ref.id, value); input.value = ''; } }}>
                                    <input name="age" type="number" min={1} max={110} placeholder="Custom age" aria-label="Custom age" />
                                    <button type="submit" className="edit-text-btn edit-text-btn--outline">Add</button>
                                </form>
                            </div>
                            {variants.length > 0 && (
                                <div className="fx-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(7.5rem, 1fr))' }}>
                                    {variants.map((variant) => (
                                        <div key={variant.id} className="fx-tile fx-tile--div" role="group" aria-label={`${ref.name} at ${variant.age}`}>
                                            <div className="fx-tile__thumb fx-tile__thumb--square" style={{ aspectRatio: '3 / 4' }}>
                                                {variant.imageUrl ? <img src={variant.imageUrl} alt="" draggable={false} /> : <div className="fx-tile__placeholder" style={{ opacity: 0.35 }} />}
                                                {variant.isGenerating && <div className="fx-tile__shimmer" />}
                                                <span className="fx-tile__badge fx-tile__badge--left">{variant.age}</span>
                                                <div className="fx-tile__actions">
                                                    <button type="button" className="fx-tile__action fx-tile__action--primary" onClick={() => { void generateAgeVariant(ref.id, variant.id); }} disabled={variant.isGenerating || !ref.imageUrl}>{variant.imageUrl ? 'Again' : 'Generate'}</button>
                                                    {variant.imageUrl && <button type="button" className="fx-tile__action" onClick={() => setFullResView({ url: variant.imageUrl!, title: `${ref.name} · ${variant.age}` })}>View</button>}
                                                    <button type="button" className="fx-tile__action" onClick={() => removeAgeVariant(ref.id, variant.id)} title="Remove this age">×</button>
                                                </div>
                                            </div>
                                            <span className="fx-tile__name">{variant.label}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </section>
                    );
                })}
            </div>
        )
    );
});

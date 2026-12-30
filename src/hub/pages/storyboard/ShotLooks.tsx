import type { ShotPrompt } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { openCharacterSheet } from '../../state.ts';
import { framesOfOtherAge } from '../../../utils/shotAge.ts';
import { confirmFrameAges, getAgeCandidatesForShot, getWardrobeCandidatesForShot, updateShotAge, updateShotWardrobeSelection } from '../../wardrobe.ts';

const SELECT = 'app-select flex-1 min-w-[7rem] text-[11px] py-1';

/** How each character looks in this shot: its age, when it has others (#242), and its outfit. */
export const ShotLooks = observer(function ShotLooks({ shot }: { shot: ShotPrompt }) {
    const ages = getAgeCandidatesForShot(shot);
    const wardrobe = getWardrobeCandidatesForShot(shot);
    const cast = [...new Map([...ages, ...wardrobe].map(({ character }) => [character.id, character.name])).entries()];
    if (cast.length === 0) return null;
    return (
        <div className="mt-2 p-2 bg-gray-900/60 border border-gray-700 rounded space-y-2">
            <div className="text-[10px] text-amber-300 uppercase tracking-wider font-bold">{ages.length === 0 ? 'Wardrobe' : wardrobe.length === 0 ? 'Age' : 'Age & Wardrobe'}</div>
            {cast.map(([id, name]) => {
                const age = ages.find(({ character }) => character.id === id);
                const worn = wardrobe.find(({ character }) => character.id === id);
                const auto = worn?.outfits.find((outfit) => outfit.id === worn.autoOutfitId);
                const main = Number(age?.character.baseAge) || 0;
                const hidden = worn?.hidden ?? 0;
                const notes = [
                    !worn?.selectedOutfitId && worn?.autoReason,
                    age?.chosen && (worn?.selectedOutfitId || auto) && 'Outfit is described in words only: its picture shows the main age.',
                    hidden > 0 && `${hidden === 1 ? '1 outfit is' : `${hidden} outfits are`} hidden: swimwear and underwear need an age of 18 or more.`,
                ].filter(Boolean);
                return (
                    <div key={id} className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] text-[var(--app-text)] min-w-[72px]">{name}</span>
                            {age && (
                                <select aria-label={`Age of ${name}`} value={age.chosen?.id ?? ''} onChange={(event) => updateShotAge(shot.shot, id, event.target.value || undefined)} className={SELECT}>
                                    <option value="">{main ? `Main age (${main})` : 'Main age'}</option>
                                    {age.ages.map((variant) => <option key={variant.id} value={variant.id} disabled={!variant.imageUrl}>{variant.label} · {variant.age}{variant.imageUrl ? '' : ' (no picture)'}</option>)}
                                </select>
                            )}
                            {worn && worn.outfits.length > 0 && (
                                <select aria-label={`Outfit of ${name}`} value={worn.selectedOutfitId ?? ''} onChange={(event) => updateShotWardrobeSelection(shot.shot, id, event.target.value || undefined)} className={SELECT}>
                                    <option value="">{auto ? `Auto (${auto.name})` : 'Auto'}</option>
                                    {worn.outfits.map((outfit) => <option key={outfit.id} value={outfit.id}>{outfit.name}</option>)}
                                </select>
                            )}
                        </div>
                        {age?.ages.some((variant) => !variant.imageUrl) && <button type="button" className="text-[11px] font-semibold text-[var(--app-accent-strong)] hover:underline" onClick={() => openCharacterSheet(id, 'ages')}>Make age pictures…</button>}
                        {notes.map((note) => <div key={String(note)} className="text-[11px] text-[var(--app-muted)]">{note}</div>)}
                    </div>
                );
            })}
            {framesOfOtherAge(shot, ages.map(({ character }) => character)).length > 0 && (
                <div className="text-[11px] text-[var(--app-warm)]" role="status">
                    The frame is from before this age was chosen, and is not filmed until you make it again or{' '}
                    <button type="button" className="font-semibold underline" onClick={() => confirmFrameAges(shot.shot)}>keep it</button>.
                </div>
            )}
        </div>
    );
});

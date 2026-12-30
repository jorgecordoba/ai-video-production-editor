import { hub } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { CharacterAgesPanel } from '../../components/characterSheet/CharacterAgesPanel.tsx';

/** The ages of every character. */
export const CharacterAges = observer(function CharacterAges() {
    const { conceptCharacterSubtab } = hub.get();
    const characters = projectStore.get().references.filter(({ type }) => type === 'character');
    return (
        conceptCharacterSubtab === 'ages' && (
            <div className="pk-stack">
                <p className="pk-hint">One base age per character; every other age is derived from that base so identity stays locked. Pick a preset or type an age, then generate. Under-18 variants are always rendered fully clothed.</p>
                {characters.length === 0 && (
                    <div className="pk-empty"><strong>No characters yet</strong><span>Add a character in Base Ref first.</span></div>
                )}
                {characters.map((character) => (
                    <section key={character.id} className="pk-card">
                        <div className="flex items-center gap-3 min-w-0">
                            <span className="w-12 h-12 rounded-md overflow-hidden flex-shrink-0" style={{ background: 'var(--edit-control-bg)' }}>
                                {character.imageUrl && <img src={character.imageUrl} alt="" className="w-full h-full object-cover" />}
                            </span>
                            <div className="pk-card__title">{character.name}</div>
                        </div>
                        <CharacterAgesPanel character={character} />
                    </section>
                ))}
            </div>
        )
    );
});

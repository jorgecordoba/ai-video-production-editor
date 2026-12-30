import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { CharacterOutfitsPanel, OutfitModelBar } from '../../components/characterSheet/CharacterOutfitsPanel.tsx';

/** The outfits of every character. */
export const CharacterOutfits = observer(function CharacterOutfits() {
    const characters = projectStore.get().references.filter(({ type }) => type === 'character');
    return (
        <div className="pk-stack char-stack">
            <OutfitModelBar />
            {characters.map((character) => (
                <section key={character.id} className="pk-card outfit-person" aria-label={`Outfits of ${character.name || 'this character'}`}>
                    <CharacterOutfitsPanel character={character} title={(
                        <div className="flex items-center gap-3 min-w-0">
                            <span className="w-12 h-12 rounded-md overflow-hidden flex-shrink-0" style={{ background: 'var(--edit-control-bg)' }}>
                                {character.imageUrl && <img src={character.imageUrl} alt="" className="w-full h-full object-cover" />}
                            </span>
                            <div className="pk-card__title">{character.name || 'Character'}</div>
                        </div>
                    )} />
                </section>
            ))}
        </div>
    );
});

import { hub, setNewCharacterOpen } from '../../state.ts';
import { CharacterCard } from '../../components/CharacterCard.tsx';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { CharacterAges } from './CharacterAges.tsx';
import { CharacterAngles } from './CharacterAngles.tsx';
import { CharacterOutfits } from './CharacterOutfits.tsx';

/** The cast: as cards, or one thing of everyone. */
export const CharacterCards = observer(function CharacterCards() {
    const { conceptCharacterSubtab } = hub.get();
    const characters = projectStore.get().references.filter(({ type }) => type === 'character');
    if (characters.length === 0) return <div className="pk-empty"><strong>No characters yet</strong><span>Add one from an idea or a photo, or take them from the script.</span><button type="button" className="app-button app-primary" onClick={() => setNewCharacterOpen(true)}>+ Add character</button></div>;
    if (conceptCharacterSubtab === 'angles') return <CharacterAngles />;
    if (conceptCharacterSubtab === 'outfits') return <CharacterOutfits />;
    if (conceptCharacterSubtab === 'ages') return <CharacterAges />;
    return <div className="char-wall">{characters.map((character) => <CharacterCard key={character.id} character={character} />)}</div>;
});

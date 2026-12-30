import { hub, openCharacterSheet, setFullResView, setNewCharacterOpen } from '../../state.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { composeCharacterImage, generateCharacterImage } from '../../newCharacter.ts';
import { writeReferencePromptWithAi } from '../../promptWriting.ts';
import { handleReferenceUpload, openLibraryPicker } from '../../libraryPicker.ts';
import { openRelightForReference } from '../../relight.ts';
import { patchReference } from '../../references.ts';
import { ReferenceCard } from '../../components/ReferenceCard.tsx';
import { CharacterCard } from '../../components/CharacterCard.tsx';
import { projectStore } from '../../../project/session.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../../state/observer.ts';

/** The cast as cards: with the main image, or in Angles with the angles. */
export const CharacterCards = observer(function CharacterCards() {
    const { conceptCharacterSubtab } = hub.get();
    const characters = projectStore.get().references.filter(({ type }) => type === 'character');
    if (conceptCharacterSubtab !== 'base_ref' && conceptCharacterSubtab !== 'angles') return null;
    if (characters.length === 0) return <div className="pk-empty"><strong>No characters yet</strong><span>Add one from an idea or a photo, or take them from the script.</span><button type="button" className="app-button app-primary" onClick={() => setNewCharacterOpen(true)}>+ Add character</button></div>;
    return (
        <div className="char-wall">
            {characters.map((character) => (conceptCharacterSubtab === 'base_ref' ? <CharacterCard key={character.id} character={character} /> : (
                <ReferenceCard
                    key={character.id}
                    reference={character}
                    compose={composeCharacterImage}
                    aspect="3 / 4"
                    showAngles
                    showCameraControls={getIsMultiAngleModel()}
                    onUpdate={patchReference}
                    onOpenSheet={(id) => openCharacterSheet(id, 'angles')}
                    onGenerateDetails={writeReferencePromptWithAi}
                    onRegenerateImage={(id) => void generateCharacterImage(id, character.name)}
                    onUpload={handleReferenceUpload}
                    onImportFromLibrary={(id) => openLibraryPicker({ kind: 'reference', id })}
                    onRemove={(id) => getSessionWriters().setReferences((all) => all.filter((item) => item.id !== id))}
                    onViewFull={(url, title) => setFullResView({ url, title })}
                    onRelight={openRelightForReference}
                />
            )))}
        </div>
    );
});

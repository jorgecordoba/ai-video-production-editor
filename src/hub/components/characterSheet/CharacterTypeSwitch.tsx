import type { ReferenceItem } from '../../../types';
import { isCreatureReference } from '../../../utils/characterSheet';

/** Human or creature. Until the user says it, what the texts tell is shown. */
export const CharacterTypeSwitch = ({ character, onPick }: { character: Pick<ReferenceItem, 'isCreature' | 'name' | 'description' | 'prompt' | 'tags'>; onPick: (isCreature: boolean) => void }) => {
    const isCreature = isCreatureReference(character);
    return (
        <div className="pk-field" role="group" aria-label="Character type">
            <span>Character type</span>
            <div className="pk-seg" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <button type="button" aria-pressed={!isCreature} onClick={() => onPick(false)}>Human</button>
                <button type="button" aria-pressed={isCreature} onClick={() => onPick(true)} title="Opens the Creature Workshop in the sheet">Creature</button>
            </div>
        </div>
    );
};

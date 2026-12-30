import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import type { ReferenceItem } from '../../../types';
import { missingAngles, repeatableAngles } from '../../characterAngles.ts';
import { handleGenerateCharacterAngles } from '../../characterSheets.ts';
import { AngleModelBar } from '../../components/characterSheet/AngleModelBar.tsx';
import { AngleTile, MissingAngleTile } from '../../components/characterSheet/AngleTile.tsx';
import { handleGenerateAllCharacterAngles } from '../../outfitAngles.ts';
import { getReferenceAngleMeta } from '../../prompts/presets.ts';
import { openCharacterSheet } from '../../state.ts';

const AngleRow = observer(function AngleRow({ character }: { character: ReferenceItem }) {
    const { id, imageUrl, isGeneratingAngles, multiAngleStale } = character;
    const name = character.name || 'Character';
    const angles = getReferenceAngleMeta(character);
    const again = multiAngleStale ? repeatableAngles(character) : [];
    return (
        <section className="pk-card angle-row" aria-label={name}>
            <div className="angle-row__main">
                <button type="button" className="angle-tile__picture" aria-label={`Open ${name}`} onClick={() => openCharacterSheet(id, 'angles')}>
                    {imageUrl ? <><img src={imageUrl} alt="" /><span className="fx-tile__badge fx-tile__badge--left">Main</span></> : <span>No image yet</span>}
                </button>
                <strong className="angle-tile__name" title={name}>{name}</strong>
                <div className="pk-chips">
                    <span className="pk-chip">{angles.length} angle{angles.length === 1 ? '' : 's'}</span>
                    {isGeneratingAngles && <span className="pk-chip pk-chip--accent">Generating…</span>}
                    {multiAngleStale && angles.length > 0 && <span className="pk-chip pk-chip--warn" title="Made before the main image was changed: they show an older look">Out of date</span>}
                </div>
                {again.length > 0 && <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={!imageUrl || isGeneratingAngles} onClick={() => void handleGenerateCharacterAngles(id, { angles: again })}>Generate {again.length} again</button>}
                <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => openCharacterSheet(id, 'angles')}>More angles…</button>
            </div>
            <div className="angle-row__tiles">
                {!imageUrl && <p className="pk-hint angle-row__hint">Generate the main image first: the angles are made from it.</p>}
                {angles.map((angle) => <AngleTile key={angle.id} character={character} angle={angle} />)}
                {imageUrl && missingAngles(character).map((preset) => <MissingAngleTile key={preset.id} character={character} preset={preset} />)}
            </div>
        </section>
    );
});

/** The angles of everyone, a row for each. */
export const CharacterAngles = observer(function CharacterAngles() {
    const characters = projectStore.get().references.filter(({ type }) => type === 'character');
    const missing = characters.reduce((sum, character) => sum + (character.imageUrl ? missingAngles(character).length : 0), 0);
    const isBusy = characters.some(({ isGeneratingAngles }) => isGeneratingAngles);
    return (
        <div className="pk-stack char-stack">
            <AngleModelBar hint="Made from the main image. Click one to see it whole; Set as main makes it the main image.">
                {missing > 0 && <button type="button" className="edit-text-btn edit-text-btn--primary" disabled={isBusy} onClick={() => void handleGenerateAllCharacterAngles()}>Generate {missing} missing angle{missing === 1 ? '' : 's'}</button>}
            </AngleModelBar>
            {characters.map((character) => <AngleRow key={character.id} character={character} />)}
        </div>
    );
});

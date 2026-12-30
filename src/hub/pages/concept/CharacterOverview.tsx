import type { ReactNode } from 'react';
import type { ReferenceItem } from '../../../types';
import { describeVoice, resolveCharacterVoice } from '../../../utils/characterVoice';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { getAnglesToMake, openConceptBatch } from '../../conceptBatch.ts';
import { getReferenceAngleMeta } from '../../prompts/presets.ts';
import { openCharacterSheet, setVoicePickerTarget } from '../../state.ts';
import { buildVersionList } from '../../versions.ts';

const count = (amount: number, one: string) => (amount > 0 ? `${amount} ${one}${amount === 1 ? '' : 's'}` : null);

/** One thing of a character: how it is, and the way to where it is changed. */
const Cell = ({ of, label, says, isLate, without, onOpen }: { without?: string; of: string; label: string; says: string | null; isLate?: boolean; onOpen: () => void }) => (
    <td><button type="button" className="cast-table__cell" aria-label={`${label} of ${of}: ${says ?? without ?? 'none'}`} onClick={onOpen}>{says ? <span className={`pk-chip ${isLate ? 'pk-chip--warn' : ''}`}>{says}</span> : <span className="cast-table__none">{without ?? '—'}</span>}</button></td>
);

const Row = observer(function Row({ character }: { character: ReferenceItem }) {
    const { id, imageUrl, multiAngleStale, baseAge } = character;
    const name = character.name || 'Untitled';
    const versions = buildVersionList(character.imageVersions, imageUrl).length;
    const angles = count(getReferenceAngleMeta(character).length, 'angle');
    const voice = resolveCharacterVoice(character) ?? undefined;
    const cell = (label: string, says: string | null, onOpen: () => void, isLate = false, without?: string): ReactNode => <Cell without={without} of={name} label={label} says={says} isLate={isLate} onOpen={onOpen} />;
    return (
        <tr>
            <th scope="row">
                <button type="button" className="cast-table__cell cast-table__person" onClick={() => openCharacterSheet(id, 'portrait')}>
                    <span className="cast-table__thumb">{imageUrl && <img src={imageUrl} alt="" />}</span>
                    <span><strong title={name}>{name}</strong>{Number.isFinite(baseAge) ? <small>Age {baseAge}</small> : null}</span>
                </button>
            </th>
            {cell('Main portrait', imageUrl ? (versions > 1 ? `${versions} versions` : 'Ready') : 'Missing', () => openCharacterSheet(id, 'portrait'), !imageUrl)}
            {cell('Angles', angles && `${angles}${multiAngleStale ? ' · out of date' : ''}`, () => openCharacterSheet(id, 'angles'), Boolean(multiAngleStale))}
            {cell('3-View Sheet', character.characterSheetUrl ? 'Ready' : null, () => openCharacterSheet(id, 'sheet'))}
            {cell('Outfits', count(character.outfits?.length ?? 0, 'outfit'), () => openCharacterSheet(id, 'outfits'))}
            {cell('Ages', count(character.ageVariants?.length ?? 0, 'age'), () => openCharacterSheet(id, 'ages'))}
            {cell('Voice', voice ? describeVoice(voice) : null, () => setVoicePickerTarget(id), false, 'Project voice')}
        </tr>
    );
});

/** What each character has and lacks, to look at: a click opens it where it is changed (#237). */
export const CharacterOverview = observer(function CharacterOverview() {
    const characters = projectStore.get().references.filter(({ type }) => type === 'character');
    const lacking = getAnglesToMake().filter(({ problem }) => !problem);
    const views = lacking.reduce((sum, { jobs }) => sum + jobs.length, 0);
    return (
        <div className="pk-stack">
            <div className="cast-table__top">
                <p className="pk-hint">Click anything to open it in the sheet of the character.</p>
                {views > 0 && <button type="button" className="edit-text-btn edit-text-btn--outline" title="Nothing is made yet: Batch shows them with their price" onClick={() => openConceptBatch(lacking.map(({ character }) => character.id))}>Add {views} missing angle{views === 1 ? '' : 's'} to Batch…</button>}
            </div>
            <div className="cast-table__wrap">
                <table className="cast-table">
                    <thead><tr>{['Character', 'Main portrait', 'Angles', '3-View Sheet', 'Outfits', 'Ages', 'Voice'].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
                    <tbody>{characters.map((character) => <Row key={character.id} character={character} />)}</tbody>
                </table>
            </div>
        </div>
    );
});

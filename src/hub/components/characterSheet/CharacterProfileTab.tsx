import type { CharacterProfile } from '../../../services/geminiService';
import type { ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { cancelProfileWriting, dismissProfileWriting, emptyProfileFields, fillProfileWithAi, profileWritingOf, undoProfileWriting } from '../../profileWriting.ts';
import { patchReference } from '../../references.ts';
import { hub } from '../../state.ts';
import { DraftTextarea } from '../DraftField.tsx';
import { DoDontField } from './DoDontField.tsx';
import { NotWrittenRow, WritingRow } from '../WritingRow.tsx';

type Text = [keyof CharacterProfile, string, string];
/** They go into the video prompt that is written for a shot (shotPromptText.ts), with Do and don't. */
const FILMING: Text[] = [
    ['voiceNotes', 'Voice notes', 'Accent, age and colour of the voice'],
    ['speechStyle', 'Speech style', 'Formal or casual, pace, tone'],
    ['personalityNotes', 'Personality', 'Character and emotional tone'],
    ['gestureNotes', 'Gestures', 'How they move'],
    ['characterGoals', 'Goals', 'What they want or need'],
    ['characterArc', 'Story arc', 'How they change'],
];
const OUTFITS: Text[] = [['designNotes', 'Design notes', 'Wardrobe, silhouette, materials']];
const OWN: Text[] = [['backstory', 'Backstory', 'What happened before the story']];

/** Who the character is. The voice itself is beside the tabs. */
export const CharacterProfileTab = observer(function CharacterProfileTab({ character }: { character: ReferenceItem }) {
    const writing = profileWritingOf(hub.get().profileWriting, character.id);
    const empty = emptyProfileFields(character).length;
    const field = ([key, name, example]: Text) => (
        <label key={key} className="pk-field">
            <span>{name}</span>
            <DraftTextarea value={character[key]} onCommit={(text) => patchReference(character.id, { [key]: text })} placeholder={example} rows={3} className="app-textarea" />
        </label>
    );
    return (
        <div className="pk-stack char-form">
            <div className="char-form__bar">
                <p className="pk-hint">AI reads the script and fills only the empty fields (text only). What you wrote stays.</p>
                <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={empty === 0 || writing?.state === 'writing'} title={empty === 0 ? 'Nothing is empty. Clear a field to have it written.' : undefined} onClick={() => void fillProfileWithAi(character.id)}>Auto-fill from script</button>
            </div>
            {writing?.state === 'writing' && <WritingRow what="the profile" by={writing.by} startedAt={writing.startedAt} onCancel={() => cancelProfileWriting(character.id)} />}
            {writing?.state === 'failed' && <NotWrittenRow message={writing.message} onRetry={() => void fillProfileWithAi(character.id)} onClose={() => dismissProfileWriting(character.id)} />}
            {writing?.state === 'written' && (
                <div className="prompt-writing" data-testid="prompt-writing">
                    <span className="prompt-writing__text" role="status">{writing.count === 1 ? '1 field was filled' : `${writing.count} fields were filled`} by AI.</span>
                    <span className="prompt-writing__actions">
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => undoProfileWriting(character.id)}>Undo</button>
                        <button type="button" className="edit-icon-btn" aria-label="Close this message" onClick={() => dismissProfileWriting(character.id)}>×</button>
                    </span>
                </div>
            )}
            <section className="char-form__group" aria-label="Used in Filming video prompts">
                <h3>Used in Filming video prompts</h3>
                <div className="char-form__pairs">{FILMING.map(field)}</div>
                <DoDontField character={character} />
            </section>
            <section className="char-form__group" aria-label="Used in Outfits planning">
                <h3>Used in Outfits planning</h3>
                {OUTFITS.map(field)}
            </section>
            <section className="char-form__group" aria-label="Notes for you">
                <h3>Notes for you (no prompt uses them)</h3>
                {OWN.map(field)}
            </section>
        </div>
    );
});

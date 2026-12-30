import type { CharacterProfile } from '../../../services/geminiService';
import type { ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { cancelProfileWriting, dismissProfileWriting, emptyProfileFields, fillProfileWithAi, profileWritingOf, undoProfileWriting } from '../../profileWriting.ts';
import { patchReference } from '../../references.ts';
import { hub } from '../../state.ts';
import { DraftTextarea } from '../DraftField.tsx';
import { DoDontField } from './DoDontField.tsx';
import { NotWrittenRow, WritingRow } from '../WritingRow.tsx';

const TEXTS: Array<[keyof CharacterProfile, string, string]> = [
    ['voiceNotes', 'Voice notes', 'Accent, age and colour of the voice'],
    ['speechStyle', 'Speech style', 'Formal or casual, pace, tone'],
    ['personalityNotes', 'Personality', 'Character and emotional tone'],
    ['gestureNotes', 'Gestures', 'How they move'],
    ['backstory', 'Backstory', 'What happened before the story'],
    ['characterGoals', 'Goals', 'What they want or need'],
    ['characterArc', 'Story arc', 'How they change'],
    ['designNotes', 'Design notes', 'Wardrobe, silhouette, materials'],
];

/** Who the character is. The voice itself is beside the tabs. */
export const CharacterProfileTab = observer(function CharacterProfileTab({ character }: { character: ReferenceItem }) {
    const writing = profileWritingOf(hub.get().profileWriting, character.id);
    const empty = emptyProfileFields(character).length;
    return (
        <div className="pk-stack char-form">
            <div className="char-form__bar">
                <p className="pk-hint">AI reads the script and fills only the empty fields. What you wrote stays.</p>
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
            <div className="char-form__pairs">
                {TEXTS.map(([field, name, example]) => (
                    <label key={field} className="pk-field">
                        <span>{name}</span>
                        <DraftTextarea value={character[field]} onCommit={(text) => patchReference(character.id, { [field]: text })} placeholder={example} rows={3} className="app-textarea" />
                    </label>
                ))}
            </div>
            <DoDontField character={character} />
        </div>
    );
});

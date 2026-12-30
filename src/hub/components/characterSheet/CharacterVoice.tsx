import type { ReferenceItem } from '../../../types';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { describeVoice, resolveCharacterVoice } from '../../../utils/characterVoice';
import { setVoicePickerTarget } from '../../state.ts';

/** The voice of a character, or the one of the project it speaks with. */
export const CharacterVoice = observer(function CharacterVoice({ character }: { character: ReferenceItem }) {
    const { defaultVoice } = projectStore.get().storyBible;
    const own = resolveCharacterVoice(character);
    const text = own ? describeVoice(own) : `Project voice (${defaultVoice ? describeVoice(defaultVoice) : 'ElevenLabs default'})`;
    return (
        <div className="char-voice" data-testid="character-voice">
            <div className="min-w-0">
                <div className="pk-label">Voice</div>
                <div className="char-voice__name" title={text}>{text}</div>
            </div>
            <button type="button" className="edit-text-btn edit-text-btn--outline" data-testid="character-voice-button" aria-label="Choose the voice" onClick={() => setVoicePickerTarget(character.id)}>Choose…</button>
        </div>
    );
});

import { CharacterCards } from './CharacterCards.tsx';
import { UserCircleIcon } from '../../../components/icons';
import { describeVoice } from '../../../utils/characterVoice';
import { isPartShown } from '../../castParts.ts';
import { hub, setNewCharacterOpen, setVoicePickerTarget } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';

/** The cast: base images, angles, outfits and ages. */
export const ConceptCharacters = observer(function ConceptCharacters() {
    const { conceptEntityTab } = hub.get();
    const { storyBible } = projectStore.get();
    return (
        conceptEntityTab === 'characters' && (
            <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="p-2 bg-indigo-500/20 rounded-lg">
                            <UserCircleIcon className="w-6 h-6 text-indigo-400" />
                        </div>
                        <h3 className="text-xl font-bold text-white">Characters</h3>
                        {isPartShown(storyBible.defaultVoice) && <button
                            type="button"
                            data-testid="project-voice-button"
                            onClick={() => setVoicePickerTarget('project')}
                            title="Voice for characters that have none of their own"
                            className="ml-2 text-[11px] px-2 py-1 rounded border border-gray-700 bg-gray-800/70 text-gray-300 hover:border-indigo-500 hover:text-white"
                        >
                            Project voice: {storyBible.defaultVoice ? describeVoice(storyBible.defaultVoice) : 'ElevenLabs default'}
                        </button>}
                    </div>
                    <div className="flex items-center gap-2">
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => setNewCharacterOpen(true)}>+ Add character</button>
                    </div>
                </div>
                <CharacterCards />
            </div>
        )
    );
});

import { CharacterAges } from './CharacterAges.tsx';
import { CharacterOutfits } from './CharacterOutfits.tsx';
import { CharacterCards } from './CharacterCards.tsx';
import { UserCircleIcon } from '../../../components/icons';
import { describeVoice } from '../../../utils/characterVoice';
import { hub, setNewCharacterOpen, setVoicePickerTarget } from '../../state.ts';
import { handleGenerateAllCharacterAngles } from '../../outfitAngles.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';

/** The cast: base images, outfits and ages. */
export const ConceptCharacters = observer(function ConceptCharacters() {
    const { conceptEntityTab, conceptCharacterSubtab } = hub.get();
    const { storyBible } = projectStore.get();
    return (
        conceptEntityTab === 'characters' && (
            <div>
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <div className="p-2 bg-indigo-500/20 rounded-lg">
                            <UserCircleIcon className="w-6 h-6 text-indigo-400" />
                        </div>
                        <h3 className="text-xl font-bold text-white">Characters</h3>
                        <button
                            type="button"
                            data-testid="project-voice-button"
                            onClick={() => setVoicePickerTarget('project')}
                            title="Voice for characters that have none of their own"
                            className="ml-2 text-[11px] px-2 py-1 rounded border border-gray-700 bg-gray-800/70 text-gray-300 hover:border-indigo-500 hover:text-white"
                        >
                            Project voice: {storyBible.defaultVoice ? describeVoice(storyBible.defaultVoice) : 'ElevenLabs default'}
                        </button>
                    </div>
                    <div className="flex items-center gap-2">
                        {conceptCharacterSubtab === 'angles' && (
                            <button
                                onClick={handleGenerateAllCharacterAngles}
                                className="text-xs font-semibold px-3 py-1.5 rounded bg-indigo-700/70 text-white hover:bg-indigo-600"
                            >
                                Generate All Angles
                            </button>
                        )}
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => setNewCharacterOpen(true)}>+ Add character</button>
                    </div>
                </div>
                {conceptCharacterSubtab === 'angles' && (
                    <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-lg p-3 mb-4">
                        Standard angle set from base reference: left side, right side, back view, and face close-up.
                    </div>
                )}
                <CharacterCards />
                <CharacterOutfits />
                <CharacterAges />
            </div>
        )
    );
});

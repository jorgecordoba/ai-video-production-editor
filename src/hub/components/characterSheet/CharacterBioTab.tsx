import type { ReferenceItem } from '../../../types';
import { DraftTextarea } from '../DraftField.tsx';
import type { ReferenceChange } from '../../references.ts';
import { observer } from '../../../state/observer.ts';

/** Who the character is. */
export const CharacterBioTab = observer(function CharacterBioTab({ character, onUpdate }: {
    character: ReferenceItem;
    onUpdate: (id: string, change: ReferenceChange) => void;
}) {
    const update = (change: ReferenceChange) => onUpdate(character.id, change);
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <DraftTextarea
                value={character.personalityNotes}
                onCommit={(text) => update({ personalityNotes: text })}
                placeholder="Personality & emotional tone"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.voiceNotes}
                onCommit={(text) => update({ voiceNotes: text })}
                placeholder="Voice, accent, cadence"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.speechStyle}
                onCommit={(text) => update({ speechStyle: text })}
                placeholder="Speech style (formal, casual, pace, tone)"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.gestureNotes}
                onCommit={(text) => update({ gestureNotes: text })}
                placeholder="Gesture / motion notes"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.doDontRules}
                onCommit={(text) => update({ doDontRules: text })}
                placeholder="Do / Don't rules"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.backstory}
                onCommit={(text) => update({ backstory: text })}
                placeholder="Backstory & history"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.characterGoals}
                onCommit={(text) => update({ characterGoals: text })}
                placeholder="Needs, goals, or motivations"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.characterArc}
                onCommit={(text) => update({ characterArc: text })}
                placeholder="Arc / change over story"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
        </div>
    );
});

import { hub, setExtraShotIdea, setExtraShotPosition } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { getEffectiveExtraShotPosition, getExtraShotPositionGroups, handleGenerateExtraShot } from '../../extraShot.ts';
import { addReferenceSuggestions } from '../../references.ts';
import { DraftTextarea } from '../../components/DraftField.tsx';
import { UsesSetting } from '../../components/UsesSetting.tsx';
import { observer } from '../../../state/observer.ts';

/** Asks for one more shot of the scene. */
export const ExtraShotPanel = observer(function ExtraShotPanel() {
    const { shotPrompts } = projectStore.get();
    const { extraShotIdea, isGeneratingExtraShot, extraShotSuggestions } = hub.get();
    const effectiveExtraShotPosition = getEffectiveExtraShotPosition();
    const extraShotPositionGroups = getExtraShotPositionGroups();
    return (
        shotPrompts.length > 0 && (
            <div className="bg-gray-800/70 border border-gray-700 rounded-xl p-4">
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap gap-3 items-start">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Insert</span>
                            <select
                                value={effectiveExtraShotPosition}
                                onChange={(e) => setExtraShotPosition(e.target.value)}
                                data-testid="extra-shot-position"
                                title="Where the new shot goes"
                                className="bg-gray-700 text-white text-xs font-bold py-1 px-2 rounded focus:outline-none"
                            >
                                {extraShotPositionGroups.length === 1
                                    ? extraShotPositionGroups[0].options.map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))
                                    : extraShotPositionGroups.map((group) => (
                                        <optgroup key={group.label} label={group.label}>
                                            {group.options.map((option) => (
                                                <option key={option.value} value={option.value}>{option.label}</option>
                                            ))}
                                        </optgroup>
                                    ))}
                            </select>
                        </div>
                        <DraftTextarea
                            value={extraShotIdea}
                            onCommit={(text) => setExtraShotIdea(text)}
                            placeholder="Extra shot idea or type (e.g., 'insert close-up of the pendant under rain')"
                            className="min-w-0 flex-[1_1_16rem] min-h-[60px] bg-gray-900 border border-gray-700 rounded-lg p-2 text-sm text-gray-200"
                        />
                        <span className="help-pair"><button
                            onClick={handleGenerateExtraShot}
                            disabled={isGeneratingExtraShot || !extraShotIdea.trim() || !effectiveExtraShotPosition}
                            title={!extraShotIdea.trim() ? 'Describe the extra shot first' : undefined}
                            data-testid="add-extra-shot"
                            className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 px-4 rounded-lg text-sm"
                        >
                            {isGeneratingExtraShot ? 'Generating...' : 'Add Extra Shot'}
                        </button><UsesSetting use="extra" /></span>
                    </div>
                    {extraShotSuggestions.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Suggested references</span>
                                <button
                                    onClick={() => addReferenceSuggestions(extraShotSuggestions)}
                                    className="text-xs font-semibold text-indigo-300 hover:text-indigo-200"
                                >
                                    Add all
                                </button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {extraShotSuggestions.map((ref) => (
                                    <button
                                        key={`${ref.type}-${ref.name}`}
                                        onClick={() => addReferenceSuggestions([ref])}
                                        className="text-xs font-semibold bg-gray-900 border border-gray-700 text-gray-200 px-3 py-1 rounded-full hover:border-indigo-500"
                                    >
                                        Add {ref.type}: {ref.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        )
    );
});

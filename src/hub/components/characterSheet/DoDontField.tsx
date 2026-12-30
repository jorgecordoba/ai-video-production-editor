import { useEffect, useRef, useState } from 'react';
import type { ReferenceItem } from '../../../types';
import { PromptRefiner } from '../../../components/filming/PromptRefiner';
import { MAX_RULES_IN_SHOT, formatDoDont, isTooLongToSort, parseDoDont, rulesWithin } from '../../../utils/doDont.ts';
import { refineDoDontWithAi } from '../../profileWriting.ts';
import { patchReference } from '../../references.ts';
import { DraftTextarea } from '../DraftField.tsx';

/** Do and don't, always in one format: put in order without AI on leaving the field, and AI only proposes (#243). */
export const DoDontField = ({ character }: { character: ReferenceItem }) => {
    const [isTyping, setIsTyping] = useState(false);
    const save = (text: string) => patchReference(character.id, { doDontRules: text });
    const { dos, donts } = parseDoDont(character.doDontRules);
    const isHuge = isTooLongToSort(character.doDontRules);
    const rules = formatDoDont(character.doDontRules);
    // Whoever closes the sheet waits for no answer.
    const asking = useRef<AbortController | null>(null);
    useEffect(() => () => asking.current?.abort(new Error('Cancelled.')), []);
    const refine = (instruction: string) => {
        asking.current?.abort(new Error('Cancelled.'));
        asking.current = new AbortController();
        return refineDoDontWithAi(character.id, instruction, asking.current.signal);
    };
    const left = [dos, donts].reduce((sum, list) => sum + list.length - rulesWithin(list, MAX_RULES_IN_SHOT).length, 0);
    return (
        <div className="pk-field do-dont">
            <div className="do-dont__head">
                <label className="char-form__label" htmlFor="character-do-dont">Do and don&apos;t</label>
                <PromptRefiner
                    testId="character.do-dont-refine"
                    current={rules}
                    what="rules"
                    needsInstruction={false}
                    placeholder="Optional: what should change? e.g. fewer rules, more physical"
                    onRefine={refine}
                    onStop={() => asking.current?.abort(new Error('Cancelled.'))}
                    warn={(text) => {
                        const now = parseDoDont(text);
                        const fewer = ([['DO', dos, now.dos], ["DON'T EVER", donts, now.donts]] as const)
                            .filter(([, had, has]) => has.length < had.length)
                            .map(([name, had, has]) => `${has.length} ${name} (yours: ${had.length})`);
                        return fewer.length ? `The proposal has fewer rules: ${fewer.join(', ')}. Check that nothing you need is missing.` : '';
                    }}
                    onAccept={save}
                />
            </div>
            <DraftTextarea
                id="character-do-dont"
                aria-describedby="character-do-dont-hint"
                value={isTyping ? character.doDontRules : rules}
                onCommit={(text) => { setIsTyping(true); save(text); }}
                onBlur={(event) => { if (!isTyping && event.target.value === rules) return; setIsTyping(false); const text = formatDoDont(event.target.value); if (text !== event.target.value) save(text); }}
                placeholder={"DO: limps on the left leg\nDON'T EVER: takes off the gloves"}
                rows={4}
                className="app-textarea"
            />
            <p id="character-do-dont-hint" className="pk-hint">One rule per line. The app sorts them into DO and DON&apos;T EVER, and they go into the video prompt that AI writes in Filming.</p>
            {isHuge && <p className="pk-hint do-dont__left" role="status">Too long to be sorted: only the first rules go to Filming. Shorten the text.</p>}
            {!isHuge && left > 0 && <p className="pk-hint do-dont__left" role="status">Too long: {left === 1 ? 'the last rule does' : `the last ${left} rules do`} not go to Filming. Shorten the text or use fewer rules.</p>}
        </div>
    );
};

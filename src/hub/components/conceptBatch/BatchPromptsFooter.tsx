import { imagePriceTitles } from '../../../utils/imagePrices.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { closeConceptBatch, getBatchPlan, isChosen, setBatchStep } from '../../conceptBatch.ts';
import { getWriter, PROMPT_LIMIT_MS, writePrompts } from '../../promptWriting.ts';
import { hub } from '../../state.ts';
import { UsesSetting } from '../UsesSetting.tsx';

/** First step: how much there is, and what is still to write. */
export const BatchPromptsFooter = observer(function BatchPromptsFooter() {
    const { promptBatch, conceptBatch } = hub.get();
    const { empty, count, total, prices } = getBatchPlan();
    const out = projectStore.get().references.filter((reference) => !reference.imageUrl && !isChosen(conceptBatch, reference)).length;
    const { by, limitMs } = getWriter();
    const isToWrite = empty.length > 0;
    return (
        <div className="batch-foot">
            <div className="batch-foot__summary">
                <span><strong>{count} image{count === 1 ? '' : 's'}</strong>{isToWrite && ` · ${empty.length} without a prompt`}{out > 0 && ` · ${out} left out`}{total && <> · <strong title={imagePriceTitles(prices)}>{total}</strong></>}</span>
                {isToWrite && !promptBatch && <span className="pk-hint">{by} writes them from the descriptions; no image is made.{limitMs > PROMPT_LIMIT_MS.cloud && ` It may take up to ${limitMs / 60_000} minutes for each.`}</span>}
            </div>
            <div className="batch-foot__actions">
                <button type="button" className="app-button app-secondary" onClick={closeConceptBatch}>Close</button>
                {isToWrite && <span className="help-pair"><button type="button" className={`app-button ${promptBatch ? 'app-secondary' : 'app-primary'}`} disabled={Boolean(promptBatch || conceptBatch.making)} onClick={() => void writePrompts(empty.map(({ id }) => id))}>Write {empty.length} missing prompt{empty.length === 1 ? '' : 's'}</button><UsesSetting use="prompts" /></span>}
                <button type="button" className={`app-button ${isToWrite ? 'app-secondary' : 'app-primary'}`} disabled={count === 0} onClick={() => setBatchStep('confirm')}>Next: confirm{count > 0 && ` ${count}${total ? ` (${total})` : ''}`}</button>
            </div>
        </div>
    );
});

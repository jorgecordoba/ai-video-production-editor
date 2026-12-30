import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { dismissAskedPrompts, dismissBatchResult, getAskedPrompts, stopBatch, undoAskedPrompts } from '../../conceptBatch.ts';
import { cancelPromptBatch, needsPrompt, promptWritingOf, writePrompts } from '../../promptWriting.ts';
import { hub } from '../../state.ts';
import { Seconds } from '../WritingRow.tsx';

const Bar = ({ done, total }: { done: number; total: number }) => <span className="batch-progress__bar" aria-hidden="true"><span style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }} /></span>;

/** What is being written or made now, with its stop, and how the last one went. */
export const BatchNews = observer(function BatchNews({ onShowWritten }: { onShowWritten: () => void }) {
    const { conceptBatch: { making, result, step }, promptBatch, promptWriting } = hub.get();
    const { written, failed, left, by } = getAskedPrompts();
    const writing = promptBatch && promptWritingOf(promptWriting, promptBatch.id);
    const retry = failed.filter(needsPrompt);
    const again = result ? projectStore.get().references.filter(({ id }) => result.failed.some((failure) => failure.id === id)).length : 0;
    return (
        <>
            {promptBatch && (
                <div className="batch-news">
                    <span className="pk-spinner" aria-hidden="true" />
                    <span className="batch-news__text">
                        <strong role="status">Writing prompt {promptBatch.index} of {promptBatch.total}: {promptBatch.name || 'Untitled'}…</strong>
                        <span className="pk-hint">{writing?.state === 'writing' && <>{writing.by} · <Seconds since={writing.startedAt} /> · </>}{written.length} written. You can read and change those already.</span>
                    </span>
                    <Bar done={promptBatch.index - 1} total={promptBatch.total} />
                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={cancelPromptBatch}>Stop</button>
                </div>
            )}
            {step === 'prompts' && !promptBatch && written.length + failed.length > 0 && (
                <div className={`batch-news ${failed.length ? 'batch-news--warn' : ''}`} data-testid="batch-written">
                    <span className="batch-news__text">
                        <strong role="status">{written.length} prompt{written.length === 1 ? '' : 's'} written{by ? ` by ${by}` : ''}{failed.length ? ` · ${failed.length} failed` : ''}{left ? ` · ${left} not written` : ''}</strong>
                        <span className="pk-hint">No image was made. Read them, and change what you want, before you go on.</span>
                    </span>
                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={onShowWritten}>Read them</button>
                    {retry.length > 0 && <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => void writePrompts(retry.map(({ id }) => id))}>Retry {retry.length} failed</button>}
                    {written.length > 0 && <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={undoAskedPrompts}>Undo all</button>}
                    <button type="button" className="edit-icon-btn" aria-label="Close this message" onClick={dismissAskedPrompts}>×</button>
                </div>
            )}
            {making && (
                <div className="batch-news">
                    <span className="pk-spinner" aria-hidden="true" />
                    <span className="batch-news__text">
                        <strong role="status">{making.index ? `Making image ${making.index} of ${making.total}: ${making.name}…` : 'Starting…'}</strong>
                        <span className="pk-hint">{making.isStopping ? 'It stops after this one, which is already paid.' : 'You can close this window: it goes on, and the bar of Concept tells where it is.'}</span>
                    </span>
                    <Bar done={making.index - 1} total={making.total} />
                    <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={making.isStopping} onClick={stopBatch}>Stop</button>
                </div>
            )}
            {!making && result && (
                <div className={`batch-news ${result.failed.length ? 'batch-news--warn' : ''}`} data-testid="batch-made">
                    <span className="batch-news__text">
                        <strong role="status">{result.made} of {result.total} image{result.total === 1 ? '' : 's'} made{result.isStopped ? ' · stopped' : ''}{result.failed.length ? ` · ${result.failed.length} failed` : ''}</strong>
                        {result.failed.length > 0 && <ul className="batch-news__why">{result.failed.map(({ id, name, message }, index) => <li key={`${id}-${index}`}>{name && <strong>{name}: </strong>}{message}</li>)}</ul>}
                        {again > 0 && <span className="pk-hint">{again === 1 ? 'It is' : 'They are'} still selected: go to the second step to try again.</span>}
                    </span>
                    <button type="button" className="edit-icon-btn" aria-label="Close this message" onClick={dismissBatchResult}>×</button>
                </div>
            )}
        </>
    );
});

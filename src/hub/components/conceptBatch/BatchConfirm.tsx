import { useEffect, useRef } from 'react';
import { MagicWandIcon } from '../../../components/icons';
import { imagePriceTitles } from '../../../utils/imagePrices.ts';
import { cleanReviewText } from '../../../utils/directImageReview.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { getAnglePrice, resolveAngleModel } from '../../angles.ts';
import { closeConceptBatch, generateBatch, getBatchPlan, getBatchSize, isChosen, priceInBatch, setBatchStep, setWriteEmpty } from '../../conceptBatch.ts';
import { angleModelLabel } from '../../models.ts';
import { UsesSetting } from '../UsesSetting.tsx';
import { getWriter, needsPrompt, writePrompts } from '../../promptWriting.ts';
import { formatCinemascopeLabel } from '../../prompts/style.ts';
import { getReferenceModelLabel } from '../../referenceModels.ts';
import { hub } from '../../state.ts';
import { app } from '../../../app/appState.ts';
import { PriceCompare } from '../../../components/PriceCompare';
import { pricesOfReferences, takeImageModel } from '../../imagePricesOfModels.ts';
import { anglesRow, GROUPS } from '../../conceptBatchRows.ts';

/** Second step: what is paid. */
export const BatchConfirm = observer(function BatchConfirm({ onEdit, onWrite }: { onEdit: (row: string) => void; onWrite: () => void }) {
    const { conceptBatch, referenceAspectRatio } = hub.get();
    const { making, writeEmpty } = conceptBatch;
    const { chosen, empty, angles, count, prices, total, problem } = getBatchPlan();
    const out = projectStore.get().references.filter((reference) => !reference.imageUrl && !isChosen(conceptBatch, reference)).length;
    const again = chosen.filter(({ imageUrl }) => imageUrl).length;
    const cancel = useRef<HTMLButtonElement>(null);
    // Never on the button that pays: a key still held down would press it.
    useEffect(() => cancel.current?.focus(), []);
    const unread = empty.length > 0 && !writeEmpty;
    const { by } = getWriter();
    // They may differ: some models charge for the images that are sent.
    const units = [...new Map((chosen.length ? chosen.map(priceInBatch) : [getAnglePrice()]).map((price) => [price?.label, price])).values()].sort((a, b) => (a?.usd ?? 0) - (b?.usd ?? 0));
    const kinds = [...GROUPS.map(({ type, label, one }) => {
        const some = chosen.filter((reference) => reference.type === type).length;
        return some && `${some} ${(some === 1 ? one : label).toLowerCase()}`;
    }), angles.length && `${count - chosen.length} character angle${count - chosen.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
    const stats: Array<[string, string, string, string?]> = [
        ['Images to generate', String(count), [kinds, again && `${again} made again`, out && `${out} left out`].filter(Boolean).join(' · ')],
        ['Model & format', chosen.length ? getReferenceModelLabel() : angleModelLabel(resolveAngleModel()), `${getBatchSize(!chosen.length)} · ${formatCinemascopeLabel(referenceAspectRatio)}${chosen.length && angles.length ? ` · angles with ${angleModelLabel(resolveAngleModel())}` : ''}`],
        ['Price per image', units.map((price) => price?.label || 'Not known').join(' or '), chosen.length && angles.length ? `Each angle: ${getAnglePrice()?.label || 'not known'}` : 'One paid image each', imagePriceTitles(units)],
        ['Total', total || 'Not known', total ? 'The provider bills the final amount' : 'The app has no price for it here', imagePriceTitles(prices)],
    ];
    return (
        <>
            <div className="batch-confirm">
                <div className="batch-confirm__cards">
                    {stats.map(([label, value, hint, title]) => (
                        <div key={label} className={`batch-stat ${label === 'Total' ? 'batch-stat--accent' : ''}`} title={title}>
                            <span className="batch-stat__label">{label}</span>
                            <strong className="batch-stat__value">{value}</strong>
                            <span className="pk-hint">{hint}</span>
                        </div>
                    ))}
                </div>
                {chosen.length > 0 && !making && <PriceCompare options={pricesOfReferences(chosen)} page="batch" isImage isInside isPro={app.get().uiMode === 'pro'} count={chosen.length} onUse={takeImageModel} onLeave={closeConceptBatch} />}
                {problem && <div className="pk-alert pk-alert--danger" role="alert">{problem}</div>}
                {empty.length > 0 && (
                    <div className="pk-alert pk-alert--warn batch-confirm__empty">
                        <div className="batch-confirm__empty-top">
                            <span><strong>{empty.length} of these {empty.length === 1 ? 'has' : 'have'} no prompt yet.</strong> Better write and read them before you pay for the images.</span>
                            <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={Boolean(making)} onClick={() => { onWrite(); void writePrompts(empty.map(({ id }) => id)); }}>Write them now, to read them first</button>
                        </div>
                        <label><input type="checkbox" checked={writeEmpty} disabled={Boolean(making)} onChange={(event) => setWriteEmpty(event.target.checked)} /> Write the empty prompts from title and description, and generate without reading them first ({by})</label>
                        <UsesSetting use="prompts" />
                    </div>
                )}
                <div className="batch-confirm__list">
                    <div className="batch-confirm__list-head"><strong>Included: {count} image{count === 1 ? '' : 's'}</strong><span className="pk-hint">Click one to read or change its prompt</span></div>
                    {chosen.map((reference) => (
                        <button key={reference.id} type="button" className="batch-confirm__row" onClick={() => onEdit(reference.id)}>
                            <span className="batch-confirm__cat">{GROUPS.find(({ type }) => type === reference.type)?.one}</span>
                            <strong>{cleanReviewText(reference.name) || 'Untitled'}</strong>
                            <span className="batch-confirm__snippet">{needsPrompt(reference) ? 'No prompt' : cleanReviewText(reference.prompt, 200)}</span>
                            <span className="batch-confirm__unit">{priceInBatch(reference)?.label}</span>
                        </button>
                    ))}
                    {angles.map(({ character, jobs }) => (
                        <button key={character.id} type="button" className="batch-confirm__row" onClick={() => onEdit(anglesRow(character.id))}>
                            <span className="batch-confirm__cat">Angles</span>
                            <strong>{cleanReviewText(character.name) || 'Untitled'}</strong>
                            <span className="batch-confirm__snippet">{jobs.map(({ label }) => label).join(', ')}</span>
                            <span className="batch-confirm__unit">{getAnglePrice()?.label}{jobs.length > 1 && ` × ${jobs.length}`}</span>
                        </button>
                    ))}
                    {count === 0 && <p className="pk-hint batch-group__none">Nothing is selected.</p>}
                </div>
            </div>
            <div className="batch-foot">
                <button type="button" className="app-button app-secondary" onClick={() => setBatchStep('prompts')}>Back to prompts</button>
                <div className="batch-foot__actions">
                    <button ref={cancel} type="button" className="app-button app-secondary" onClick={closeConceptBatch}>{making ? 'Close' : 'Cancel'}</button>
                    <button type="button" className="app-button app-primary" disabled={Boolean(making || problem || unread || count === 0)} title={unread ? 'Write the empty prompts first, or tick the box above' : imagePriceTitles(prices)} onClick={() => void generateBatch()}>
                        <MagicWandIcon className="w-4 h-4" /> Generate {count} image{count === 1 ? '' : 's'}{total && ` (${total})`}
                    </button>
                </div>
            </div>
        </>
    );
});

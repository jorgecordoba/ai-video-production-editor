import { useState } from 'react';
import type { ReferenceItem } from '../../../types.ts';
import { imagePriceTitle } from '../../../utils/imagePrices.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { getAnglePrice, resolveAngleModel } from '../../angles.ts';
import { angleModelLabel } from '../../models.ts';
import { isPartShown } from '../../castParts.ts';
import { closeConceptBatch, getAnglesToMake, getAskedPrompts, getBatchSize, getLookalikes, isChosen, setBatchStep, stateInBatch } from '../../conceptBatch.ts';
import { getReferenceAngleMeta } from '../../prompts/presets.ts';
import { formatCinemascopeLabel } from '../../prompts/style.ts';
import { getReferenceModelLabel, projectImagePrice } from '../../referenceModels.ts';
import { hub } from '../../state.ts';
import { HubWindow } from '../HubWindow.tsx';
import { BatchConfirm } from './BatchConfirm.tsx';
import { BatchDetail } from './BatchDetail.tsx';
import { BatchPromptsFooter } from './BatchPromptsFooter.tsx';
import { BatchNews } from './BatchNews.tsx';
import { BatchTree } from './BatchTree.tsx';
import { anglesRow, GROUPS, type BatchFilter } from '../../conceptBatchRows.ts';

/** What the tree lists: the groups, with the rows that pass the filter. */
const getRows = (filter: BatchFilter, search: string) => {
    const { conceptBatch } = hub.get();
    const { references } = projectStore.get();
    const { repeats } = getLookalikes();
    const { written, failed } = getAskedPrompts();
    const passes = (reference: ReferenceItem) => {
        if (search.trim() && !(reference.name || '').toLowerCase().includes(search.trim().toLowerCase())) return false;
        if (filter === 'chosen') return isChosen(conceptBatch, reference);
        if (filter === 'written') return written.includes(reference) || failed.includes(reference);
        const state = stateInBatch(reference);
        return filter === 'all' || state === 'empty' || state === 'failed' || (repeats.has(reference.id) && isChosen(conceptBatch, reference));
    };
    return GROUPS.map((group) => {
        const all = references.filter(({ type }) => type === group.type);
        return { ...group, all, shown: all.filter(passes) };
    }).filter(({ all }) => all.length > 0);
};

/** Many images of Concept at once: first their prompts, then their price (#237). */
export const ConceptBatchWindow = observer(function ConceptBatchWindow() {
    const { conceptBatch, referenceAspectRatio, referenceImageModel } = hub.get();
    const { references } = projectStore.get();
    const [filter, setFilter] = useState<BatchFilter>('all');
    const [search, setSearch] = useState('');
    const [picked, setPicked] = useState<string | null>(null);
    const groups = getRows(filter, search);
    const isAnglesShown = (filter === 'all' || filter === 'chosen') && isPartShown(references.some((reference) => reference.type === 'character' && getReferenceAngleMeta(reference).length > 0), conceptBatch.angles.length > 0);
    const angles = isAnglesShown ? getAnglesToMake().filter(({ character }) => filter === 'all' || conceptBatch.angles.includes(character.id)).filter(({ character }) => !search.trim() || (character.name || '').toLowerCase().includes(search.trim().toLowerCase())) : [];
    const rows = [...groups.flatMap(({ shown }) => shown.map(({ id }) => id)), ...angles.map(({ character }) => anglesRow(character.id))];
    // What is being read stays, also when it no longer passes the filter: writing its prompt would take it away.
    const isThere = picked && (references.some(({ id }) => id === picked) || angles.some(({ character }) => anglesRow(character.id) === picked));
    const firstToDo = groups.flatMap(({ shown }) => shown).find((reference) => isChosen(conceptBatch, reference));
    const asked = angles.find(({ character, problem }) => !problem && conceptBatch.angles.includes(character.id));
    const active = isThere ? picked : asked ? anglesRow(asked.character.id) : firstToDo?.id ?? rows[0] ?? null;
    const step = (by: number) => { const next = rows[rows.indexOf(active ?? '') + by]; if (next) setPicked(next); };
    const isOnlyAngles = conceptBatch.angles.length > 0 && !references.some((reference) => isChosen(conceptBatch, reference));
    const price = isOnlyAngles ? getAnglePrice() : projectImagePrice(referenceImageModel, referenceAspectRatio, 0);
    return (
        <HubWindow label="Batch generate" className="batch-win" onEscape={closeConceptBatch}>
            <div className="app-modal-header batch-win__head">
                <h2 className="text-lg font-bold">Batch generate</h2>
                <ol className="batch-steps">
                    {([['prompts', '1', 'Prompts & selection'], ['confirm', '2', 'Confirm & generate']] as const).map(([id, number, name]) => (
                        <li key={id}><button type="button" className="batch-step" aria-current={conceptBatch.step === id ? 'step' : undefined} onClick={() => setBatchStep(id)}><span className="batch-step__num">{number}</span> {name}</button></li>
                    ))}
                </ol>
                <span className="batch-win__spec" title={imagePriceTitle(price)}>
                    {isOnlyAngles ? angleModelLabel(resolveAngleModel()) : getReferenceModelLabel()} · {getBatchSize(isOnlyAngles)} · {formatCinemascopeLabel(referenceAspectRatio)}{price?.label && <> · <strong>{price.label}{price.usd ? ' / image' : ''}</strong></>}
                </span>
                <button type="button" onClick={closeConceptBatch} className="edit-icon-btn" aria-label="Close">&times;</button>
            </div>
            <BatchNews onShowWritten={() => { setFilter('written'); setBatchStep('prompts'); }} />
            {conceptBatch.step === 'prompts' ? (
                <>
                    <div className="batch-body">
                        <BatchTree groups={groups} angles={angles} active={active} onPick={setPicked} filter={filter} onFilter={setFilter} search={search} onSearch={setSearch} />
                        <BatchDetail
                            active={active}
                            onStep={step}
                            isFirst={rows.indexOf(active ?? '') <= 0}
                            isLast={rows.indexOf(active ?? '') === rows.length - 1}
                        />
                    </div>
                    <BatchPromptsFooter />
                </>
            ) : <BatchConfirm onEdit={(id) => { setFilter('all'); setSearch(''); setPicked(id); setBatchStep('prompts'); }} onWrite={() => { setFilter('all'); setBatchStep('prompts'); }} />}
        </HubWindow>
    );
});

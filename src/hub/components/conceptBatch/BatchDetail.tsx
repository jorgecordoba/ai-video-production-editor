import type { KeyboardEvent } from 'react';
import type { ReferenceItem } from '../../../types.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { getAnglePrice, resolveAngleModel } from '../../angles.ts';
import { chooseAngles, chooseReferences, getAnglesToMake, getLookalikes, isChosen } from '../../conceptBatch.ts';
import { composeConceptPrompt } from '../../concepts.ts';
import { angleModelLabel } from '../../models.ts';
import { patchReference } from '../../references.ts';
import { hub } from '../../state.ts';
import { DraftTextarea } from '../DraftField.tsx';
import { PriceTag } from '../PriceTag.tsx';
import { PromptField } from '../PromptField.tsx';
import { anglesRow, GROUPS } from '../../conceptBatchRows.ts';

type Steps = { onStep: (by: number) => void; isFirst: boolean; isLast: boolean };

const Head = ({ kind, name, isIn, isDisabled, onTick, onStep, isFirst, isLast }: Steps & { kind: string; name: string; isIn: boolean; isDisabled?: boolean; onTick: (isIn: boolean) => void }) => (
    <div className="batch-detail__head">
        <div className="batch-detail__title">
            <span className="batch-detail__type">{kind}</span>
            <h3>{name || 'Untitled'}</h3>
        </div>
        <span className="batch-detail__tools">
        <label className="batch-detail__include"><input type="checkbox" checked={isIn} disabled={isDisabled} onChange={(event) => onTick(event.target.checked)} /> Include</label>
        <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isFirst} title="Alt + ↑" onClick={() => onStep(-1)}>Prev</button>
        <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isLast} title="Alt + ↓" onClick={() => onStep(1)}>Next</button>
        </span>
    </div>
);

const Lookalike = observer(function Lookalike({ reference, isIn }: { reference: ReferenceItem; isIn: boolean }) {
    const { repeats, otherTimes } = getLookalikes();
    const repeated = repeats.get(reference.id);
    const other = repeated ?? otherTimes.get(reference.id);
    if (!other || reference.imageUrl) return null;
    return (
        <div className="pk-alert pk-alert--warn char-bar__alert">
            <span>{repeated ? 'Looks like the same as' : 'The same place, at another time of the day, as'} <strong>{other.name}</strong>{other.imageUrl ? ', which has its image' : ''}. Left out, it stays in the project without an image.</span>
            <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => chooseReferences([reference.id], !isIn)}>{isIn ? 'Leave this one out' : 'Include it'}</button>
        </div>
    );
});

const OfReference = observer(function OfReference({ reference, ...steps }: Steps & { reference: ReferenceItem }) {
    const { conceptBatch, referenceImageModel } = hub.get();
    const isIn = isChosen(conceptBatch, reference);
    const failure = conceptBatch.result?.failed.find(({ id }) => id === reference.id);
    return (
        <>
            <Head {...steps} kind={GROUPS.find(({ type }) => type === reference.type)?.one || ''} name={reference.name} isIn={isIn} onTick={(to) => chooseReferences([reference.id], to)} />
            <Lookalike reference={reference} isIn={isIn} />
            {failure && isIn && <div className="pk-alert pk-alert--danger" role="alert">Its image was not made. {failure.message}</div>}
            {reference.imageUrl && (
                <div className="batch-detail__existing">
                    <img src={reference.imageUrl} alt="" />
                    <p className="pk-hint">{isIn ? 'It has an image: a new one is made and paid for. The one of now stays in its history.' : 'It has its image. Tick Include to make another one from this prompt.'}</p>
                </div>
            )}
            <label className="pk-field">
                <span>Description</span>
                <DraftTextarea rows={2} value={reference.description} onCommit={(description) => patchReference(reference.id, { description })} placeholder="What it is and what it looks like" className="app-textarea" />
            </label>
            <PromptField reference={reference} compose={(now) => composeConceptPrompt(now, referenceImageModel)} emptyHint="Write it yourself, or let AI write it from the description. You read it before any image is paid." />
        </>
    );
});

const OfAngles = observer(function OfAngles({ item, ...steps }: Steps & { item: ReturnType<typeof getAnglesToMake>[number] }) {
    const { conceptBatch } = hub.get();
    const { character, jobs, problem } = item;
    return (
        <>
            <Head {...steps} kind="Character angles" name={character.name} isIn={!problem && conceptBatch.angles.includes(character.id)} isDisabled={Boolean(problem)} onTick={(to) => chooseAngles([character.id], to)} />
            {problem && <div className="pk-alert pk-alert--warn" role="alert">{problem}</div>}
            <div className="batch-detail__existing">
                <img src={character.imageUrl!} alt="" />
                <p className="pk-hint">Made from this image with {angleModelLabel(resolveAngleModel())}, one paid image for each view. <PriceTag price={getAnglePrice()} per="angle" /></p>
            </div>
            <ul className="batch-views">
                {jobs.map(({ label, prompt }) => <li key={label}><details className="pk-details"><summary>{label}</summary><div className="pk-details__body"><p className="batch-detail__sent">{prompt}</p></div></details></li>)}
            </ul>
        </>
    );
});

/** The one picked in the tree: what it is, its prompt and whether it is made. */
export const BatchDetail = observer(function BatchDetail({ active, ...steps }: Steps & { active: string | null }) {
    const reference = projectStore.get().references.find(({ id }) => id === active);
    const angles = reference ? undefined : getAnglesToMake().find(({ character }) => anglesRow(character.id) === active);
    const onKeyDown = (event: KeyboardEvent) => {
        if (!event.altKey || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
        event.preventDefault();
        steps.onStep(event.key === 'ArrowDown' ? 1 : -1);
    };
    return (
        <section className="batch-detail" aria-label="The one selected" onKeyDown={onKeyDown}>
            {reference ? <OfReference key={reference.id} reference={reference} {...steps} />
                : angles ? <OfAngles key={active} item={angles} {...steps} />
                    : <p className="pk-hint">Nothing here with this filter.</p>}
        </section>
    );
});

import { useId } from 'react';
import type { ReferenceItem } from '../../types.ts';
import PromptPreview from '../../components/PromptPreview';
import { observer } from '../../state/observer.ts';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';
import { isPartShown } from '../castParts.ts';
import { hub } from '../state.ts';
import { getIsMultiAngleModel, getReferenceModelLabel, isReferenceModelBaseImageOnly } from '../referenceModels.ts';
import { cancelPromptWriting, dismissPromptWriting, promptWritingOf, undoPromptWriting, writeReferencePromptWithAi } from '../promptWriting.ts';
import { DraftTextarea } from './DraftField.tsx';
import { UsesSetting } from './UsesSetting.tsx';
import { NotWrittenRow, WritingRow } from './WritingRow.tsx';

/** Who writes the prompt and since when, how it ended, and what can be done about it. Nothing is covered meanwhile (#228). */
export const PromptWritingStatus = observer(function PromptWritingStatus({ reference }: { reference: ReferenceItem }) {
    const writing = promptWritingOf(hub.get().promptWriting, reference.id);
    if (!writing) return null;
    if (writing.state === 'writing') return <WritingRow what="the prompt" by={writing.by} startedAt={writing.startedAt} onCancel={() => cancelPromptWriting(reference.id)} />;
    if (writing.state === 'written') {
        // Changed by hand afterwards: Undo would throw that away.
        if (reference.prompt !== writing.prompt) return null;
        return (
            <div className="prompt-writing" data-testid="prompt-writing">
                <span className="prompt-writing__text" role="status">Prompt written by AI.</span>
                <span className="prompt-writing__actions">
                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => undoPromptWriting(reference.id)}>Undo</button>
                    <button type="button" className="edit-icon-btn" aria-label="Close this message" onClick={() => dismissPromptWriting(reference.id)}>×</button>
                </span>
            </div>
        );
    }
    return (
        <NotWrittenRow message={writing.message} onRetry={() => void writeReferencePromptWithAi(reference.id)} onClose={() => dismissPromptWriting(reference.id)} />
    );
});

/** The text the image is made from, to read and to change, with what the model gets under it (#233). */
export const PromptField = observer(function PromptField({ reference, compose, rows = 5, hideLabel, emptyHint }: {
    reference: ReferenceItem;
    /** The whole text, as Generate sends it. */
    compose: (reference: ReferenceItem) => string;
    rows?: number;
    /** Where the title over it already says it. */
    hideLabel?: boolean;
    /** What an empty one means here. */
    emptyHint?: string;
}) {
    const id = useId();
    const { promptWriting, referenceImageModel, referenceAspectRatio } = hub.get();
    const isWriting = promptWritingOf(promptWriting, reference.id)?.state === 'writing';
    const hasPrompt = Boolean(reference.prompt?.trim());
    const setPrompt = (prompt: string) => getSessionWriters().setReferences((all) => all.map((item) => (item.id === reference.id ? { ...item, prompt } : item)));
    return (
        <div className="prompt-field">
            <div className="prompt-field__head">
                <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>Image prompt</label>
                {!hasPrompt && reference.description?.trim() && (
                    <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isWriting} onClick={() => setPrompt(reference.description)}>Use the description</button>
                )}
                <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isWriting} onClick={() => void writeReferencePromptWithAi(reference.id)}>{emptyHint && hasPrompt ? 'Write again' : 'Write with AI'}</button>
                <UsesSetting use={`prompt:${reference.id}`} />
            </div>
            <DraftTextarea id={id} rows={rows} value={reference.prompt} onCommit={setPrompt} placeholder={emptyHint ? 'No prompt yet' : 'Empty: AI writes it from the description when you generate'} aria-describedby={`${id}-hint`} />
            <p id={`${id}-hint`} className="pk-hint">
                {hasPrompt
                    ? 'The image is made from this text. The description is not read.'
                    : emptyHint || 'Write it yourself, or leave it empty and AI writes it from the description.'}
            </p>
            <PromptWritingStatus reference={reference} />
            {hasPrompt && isPartShown(false) && <PromptPreview modelId={referenceImageModel} modelLabel={getReferenceModelLabel()} prompt={compose(reference)} kind="image" aspectRatio={referenceAspectRatio} hasReferences={Boolean(reference.imageUrl && isReferenceModelBaseImageOnly(referenceImageModel))} asWritten={getIsMultiAngleModel()} />}
        </div>
    );
});

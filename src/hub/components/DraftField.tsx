import React, { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import { forgetDraft, keepDraft, settleDrafts } from '../../state/store.ts';

/** Typing counts as paused after this long without a key. */
const PAUSE_MS = 300;

/** The text a field shows while it is typed, and what its events do. */
const useDraft = (value: string, onCommit: (text: string) => void) => {
    const [draft, setDraft] = useState<string | null>(null);
    const field = useRef<{ timer?: ReturnType<typeof setTimeout>; settle?: () => void }>({}).current;
    const settle = useCallback(() => { field.settle?.(); }, [field]);
    // A field that leaves the page (another shot, phase or project) leaves its text in the store.
    useEffect(() => settle, [settle]);
    const type = (text: string) => {
        setDraft(text);
        clearTimeout(field.timer);
        // Of the render the text was typed in: it belongs to what the field showed then.
        const commit = () => {
            clearTimeout(field.timer);
            field.settle = undefined;
            forgetDraft(field);
            try {
                onCommit(text);
            } finally {
                setDraft(null); // what the field shows is what the project has
            }
        };
        field.settle = commit;
        keepDraft(field, commit);
        // The first letter, or none left, turns buttons on or off: they do not wait for the pause.
        if (!text.trim() !== !value.trim()) commit();
        else field.timer = setTimeout(settleDrafts, PAUSE_MS);
    };
    return { value: draft ?? value, type, settle };
};

type DraftProps = { value: string | undefined; /** Gets the text when the typing pauses, never one key at a time. */ onCommit: (text: string) => void };

/**
 * A text of the project or the page. It keeps what is typed to itself, so a key only draws the field (#114);
 * everybody else sees the text when the typing pauses, on blur, or as soon as they need it (see keepDraft).
 */
export const DraftTextarea = forwardRef<HTMLTextAreaElement, DraftProps & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>>(
    function DraftTextarea({ value, onCommit, onBlur, ...rest }, ref) {
        const draft = useDraft(value ?? '', onCommit);
        return <textarea {...rest} ref={ref} value={draft.value} onChange={(event) => draft.type(event.target.value)} onBlur={(event) => { draft.settle(); onBlur?.(event); }} />;
    },
);

/** The same for one line. */
export const DraftInput = forwardRef<HTMLInputElement, DraftProps & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>>(
    function DraftInput({ value, onCommit, onBlur, ...rest }, ref) {
        const draft = useDraft(value ?? '', onCommit);
        return <input {...rest} ref={ref} value={draft.value} onChange={(event) => draft.type(event.target.value)} onBlur={(event) => { draft.settle(); onBlur?.(event); }} />;
    },
);

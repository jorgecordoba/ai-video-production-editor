import { useEffect, useState } from 'react';

/** How long it has been, "12 s". */
export const Seconds = ({ since }: { since: number }) => {
    const [, tick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => tick((count) => count + 1), 1000);
        return () => clearInterval(timer);
    }, []);
    return <>{`${Math.max(0, Math.floor((Date.now() - since) / 1000))}\u00a0s`}</>;
};

/** AI is writing: who, what, since when, and the way to stop it. */
export const WritingRow = ({ by, what, startedAt, onCancel, stopLabel = 'Cancel' }: { by: string; what: string; startedAt: number; onCancel: () => void; /** Another word where the window has a Cancel. */ stopLabel?: string }) => {
    return (
        <div className="prompt-writing" data-testid="prompt-writing">
            <span className="pk-spinner" aria-hidden="true" />
            <span className="prompt-writing__text"><span role="status">{by} is writing {what}…</span> <Seconds since={startedAt} /></span>
            <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={onCancel}>{stopLabel}</button>
        </div>
    );
};

export const NotWrittenRow = ({ message, onRetry, onClose }: { message: string; onRetry: () => void; onClose: () => void }) => (
    <div className="prompt-writing prompt-writing--failed" data-testid="prompt-writing">
        <span className="prompt-writing__text" role="alert">{message}</span>
        <span className="prompt-writing__actions">
            <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={onRetry}>Try again</button>
            <button type="button" className="edit-icon-btn" aria-label="Close this message" onClick={onClose}>×</button>
        </span>
    </div>
);

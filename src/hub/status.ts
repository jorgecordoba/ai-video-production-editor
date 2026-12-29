import { redactSecrets } from '../utils/rejectionBar';
import { isGeminiImageOutcomeError } from '../utils/geminiImageResponse';
import { setErrorState, setIsLoading, setNotice } from './state.ts';
import { setApiKeyReady } from '../app/appState.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';

export const setError = (message: string | null) => {
    setErrorState(message && redactSecrets(message));
};

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
/** Says something over the page for a while, longer when there is more to read. It takes no error away. */
export const pushUiStatus = (message: string) => {
    const text = redactSecrets(message);
    clearTimeout(noticeTimer);
    setNotice(text);
    noticeTimer = setTimeout(() => setNotice(null), Math.min(12_000, 3000 + text.length * 50));
};

export const handleError = (e: unknown) => {
    const msg = redactSecrets(e instanceof Error ? e.message : String(e));
    setError(msg);
    // A "no image" outcome quotes the model's own text; it says nothing about the key (#32).
    if (!isGeminiImageOutcomeError(e) && (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('permission'))) {
        setApiKeyReady(false);
    }
    setIsLoading(false);
};

/**
 * confirmUncollected: a click on Film / Re-Film asks before filming a shot that already has a
 * paid Runway take waiting to be collected; every other caller (batch, agents, Burst) is refused.
 */
/** A click's filming error, shown to the user (batches and agents get the error itself). */
export const reportFilmError = (shotNumber: number, e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) handleError(e);
    else setError(`Failed to film Shot ${shotNumber}: ${msg}`);
};

/**
 * The messages of work that waits, taken at its start: they say nothing once another project is open, so
 * they neither show an error there nor take away what it is loading. `only(set)` does the same for any setter.
 */
export const messagesOfProject = () => {
    const { isCurrent } = getSessionWriters();
    const only = <A extends unknown[]>(tell: (...args: A) => void) => (...args: A) => { if (isCurrent()) tell(...args); };
    return { only, setError: only(setError), setIsLoading: only(setIsLoading), handleError: only(handleError), pushUiStatus: only(pushUiStatus) };
};

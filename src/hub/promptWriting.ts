import { promptStyleGuide } from '../services/promptStyle.ts';
import { AGENT_TEXT_PROVIDER_LABELS, selectedAgentTextProvider } from '../services/agentLlmService.ts';
import { getLocalLlmConfig, shouldUseLocalLlm } from '../services/localLlmService.ts';
import { generateReferenceDetails } from '../services/geminiService';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { getGoogleModelProvider } from '../services/googleModelProvider';
import { redactSecrets } from '../utils/rejectionBar';
import type { ReferenceItem } from '../types.ts';
import { hub, setPromptBatch, setPromptWriting } from './state.ts';
import type { PromptWriting } from './types.ts';
import { getStylePrompt } from './personas.ts';
import { openSetting } from './setting.ts';
import { pushUiStatus } from './status.ts';

/** How long a prompt may take. A model of this computer, or an agent that is started for it, is slower. */
export const PROMPT_LIMIT_MS = { cloud: 45_000, local: 180_000 };

export class TooLate extends Error {}

/** Who writes, as the user knows it, and how long it may take. */
export const getWriter = () => {
    // As generateReferenceDetails: this setting goes before the others. What Replicate has taken cannot be stopped.
    if (getGoogleModelProvider() === 'replicate') return { by: 'Gemini on Replicate', limitMs: PROMPT_LIMIT_MS.local };
    const agent = selectedAgentTextProvider();
    if (agent) return { by: AGENT_TEXT_PROVIDER_LABELS[agent], limitMs: PROMPT_LIMIT_MS.local };
    if (shouldUseLocalLlm({ contents: '' }, Boolean(process.env.API_KEY || localStorage.getItem('gemini_api_key')))) {
        return { by: getLocalLlmConfig().model || 'The local model', limitMs: PROMPT_LIMIT_MS.local };
    }
    return { by: 'Gemini', limitMs: PROMPT_LIMIT_MS.cloud };
};

/** `work`, or a no as soon as `signal` says so: what cannot be stopped (a server of this computer) is not waited for. */
const untilStopped = <T,>(work: Promise<T>, signal: AbortSignal) => new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});

/** `ask`, which ends: with its answer, with an error, when `stop` says so, or after its time. */
export const askWriter = async <T,>(ask: (signal: AbortSignal) => Promise<T>, stop?: AbortSignal, limitMs = getWriter().limitMs) => {
    const { by } = getWriter();
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(new TooLate(`${by} did not answer in ${Math.round(limitMs / 1000)} seconds.`)), limitMs);
    const signal = stop ? AbortSignal.any([stop, limit.signal]) : limit.signal;
    try {
        return await untilStopped(ask(signal), signal);
    } finally {
        clearTimeout(timer);
    }
};

/** The prompt of a reference, written by AI. */
export const writeReferenceDetails = (reference: Pick<ReferenceItem, 'type' | 'name' | 'description'>, stop?: AbortSignal, limitMs?: number, setting = '') => askWriter((signal) => generateReferenceDetails(
    reference.type,
    reference.name,
    reference.description,
    projectStore.now().storyBible.script,
    `${getStylePrompt()}\n${promptStyleGuide(hub.now().referenceImageModel, 'image')}`,
    signal,
    setting,
), stop, limitMs);

/** No text of its own: AI writes one before the image is made. */
export const needsPrompt = ({ prompt }: ReferenceItem) => !prompt?.trim();

const running = new Map<string, AbortController>();
/** What AI is doing with the prompt of `id`, which comes from a project file: 'constructor' is nobody. */
export const promptWritingOf = (all: Record<string, PromptWriting>, id: string) => (Object.hasOwn(all, id) ? all[id] : undefined);
export const isWritingPrompt = (id: string) => running.has(id);
const say = (id: string, state: PromptWriting | undefined) => setPromptWriting((all) => {
    const { [id]: _gone, ...others } = all;
    return state ? { ...others, [id]: state } : others;
});
export const reasonOf = (error: unknown) => redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 200);

/** 'gone': the reference or its project is not there any more. */
export type PromptOutcome = 'written' | 'cancelled' | 'failed' | 'late' | 'gone';

/** Writes the prompt of a reference in the background: nothing is covered or blocked, and it can be stopped (#228). */
export const writeReferencePromptWithAi = async (id: string, setting: ReturnType<typeof openSetting> = openSetting(`prompt:${id}`)): Promise<PromptOutcome> => {
    const reference = projectStore.now().references.find((item) => item.id === id);
    if (!reference || running.has(id)) return 'gone';
    const { setReferences, isCurrent } = getSessionWriters();
    const isSameProject = () => isCurrent?.() ?? true;
    const stop = new AbortController();
    running.set(id, stop);
    const { by } = getWriter();
    say(id, { state: 'writing', by, startedAt: Date.now() });
    try {
        const { prompt, tags } = await writeReferenceDetails(reference, stop.signal, undefined, setting.block);
        if (!isSameProject()) return 'gone';
        setting.done();
        const now = projectStore.now().references.find((item) => item.id === id);
        if (!now) { say(id, undefined); return 'gone'; }
        if (now.prompt !== reference.prompt) {
            say(id, { state: 'failed', message: 'You changed the prompt while AI was writing, so your text is kept.' });
            return 'failed';
        }
        setReferences((all) => all.map((item) => (item.id === id ? { ...item, prompt, tags: tags?.length ? tags : item.tags } : item)));
        say(id, { state: 'written', by, prompt, before: { prompt: reference.prompt, tags: reference.tags } });
        return 'written';
    } catch (error) {
        if (!isSameProject()) return 'gone';
        say(id, stop.signal.aborted ? undefined : { state: 'failed', message: `The prompt was not written. ${reasonOf(error)}` });
        return stop.signal.aborted ? 'cancelled' : error instanceof TooLate ? 'late' : 'failed';
    } finally {
        if (running.get(id) === stop) running.delete(id);
    }
};

export const cancelPromptWriting = (id: string) => running.get(id)?.abort(new Error('Cancelled.'));
export const dismissPromptWriting = (id: string) => say(id, undefined);

/** Back to the text that was there before AI wrote. */
export const undoPromptWriting = (id: string) => {
    const writing = promptWritingOf(hub.now().promptWriting, id);
    if (writing?.state !== 'written') return;
    // Changed by hand since: that text stays.
    getSessionWriters().setReferences((all) => all.map((item) => (item.id === id && item.prompt === writing.prompt ? { ...item, ...writing.before } : item)));
    say(id, undefined);
};

let batch: AbortController | null = null;
export const cancelPromptBatch = () => {
    batch?.abort();
    const now = hub.now().promptBatch;
    if (now) cancelPromptWriting(now.id);
};

/** The empty ones of these, one after another: they may all go to one program of this computer. */
export const writePrompts = async (ids: readonly string[]) => {
    if (batch) return;
    const missing = projectStore.now().references.filter((item) => ids.includes(item.id) && needsPrompt(item));
    if (missing.length === 0) return;
    // With those asked for before: one Undo for all of them.
    hub.patch({ conceptBatch: { ...hub.now().conceptBatch, asked: [...new Set([...hub.now().conceptBatch.asked, ...missing.map(({ id }) => id)])] } });
    const isSameProject = getSessionWriters().isCurrent ?? (() => true);
    const own = new AbortController();
    batch = own;
    const failed: string[] = [];
    let written = 0;
    // One answer for all of them.
    const { block, done } = openSetting('prompts');
    try {
        for (const [index, { id, name }] of missing.entries()) {
            if (own.signal.aborted || !isSameProject()) break;
            // As it is now: it may have been removed, or written by hand while the others were.
            const now = projectStore.now().references.find((item) => item.id === id);
            if (!now || !needsPrompt(now) || running.has(id)) continue;
            setPromptBatch({ id, index: index + 1, total: missing.length, name });
            const outcome = await writeReferencePromptWithAi(id, { block, done: () => undefined });
            if (outcome === 'written') written += 1;
            else if (outcome === 'failed' || outcome === 'late') failed.push(name || 'Untitled');
            // The program may still be at it: the next ones would wait behind it and be late too.
            if (outcome === 'late') break;
        }
        // All of it was sent. After a stop or a failure the rest is asked for again, and that is the same time.
        if (written > 0 && failed.length === 0 && !own.signal.aborted && isSameProject()) done();
        // The window of the batch tells it itself.
        if (isSameProject() && !hub.now().conceptBatch.isOpen) pushUiStatus(`${written} of ${missing.length} prompts written.${failed.length ? ` Not written: ${failed.join(', ')}.` : ''}`);
    } finally {
        // Unless another project already has its own.
        if (batch === own) { batch = null; setPromptBatch(null); }
    }
};

/** Another project opens: nothing of this one goes on. */
export const stopPromptWriting = () => {
    batch?.abort();
    batch = null;
    for (const stop of running.values()) stop.abort(new Error('Another project was opened.'));
    running.clear();
    hub.patch({ promptWriting: {}, promptBatch: null });
};

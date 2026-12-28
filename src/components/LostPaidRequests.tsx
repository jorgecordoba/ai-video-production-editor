import React, { useEffect, useState, useSyncExternalStore } from 'react';
import type { PaidJob } from '../backend/client';
import { getProjectSession, projectStore } from '../project/session.ts';
import { writersFor } from '../project/lifecycle/sessionWriters.ts';
import { checkPaidJob, paidAccountUrl, paidProviderName } from '../services/paidJobCheck.ts';
import { lostPaidJobs } from '../services/lostPaidJobs.ts';
import { addToRunwayTaskJournal } from '../services/projectService.ts';
import { deliveredMedia, type RunwayTaskJournal } from '../utils/runwayTaskJournal.ts';
import { uncollectableEnded } from '../services/paidSubmit.ts';
import { isProviderMedia } from '../utils/providerMedia.ts';
import { observer } from '../state/observer.ts';
import { showable } from '../utils/showable';

const RECHECK_MS = 15_000;
const aboutOf = (job: PaidJob) => [job.createdAt ? new Date(job.createdAt).toLocaleString() : 'at an unknown time', job.task?.taskId && `its number there is ${job.task.taskId}`].filter(Boolean).join(', ');

const Request: React.FC<{ job: PaidJob; projectPath: string | null }> = ({ job, projectPath }) => {
    const [message, setMessage] = useState('');
    const [isBusy, setIsBusy] = useState(false);
    const account = paidAccountUrl(job);
    const name = paidProviderName(job);
    const label = job.label || 'A request';
    const run = async (work: () => Promise<void>) => {
        setIsBusy(true);
        try { await work(); } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); } finally { setIsBusy(false); }
    };
    const checkAgain = () => run(async () => {
        const writers = writersFor(getProjectSession());
        setMessage(`Asking ${name}…`);
        const now = (await lostPaidJobs.refresh()).find(({ jobId }) => jobId === job.jobId);
        if (!now) return; // its result came, or it was checked in another window
        const { text, items } = await checkPaidJob(now, projectPath, setMessage);
        // Another project was opened meanwhile: it is not added there, and this one keeps the request.
        if (items.length && !writers.isCurrent()) return;
        // An address at a provider lasts for some hours: the request ends only with its file in the project.
        if (items.length && !projectPath) { setMessage(`${name} has its result. Save this project first, so that there is a place for it, and check again.`); return; }
        if (items.some(({ url }) => isProviderMedia(url))) { setMessage(`${name} has its result, but it could not be copied into the project. Check again in a moment.`); return; }
        if (items.length && projectPath) {
            // On the disk before the request ends: the project itself may never be saved.
            const none: RunwayTaskJournal = { version: 1, shots: [], video: [] };
            await addToRunwayTaskJournal(projectPath, none, { ...none, media: items.map(deliveredMedia) });
        }
        // After another project was opened it is in the list of that one.
        if (writers.isCurrent()) items.forEach(writers.addGeneratedMedia);
        setMessage(text);
        if (items.length && now.task) { await uncollectableEnded(now.task.taskId); await lostPaidJobs.refresh(); }
    });
    return (
        <li className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[16rem] break-words">
                <strong>{showable(label)}</strong> ({showable(aboutOf(job))}). We do not know if this was charged; check with {showable(name)}.
                {job.otherFolder && <span className="block">It was made for the project in {showable(job.otherFolder)}, which is not there now. A result found here goes to the open project.</span>}
                {message && <span role="status" className="block">{showable(message)}</span>}
            </span>
            {account && <a className="app-banner__action" href={account} target="_blank" rel="noopener noreferrer" aria-label={`Open your ${name} account`}>{name} account</a>}
            <button type="button" className="app-banner__action" disabled={isBusy} onClick={() => { void checkAgain(); }} title="Asks for the result of the same request. Nothing is sent or paid again." aria-label={`Check again: ${showable(label)}`}>Check again</button>
            <button type="button" className="app-banner__action" disabled={isBusy} onClick={() => { void run(() => lostPaidJobs.checked(job.jobId)); }} title="You looked in your account: take it off this list" aria-label={`Mark as checked: ${showable(label)}`}>Mark as checked</button>
        </li>
    );
};

/** Paid requests that nobody knows the end of (#127). Only the user takes one off, or its result does; none is sent again. */
export const LostPaidRequests: React.FC<{ projectPath: string | null }> = observer(function LostPaidRequests({ projectPath }) {
    const jobs = useSyncExternalStore(lostPaidJobs.subscribe, lostPaidJobs.current);
    const session = projectStore.get().projectSession;
    useEffect(() => {
        const refresh = () => { void lostPaidJobs.refresh(); };
        refresh();
        // The tab that was sending may be closing now: some seconds pass until the server knows that it is gone.
        const again = window.setTimeout(refresh, RECHECK_MS);
        window.addEventListener('focus', refresh);
        return () => { window.clearTimeout(again); window.removeEventListener('focus', refresh); };
    }, [projectPath, session]);
    if (!jobs.length) return null;
    return (
        <section className="app-banner app-banner--warm" aria-label="Paid requests to check" data-testid="lost-paid-requests">
            <div className="flex-1 min-w-0">
                <div className="app-banner__title">{jobs.length === 1 ? 'A paid request needs a check' : `${jobs.length} paid requests need a check`}</div>
                <p className="app-banner__text">No clear answer came, or the app closed before the result. The app does not send them again by itself.</p>
                <ul className="app-banner__text flex flex-col gap-2 mt-2 max-h-48 overflow-y-auto">{jobs.map((job) => <Request key={job.jobId} job={job} projectPath={projectPath} />)}</ul>
            </div>
        </section>
    );
});

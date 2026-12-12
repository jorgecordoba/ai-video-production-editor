import React from 'react';
import type { RunwayPendingTask } from '../../types';
import { useRunwayTasksInFlight } from '../../hooks/useRunwayTasksInFlight';
import { providerLabel } from '../../services/providerTasks';

interface RunwayPendingTasksNoticeProps {
    tasks: RunwayPendingTask[];
    collectingTaskIds: string[];
    onCollect: (taskId: string) => void;
    onForget: (taskId: string) => void;
    /** overlay: over a shot's video (default); inline: in the page flow (Video workspace). */
    placement?: 'overlay' | 'inline';
    /** Where a collected result goes, for the Collect tooltip. */
    destination?: string;
}

const startedLabel = (iso: string) => {
    const time = Date.parse(iso);
    return Number.isFinite(time) ? new Date(time).toLocaleString() : 'earlier';
};

/**
 * Runway tasks started for a shot (or in the Video workspace) whose result was never collected (the app was closed, the
 * connection dropped or the wait ran out). Runway bills them once started, so collecting the
 * result is better than generating it again.
 */
export const RunwayPendingTasksNotice: React.FC<RunwayPendingTasksNoticeProps> = ({ tasks, collectingTaskIds, onCollect, onForget, placement = 'overlay', destination = 'this shot as a take' }) => {
    // A task this session still waits for delivers by itself: collecting it too would add a second
    // take and record the cost twice (review 4, #12).
    const inFlight = useRunwayTasksInFlight();
    return (
    <div className={`${placement === 'overlay' ? 'absolute bottom-2 left-2 right-2 z-20' : ''} flex flex-col gap-1`} data-testid="runway-pending-tasks">
        {tasks.map((task) => {
            const collecting = collectingTaskIds.includes(task.taskId);
            const waiting = inFlight.has(task.taskId);
            if (waiting) {
                return (
                    <div key={task.taskId} className="rounded-md bg-amber-950/90 border border-amber-500/40 px-2 py-1.5 text-[10px] text-amber-100 flex items-center gap-2">
                        <span className="flex-1 min-w-0">
                            <span className="font-semibold">{providerLabel(task.provider)} task running:</span> {task.label}
                            <span className="text-amber-300/80"> · started {startedLabel(task.startedAt)}. Its result is added when it is ready.</span>
                        </span>
                    </div>
                );
            }
            return (
                <div key={task.taskId} className="rounded-md bg-amber-950/90 border border-amber-500/40 px-2 py-1.5 text-[10px] text-amber-100 flex items-center gap-2">
                    <span className="flex-1 min-w-0">
                        <span className="font-semibold">{providerLabel(task.provider)} task not collected:</span> {task.label}
                        <span className="text-amber-300/80"> · started {startedLabel(task.startedAt)}. {providerLabel(task.provider)} bills it once started.</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => onCollect(task.taskId)}
                        disabled={collecting}
                        title={`Ask ${providerLabel(task.provider)} for the result and add it to ${destination}`}
                        className="shrink-0 rounded bg-amber-500 text-black font-semibold px-2 py-0.5 hover:bg-amber-400 disabled:opacity-60"
                    >
                        {collecting ? 'Collecting…' : 'Collect'}
                    </button>
                    <button
                        type="button"
                        onClick={() => onForget(task.taskId)}
                        disabled={collecting}
                        title="Stop tracking this task (its result will not be added)"
                        className="shrink-0 rounded border border-amber-500/50 px-2 py-0.5 hover:bg-amber-900/60 disabled:opacity-60"
                    >
                        Forget
                    </button>
                </div>
            );
        })}
    </div>
    );
};

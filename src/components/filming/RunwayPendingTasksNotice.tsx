import React from 'react';
import type { RunwayPendingTask } from '../../types';

interface RunwayPendingTasksNoticeProps {
    tasks: RunwayPendingTask[];
    collectingTaskIds: string[];
    onCollect: (taskId: string) => void;
    onForget: (taskId: string) => void;
}

const startedLabel = (iso: string) => {
    const time = Date.parse(iso);
    return Number.isFinite(time) ? new Date(time).toLocaleString() : 'earlier';
};

/**
 * Runway tasks started for a shot whose result was never collected (the app was closed, the
 * connection dropped or the wait ran out). Runway bills them once started, so collecting the
 * result is better than generating it again.
 */
export const RunwayPendingTasksNotice: React.FC<RunwayPendingTasksNoticeProps> = ({ tasks, collectingTaskIds, onCollect, onForget }) => (
    <div className="absolute bottom-2 left-2 right-2 z-20 flex flex-col gap-1" data-testid="runway-pending-tasks">
        {tasks.map((task) => {
            const collecting = collectingTaskIds.includes(task.taskId);
            return (
                <div key={task.taskId} className="rounded-md bg-amber-950/90 border border-amber-500/40 px-2 py-1.5 text-[10px] text-amber-100 flex items-center gap-2">
                    <span className="flex-1 min-w-0">
                        <span className="font-semibold">Runway task not collected:</span> {task.label}
                        <span className="text-amber-300/80"> · started {startedLabel(task.startedAt)}. Runway bills it once started.</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => onCollect(task.taskId)}
                        disabled={collecting}
                        title="Ask Runway for the result and add it to this shot as a take"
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

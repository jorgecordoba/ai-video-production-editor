import { useRunwayTasksInFlight } from '../../hooks/useRunwayTasksInFlight';
import { projectStore } from '../../project/session.ts';
import { observer } from '../../state/observer.ts';

/** Paid results that belong to no shot, as of a project closed while they were made: they are collected on another page (#118). */
export const WaitingResults = observer(function WaitingResults({ kind }: { kind: 'image' | 'video' }) {
    const { videoRunwayPendingTasks } = projectStore.get();
    const inFlight = useRunwayTasksInFlight();
    const count = videoRunwayPendingTasks.filter((task) => (task.kind === 'image') === (kind === 'image') && !inFlight.has(task.taskId)).length;
    if (!count) return null;
    return (
        <p role="status" className="text-xs text-amber-300" data-testid={`waiting-results-${kind}`}>
            {count === 1 ? `1 paid ${kind} was not collected.` : `${count} paid ${kind}s were not collected.`} Collect {count === 1 ? 'it' : 'them'} on the {kind === 'image' ? 'Images' : 'Video'} page instead of generating {count === 1 ? 'it' : 'them'} again.
        </p>
    );
});

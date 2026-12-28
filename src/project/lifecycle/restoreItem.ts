import { restoreAsNewShot, restoreToShot } from '../../utils/libraryItems';
import { isShotWorking } from '../../utils/shotEditing';
import { runwayTasksInFlight } from '../../utils/runwayPendingTasks';
import { getHighestShotNumber, projectStore, setMediaItemsInWholeHistory, setShotPrompts } from '../session.ts';

/** Library → shot (#50): the shots are one undo step; what it replaced stays archived. */
export const restoreLibraryItem = (itemId: string, target: number | 'new'): string => {
    const { mediaItems, storyBible, references } = projectStore.get();
    const item = mediaItems.find((entry) => entry.id === itemId);
    const before = projectStore.now().shotPrompts;
    if (target === 'new') {
        const made = item && restoreAsNewShot(before, item, storyBible.scriptScenes, getHighestShotNumber());
        if (!made) return 'This file cannot go in a shot.';
        setShotPrompts(made.shots);
        return made.sceneNumber === null ? 'New shot without a scene: you find it under “All” in Storyboard.' : `New shot ${made.shots.find((shot) => shot.shot === made.shotNumber)?.shotLabel || made.shotNumber} at the end of scene ${made.sceneNumber}.`;
    }
    const busy = before.find((entry) => entry.shot === target);
    if (busy && (isShotWorking(busy) || busy.runwayPendingTasks?.some((task) => runwayTasksInFlight.has(task.taskId)))) return `Wait until shot ${busy.shotLabel || target} finishes.`;
    const done = restoreToShot(before, mediaItems, itemId, target, references);
    if (!done) return 'That shot is not there any more.';
    setShotPrompts(done.shots);
    if (done.archived) setMediaItemsInWholeHistory(done.archive);
    const shot = done.shots.find((entry) => entry.shot === target);
    return `Now in shot ${shot?.shotLabel || target}.${done.archived ? ' What it replaced is in Archived.' : ''}`;
};

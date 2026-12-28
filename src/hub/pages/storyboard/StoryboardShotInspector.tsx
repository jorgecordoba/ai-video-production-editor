import { StoryboardShotCard } from './StoryboardShotCard.tsx';
import { TrashIcon } from '../../../components/icons';
import { hub, setShotSheetOpen, setStoryboardFocusShot } from '../../state.ts';
import { formatShotLabel, getFocusedStoryboardShot, getStoryboardVisibleShots } from '../../scenes.ts';
import { shotBeside } from '../../scriptSync.ts';
import { handleDeleteShot, isShotBusyForReplace } from '../../shotEdit.ts';
import { observer } from '../../../state/observer.ts';

/** The panel beside the board with the sheet of the shot in focus. */
export const StoryboardShotInspector = observer(function StoryboardShotInspector() {
    const { shotSheetOpen } = hub.get();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const focusedStoryboardShot = getFocusedStoryboardShot();
    return (
        shotSheetOpen && storyboardVisibleShots.length > 0 && (
            <aside className="shot-page__inspector">
                <div className="shot-page__inspector-head">
                    <span>{focusedStoryboardShot ? `Shot ${formatShotLabel(focusedStoryboardShot)}` : 'Inspector'}</span>
                    <span className="pk-actions">
                        <button type="button" className="edit-icon-btn" aria-label="Previous shot" title="Previous shot" disabled={!shotBeside(-1)} onClick={() => { const shot = shotBeside(-1); if (shot) setStoryboardFocusShot(shot.shot); }}>‹</button>
                        <button type="button" className="edit-icon-btn" aria-label="Next shot" title="Next shot" disabled={!shotBeside(1)} onClick={() => { const shot = shotBeside(1); if (shot) setStoryboardFocusShot(shot.shot); }}>›</button>
                        {focusedStoryboardShot && (
                            <button type="button" className="edit-icon-btn text-red-300 hover:text-red-200 disabled:opacity-40" aria-label={`Delete shot ${formatShotLabel(focusedStoryboardShot)}`}
                                title={isShotBusyForReplace(focusedStoryboardShot) ? 'Wait until this shot finishes before deleting it' : `Delete shot ${formatShotLabel(focusedStoryboardShot)} (asks first; Ctrl+Z brings it back)`}
                                data-testid="storyboard.delete-shot" disabled={isShotBusyForReplace(focusedStoryboardShot)} onClick={() => handleDeleteShot(focusedStoryboardShot)}>
                                <TrashIcon className="w-3.5 h-3.5" />
                            </button>
                        )}
                        <button type="button" className="edit-icon-btn" aria-label="Close the shot sheet" title="Close" data-testid="shot-sheet-close" onClick={() => setShotSheetOpen(false)}>✕</button>
                    </span>
                </div>
                {focusedStoryboardShot && <StoryboardShotCard key={focusedStoryboardShot.shot} shot={focusedStoryboardShot} />}
            </aside>
        )
    );
});

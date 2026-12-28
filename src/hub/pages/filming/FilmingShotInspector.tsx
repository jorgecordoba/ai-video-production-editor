import { FilmingShotAdvanced } from './FilmingShotAdvanced.tsx';
import { FilmingShotCard } from './FilmingShotCard.tsx';
import { TrashIcon } from '../../../components/icons';
import { setFilmingFocusShot } from '../../state.ts';
import { formatShotLabel, getFilmingVisibleShots, getFocusedFilmingShot } from '../../scenes.ts';
import { handleDeleteShot, isShotBusyForReplace } from '../../shotEdit.ts';
import { observer } from '../../../state/observer.ts';

/** The panel beside the tiles with the sheet of the shot in focus. */
export const FilmingShotInspector = observer(function FilmingShotInspector() {
    const filmingVisibleShots = getFilmingVisibleShots();
    const focusedFilmingShot = getFocusedFilmingShot();
    return (
        <aside className="shot-page__inspector">
            <div className="shot-page__inspector-head">
                <span>{focusedFilmingShot ? `Shot ${formatShotLabel(focusedFilmingShot)}` : 'Inspector'}</span>
                <span className="pk-actions">
                    <button type="button" className="edit-icon-btn" aria-label="Previous shot" title="Previous shot" disabled={!focusedFilmingShot || filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot.shot) <= 0} onClick={() => { const index = filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot?.shot); if (index > 0) setFilmingFocusShot(filmingVisibleShots[index - 1].shot); }}>‹</button>
                    <button type="button" className="edit-icon-btn" aria-label="Next shot" title="Next shot" disabled={!focusedFilmingShot || filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot.shot) >= filmingVisibleShots.length - 1} onClick={() => { const index = filmingVisibleShots.findIndex((entry) => entry.shot === focusedFilmingShot?.shot); if (index >= 0 && index < filmingVisibleShots.length - 1) setFilmingFocusShot(filmingVisibleShots[index + 1].shot); }}>›</button>
                    {focusedFilmingShot && (
                        <button type="button" className="edit-icon-btn text-red-300 hover:text-red-200 disabled:opacity-40" aria-label={`Delete shot ${formatShotLabel(focusedFilmingShot)}`}
                            title={isShotBusyForReplace(focusedFilmingShot) ? 'Wait until this shot finishes before deleting it' : `Delete shot ${formatShotLabel(focusedFilmingShot)} (asks first; Ctrl+Z brings it back)`}
                            data-testid="filming.delete-shot" disabled={isShotBusyForReplace(focusedFilmingShot)} onClick={() => handleDeleteShot(focusedFilmingShot)}>
                            <TrashIcon className="w-3.5 h-3.5" />
                        </button>
                    )}
                </span>
            </div>
            {focusedFilmingShot && <FilmingShotCard key={focusedFilmingShot.shot} shot={focusedFilmingShot} />}
            <FilmingShotAdvanced />
        </aside>
    );
});

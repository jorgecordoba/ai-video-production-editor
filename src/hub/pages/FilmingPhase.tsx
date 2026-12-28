import { WaitingResults } from '../components/WaitingResults.tsx';
import { FilmingPhaseBar } from './filming/FilmingPhaseBar.tsx';
import { FilmingShotInspector } from './filming/FilmingShotInspector.tsx';
import {
    FilmIcon,
} from '../../components/icons';
import RowLimitedGrid from '../../components/filming/RowLimitedGrid';
import {
    hub,
} from '../state.ts';
import { getFilmingVisibleShots, getFocusedFilmingShot } from '../scenes.ts';
import { filmingTileProps } from '../shotTiles.ts';
import { isPortraitAspect } from '../prompts/style.ts';
import { ShotTile } from '../components/ShotTile.tsx';
import { observer } from '../../state/observer.ts';
import { projectStore } from '../../project/session.ts';

export const FilmingPhase = observer(function FilmingPhase() {
    const {
        referenceAspectRatio,
    } = hub.get();
    const { shotPrompts } = projectStore.get();
    const filmingVisibleShots = getFilmingVisibleShots();
    const focusedFilmingShot = getFocusedFilmingShot();
    return (
        <div className="space-y-6">
            <FilmingPhaseBar />
            <WaitingResults kind="video" />

            <div className="shot-page shot-page--filming">
                {shotPrompts.length > 0 ? (
                    filmingVisibleShots.length > 0 ? (
                        <>
                        <section className="shot-page__shots" aria-label="Shots" data-testid="filming-shots">
                            <div className="shot-page__shots-head">Shots <span>{filmingVisibleShots.length}</span></div>
                            <RowLimitedGrid
                                rows={3}
                                activeKey={focusedFilmingShot?.shot ?? null}
                                testId="filming-shots-grid"
                                className={`shot-page__grid ${isPortraitAspect(referenceAspectRatio) ? "shot-page__grid--portrait" : ""}`}
                            >
                                {filmingVisibleShots.map((shot) => (
                                    <ShotTile key={shot.shot} {...filmingTileProps(shot)} />
                                ))}
                            </RowLimitedGrid>
                        </section>
                        <FilmingShotInspector />
                        </>
                    ) : (
                        <div className="col-span-full flex flex-col items-center justify-center py-24 text-gray-600">
                            <FilmIcon className="w-24 h-24 mb-4 opacity-20" />
                            <p className="text-lg">No shots match this persona filter.</p>
                            <p className="text-sm">Switch to "All Personas" to see the full list.</p>
                        </div>
                    )
                ) : (
                    <div className="col-span-full flex flex-col items-center justify-center py-24 text-gray-600">
                        <FilmIcon className="w-24 h-24 mb-4 opacity-20" />
                        <p className="text-lg">No storyboard shots available.</p>
                        <p className="text-sm">Complete the storyboard phase first.</p>
                    </div>
                )}
            </div>
        </div>
    );
});

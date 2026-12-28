import { ShotTakePlayer } from './ShotTakePlayer.tsx';
import { ShotFilmingDetails } from './ShotFilmingDetails.tsx';
import type { ShotPrompt } from '../../../types';
import { GridIcon } from '../../../components/icons';
import { formatShotLabel } from '../../scenes.ts';
import { getShotFilming } from '../../shotFilming.ts';
import { observer } from '../../../state/observer.ts';

/** The sheet of one shot. */
export const FilmingShotCard = observer(function FilmingShotCard({ shot }: {
    shot: ShotPrompt;
}) {
    const storyboardLabel = shot.imageUrl ? 'STORYBOARD' : shot.startFrameUrl ? 'START FRAME' : 'STORYBOARD';
    const { storyboardReference } = getShotFilming(shot);
    return (
        <div className="bg-gray-800 rounded-xl overflow-hidden border border-gray-700 shadow-lg flex flex-col md:flex-row h-auto md:min-h-[16rem] transition-all hover:border-indigo-500/30">
            {/* Storyboard Reference (Left) */}
            <div className="w-full md:w-1/3 bg-black relative flex-shrink-0 border-r border-gray-700">
                {storyboardReference ? (
                    <img src={storyboardReference} className="w-full h-full object-cover opacity-80" alt={`Storyboard Shot ${formatShotLabel(shot)}`} />
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-600 bg-gray-900">
                        <GridIcon className="w-12 h-12 opacity-20" />
                    </div>
                )}
                <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-md text-white text-[10px] font-bold px-2 py-1 rounded">
                    {storyboardLabel}
                </div>
            </div>

            {/* Action/Video Area (Middle/Right) */}
            <div className="flex-grow flex flex-col md:flex-row">
                {/* Shot Details */}
                <ShotFilmingDetails shot={shot} />

                {/* Video Result / Action Button */}
                <ShotTakePlayer shot={shot} />
            </div>
        </div>
    );
});

import type { ShotPrompt } from '../../../types';
import { frameGuideStyle } from '../../../utils/frameGuides';
import { setFilmingFramePicker, setFullResView } from '../../state.ts';
import { resolveShotFilmingSettings } from '../../filmingSettings.ts';
import { formatShotLabel } from '../../scenes.ts';
import { resolveFilmingDeliveryAspectRatio, resolveShotEffectiveAspectRatio } from '../../prompts/shotPromptText.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../../state/observer.ts';

/** The frames a take starts and ends with. */
export const ShotFramesControls = observer(function ShotFramesControls({ shot }: {
    shot: ShotPrompt;
}) {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const startFrameUploadId = `start-frame-upload-${shot.shot}`;
    const endFrameUploadId = `end-frame-upload-${shot.shot}`;
    return (
        <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
                <div className="flex items-center justify-between">
                    <span className="text-[10px] text-gray-500">Start Frame</span>
                    <div className="flex items-center gap-2">
                        <input
                            id={startFrameUploadId}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const url = URL.createObjectURL(file);
                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, edgeAges: s.endFrameUrl ? s.edgeAges : undefined, startFrameUrl: url } : s));
                                if (e.currentTarget) e.currentTarget.value = '';
                            }}
                        />
                        <button
                            onClick={() => document.getElementById(startFrameUploadId)?.click()}
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                        >
                            {shot.startFrameUrl ? 'Replace' : 'Upload'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilmingFramePicker((current) => (current?.shot === shot.shot && current.slot === 'start' ? null : { shot: shot.shot, slot: 'start' }))}
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                            data-testid={`filming.shot-${shot.shot}.start-frame.library`}
                        >
                            Library
                        </button>
                        {shot.startFrameUrl && (
                            <button
                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, startFrameUrl: undefined } : s))}
                                className="text-[10px] text-gray-400 hover:text-gray-200"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                </div>
                {shot.startFrameUrl ? (
                    <img
                        src={shot.startFrameUrl}
                        className="min-h-16 rounded border border-gray-700 bg-black object-contain cursor-zoom-in"
                        style={frameGuideStyle(resolveFilmingDeliveryAspectRatio(resolveShotFilmingSettings(shot)) || resolveShotEffectiveAspectRatio(shot))}
                        title="Double-click to view full size"
                        alt={`Shot ${formatShotLabel(shot)} start frame`}
                        onDoubleClick={() => setFullResView({ url: shot.startFrameUrl!, title: `Shot ${formatShotLabel(shot)} Start Frame` })}
                    />
                ) : (
                    <div className="h-16 w-full rounded border border-dashed border-gray-700 text-[10px] text-gray-500 flex items-center justify-center">
                        Optional start frame
                    </div>
                )}
            </div>
            <div className="space-y-1">
                <div className="flex items-center justify-between">
                    <span className="text-[10px] text-gray-500">End Frame</span>
                    <div className="flex items-center gap-2">
                        <input
                            id={endFrameUploadId}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const url = URL.createObjectURL(file);
                                setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, edgeAges: s.startFrameUrl ? s.edgeAges : undefined, endFrameUrl: url } : s));
                                if (e.currentTarget) e.currentTarget.value = '';
                            }}
                        />
                        <button
                            onClick={() => document.getElementById(endFrameUploadId)?.click()}
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                        >
                            {shot.endFrameUrl ? 'Replace' : 'Upload'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilmingFramePicker((current) => (current?.shot === shot.shot && current.slot === 'end' ? null : { shot: shot.shot, slot: 'end' }))}
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                            data-testid={`filming.shot-${shot.shot}.end-frame.library`}
                        >
                            Library
                        </button>
                        {shot.endFrameUrl && (
                            <button
                                onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, endFrameUrl: undefined } : s))}
                                className="text-[10px] text-gray-400 hover:text-gray-200"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                </div>
                {shot.endFrameUrl ? (
                    <img
                        src={shot.endFrameUrl}
                        className="min-h-16 rounded border border-gray-700 bg-black object-contain cursor-zoom-in"
                        style={frameGuideStyle(resolveFilmingDeliveryAspectRatio(resolveShotFilmingSettings(shot)) || resolveShotEffectiveAspectRatio(shot))}
                        title="Double-click to view full size"
                        alt={`Shot ${formatShotLabel(shot)} end frame`}
                        onDoubleClick={() => setFullResView({ url: shot.endFrameUrl!, title: `Shot ${formatShotLabel(shot)} End Frame` })}
                    />
                ) : (
                    <div className="h-16 w-full rounded border border-dashed border-gray-700 text-[10px] text-gray-500 flex items-center justify-center">
                        Optional end frame
                    </div>
                )}
            </div>
        </div>
    );
});

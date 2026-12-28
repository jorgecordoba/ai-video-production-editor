import type { ShotPrompt } from '../../../types';
import { hub } from '../../state.ts';
import { formatShotLabel } from '../../scenes.ts';
import { getKlingMultiFrameSourceMap, getKlingMultiFrameSourceShots, getShotFrameGuideSourceUrl, handleAutofillKlingMultiFramePanel, handleBuildKlingMultiFramePanel, handleOpenKlingMultiFramePanel, normalizeKlingMultiFrameShotNumbers, updateShotKlingMultiFrameSlot } from '../../kling.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getShotFilming } from '../../shotFilming.ts';
import { observer } from '../../../state/observer.ts';

/** Several storyboard frames filmed in one take. */
export const ShotMultiFramePanel = observer(function ShotMultiFramePanel({ shot }: {
    shot: ShotPrompt;
}) {
    const { activeKlingPanelShotId, buildingKlingPanelShotIds } = hub.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const klingMultiFrameSourceShots = getKlingMultiFrameSourceShots();
    const klingMultiFrameSourceMap = getKlingMultiFrameSourceMap();
    const { videoModel, supportsFrameGuides, isSeedanceStoryboardPanelModel } = getShotFilming(shot);
    const supportsStoryboardMultiFramePanel = (videoModel === 'kling-o3-pro-fal' || videoModel === 'kling-v3-pro-i2v-fal' || isSeedanceStoryboardPanelModel) && supportsFrameGuides;
    const multiFramePanelLabel = isSeedanceStoryboardPanelModel ? 'Seedance Multi-Shot Panel' : 'Kling Multi-Shot Panel';
    const multiFramePanelDescription = isSeedanceStoryboardPanelModel
        ? 'Create one 2x2 start frame from four shots to push Seedance into a storyboard-style multi-shot composition.'
        : 'Create one 2x2 start frame from four shots for Kling O3 / v3 multi-shot input.';
    const isKlingPanelBuilderOpen = activeKlingPanelShotId === shot.shot;
    const normalizedMultiFrameShotNumbers = normalizeKlingMultiFrameShotNumbers(shot.multiFrameShotNumbers);
    const isBuildingKlingPanel = buildingKlingPanelShotIds.includes(shot.shot);
    return (
        supportsStoryboardMultiFramePanel && (
            <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-bold">{multiFramePanelLabel}</div>
                        <p className="text-[10px] text-gray-400 mt-1">
                            {multiFramePanelDescription}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => handleOpenKlingMultiFramePanel(shot.shot)}
                        className="text-[10px] px-2.5 py-1 rounded bg-gray-800 text-white hover:bg-gray-700"
                    >
                        {isKlingPanelBuilderOpen ? 'Hide Builder' : 'Open Builder'}
                    </button>
                </div>
                {isKlingPanelBuilderOpen && (
                    klingMultiFrameSourceShots.length > 0 ? (
                        <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {normalizedMultiFrameShotNumbers.map((sourceShotNumber, slotIndex) => {
                                    const slotShot = typeof sourceShotNumber === 'number'
                                        ? klingMultiFrameSourceMap.get(sourceShotNumber) || null
                                        : null;
                                    const slotUrl = getShotFrameGuideSourceUrl(slotShot);
                                    const slotName = ['Top Left', 'Top Right', 'Bottom Left', 'Bottom Right'][slotIndex] || `Slot ${slotIndex + 1}`;
                                    return (
                                        <div key={`${shot.shot}-kling-panel-slot-${slotIndex}`} className="rounded-lg border border-gray-700 bg-gray-950/50 p-2 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[10px] uppercase tracking-wider text-gray-500">{slotName}</span>
                                                {slotShot && (
                                                    <span className="text-[10px] text-gray-400">Shot {formatShotLabel(slotShot)}</span>
                                                )}
                                            </div>
                                            {slotUrl ? (
                                                <img
                                                    src={slotUrl}
                                                    className="h-20 w-full rounded border border-gray-700 object-cover"
                                                    alt={`${slotName} source`}
                                                />
                                            ) : (
                                                <div className="h-20 w-full rounded border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                                                    Select a shot source
                                                </div>
                                            )}
                                            <select
                                                value={sourceShotNumber ?? ''}
                                                onChange={(e) => {
                                                    const nextValue = e.target.value ? Number(e.target.value) : null;
                                                    updateShotKlingMultiFrameSlot(
                                                        shot.shot,
                                                        slotIndex,
                                                        typeof nextValue === 'number' && Number.isFinite(nextValue) ? nextValue : null
                                                    );
                                                }}
                                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                            >
                                                <option value="">Select shot...</option>
                                                {klingMultiFrameSourceShots.map((candidate) => (
                                                    <option key={`${shot.shot}-kling-panel-source-${candidate.shot}`} value={candidate.shot}>
                                                        Shot {formatShotLabel(candidate)}{candidate.description ? ` · ${candidate.description.slice(0, 36)}` : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => handleAutofillKlingMultiFramePanel(shot.shot)}
                                    className="text-[10px] px-2.5 py-1 rounded bg-gray-800 text-white hover:bg-gray-700"
                                >
                                    Current + Nearby
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleBuildKlingMultiFramePanel(shot.shot)}
                                    disabled={isBuildingKlingPanel}
                                    className="text-[10px] px-2.5 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:bg-gray-700"
                                >
                                    {isBuildingKlingPanel ? 'Building Panel...' : 'Build 2x2 Panel'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShotPrompts((prev) => prev.map((entry) => (
                                        entry.shot === shot.shot
                                            ? { ...entry, multiFrameShotNumbers: normalizeKlingMultiFrameShotNumbers() }
                                            : entry
                                    )))}
                                    className="text-[10px] px-2.5 py-1 rounded bg-gray-900 text-gray-300 hover:bg-gray-800"
                                >
                                    Clear Slots
                                </button>
                            </div>
                            <p className="text-[10px] text-gray-500">
                                Panel order is top-left, top-right, bottom-left, bottom-right. Building the panel overwrites the Start Frame above.
                            </p>
                        </>
                    ) : (
                        <div className="text-[10px] text-gray-500">
                            Generate or upload storyboard frames first. The builder only lists shots that already have an image, start frame, or sketch.
                        </div>
                    )
                )}
            </div>
        )
    );
});

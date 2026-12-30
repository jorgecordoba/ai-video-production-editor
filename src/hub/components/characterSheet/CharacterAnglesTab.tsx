import { useState } from 'react';
import type { ReferenceItem } from '../../../types';
import type { AnglePreset } from '../../prompts/presets.ts';
import { CHARACTER_ANGLE_PRESETS, DEFAULT_CHARACTER_ANGLE_IDS, getReferenceAngleMeta } from '../../prompts/presets.ts';
import { formatCameraAngleHintFromAngles, getCameraViewLabel } from '../../prompts/references.ts';
import { getAngleSameLabel, setAngleImageModel } from '../../angles.ts';
import { handleGenerateCharacterAngles } from '../../characterSheets.ts';
import { AngleModelSelect } from '../ModelSelects.tsx';
import { CameraAngleControl } from '../CameraAngleControl.tsx';
import { hub, setFullResView } from '../../state.ts';
import { DraftInput } from '../DraftField.tsx';
import { patchReference, type ReferenceChange } from '../../references.ts';
import { observer } from '../../../state/observer.ts';

/** The angles to make: as picked, or the usual four until the user picks. */
const pickedAngles = ({ anglePresetIds, customAnglePresets }: ReferenceItem): AnglePreset[] => {
    if (!anglePresetIds && !customAnglePresets?.length) return CHARACTER_ANGLE_PRESETS.filter(({ id }) => DEFAULT_CHARACTER_ANGLE_IDS.has(id));
    return [...CHARACTER_ANGLE_PRESETS.filter(({ id }) => anglePresetIds?.includes(id)), ...new Map((customAnglePresets || []).map((angle) => [angle.id, angle])).values()].filter((angle, index, all) => all.findIndex(({ id }) => id === angle.id) === index);
};

/** The character from other angles. */
export const CharacterAnglesTab = observer(function CharacterAnglesTab({ character }: { character: ReferenceItem }) {
    const [customAngle, setCustomAngle] = useState({ yaw: 0, pitch: 0 });
    const [ticked, setRegenAngleIds] = useState<string[]>([]);
    const { angleImageModel } = hub.get();
    const selectedAngles = pickedAngles(character);
    /** Saved in the character, so they are the same the next time. */
    const setSelectedAngles = (next: (now: AnglePreset[]) => AnglePreset[]) => patchReference(character.id, (now) => {
        const angles = next(pickedAngles(now));
        const isPreset = ({ id }: AnglePreset) => CHARACTER_ANGLE_PRESETS.some((preset) => preset.id === id);
        return { anglePresetIds: angles.filter(isPreset).map(({ id }) => id), customAnglePresets: angles.filter((angle) => !isPreset(angle)) };
    });
    const angleMeta = getReferenceAngleMeta(character);
    const angleUrls = angleMeta.map((meta) => meta.url).filter(Boolean);
    const hasAngles = angleUrls.length > 0;
    const regenAngleIds = ticked.filter((id) => angleMeta.some((angle) => angle.id === id));
    const update = (change: ReferenceChange) => patchReference(character.id, change);
    const toggleAnglePreset = (preset: AnglePreset) => {
        setSelectedAngles((prev) => {
            if (prev.some((item) => item.id === preset.id)) {
                return prev.filter((item) => item.id !== preset.id);
            }
            return [...prev, preset];
        });
    };
    const handleAddCustomAngle = () => {
        const yaw = customAngle.yaw;
        const pitch = customAngle.pitch;
        const label = `${getCameraViewLabel(yaw)} (${Math.round(yaw)}°/${Math.round(pitch)}°)`;
        const id = `custom-angle-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
        setSelectedAngles((prev) => [...prev, { id, label, yaw, pitch }]);
    };
    const handleRemoveAngle = (id: string) => {
        setSelectedAngles((prev) => prev.filter((item) => item.id !== id));
    };
    const handleRenameAngle = (id: string, label: string) => {
        update((now) => {
            const next = getReferenceAngleMeta(now).map((item) => (item.id === id ? { ...item, label } : item));
            return { multiAngleMeta: next, multiAngleUrls: next.map((item) => item.url) };
        });
    };
    const toggleRegenAngle = (id: string) => {
        setRegenAngleIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    };
    const handleGenerateSelectedAngles = () => {
        if (selectedAngles.length === 0) return;
        void handleGenerateCharacterAngles(character.id, { angles: selectedAngles });
    };
    const handleRegenerateSelectedAngles = () => {
        if (regenAngleIds.length === 0) return;
        const selectedMeta = angleMeta.filter((angle) => regenAngleIds.includes(angle.id));
        const angles = selectedMeta.map((angle) => {
            if (typeof angle.yaw === 'number' && typeof angle.pitch === 'number') {
                return {
                    id: angle.angleId || angle.id,
                    label: angle.label || 'Angle',
                    yaw: angle.yaw,
                    pitch: angle.pitch,
                };
            }
            const byId = angle.angleId
                ? CHARACTER_ANGLE_PRESETS.find((preset) => preset.id === angle.angleId)
                : undefined;
            if (byId) return byId;
            const byLabel = angle.label
                ? CHARACTER_ANGLE_PRESETS.find(
                    (preset) => preset.label.toLowerCase() === angle.label.toLowerCase()
                )
                : undefined;
            return (
                byLabel || {
                    id: angle.angleId || angle.id,
                    label: angle.label || 'Angle',
                    yaw: 0,
                    pitch: 0,
                }
            );
        });
        void handleGenerateCharacterAngles(character.id, {
            angles,
            replaceAngleIds: selectedMeta.map((angle) => angle.id),
        });
        setRegenAngleIds([]);
    };
    return (
        <div className="space-y-4">
            {character.multiAngleStale && angleMeta.length > 0 && <div className="pk-alert pk-alert--warn">These angles were made before the main image changed and show an older look. Generate them again to match it.</div>}
            <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] text-gray-500">Angle model</div>
                <AngleModelSelect value={angleImageModel} onChange={setAngleImageModel} sameLabel={getAngleSameLabel()} className="max-w-[24rem]" />
            </div>
            <div className="bg-gray-900/60 border border-gray-800 rounded-xl p-4 space-y-4">
                <div className="text-[10px] text-gray-400">
                    Pick the views to make. They start with the usual four: left side, right side, back and face close-up.
                </div>
                <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">Angles</div>
                    <div className="flex flex-wrap gap-2">
                        {CHARACTER_ANGLE_PRESETS.map((preset) => {
                            const selected = selectedAngles.some((item) => item.id === preset.id);
                            return (
                                <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => toggleAnglePreset(preset)}
                                    className={`px-2 py-1 rounded text-[10px] font-semibold border ${selected
                                        ? 'bg-indigo-600 text-white border-indigo-500'
                                        : 'bg-gray-800 text-gray-300 border-gray-700 hover:border-indigo-500'
                                        }`}
                                >
                                    {preset.label}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">Other angle</div>
                    <CameraAngleControl
                        yaw={customAngle.yaw}
                        pitch={customAngle.pitch}
                        onChange={(next) => setCustomAngle({ yaw: next.cameraYaw, pitch: next.cameraPitch })}
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-gray-400">
                            {formatCameraAngleHintFromAngles(customAngle.yaw, customAngle.pitch)}
                        </span>
                        <button
                            type="button"
                            onClick={handleAddCustomAngle}
                            className="text-[10px] text-indigo-300 hover:text-indigo-200 font-semibold"
                        >
                            Add this angle
                        </button>
                    </div>
                </div>
                <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">To generate</div>
                    {selectedAngles.length === 0 ? (
                        <div className="text-[10px] text-gray-500">Pick at least one angle to generate.</div>
                    ) : (
                        <div className="flex flex-wrap gap-2">
                            {selectedAngles.map((angle) => (
                                <div
                                    key={angle.id}
                                    className="flex items-center gap-1 bg-gray-800 border border-gray-700 rounded-full px-2 py-1 text-[10px] text-gray-200"
                                >
                                    <span>{angle.label}</span>
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveAngle(angle.id)}
                                        className="text-gray-400 hover:text-white"
                                    >
                                        &times;
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleGenerateSelectedAngles}
                            disabled={selectedAngles.length === 0 || character.isGeneratingAngles}
                            className="px-3 py-1.5 rounded text-xs font-semibold bg-indigo-600/80 text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                            {character.isGeneratingAngles ? 'Generating…' : `Generate ${selectedAngles.length} angle${selectedAngles.length === 1 ? '' : 's'}`}
                        </button>
                    </div>
                </div>
            </div>
            {hasAngles ? (
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm text-gray-300">Click an angle to see it, or to make it the main image.</div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setRegenAngleIds(angleMeta.map((item) => item.id))}
                                className="text-[10px] text-gray-400 hover:text-gray-200"
                            >
                                Select all
                            </button>
                            <button
                                type="button"
                                onClick={() => setRegenAngleIds([])}
                                className="text-[10px] text-gray-400 hover:text-gray-200"
                            >
                                Clear
                            </button>
                            <button
                                type="button"
                                onClick={handleRegenerateSelectedAngles}
                                disabled={regenAngleIds.length === 0 || character.isGeneratingAngles}
                                className="px-3 py-1.5 rounded text-[10px] font-semibold bg-indigo-600/80 text-white hover:bg-indigo-500 disabled:opacity-50"
                            >
                                {character.isGeneratingAngles ? 'Generating…' : 'Generate the ticked ones again'}
                            </button>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                        {angleMeta.map((angle, index) => (
                            <div
                                key={`${character.id}-angles-tab-${angle.id}`}
                                className="bg-gray-900/60 border border-gray-800 rounded-lg p-2 space-y-2"
                            >
                                <button
                                    type="button"
                                    onClick={() => setFullResView({ url: angle.url, title: `${character.name || 'Character'} · ${angle.label || `Angle ${index + 1}`}`, referenceId: character.id })}
                                    className={`w-full aspect-square rounded-md overflow-hidden border ${angle.url === character.imageUrl ? 'border-indigo-400' : 'border-gray-700'}`}
                                >
                                    <img src={angle.url} alt={`${character.name} angle ${index + 1}`} className="w-full h-full object-cover" />
                                </button>
                                <DraftInput
                                    value={angle.label}
                                    onCommit={(text) => handleRenameAngle(angle.id, text)}
                                    placeholder={`Angle ${index + 1}`}
                                    className="w-full bg-gray-900 text-white text-[10px] p-2 rounded border border-gray-700 focus:border-indigo-500"
                                />
                                <label className="flex items-center gap-2 text-[10px] text-gray-400">
                                    <input
                                        type="checkbox"
                                        checked={regenAngleIds.includes(angle.id)}
                                        onChange={() => toggleRegenAngle(angle.id)}
                                        className="rounded border-gray-600 bg-gray-800"
                                    />
                                    Generate again
                                </label>
                            </div>
                        ))}
                    </div>
                </div>
            ) : (
                <div className="text-sm text-gray-500">No angles generated yet.</div>
            )}
        </div>
    );
});

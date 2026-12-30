import type { RelightModel } from '../models.ts';
import React from 'react';
import { buildRelightPrompt, RELIGHT_DIRECTIONS, RELIGHT_PRESETS } from '../../utils/relight';
import { observer } from '../../state/observer.ts';
import { projectImagePrice } from '../referenceModels.ts';
import { hub } from '../state.ts';
import { HubWindow } from './HubWindow.tsx';
import { NO_PRICE, PriceTag } from './PriceTag.tsx';

const RelightPrice = observer(function RelightPrice({ model }: { model: RelightModel }) {
    return <PriceTag price={projectImagePrice(model === 'gemini' ? 'gemini-pro' : 'qwen', hub.get().referenceAspectRatio, 1)} per="image" unknown={NO_PRICE} />;
});

export const RelightModal: React.FC<{
isOpen: boolean;
imageUrl: string;
title: string;
model: RelightModel;
presetId: string;
directionId: string;
intensity: number;
softness: number;
color: string;
environment: string;
notes: string;
status?: string | null;
isRunning?: boolean;
onModelChange: (value: RelightModel) => void;
onPresetChange: (value: string) => void;
onDirectionChange: (value: string) => void;
onIntensityChange: (value: number) => void;
onSoftnessChange: (value: number) => void;
onColorChange: (value: string) => void;
onEnvironmentChange: (value: string) => void;
onNotesChange: (value: string) => void;
onClose: () => void;
onApply: () => void;
onViewFull: (url: string, title?: string) => void;
}> = ({
isOpen,
imageUrl,
title,
model,
presetId,
directionId,
intensity,
softness,
color,
environment,
notes,
status,
isRunning,
onModelChange,
onPresetChange,
onDirectionChange,
onIntensityChange,
onSoftnessChange,
onColorChange,
onEnvironmentChange,
onNotesChange,
onClose,
onApply,
onViewFull,
}) => {
    const [openedWith] = React.useState(environment + notes);
    if (!isOpen) return null;
    const promptPreview = buildRelightPrompt({
        presetId,
        directionId,
        intensity,
        softness,
        color,
        environment,
        notes,
    });
    return (
        <HubWindow label={title} className="max-w-5xl" onEscape={isRunning || environment + notes !== openedWith ? undefined : onClose}>
            <div className="app-modal-header p-4 flex items-center justify-between">
                <div>
                    <div className="text-lg font-bold text-white">{title}</div>
                    <div className="text-xs text-gray-400">Relight the scene while preserving composition.</div>
                </div>
                <button onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold" aria-label="Close">&times;</button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.1fr] gap-4 p-5 overflow-y-auto">
                <div className="space-y-3">
                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Source Image</div>
                    <div className="aspect-video bg-black/60 rounded-lg overflow-hidden">
                        <img src={imageUrl} alt="Relight source" className="w-full h-full object-cover" />
                    </div>
                    <button
                        onClick={() => onViewFull(imageUrl, title)}
                        className="w-full text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-white py-2 rounded-lg"
                    >
                        Full View
                    </button>
                </div>
                <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Model</label>
                            <select
                                value={model}
                                onChange={(event) => onModelChange(event.target.value as RelightModel)}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                            >
                                <option value="gemini">Gemini 3 Pro</option>
                                <option value="replicate">Replicate (Qwen Edit)</option>
                            </select>
                        </div>
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Preset</label>
                            <select
                                value={presetId}
                                onChange={(event) => onPresetChange(event.target.value)}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                            >
                                {RELIGHT_PRESETS.map((preset) => (
                                    <option key={preset.id} value={preset.id}>{preset.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Direction</label>
                            <select
                                value={directionId}
                                onChange={(event) => onDirectionChange(event.target.value)}
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                            >
                                {RELIGHT_DIRECTIONS.map((direction) => (
                                    <option key={direction.id} value={direction.id}>{direction.label}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Light Color</label>
                            <div className="flex items-center gap-2">
                                <input
                                    type="color"
                                    value={color}
                                    onChange={(event) => onColorChange(event.target.value)}
                                    className="h-9 w-12 rounded border border-gray-700 bg-gray-900"
                                />
                                <input
                                    value={color}
                                    onChange={(event) => onColorChange(event.target.value)}
                                    className="flex-1 bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                />
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Intensity</label>
                            <div className="flex items-center gap-2 text-[10px] text-gray-400">
                                <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={intensity}
                                    onChange={(event) => onIntensityChange(Number(event.target.value))}
                                    className="flex-1"
                                />
                                <span className="text-gray-300">{intensity.toFixed(2)}</span>
                            </div>
                        </div>
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Softness</label>
                            <div className="flex items-center gap-2 text-[10px] text-gray-400">
                                <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={softness}
                                    onChange={(event) => onSoftnessChange(Number(event.target.value))}
                                    className="flex-1"
                                />
                                <span className="text-gray-300">{softness.toFixed(2)}</span>
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Environment</label>
                            <input
                                value={environment}
                                onChange={(event) => onEnvironmentChange(event.target.value)}
                                placeholder="e.g., rainy alley, studio haze"
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Notes</label>
                            <input
                                value={notes}
                                onChange={(event) => onNotesChange(event.target.value)}
                                placeholder="e.g., keep skin tones natural"
                                className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                            />
                        </div>
                    </div>
                    <div className="text-[10px] text-gray-500">
                        {promptPreview.slice(0, 160)}{promptPreview.length > 160 ? '...' : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            onClick={onApply}
                            disabled={isRunning}
                            className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 px-6 rounded-lg text-sm"
                        >
                            {isRunning ? 'Relighting...' : 'Relight Image'}
                        </button>
                        <RelightPrice model={model} />
                        <span className="pk-hint">Saves as a new version; your original stays in History.</span>
                        {status && <span className="text-xs text-gray-400">{status}</span>}
                    </div>
                </div>
            </div>
        </HubWindow>
    );
};

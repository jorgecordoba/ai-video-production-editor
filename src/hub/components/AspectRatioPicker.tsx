import type { AspectRatioOption } from '../types.ts';
import React from 'react';
import { ASPECT_RATIO_OPTIONS } from '../prompts/presets.ts';
import { formatCinemascopeLabel, isCinemascopeRatio } from '../prompts/style.ts';

export const AspectRatioPicker: React.FC<{
    value: AspectRatioOption;
    onChange: (value: AspectRatioOption) => void;
}> = ({ value, onChange }) => (
    <div className="flex flex-wrap items-center gap-1 bg-gray-800 p-1 rounded-lg border border-gray-700">
        {ASPECT_RATIO_OPTIONS.map(option => {
            const isActive = value === option.value;
            return (
                <button
                    key={option.value}
                    type="button"
                    onClick={() => onChange(option.value)}
                    aria-pressed={isActive}
                    title={isCinemascopeRatio(option.value) ? `${formatCinemascopeLabel(option.value)} Cinemascope` : option.label}
                    className={`px-2 py-1 rounded transition-colors ${isActive ? 'bg-indigo-600/80 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-700'}`}
                >
                    <span className="flex items-center gap-1">
                        <span
                            className={`inline-flex items-center justify-center border rounded-sm ${isActive ? 'border-white/80 bg-white/10' : 'border-gray-500/70 bg-gray-900/60'}`}
                            style={{ width: option.icon.w, height: option.icon.h }}
                        />
                        <span className={`text-[10px] font-semibold ${isActive ? 'text-white' : 'text-gray-400'}`}>{option.label}</span>
                    </span>
                </button>
            );
        })}
    </div>
);

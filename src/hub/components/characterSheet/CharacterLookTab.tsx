import React from 'react';
import type { ReferenceItem } from '../../../types';
import { CHARACTER_BACKGROUND_OPTIONS, CHARACTER_PERSPECTIVE_OPTIONS } from '../../prompts/presets.ts';
import { fileToDataUrl } from './fileToDataUrl.ts';
import { DraftTextarea, DraftInput } from '../DraftField.tsx';
import type { ReferenceChange } from '../../references.ts';
import { observer } from '../../../state/observer.ts';

/** How the character looks: turnaround, expressions, materials and palette. */
export const CharacterLookTab = observer(function CharacterLookTab({ character, onUpdate, lockInput, setLockInput, onViewFull }: {
    character: ReferenceItem;
    onUpdate: (id: string, change: ReferenceChange) => void;
    lockInput: string;
    setLockInput: React.Dispatch<React.SetStateAction<string>>;
    onViewFull: (url: string, title?: string) => void;
}) {
    const turnaroundUrls: Record<'front' | 'side' | 'back', string | undefined> = {
        front: character.turnaroundUrls?.front,
        side: character.turnaroundUrls?.side,
        back: character.turnaroundUrls?.back,
    };
    const expressionSet = character.expressionSet || [];
    const materialSwatches = character.materialSwatches || [];
    const update = (change: ReferenceChange) => onUpdate(character.id, change);
    const buildSheetId = () => {
        if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
            return crypto.randomUUID();
        }
        return `sheet_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    };
    const handleAddLock = () => {
        const value = lockInput.trim();
        if (!value) return;
        update((now) => ({ consistencyLocks: Array.from(new Set([...(now.consistencyLocks || []), value])) }));
        setLockInput('');
    };
    const updateTurnaround = (key: 'front' | 'side' | 'back', url?: string | null) => {
        update((now) => ({ turnaroundUrls: { ...now.turnaroundUrls, [key]: url || undefined } }));
    };
    const updateExpressionSet = (id: string, updates: Partial<{ label: string; url: string }>) => {
        update((now) => ({ expressionSet: (now.expressionSet || []).map((item) => (item.id === id ? { ...item, ...updates } : item)) }));
    };
    const updateMaterialSwatches = (id: string, updates: Partial<{ label: string; url: string }>) => {
        update((now) => ({ materialSwatches: (now.materialSwatches || []).map((item) => (item.id === id ? { ...item, ...updates } : item)) }));
    };
    return (
        <div className="space-y-4">
            <DraftTextarea
                value={character.description}
                onCommit={(text) => update({ description: text })}
                placeholder="Physical description"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <DraftTextarea
                value={character.designNotes}
                onCommit={(text) => update({ designNotes: text })}
                placeholder="Design notes (wardrobe, silhouette, materials)"
                rows={3}
                className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
            />
            <div className="grid grid-cols-2 gap-3">
                <div>
                    <label className="text-[10px] uppercase tracking-wide text-gray-500">Background</label>
                    <select
                        value={character.characterBackground || 'auto'}
                        onChange={(e) => update({ characterBackground: e.target.value as any })}
                        className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                    >
                        {CHARACTER_BACKGROUND_OPTIONS.map(option => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="text-[10px] uppercase tracking-wide text-gray-500">Perspective</label>
                    <select
                        value={character.characterPerspective || 'auto'}
                        onChange={(e) => update({ characterPerspective: e.target.value as any })}
                        className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-600 focus:border-indigo-500"
                    >
                        {CHARACTER_PERSPECTIVE_OPTIONS.map(option => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                    </select>
                </div>
            </div>
            <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-wide text-gray-500">Consistency Locks</label>
                <div className="flex gap-2">
                    <input
                        value={lockInput}
                        onChange={(e) => setLockInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddLock();
                            }
                        }}
                        placeholder="e.g., face, hair, outfit"
                        className="flex-1 bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                    />
                    <button
                        type="button"
                        onClick={handleAddLock}
                        className="px-3 py-2 text-xs font-semibold bg-gray-700 text-white rounded hover:bg-gray-600"
                    >
                        Add
                    </button>
                </div>
                {(character.consistencyLocks || []).length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {(character.consistencyLocks || []).map((lock) => (
                            <button
                                key={lock}
                                type="button"
                                onClick={() => update((now) => ({ consistencyLocks: (now.consistencyLocks || []).filter((item) => item !== lock) }))}
                                className="px-2 py-1 text-[10px] rounded-full bg-indigo-600/20 text-indigo-200 border border-indigo-500/40"
                            >
                                {lock} ×
                            </button>
                        ))}
                    </div>
                )}
                <DraftTextarea
                    value={character.consistencyNotes}
                    onCommit={(text) => update({ consistencyNotes: text })}
                    placeholder="Notes that must stay consistent across versions"
                    rows={2}
                    className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                />
            </div>
            <div className="space-y-3">
                <div className="text-[10px] uppercase tracking-wide text-gray-500">Turnarounds</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {([
                        { key: 'front', label: 'Front' },
                        { key: 'side', label: 'Side' },
                        { key: 'back', label: 'Back' },
                    ] as const).map(({ key, label }) => {
                        const url = turnaroundUrls[key];
                        return (
                            <div key={key} className="bg-gray-900/70 border border-gray-800 rounded-lg p-2 space-y-2">
                                <div className="text-[10px] text-gray-400">{label}</div>
                                <div className="aspect-[3/4] bg-gray-950 border border-gray-800 rounded-md overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                    {url ? (
                                        <img
                                            src={url}
                                            alt={`${character.name || 'Character'} ${label}`}
                                            className="w-full h-full object-cover"
                                            onDoubleClick={() => onViewFull(url, `${character.name || 'Character'} ${label}`)}
                                        />
                                    ) : (
                                        <span>No image</span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    <label className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded cursor-pointer">
                                        Upload
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={async (event) => {
                                                const inputEl = event.currentTarget;
                                                const file = event.target.files?.[0];
                                                if (!file) return;
                                                const dataUrl = await fileToDataUrl(file);
                                                updateTurnaround(key, dataUrl);
                                                inputEl.value = '';
                                            }}
                                        />
                                    </label>
                                    {url && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => updateTurnaround(key, null)}
                                                className="text-[10px] text-gray-400 hover:text-gray-200"
                                            >
                                                Clear
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onViewFull(url, `${character.name || 'Character'} ${label}`)}
                                                className="text-[10px] text-indigo-300 hover:text-indigo-200"
                                            >
                                                Full
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Expression Set</div>
                    <button
                        type="button"
                        onClick={() => update((now) => ({
                            expressionSet: [...(now.expressionSet || []), { id: buildSheetId(), label: '', url: '' }],
                        }))}
                        className="text-[10px] px-2 py-1 rounded bg-gray-800 text-gray-200 hover:bg-gray-700"
                    >
                        Add Expression
                    </button>
                </div>
                {expressionSet.length === 0 ? (
                    <div className="text-xs text-gray-500">No expressions yet.</div>
                ) : (
                    <div className="space-y-2">
                        {expressionSet.map((item) => (
                            <div key={item.id} className="flex flex-wrap items-center gap-3 bg-gray-900/70 border border-gray-800 rounded-lg p-3">
                                <div className="w-16 h-16 bg-gray-950 border border-gray-800 rounded-md overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                    {item.url ? (
                                        <img
                                            src={item.url}
                                            alt={item.label || 'Expression'}
                                            className="w-full h-full object-cover"
                                            onDoubleClick={() => onViewFull(item.url, item.label || 'Expression')}
                                        />
                                    ) : (
                                        <span>None</span>
                                    )}
                                </div>
                                <DraftInput
                                    value={item.label}
                                    onCommit={(text) => updateExpressionSet(item.id, { label: text })}
                                    placeholder="Expression label"
                                    className="flex-1 min-w-[160px] bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                />
                                <label className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded cursor-pointer">
                                    Upload
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={async (event) => {
                                            const inputEl = event.currentTarget;
                                            const file = event.target.files?.[0];
                                            if (!file) return;
                                            const dataUrl = await fileToDataUrl(file);
                                            updateExpressionSet(item.id, { url: dataUrl });
                                            inputEl.value = '';
                                        }}
                                    />
                                </label>
                                {item.url && (
                                    <button
                                        type="button"
                                        onClick={() => updateExpressionSet(item.id, { url: '' })}
                                        className="text-[10px] text-gray-400 hover:text-gray-200"
                                    >
                                        Clear
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => update((now) => ({ expressionSet: (now.expressionSet || []).filter((entry) => entry.id !== item.id) }))}
                                    className="text-[10px] text-red-300 hover:text-red-200"
                                >
                                    Remove
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Materials & Texture Swatches</div>
                    <button
                        type="button"
                        onClick={() => update((now) => ({
                            materialSwatches: [...(now.materialSwatches || []), { id: buildSheetId(), label: '', url: '' }],
                        }))}
                        className="text-[10px] px-2 py-1 rounded bg-gray-800 text-gray-200 hover:bg-gray-700"
                    >
                        Add Swatch
                    </button>
                </div>
                {materialSwatches.length === 0 ? (
                    <div className="text-xs text-gray-500">No swatches yet.</div>
                ) : (
                    <div className="space-y-2">
                        {materialSwatches.map((item) => (
                            <div key={item.id} className="flex flex-wrap items-center gap-3 bg-gray-900/70 border border-gray-800 rounded-lg p-3">
                                <div className="w-16 h-16 bg-gray-950 border border-gray-800 rounded-md overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                    {item.url ? (
                                        <img
                                            src={item.url}
                                            alt={item.label || 'Swatch'}
                                            className="w-full h-full object-cover"
                                            onDoubleClick={() => onViewFull(item.url, item.label || 'Swatch')}
                                        />
                                    ) : (
                                        <span>None</span>
                                    )}
                                </div>
                                <DraftInput
                                    value={item.label}
                                    onCommit={(text) => updateMaterialSwatches(item.id, { label: text })}
                                    placeholder="Material label"
                                    className="flex-1 min-w-[160px] bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                />
                                <label className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded cursor-pointer">
                                    Upload
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={async (event) => {
                                            const inputEl = event.currentTarget;
                                            const file = event.target.files?.[0];
                                            if (!file) return;
                                            const dataUrl = await fileToDataUrl(file);
                                            updateMaterialSwatches(item.id, { url: dataUrl });
                                            inputEl.value = '';
                                        }}
                                    />
                                </label>
                                {item.url && (
                                    <button
                                        type="button"
                                        onClick={() => updateMaterialSwatches(item.id, { url: '' })}
                                        className="text-[10px] text-gray-400 hover:text-gray-200"
                                    >
                                        Clear
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => update((now) => ({ materialSwatches: (now.materialSwatches || []).filter((entry) => entry.id !== item.id) }))}
                                    className="text-[10px] text-red-300 hover:text-red-200"
                                >
                                    Remove
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            <div className="space-y-3">
                <div className="text-[10px] uppercase tracking-wide text-gray-500">Scale Reference</div>
                <div className="flex flex-wrap items-start gap-3 bg-gray-900/70 border border-gray-800 rounded-lg p-3">
                    <div className="w-24 h-24 bg-gray-950 border border-gray-800 rounded-md overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                        {character.scaleReferenceUrl ? (
                            <img
                                src={character.scaleReferenceUrl}
                                alt="Scale reference"
                                className="w-full h-full object-cover"
                                onDoubleClick={() => onViewFull(character.scaleReferenceUrl!, 'Scale reference')}
                            />
                        ) : (
                            <span>None</span>
                        )}
                    </div>
                    <div className="flex-1 min-w-[200px] space-y-2">
                        <div className="flex items-center gap-2">
                            <label className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded cursor-pointer">
                                Upload
                                <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async (event) => {
                                        const inputEl = event.currentTarget;
                                        const file = event.target.files?.[0];
                                        if (!file) return;
                                        const dataUrl = await fileToDataUrl(file);
                                        update({ scaleReferenceUrl: dataUrl });
                                        inputEl.value = '';
                                    }}
                                />
                            </label>
                            {character.scaleReferenceUrl && (
                                <button
                                    type="button"
                                    onClick={() => update({ scaleReferenceUrl: '' })}
                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                        <DraftTextarea
                            value={character.scaleReferenceNote}
                            onCommit={(text) => update({ scaleReferenceNote: text })}
                            placeholder="Scale notes (height, proportions, comparison object)"
                            rows={2}
                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                        />
                    </div>
                </div>
            </div>
        </div>
    );
});

import type { CharacterOutfit, ReferenceItem } from '../../types';
import type { CreatureStep } from '../../components/CharacterSheetTabs';
import type { AnglePreset } from '../prompts/presets.ts';
import type { AngleImageModel, OutfitImageModel } from '../models.ts';
import React from 'react';
import { useEffect, useState } from 'react';
import { isCreatureReference } from '../../utils/characterSheet';
import { fileToBase64 } from '../../utils/helpers';
import { isLikelyChildReference, MINOR_BODY_BASE_NOTE } from '../../utils/characterAge';
import { CreatureWorkshopTab, ReferenceSheetTab } from '../../components/CharacterSheetTabs';
import { hasHiggsfieldApiKey } from '../../services/higgsfieldService';
import {
    CHARACTER_ANGLE_PRESETS,
    CHARACTER_BACKGROUND_OPTIONS,
    CHARACTER_PERSPECTIVE_OPTIONS,
    DEFAULT_CHARACTER_ANGLE_IDS,
    getReferenceAngleMeta,
} from '../prompts/presets.ts';
import { formatCameraAngleHintFromAngles, getCameraViewLabel } from '../prompts/references.ts';
import { AngleModelSelect, OutfitModelSelect } from './ModelSelects.tsx';
import { CameraAngleControl } from './CameraAngleControl.tsx';
import { CLAY_MODEL_OPTIONS, SHEET_MODEL_OPTIONS } from '../models.ts';

export const CharacterSheetModal: React.FC<{
character: ReferenceItem;
onClose: () => void;
onUpdate: (id: string, updates: Partial<ReferenceItem>) => void;
onUpdateOutfit: (characterId: string, outfitId: string, updates: Partial<CharacterOutfit>) => void;
onGenerateOutfits: (characterId: string, options?: { count?: number }) => void;
onGenerateSwimsuitBase: (characterId: string) => void;
onRegenerateOutfit: (characterId: string, outfitId: string) => void;
onGenerateCharacterAngles: (characterId: string, options?: { angles?: AnglePreset[]; replaceAngleIds?: string[] }) => void;
onGenerateOutfitAngles: (characterId: string, outfitId: string) => void;
onViewFull: (url: string, title?: string) => void;
showCameraControls: boolean;
outfitModel: OutfitImageModel;
onOutfitModelChange: (model: OutfitImageModel) => void;
outfitSameLabel: string;
angleModel: AngleImageModel;
onAngleModelChange: (model: AngleImageModel) => void;
angleSameLabel: string;
sheetModel: string;
onSheetModelChange: (model: string) => void;
onGenerateSheet: (characterId: string) => void;
clayModel: string;
onClayModelChange: (model: string) => void;
onCreatureStep: (characterId: string, step: CreatureStep, opts?: { materialId?: string }) => void;
}> = ({
character,
onClose,
onUpdate,
onUpdateOutfit,
onGenerateOutfits,
onGenerateSwimsuitBase,
onRegenerateOutfit,
onGenerateCharacterAngles,
onGenerateOutfitAngles,
onViewFull,
showCameraControls,
outfitModel,
onOutfitModelChange,
outfitSameLabel,
angleModel,
onAngleModelChange,
angleSameLabel,
sheetModel,
onSheetModelChange,
onGenerateSheet,
clayModel,
onClayModelChange,
onCreatureStep,
}) => {
    const [activeTab, setActiveTab] = useState<'bio' | 'look' | 'sheet' | 'creature' | 'wardrobe' | 'angles' | 'versions'>('bio');
    const showCreatureTab = isCreatureReference(character) || Boolean(character.creature);
    const [outfitCount, setOutfitCount] = useState(4);
    const [lockInput, setLockInput] = useState('');
    const [selectedAngles, setSelectedAngles] = useState<AnglePreset[]>(
        CHARACTER_ANGLE_PRESETS.filter((preset) => DEFAULT_CHARACTER_ANGLE_IDS.has(preset.id))
    );
    const [customAngle, setCustomAngle] = useState<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
    const [regenAngleIds, setRegenAngleIds] = useState<string[]>([]);
    const angleMeta = getReferenceAngleMeta(character);
    const angleUrls = angleMeta.map((meta) => meta.url).filter(Boolean);
    const hasAngles = angleUrls.length > 0;
    const outfits = character.outfits || [];
    const turnaroundUrls: Record<'front' | 'side' | 'back', string | undefined> = {
        front: character.turnaroundUrls?.front,
        side: character.turnaroundUrls?.side,
        back: character.turnaroundUrls?.back,
    };
    const expressionSet = character.expressionSet || [];
    const materialSwatches = character.materialSwatches || [];
    const imageVersions = (character.imageVersions || []).filter(Boolean);
    if (character.imageUrl && !imageVersions.includes(character.imageUrl)) {
        imageVersions.push(character.imageUrl);
    }
    const versionNotes = imageVersions.map((_, index) => character.imageVersionNotes?.[index] ?? '');

    useEffect(() => {
        setActiveTab('bio');
        setLockInput('');
        setOutfitCount(4);
        setSelectedAngles(resolveSavedAngles());
        setCustomAngle({ yaw: 0, pitch: 0 });
        setRegenAngleIds([]);
    }, [character.id]);

    const update = (updates: Partial<ReferenceItem>) => onUpdate(character.id, updates);
    const updateOutfit = (outfitId: string, updates: Partial<CharacterOutfit>) => onUpdateOutfit(character.id, outfitId, updates);
    useEffect(() => {
        const presetIds = selectedAngles
            .filter((angle) => CHARACTER_ANGLE_PRESETS.some((preset) => preset.id === angle.id))
            .map((angle) => angle.id);
        const customAngles = selectedAngles.filter(
            (angle) => !CHARACTER_ANGLE_PRESETS.some((preset) => preset.id === angle.id)
        );
        const samePresetIds =
            presetIds.length === (character.anglePresetIds || []).length &&
            presetIds.every((id, index) => id === character.anglePresetIds?.[index]);
        const existingCustom = character.customAnglePresets || [];
        const sameCustom =
            customAngles.length === existingCustom.length &&
            customAngles.every((angle, index) => {
                const current = existingCustom[index];
                return (
                    current?.id === angle.id &&
                    current?.label === angle.label &&
                    current?.yaw === angle.yaw &&
                    current?.pitch === angle.pitch
                );
            });
        if (!samePresetIds || !sameCustom) {
            update({ anglePresetIds: presetIds, customAnglePresets: customAngles });
        }
    }, [character.anglePresetIds, character.customAnglePresets, selectedAngles]);
    useEffect(() => {
        setRegenAngleIds((prev) => {
            const filtered = prev.filter((id) => angleMeta.some((angle) => angle.id === id));
            if (filtered.length === prev.length && filtered.every((id, index) => id === prev[index])) {
                return prev;
            }
            return filtered;
        });
    }, [angleMeta]);
    const buildSheetId = () => {
        if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
            return crypto.randomUUID();
        }
        return `sheet_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    };
    const fileToDataUrl = async (file: File) => {
        const base64 = await fileToBase64(file);
        const mime = file.type || 'image/png';
        return `data:${mime};base64,${base64}`;
    };
    const appendOutfitReferenceFiles = async (outfit: CharacterOutfit, files: FileList | null) => {
        if (!files || files.length === 0) return;
        const uploaded = await Promise.all(Array.from(files).map((file) => fileToDataUrl(file)));
        const nextUrls = Array.from(new Set([...(outfit.clothingReferenceUrls || []), ...uploaded]));
        updateOutfit(outfit.id, { clothingReferenceUrls: nextUrls });
    };
    const removeOutfitReference = (outfit: CharacterOutfit, url: string) => {
        const nextUrls = (outfit.clothingReferenceUrls || []).filter((item) => item !== url);
        updateOutfit(outfit.id, { clothingReferenceUrls: nextUrls });
    };
    const updateConsistencyLocks = (nextLocks: string[]) => {
        update({ consistencyLocks: nextLocks });
    };
    const handleAddLock = () => {
        const value = lockInput.trim();
        if (!value) return;
        const nextLocks = Array.from(new Set([...(character.consistencyLocks || []), value]));
        updateConsistencyLocks(nextLocks);
        setLockInput('');
    };
    const updateTurnaround = (key: 'front' | 'side' | 'back', url?: string | null) => {
        const next = { ...turnaroundUrls };
        if (url) {
            next[key] = url;
        } else {
            delete next[key];
        }
        update({ turnaroundUrls: next });
    };
    const updateExpressionSet = (id: string, updates: Partial<{ label: string; url: string }>) => {
        const next = expressionSet.map((item) => (item.id === id ? { ...item, ...updates } : item));
        update({ expressionSet: next });
    };
    const updateMaterialSwatches = (id: string, updates: Partial<{ label: string; url: string }>) => {
        const next = materialSwatches.map((item) => (item.id === id ? { ...item, ...updates } : item));
        update({ materialSwatches: next });
    };
    const resolveSavedAngles = () => {
        const savedPresetIds = character.anglePresetIds || [];
        const savedPresets = savedPresetIds
            .map((id) => CHARACTER_ANGLE_PRESETS.find((preset) => preset.id === id))
            .filter(Boolean) as AnglePreset[];
        const savedCustom = (character.customAnglePresets || []).filter(Boolean) as AnglePreset[];
        const combined = [...savedPresets, ...savedCustom];
        const unique: AnglePreset[] = [];
        const seen = new Set<string>();
        for (const angle of combined) {
            if (seen.has(angle.id)) continue;
            seen.add(angle.id);
            unique.push(angle);
        }
        if (unique.length > 0) return unique;
        return CHARACTER_ANGLE_PRESETS.filter((preset) => DEFAULT_CHARACTER_ANGLE_IDS.has(preset.id));
    };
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
        const nextMeta = angleMeta.map((item) => (item.id === id ? { ...item, label } : item));
        update({ multiAngleMeta: nextMeta, multiAngleUrls: nextMeta.map((item) => item.url) });
    };
    const toggleRegenAngle = (id: string) => {
        setRegenAngleIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    };
    const handleGenerateSelectedAngles = () => {
        if (selectedAngles.length === 0) return;
        onGenerateCharacterAngles(character.id, { angles: selectedAngles });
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
        onGenerateCharacterAngles(character.id, {
            angles,
            replaceAngleIds: selectedMeta.map((angle) => angle.id),
        });
        setRegenAngleIds([]);
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] overflow-hidden flex flex-col">
                <div className="p-4 border-b border-gray-800 flex items-center justify-between">
                    <div>
                        <div className="text-lg font-bold text-white">{character.name || 'Character Sheet'}</div>
                        <div className="text-xs text-gray-400">Detailed character reference</div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => onGenerateCharacterAngles(character.id, selectedAngles.length > 0 ? { angles: selectedAngles } : undefined)}
                            className="px-3 py-1.5 rounded text-xs font-semibold bg-indigo-600/80 text-white hover:bg-indigo-500"
                        >
                            {character.isGeneratingAngles ? 'Generating Angles...' : 'Generate Angles'}
                        </button>
                        <button onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold">&times;</button>
                    </div>
                </div>
                <div className="flex flex-1 overflow-hidden">
                    <div className="w-72 border-r border-gray-800 p-4 space-y-3 overflow-y-auto">
                        <div className="aspect-[3/4] bg-gray-950 rounded-xl border border-gray-800 overflow-hidden">
                            {character.imageUrl ? (
                                <img src={character.imageUrl} alt={character.name} className="w-full h-full object-cover" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center text-xs text-gray-500">
                                    No image yet
                                </div>
                            )}
                        </div>
                        {character.imageUrl && (
                            <button
                                onClick={() => onViewFull(character.imageUrl!, character.name)}
                                className="w-full text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-white py-2 rounded-lg"
                            >
                                Full View
                            </button>
                        )}
                        {hasAngles && (
                            <div className="space-y-2">
                                <div className="text-[10px] uppercase tracking-wide text-gray-500">Angle Library</div>
                                <div className="grid grid-cols-3 gap-2">
                                    {angleMeta.map((angle, index) => {
                                        const isSelected = angle.url === character.imageUrl;
                                        const label = angle.label || `Angle ${index + 1}`;
                                        return (
                                            <button
                                                key={`${character.id}-angle-modal-${angle.id}`}
                                                type="button"
                                                onClick={() => update({ imageUrl: angle.url })}
                                                className={`aspect-square rounded-md overflow-hidden border ${isSelected ? 'border-indigo-400' : 'border-gray-700'}`}
                                                title={`Set as primary angle (${label})`}
                                            >
                                                <img src={angle.url} alt={`${character.name} ${label}`} className="w-full h-full object-cover" />
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="flex-1 flex flex-col overflow-hidden">
                        <div className="flex border-b border-gray-800 bg-gray-900/60">
                            {(['bio', 'look', 'sheet', 'creature', 'wardrobe', 'angles', 'versions'] as const).filter((tab) => tab !== 'creature' || showCreatureTab).map(tab => (
                                <button
                                    key={tab}
                                    onClick={() => setActiveTab(tab)}
                                    className={`px-4 py-3 text-xs font-semibold uppercase tracking-wide ${activeTab === tab ? 'text-indigo-300 border-b-2 border-indigo-400' : 'text-gray-400 hover:text-white'}`}
                                >
                                    {tab === 'bio' && 'Bio'}
                                    {tab === 'look' && 'Look'}
                                    {tab === 'sheet' && 'Sheet'}
                                    {tab === 'creature' && 'Creature'}
                                    {tab === 'wardrobe' && 'Wardrobe'}
                                    {tab === 'angles' && 'Angles'}
                                    {tab === 'versions' && 'Versions'}
                                </button>
                            ))}
                        </div>
                        <div className="flex-1 overflow-y-auto p-5 space-y-4">
                            {activeTab === 'bio' && (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <textarea
                                        value={character.personalityNotes || ''}
                                        onChange={(e) => update({ personalityNotes: e.target.value })}
                                        placeholder="Personality & emotional tone"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.voiceNotes || ''}
                                        onChange={(e) => update({ voiceNotes: e.target.value })}
                                        placeholder="Voice, accent, cadence"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.speechStyle || ''}
                                        onChange={(e) => update({ speechStyle: e.target.value })}
                                        placeholder="Speech style (formal, casual, pace, tone)"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.gestureNotes || ''}
                                        onChange={(e) => update({ gestureNotes: e.target.value })}
                                        placeholder="Gesture / motion notes"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.doDontRules || ''}
                                        onChange={(e) => update({ doDontRules: e.target.value })}
                                        placeholder="Do / Don't rules"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.backstory || ''}
                                        onChange={(e) => update({ backstory: e.target.value })}
                                        placeholder="Backstory & history"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.characterGoals || ''}
                                        onChange={(e) => update({ characterGoals: e.target.value })}
                                        placeholder="Needs, goals, or motivations"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.characterArc || ''}
                                        onChange={(e) => update({ characterArc: e.target.value })}
                                        placeholder="Arc / change over story"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                </div>
                            )}
                            {activeTab === 'look' && (
                                <div className="space-y-4">
                                    <textarea
                                        value={character.description || ''}
                                        onChange={(e) => update({ description: e.target.value })}
                                        placeholder="Physical description"
                                        rows={3}
                                        className="w-full bg-gray-900 text-white text-xs p-3 rounded border border-gray-700 focus:border-indigo-500"
                                    />
                                    <textarea
                                        value={character.designNotes || ''}
                                        onChange={(e) => update({ designNotes: e.target.value })}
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
                                                        onClick={() => updateConsistencyLocks((character.consistencyLocks || []).filter((item) => item !== lock))}
                                                        className="px-2 py-1 text-[10px] rounded-full bg-indigo-600/20 text-indigo-200 border border-indigo-500/40"
                                                    >
                                                        {lock} ×
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        <textarea
                                            value={character.consistencyNotes || ''}
                                            onChange={(e) => update({ consistencyNotes: e.target.value })}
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
                                                onClick={() => update({
                                                    expressionSet: [...expressionSet, { id: buildSheetId(), label: '', url: '' }],
                                                })}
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
                                                        <input
                                                            value={item.label}
                                                            onChange={(e) => updateExpressionSet(item.id, { label: e.target.value })}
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
                                                            onClick={() => update({ expressionSet: expressionSet.filter((entry) => entry.id !== item.id) })}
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
                                                onClick={() => update({
                                                    materialSwatches: [...materialSwatches, { id: buildSheetId(), label: '', url: '' }],
                                                })}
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
                                                        <input
                                                            value={item.label}
                                                            onChange={(e) => updateMaterialSwatches(item.id, { label: e.target.value })}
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
                                                            onClick={() => update({ materialSwatches: materialSwatches.filter((entry) => entry.id !== item.id) })}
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
                                                <textarea
                                                    value={character.scaleReferenceNote || ''}
                                                    onChange={(e) => update({ scaleReferenceNote: e.target.value })}
                                                    placeholder="Scale notes (height, proportions, comparison object)"
                                                    rows={2}
                                                    className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                            {activeTab === 'wardrobe' && (
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between">
                                        <div className="text-sm font-semibold text-white">Outfit Variations</div>
                                        <div className="flex items-center gap-2">
                                            <OutfitModelSelect value={outfitModel} onChange={onOutfitModelChange} sameLabel={outfitSameLabel} />
                                            <select
                                                value={outfitCount}
                                                onChange={(e) => setOutfitCount(Number(e.target.value) || 4)}
                                                className="bg-gray-800 text-white text-xs px-2 py-1.5 rounded border border-gray-700"
                                            >
                                                <option value={1}>1 outfit</option>
                                                <option value={2}>2 outfits</option>
                                                <option value={3}>3 outfits</option>
                                                <option value={4}>4 outfits</option>
                                                <option value={5}>5 outfits</option>
                                                <option value={6}>6 outfits</option>
                                                <option value={7}>7 outfits</option>
                                            </select>
                                            <button
                                                onClick={() => onGenerateOutfits(character.id, { count: outfitCount })}
                                                className="text-xs px-3 py-1.5 rounded bg-indigo-600/80 text-white hover:bg-indigo-500"
                                            >
                                                {character.isGeneratingOutfits ? 'Generating...' : 'Generate Outfits'}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="bg-gray-900/70 border border-gray-800 rounded-xl p-3 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <div className="text-[10px] uppercase tracking-wide text-gray-500">Swimsuit Base (Character)</div>
                                            <div className="text-[10px] text-gray-500">
                                                {character.swimsuitBaseUrl ? 'Configured' : 'Optional, recommended'}
                                            </div>
                                        </div>
                                        <div className="flex items-start gap-3">
                                            <div className="w-20 h-20 bg-gray-950 border border-gray-800 rounded-md overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                                {character.swimsuitBaseUrl ? (
                                                    <img
                                                        src={character.swimsuitBaseUrl}
                                                        alt={`${character.name} swimsuit base`}
                                                        className="w-full h-full object-cover"
                                                        onDoubleClick={() => onViewFull(character.swimsuitBaseUrl!, `${character.name} swimsuit base`)}
                                                    />
                                                ) : (
                                                    <span>No base</span>
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-[200px] space-y-2">
                                                <div className="text-[10px] text-gray-400">
                                                    This base is combined with outfit references to generate a clean outfit reference in white studio background and T-pose.
                                                </div>
                                                <div className="text-[10px] text-gray-500">
                                                    {isLikelyChildReference(character) ? MINOR_BODY_BASE_NOTE : 'The AI base is made with Nano Banana 2.'}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <label className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded cursor-pointer">
                                                        Upload Base
                                                        <input
                                                            type="file"
                                                            accept="image/*"
                                                            className="hidden"
                                                            onChange={async (event) => {
                                                                const inputEl = event.currentTarget;
                                                                const file = event.target.files?.[0];
                                                                if (!file) return;
                                                                const dataUrl = await fileToDataUrl(file);
                                                                update({ swimsuitBaseUrl: dataUrl });
                                                                inputEl.value = '';
                                                            }}
                                                        />
                                                    </label>
                                                    {character.imageUrl && (
                                                        <button
                                                            type="button"
                                                            onClick={() => update({ swimsuitBaseUrl: character.imageUrl || undefined })}
                                                            className="text-[10px] bg-gray-800 text-gray-200 px-2 py-1 rounded hover:bg-gray-700"
                                                        >
                                                            Use Current Character
                                                        </button>
                                                    )}
                                                    {character.imageUrl && !isLikelyChildReference(character) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onGenerateSwimsuitBase(character.id)}
                                                            disabled={!!character.isGeneratingSwimsuitBase}
                                                            className="text-[10px] bg-indigo-700 text-white px-2 py-1 rounded hover:bg-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed"
                                                        >
                                                            {character.isGeneratingSwimsuitBase ? 'Generating Base...' : 'AI Swimsuit Base'}
                                                        </button>
                                                    )}
                                                    {character.swimsuitBaseUrl && (
                                                        <button
                                                            type="button"
                                                            onClick={() => update({ swimsuitBaseUrl: '' })}
                                                            className="text-[10px] text-gray-400 hover:text-gray-200"
                                                        >
                                                            Clear
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    {outfits.length === 0 && (
                                        <div className="text-xs text-gray-500">No outfits generated yet.</div>
                                    )}
                                    <div className="space-y-3">
                                        {outfits.map(outfit => {
                                            const outfitRefs = (outfit.clothingReferenceUrls || []).filter(Boolean);
                                            const outfitRefCount = outfitRefs.length;
                                            return (
                                                <div key={outfit.id} className="bg-gray-900/70 border border-gray-800 rounded-xl p-4 space-y-3">
                                                    <div className="flex gap-4">
                                                        <div className="w-28 h-28 bg-gray-800 rounded-lg overflow-hidden flex items-center justify-center text-[10px] text-gray-500">
                                                            {outfit.imageUrl ? (
                                                                <img src={outfit.imageUrl} className="w-full h-full object-cover" alt={outfit.name} />
                                                            ) : (
                                                                <span>No image</span>
                                                            )}
                                                        </div>
                                                        <div className="flex-1 space-y-2">
                                                            <input
                                                                value={outfit.name}
                                                                onChange={(e) => updateOutfit(outfit.id, { name: e.target.value })}
                                                                className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                            />
                                                            <textarea
                                                                value={outfit.prompt}
                                                                onChange={(e) => updateOutfit(outfit.id, { prompt: e.target.value })}
                                                                rows={2}
                                                                className="w-full bg-gray-800 text-white text-[10px] p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                            />
                                                            <div className="text-[10px] text-gray-500">
                                                                {(character.swimsuitBaseUrl ? 'Swimsuit base active' : 'No swimsuit base') + ` · ${outfitRefCount} outfit ref${outfitRefCount === 1 ? '' : 's'}`}
                                                            </div>
                                                            <div className="space-y-2">
                                                                <div className="flex items-center justify-between">
                                                                    <div className="text-[10px] uppercase tracking-wide text-gray-500">Outfit References</div>
                                                                    <label className="text-[10px] bg-gray-700 text-white px-2 py-1 rounded cursor-pointer hover:bg-gray-600">
                                                                        Add Refs
                                                                        <input
                                                                            type="file"
                                                                            accept="image/*"
                                                                            multiple
                                                                            className="hidden"
                                                                            onChange={async (event) => {
                                                                                const inputEl = event.currentTarget;
                                                                                await appendOutfitReferenceFiles(outfit, event.target.files);
                                                                                inputEl.value = '';
                                                                            }}
                                                                        />
                                                                    </label>
                                                                </div>
                                                                <div className="text-[10px] text-amber-300">
                                                                    Use garment-only refs (no person/model/mannequin visible).
                                                                </div>
                                                                {outfitRefs.length === 0 ? (
                                                                    <div className="text-[10px] text-gray-500">
                                                                        Add garment references (e.g. jacket, pants, shoes) without any human in frame.
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                                                        {outfitRefs.map((url, index) => (
                                                                            <div key={`${outfit.id}-cloth-ref-${index}`} className="relative w-16 h-16 rounded-md overflow-hidden border border-gray-700 flex-shrink-0 bg-gray-900">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => onViewFull(url, `${outfit.name} reference ${index + 1}`)}
                                                                                    className="absolute inset-0"
                                                                                >
                                                                                    <img src={url} alt={`${outfit.name} reference ${index + 1}`} className="w-full h-full object-cover" />
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(event) => {
                                                                                        event.stopPropagation();
                                                                                        removeOutfitReference(outfit, url);
                                                                                    }}
                                                                                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white text-[10px] leading-none flex items-center justify-center"
                                                                                    title="Remove reference"
                                                                                >
                                                                                    ×
                                                                                </button>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="flex flex-wrap gap-2">
                                                                <button
                                                                    onClick={() => onRegenerateOutfit(character.id, outfit.id)}
                                                                    className="text-[10px] px-2 py-1 rounded bg-gray-700 text-white hover:bg-gray-600"
                                                                >
                                                                    {outfit.isGenerating ? 'Generating...' : 'Regenerate'}
                                                                </button>
                                                                <button
                                                                    onClick={() => onGenerateOutfitAngles(character.id, outfit.id)}
                                                                    className="text-[10px] px-2 py-1 rounded bg-indigo-700 text-white hover:bg-indigo-600"
                                                                >
                                                                    {outfit.isGeneratingAngles ? 'Angles...' : 'Generate Angles'}
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {showCameraControls && (
                                                        <CameraAngleControl
                                                            yaw={outfit.cameraYaw}
                                                            pitch={outfit.cameraPitch}
                                                            onChange={(next) => updateOutfit(outfit.id, next)}
                                                        />
                                                    )}
                                                    {(outfit.multiAngleUrls || []).length > 0 && (
                                                        <div className="space-y-1">
                                                            <div className="text-[10px] uppercase tracking-wide text-gray-500">Outfit Angles</div>
                                                            <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                                                {(outfit.multiAngleUrls || []).map((url, index) => (
                                                                    <button
                                                                        key={`${outfit.id}-angle-${index}`}
                                                                        type="button"
                                                                        onClick={() => updateOutfit(outfit.id, { imageUrl: url })}
                                                                        className={`w-16 h-16 rounded-md overflow-hidden border ${url === outfit.imageUrl ? 'border-indigo-400' : 'border-gray-700'} flex-shrink-0`}
                                                                        title="Set as primary angle"
                                                                    >
                                                                        <img src={url} alt={`${outfit.name} angle ${index + 1}`} className="w-full h-full object-cover" />
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}
                            {activeTab === 'angles' && (
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="text-[10px] text-gray-500">Angle model</div>
                                        <AngleModelSelect value={angleModel} onChange={onAngleModelChange} sameLabel={angleSameLabel} />
                                    </div>
                                    <div className="bg-gray-900/60 border border-gray-800 rounded-xl p-4 space-y-4">
                                        <div className="text-[10px] text-gray-400">
                                            Default set: Left Side, Right Side, Back, Face Close-Up.
                                        </div>
                                        <div>
                                            <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">Preset Angles</div>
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
                                            <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">Custom Angle</div>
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
                                                    Add Angle
                                                </button>
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">Selected Angles</div>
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
                                                    {character.isGeneratingAngles ? 'Generating...' : 'Generate Selected Angles'}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedAngles([])}
                                                    className="text-[10px] text-gray-400 hover:text-gray-200"
                                                >
                                                    Clear
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                    {hasAngles ? (
                                        <div className="space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <div className="text-sm text-gray-300">Click an angle to set it as the primary image.</div>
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
                                                        {character.isGeneratingAngles ? 'Regenerating...' : 'Regenerate Selected'}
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
                                                            onClick={() => update({ imageUrl: angle.url })}
                                                            className={`w-full aspect-square rounded-md overflow-hidden border ${angle.url === character.imageUrl ? 'border-indigo-400' : 'border-gray-700'}`}
                                                        >
                                                            <img src={angle.url} alt={`${character.name} angle ${index + 1}`} className="w-full h-full object-cover" />
                                                        </button>
                                                        <input
                                                            value={angle.label || ''}
                                                            onChange={(e) => handleRenameAngle(angle.id, e.target.value)}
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
                                                            Re-generate
                                                        </label>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="text-sm text-gray-500">No angles generated yet.</div>
                                    )}
                                </div>
                            )}
                            {activeTab === 'sheet' && (
                                <ReferenceSheetTab
                                    character={character}
                                    model={sheetModel}
                                    modelOptions={SHEET_MODEL_OPTIONS}
                                    onModelChange={onSheetModelChange}
                                    onGenerate={() => onGenerateSheet(character.id)}
                                    onUpdate={update}
                                    onViewFull={onViewFull}
                                />
                            )}
                            {activeTab === 'creature' && (
                                <CreatureWorkshopTab
                                    character={character}
                                    clayModel={clayModel}
                                    clayModelOptions={CLAY_MODEL_OPTIONS}
                                    onClayModelChange={onClayModelChange}
                                    hasHiggsfield={hasHiggsfieldApiKey()}
                                    onRunStep={(step, opts) => onCreatureStep(character.id, step, opts)}
                                    onUpdateCreature={(updates) => update({ creature: { ...(character.creature || {}), ...updates } })}
                                    onUseResult={(url, asSheet) => update(asSheet
                                        ? { characterSheetUrl: url, characterSheetVersions: [...(character.characterSheetVersions || []), url] }
                                        : {
                                            imageUrl: url,
                                            imageVersions: [...(character.imageVersions || []).filter((v) => v !== url), url],
                                            selectedVersionIndex: undefined,
                                            // A new main image: views made before it show an older look (#66).
                                            ...(url !== character.imageUrl && !(character.imageVersions || []).includes(url) && (character.multiAngleUrls || []).length > 0 ? { multiAngleStale: true } : {}),
                                        })}
                                    onViewFull={onViewFull}
                                />
                            )}
                            {activeTab === 'versions' && (
                                <div className="space-y-4">
                                    {imageVersions.length === 0 ? (
                                        <div className="text-sm text-gray-500">No versions saved yet.</div>
                                    ) : (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {imageVersions.map((url, index) => {
                                                const isSelected = index === (character.selectedVersionIndex ?? (imageVersions.length - 1));
                                                return (
                                                    <div key={`version-${index}`} className="bg-gray-900/70 border border-gray-800 rounded-xl p-3 space-y-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => update({ selectedVersionIndex: index, imageUrl: url })}
                                                            className={`w-full aspect-[3/4] rounded-lg overflow-hidden border ${isSelected ? 'border-indigo-400' : 'border-gray-700'}`}
                                                            title="Set as primary"
                                                        >
                                                            <img src={url} alt={`Version ${index + 1}`} className="w-full h-full object-cover" />
                                                        </button>
                                                        <div className="text-[10px] uppercase tracking-wide text-gray-500">Version {index + 1}</div>
                                                        <textarea
                                                            value={versionNotes[index] || ''}
                                                            onChange={(e) => {
                                                                const nextNotes = [...versionNotes];
                                                                nextNotes[index] = e.target.value;
                                                                update({ imageVersionNotes: nextNotes });
                                                            }}
                                                            placeholder="Notes / differences"
                                                            rows={2}
                                                            className="w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

import { DraftTextarea } from './DraftField.tsx';
import { CharacterAnglesTab } from './characterSheet/CharacterAnglesTab.tsx';
import { CharacterWardrobeTab } from './characterSheet/CharacterWardrobeTab.tsx';
import { CharacterLookTab } from './characterSheet/CharacterLookTab.tsx';
import { CharacterBioTab } from './characterSheet/CharacterBioTab.tsx';
import type { CharacterOutfit, ReferenceItem } from '../../types';
import type { CreatureStep } from '../../components/CharacterSheetTabs';
import type { AnglePreset } from '../prompts/presets.ts';
import type { AngleImageModel, OutfitImageModel } from '../models.ts';
import type { ReferenceChange } from '../references.ts';
import React from 'react';
import { useEffect, useState } from 'react';
import { isCreatureReference } from '../../utils/characterSheet';
import { CreatureWorkshopTab, ReferenceSheetTab } from '../../components/CharacterSheetTabs';
import { hasHiggsfieldApiKey } from '../../services/higgsfieldService';
import {
    CHARACTER_ANGLE_PRESETS,
    DEFAULT_CHARACTER_ANGLE_IDS,
    getReferenceAngleMeta,
} from '../prompts/presets.ts';
import { CLAY_MODEL_OPTIONS, SHEET_MODEL_OPTIONS } from '../models.ts';

export const CharacterSheetModal: React.FC<{
character: ReferenceItem;
onClose: () => void;
onUpdate: (id: string, change: ReferenceChange) => void;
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

    const update = (change: ReferenceChange) => onUpdate(character.id, change);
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
                            {activeTab === 'bio' && <CharacterBioTab character={character} onUpdate={onUpdate} />}
                            {activeTab === 'look' && <CharacterLookTab character={character} onUpdate={onUpdate} lockInput={lockInput} setLockInput={setLockInput} onViewFull={onViewFull} />}
                            {activeTab === 'wardrobe' && <CharacterWardrobeTab outfitModel={outfitModel} onOutfitModelChange={onOutfitModelChange} outfitSameLabel={outfitSameLabel} outfitCount={outfitCount} setOutfitCount={setOutfitCount} onGenerateOutfits={onGenerateOutfits} character={character} onViewFull={onViewFull} onUpdate={onUpdate} onGenerateSwimsuitBase={onGenerateSwimsuitBase} onUpdateOutfit={onUpdateOutfit} onRegenerateOutfit={onRegenerateOutfit} onGenerateOutfitAngles={onGenerateOutfitAngles} showCameraControls={showCameraControls} />}
                            {activeTab === 'angles' && <CharacterAnglesTab angleModel={angleModel} onAngleModelChange={onAngleModelChange} angleSameLabel={angleSameLabel} selectedAngles={selectedAngles} setSelectedAngles={setSelectedAngles} customAngle={customAngle} setCustomAngle={setCustomAngle} onGenerateCharacterAngles={onGenerateCharacterAngles} character={character} setRegenAngleIds={setRegenAngleIds} regenAngleIds={regenAngleIds} onUpdate={onUpdate} />}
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
                                    onUpdateCreature={(updates) => update((now) => ({ creature: { ...(now.creature || {}), ...updates } }))}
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
                                                        <DraftTextarea
                                                            value={versionNotes[index]}
                                                            onCommit={(text) => update((now) => ({ imageVersionNotes: Array.from({ length: Math.max(index + 1, now.imageVersionNotes?.length ?? 0) }, (_, at) => (at === index ? text : now.imageVersionNotes?.[at] ?? '')) }))}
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

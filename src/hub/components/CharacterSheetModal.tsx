import { useState } from 'react';
import type { ReferenceItem } from '../../types';
import { CreatureWorkshopTab, ReferenceSheetTab } from '../../components/CharacterSheetTabs';
import { hasHiggsfieldApiKey } from '../../services/higgsfieldService';
import { observer } from '../../state/observer.ts';
import { isCreatureReference } from '../../utils/characterSheet';
import { handleCreatureStep, handleGenerateCharacterSheet } from '../characterSheets.ts';
import { getSameAsImageModelLabel } from '../editModels.ts';
import { CLAY_MODEL_OPTIONS, SHEET_MODEL_OPTIONS } from '../models.ts';
import { handleGenerateOutfitAngles } from '../outfitAngles.ts';
import { handleGenerateCharacterOutfits, handleGenerateCharacterSwimsuitBase, handleRegenerateOutfitImage, setOutfitImageModel } from '../outfits.ts';
import { getReferenceAngleMeta } from '../prompts/presets.ts';
import { getIsMultiAngleModel } from '../referenceModels.ts';
import { getActiveCharacter, patchReference, updateCharacterOutfit, type ReferenceChange } from '../references.ts';
import { hub, setActiveCharacterSheetId, setCharacterSheetTab, setClayImageModel, setFullResView, setSheetImageModel } from '../state.ts';
import { setError } from '../status.ts';
import type { CharacterSheetTab } from '../types.ts';
import { buildVersionList, getMainImageChange } from '../versions.ts';
import { CharacterAgesPanel } from './characterSheet/CharacterAgesPanel.tsx';
import { CharacterAnglesTab } from './characterSheet/CharacterAnglesTab.tsx';
import { CharacterPortraitTab } from './characterSheet/CharacterPortraitTab.tsx';
import { CharacterProfileTab } from './characterSheet/CharacterProfileTab.tsx';
import { CharacterRail } from './characterSheet/CharacterRail.tsx';
import { CharacterWardrobeTab } from './characterSheet/CharacterWardrobeTab.tsx';
import { LookReferences } from './characterSheet/LookReferences.tsx';
import { HubWindow } from './HubWindow.tsx';

const onViewFull = (url: string, title?: string) => setFullResView({ url, title });

const Sheet = observer(function Sheet({ character }: { character: ReferenceItem }) {
    const { characterSheetTab, outfitImageModel, sheetImageModel, clayImageModel, error } = hub.get();
    const [outfitCount, setOutfitCount] = useState(4);
    const { id, name } = character;
    const update = (change: ReferenceChange) => patchReference(id, change);
    const close = () => setActiveCharacterSheetId(null);
    const tabs: Array<{ tab: CharacterSheetTab; label: string; count?: number }> = [
        { tab: 'portrait', label: 'Portrait & Prompt' },
        { tab: 'angles', label: 'Angles', count: getReferenceAngleMeta(character).length },
        { tab: 'sheet', label: '3-View Sheet', count: character.characterSheetUrl ? 1 : 0 },
        { tab: 'outfits', label: 'Outfits', count: character.outfits?.length },
        { tab: 'ages', label: 'Ages', count: character.ageVariants?.length },
        { tab: 'profile', label: 'Profile' },
        ...(isCreatureReference(character) || character.creature ? [{ tab: 'creature' as const, label: 'Creature Workshop' }] : []),
    ];
    // The workshop may leave while it is open.
    const open = tabs.some(({ tab }) => tab === characterSheetTab) ? characterSheetTab : 'portrait';
    return (
        <HubWindow label={name || 'Character'} className="char-sheet" onEscape={close}>
            <div className="app-modal-header p-4 flex items-center justify-between">
                <h2 className="text-lg font-bold char-sheet__title">{name || 'Character'}</h2>
                <button type="button" onClick={close} className="text-gray-400 hover:text-white text-xl font-bold" aria-label="Close">&times;</button>
            </div>
            <div className="char-sheet__body">
                <CharacterRail character={character} />
                <div className="char-sheet__main">
                    <div className="char-tabs" role="group" aria-label="Parts of the character">
                        {tabs.map(({ tab, label, count }) => (
                            <button key={tab} type="button" aria-pressed={tab === open} onClick={() => setCharacterSheetTab(tab)}>{label}{count ? <small>{count}</small> : null}</button>
                        ))}
                    </div>
                    {/* The page has it too, behind this window. */}
                    {error && (
                        <div className="pk-alert pk-alert--danger char-sheet__error" role="alert">
                            <span>{error.slice(0, 400)}</span>
                            <button type="button" onClick={() => setError(null)} className="edit-icon-btn" aria-label="Close this message">&times;</button>
                        </div>
                    )}
                    <div className="char-sheet__tab" key={open}>
                        {open === 'portrait' && <CharacterPortraitTab character={character} />}
                        {open === 'angles' && <CharacterAnglesTab character={character} />}
                        {open === 'sheet' && (
                            <>
                                <ReferenceSheetTab
                                    character={character}
                                    model={sheetImageModel}
                                    modelOptions={SHEET_MODEL_OPTIONS}
                                    onModelChange={setSheetImageModel}
                                    onGenerate={() => void handleGenerateCharacterSheet(id)}
                                    onUpdate={update}
                                    onViewFull={onViewFull}
                                />
                                <LookReferences character={character} />
                            </>
                        )}
                        {open === 'outfits' && (
                            <CharacterWardrobeTab
                                character={character}
                                outfitModel={outfitImageModel}
                                onOutfitModelChange={setOutfitImageModel}
                                outfitSameLabel={getSameAsImageModelLabel()}
                                outfitCount={outfitCount}
                                setOutfitCount={setOutfitCount}
                                onGenerateOutfits={handleGenerateCharacterOutfits}
                                onViewFull={onViewFull}
                                onUpdate={patchReference}
                                onGenerateSwimsuitBase={handleGenerateCharacterSwimsuitBase}
                                onUpdateOutfit={updateCharacterOutfit}
                                onRegenerateOutfit={handleRegenerateOutfitImage}
                                onGenerateOutfitAngles={handleGenerateOutfitAngles}
                                showCameraControls={getIsMultiAngleModel()}
                            />
                        )}
                        {open === 'ages' && (
                            <div className="pk-stack char-form">
                                <p className="pk-hint">The same person at other ages, made from the main image. Under 18, always fully dressed.</p>
                                <CharacterAgesPanel character={character} />
                            </div>
                        )}
                        {open === 'profile' && <CharacterProfileTab character={character} />}
                        {open === 'creature' && (
                            <CreatureWorkshopTab
                                character={character}
                                clayModel={clayImageModel}
                                clayModelOptions={CLAY_MODEL_OPTIONS}
                                onClayModelChange={setClayImageModel}
                                hasHiggsfield={hasHiggsfieldApiKey()}
                                onRunStep={(step, options) => void handleCreatureStep(id, step, options)}
                                onUpdateCreature={(updates) => update((now) => ({ creature: { ...now.creature, ...updates } }))}
                                onUseResult={(url, asSheet) => update((now) => (asSheet
                                    ? { characterSheetUrl: url, characterSheetVersions: [...(now.characterSheetVersions || []), url] }
                                    : {
                                        ...getMainImageChange(now, url),
                                        // A new main image: views made before it show an older look (#66).
                                        ...(!buildVersionList(now.imageVersions, now.imageUrl).includes(url) && now.multiAngleUrls?.length ? { multiAngleStale: true } : {}),
                                    }))}
                                onViewFull={onViewFull}
                            />
                        )}
                    </div>
                </div>
            </div>
        </HubWindow>
    );
});

/** All of one character, in one window: there is no other place to change it (#234). */
export const CharacterSheetModal = observer(function CharacterSheetModal() {
    const character = getActiveCharacter();
    return character ? <Sheet key={character.id} character={character} /> : null;
});

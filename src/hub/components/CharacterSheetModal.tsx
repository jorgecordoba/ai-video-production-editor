import type { ReferenceItem } from '../../types';
import { CreatureWorkshopTab, ReferenceSheetTab } from '../../components/CharacterSheetTabs';
import { hasHiggsfieldApiKey } from '../../services/higgsfieldService';
import { observer } from '../../state/observer.ts';
import { sheetParts } from '../castParts.ts';
import { handleCreatureStep, handleGenerateCharacterSheet } from '../characterSheets.ts';
import { getActiveCharacter, patchReference, type ReferenceChange } from '../references.ts';
import { hub, setActiveCharacterSheetId, setCharacterSheetTab, setClayImageModel, setFullResView, setSheetImageModel } from '../state.ts';
import { clayModelOf, creaturePrices, describeSheetModel, sheetModelOf } from '../sheetModels.ts';
import { setError } from '../status.ts';
import { buildVersionList, getMainImageChange } from '../versions.ts';
import { CharacterAgesPanel } from './characterSheet/CharacterAgesPanel.tsx';
import { CharacterAnglesTab } from './characterSheet/CharacterAnglesTab.tsx';
import { CharacterPortraitTab } from './characterSheet/CharacterPortraitTab.tsx';
import { CharacterProfileTab } from './characterSheet/CharacterProfileTab.tsx';
import { CharacterRail } from './characterSheet/CharacterRail.tsx';
import { CharacterOutfitsPanel, OutfitModelBar } from './characterSheet/CharacterOutfitsPanel.tsx';
import { SheetModelNote, SheetModelPicker } from './characterSheet/SheetModelPicker.tsx';
import { HubWindow } from './HubWindow.tsx';
import { NO_PRICE, PriceTag } from './PriceTag.tsx';

const onViewFull = (url: string, title?: string) => setFullResView({ url, title });

const Sheet = observer(function Sheet({ character }: { character: ReferenceItem }) {
    const { characterSheetTab, sheetImageModel, clayImageModel, error } = hub.get();
    const { id, name } = character;
    const update = (change: ReferenceChange) => patchReference(id, change);
    const close = () => setActiveCharacterSheetId(null);
    const tabs = sheetParts(character, characterSheetTab);
    // The workshop may leave while it is open.
    const open = tabs.some(({ tab }) => tab === characterSheetTab) ? characterSheetTab : 'portrait';
    const sheetNow = describeSheetModel(sheetModelOf(character), character.imageUrl);
    const clayNow = describeSheetModel(clayModelOf(), undefined, true);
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
                            <ReferenceSheetTab
                                character={character}
                                picker={<SheetModelPicker name="Model of the 3-View Sheet" value={sheetImageModel} onChange={setSheetImageModel} fromImage={Boolean(character.imageUrl)} same={describeSheetModel(sheetModelOf(character, 'project'), character.imageUrl).label} prices={[{ per: 'image', price: sheetNow.priceOf('16:9') }]} />}
                                note={<SheetModelNote now={sheetNow} />}
                                canGenerate={!sheetNow.problem}
                                onGenerate={() => void handleGenerateCharacterSheet(id)}
                                onUpdate={update}
                                onViewFull={onViewFull}
                            />
                        )}
                        {open === 'outfits' && (
                            <div className="pk-stack char-form">
                                <OutfitModelBar />
                                <CharacterOutfitsPanel character={character} />
                            </div>
                        )}
                        {open === 'ages' && (
                            <div className="pk-stack char-form">
                                <p className="pk-hint">The same person at other ages, made from the main image. Choose the age of each shot in its Storyboard card. Under 18, always fully dressed.</p>
                                <CharacterAgesPanel character={character} />
                            </div>
                        )}
                        {open === 'profile' && <CharacterProfileTab character={character} />}
                        {open === 'creature' && (
                            <CreatureWorkshopTab
                                character={character}
                                clayPicker={<SheetModelPicker name="Model of the clay" value={clayImageModel} onChange={setClayImageModel} fromImage={false} same={describeSheetModel(clayModelOf('project'), undefined, true).label} prices={[{ per: 'bust', price: clayNow.priceOf('3:4') }, { per: 'turnaround', price: clayNow.priceOf('16:9') }]} />}
                                clayNote={<SheetModelNote now={clayNow} />}
                                canSculpt={!clayNow.problem}
                                hasHiggsfield={hasHiggsfieldApiKey()}
                                photoPrice={(per) => <PriceTag price={creaturePrices(character).photo} per={per} unknown={NO_PRICE} />}
                                combinePrice={<PriceTag price={creaturePrices(character).combine} per="image" unknown={NO_PRICE} />}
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

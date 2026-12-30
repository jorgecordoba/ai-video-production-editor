import { CardMenu } from './CardMenu.tsx';
import { useRef } from 'react';
import { MagicWandIcon, UserCircleIcon, ZoomInIcon } from '../../components/icons';
import { getSessionWriters } from '../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../state/observer.ts';
import type { ReferenceItem } from '../../types';
import { isCreatureReference } from '../../utils/characterSheet';
import { imageDownload } from '../../utils/imageLink.ts';
import { isPartShown } from '../castParts.ts';
import { handleReferenceUpload, openLibraryPicker } from '../libraryPicker.ts';
import { UsesSetting } from './UsesSetting.tsx';
import { generateCharacterImage } from '../newCharacter.ts';
import { getReferenceAngleMeta } from '../prompts/presets.ts';
import { patchReference } from '../references.ts';
import { openRelightForReference } from '../relight.ts';
import { openCharacterSheet, setFullResView } from '../state.ts';
import type { CharacterSheetTab } from '../types.ts';
import { DraftInput } from './DraftField.tsx';
import { HistoryButton } from './HistoryButton.tsx';
import { PromptWritingStatus } from './PromptField.tsx';

const counted = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`;

/** A character on the wall of the cast: its main image, its name and what it has. The rest is in its sheet (#234). */
export const CharacterCard = observer(function CharacterCard({ character }: { character: ReferenceItem }) {
    const file = useRef<HTMLInputElement>(null);
    const { id, name, imageUrl, description } = character;
    const who = name || 'this character';
    const angles = getReferenceAngleMeta(character).length;
    const outfits = character.outfits?.length ?? 0;
    const ages = character.ageVariants?.length ?? 0;
    const chips: Array<{ tab: CharacterSheetTab; text: string; isOld?: boolean }> = [
        ...(angles ? [{ tab: 'angles' as const, text: `${counted(angles, 'angle')}${character.multiAngleStale ? ' · out of date' : ''}`, isOld: character.multiAngleStale }] : []),
        ...(character.characterSheetUrl ? [{ tab: 'sheet' as const, text: '3-View Sheet' }] : []),
        ...(outfits ? [{ tab: 'outfits' as const, text: counted(outfits, 'outfit') }] : []),
        ...(ages ? [{ tab: 'ages' as const, text: counted(ages, 'age') }] : []),
        ...(isCreatureReference(character) ? [{ tab: 'creature' as const, text: 'Creature' }] : []),
    ];
    /** What an item of the menu does, once the menu is closed. */
    const pick = (action: () => void) => (event: React.MouseEvent) => {
        event.currentTarget.closest('details')?.removeAttribute('open');
        action();
    };
    const remove = () => {
        if (window.confirm(`Remove "${who}"? The shots that use it keep their pictures. Undo brings it back.`)) getSessionWriters().setReferences((all) => all.filter((item) => item.id !== id));
    };
    return (
        <article className="ref-card char-card" aria-label={name || 'Character'}>
            <input ref={file} type="file" accept="image/*" className="hidden" aria-label="Image file" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ''; if (picked) void handleReferenceUpload(id, picked); }} />
            <div className="ref-card__media" style={{ aspectRatio: '3 / 4' }}>
                <button type="button" className="char-card__picture" aria-label={`Open ${who}`} onClick={() => openCharacterSheet(id)}>
                    {imageUrl ? <img src={imageUrl} alt="" /> : <span className="ref-card__empty"><UserCircleIcon className="w-12 h-12 opacity-20 mb-2" />No image yet</span>}
                </button>
                {imageUrl && <button type="button" className="ref-card__zoom" aria-label="Full view" title="Full view" onClick={() => setFullResView({ url: imageUrl, title: name })}><ZoomInIcon className="w-4 h-4" /></button>}
                {character.isGenerating && <div className="ref-card__busy"><span className="pk-spinner" /><span>Generating…</span></div>}
                {character.generatedBy && <span className="fx-tile__badge fx-tile__badge--left" title="Generated with">{character.generatedBy}</span>}
                <HistoryButton reference={character} />
            </div>
            <div className="ref-card__body">
                <DraftInput value={name} onCommit={(text) => patchReference(id, { name: text })} className="ref-card__name" placeholder="Name" aria-label="Reference name" title={name} />
                <p className="char-card__text" title={description || undefined}>{description || 'No description yet.'}</p>
                {chips.length > 0 && (
                    <div className="pk-chips">
                        {chips.map(({ tab, text, isOld }) => <button key={tab} type="button" className={`pk-chip ${isOld ? 'pk-chip--warn' : ''}`} title={isOld ? 'Made before the main image was changed: they show an older look' : undefined} onClick={() => openCharacterSheet(id, tab)}>{text}</button>)}
                    </div>
                )}
                <PromptWritingStatus reference={character} />
                <div className="ref-card__actions char-card__actions">
                    <button type="button" className="edit-text-btn edit-text-btn--outline grow" onClick={() => openCharacterSheet(id)}>Open</button>
                    <button type="button" className={`edit-text-btn grow ${imageUrl ? 'edit-text-btn--outline' : 'edit-text-btn--primary'}`} onClick={() => void generateCharacterImage(id, name)} disabled={character.isGenerating}>
                        <MagicWandIcon className="w-3.5 h-3.5" /> {imageUrl ? 'Generate again' : 'Generate'}
                    </button>
                    <CardMenu>
                        <div className="app-menu__section app-menu__section--list">
                            <button type="button" className="app-menu-item" onClick={pick(() => file.current?.click())}>Upload an image…</button>
                            <button type="button" className="app-menu-item" onClick={pick(() => openLibraryPicker({ kind: 'reference', id }))}>Pick from library…</button>
                            {imageDownload(imageUrl) && <a className="app-menu-item" {...imageDownload(imageUrl)} onClick={pick(() => {})}>Download</a>}
                            {imageUrl && isPartShown(false) && <button type="button" className="app-menu-item" onClick={pick(() => openRelightForReference(id))}>Relight…</button>}
                        </div>
                        <div className="app-menu__section app-menu__section--list">
                            <button type="button" className="app-menu-item app-menu-item--danger" onClick={pick(remove)}>Remove character</button>
                        </div>
                    </CardMenu>
                </div>
                {/* Without a prompt, Generate writes one first. */}
                {!character.prompt?.trim() && <div className="setting-under"><UsesSetting use={`prompt:${id}`} /></div>}
            </div>
        </article>
    );
});

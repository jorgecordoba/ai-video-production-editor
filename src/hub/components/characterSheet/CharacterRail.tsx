import { useRef } from 'react';
import { MagicWandIcon, UserCircleIcon, ZoomInIcon } from '../../../components/icons';
import type { ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { imagePriceTitle } from '../../../utils/imagePrices';
import { isPartShown } from '../../castParts.ts';
import { handleReferenceUpload, openLibraryPicker } from '../../libraryPicker.ts';
import { UsesSetting } from '../UsesSetting.tsx';
import { generateCharacterImage } from '../../newCharacter.ts';
import { projectImagePrice } from '../../referenceModels.ts';
import { patchReference } from '../../references.ts';
import { openRelightForReference } from '../../relight.ts';
import { hub, setFullResView } from '../../state.ts';
import { DraftInput } from '../DraftField.tsx';
import { HistoryButton } from '../HistoryButton.tsx';
import { CharacterVoice } from './CharacterVoice.tsx';

/** Beside every tab of the sheet: the main image, how to change it, the name and the voice. */
export const CharacterRail = observer(function CharacterRail({ character }: { character: ReferenceItem }) {
    const file = useRef<HTMLInputElement>(null);
    const { referenceImageModel, referenceAspectRatio, characterSheetTab } = hub.get();
    const price = projectImagePrice(referenceImageModel, referenceAspectRatio, 0);
    const { id, name, imageUrl } = character;
    return (
        <aside className="char-rail">
            <div className="ref-card__media char-rail__media">
                {imageUrl ? (
                    <>
                        <img src={imageUrl} alt={name} />
                        <button type="button" className="ref-card__zoom" aria-label="Full view" title="Full view" onClick={() => setFullResView({ url: imageUrl, title: name })}><ZoomInIcon className="w-4 h-4" /></button>
                    </>
                ) : (
                    <div className="ref-card__empty"><UserCircleIcon className="w-12 h-12 opacity-20 mb-2" /><span>No image yet</span></div>
                )}
                {character.isGenerating && <div className="ref-card__busy"><span className="pk-spinner" /><span>Generating…</span></div>}
                <HistoryButton reference={character} />
            </div>
            <button type="button" className="app-button app-primary w-full" disabled={character.isGenerating} title={imagePriceTitle(price)} onClick={() => void generateCharacterImage(id, name)}>
                <MagicWandIcon className="w-4 h-4" /> {imageUrl ? 'Generate again' : 'Generate'}{price?.usd ? ` (${price.label})` : ''}
            </button>
            {/* That tab has it beside the prompt. */}
            {!character.prompt?.trim() && characterSheetTab !== 'portrait' && <div className="setting-under"><UsesSetting use={`prompt:${id}`} /></div>}
            <div className="char-rail__pair">
                <input ref={file} type="file" accept="image/*" className="hidden" aria-label="Image file" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ''; if (picked) void handleReferenceUpload(id, picked); }} />
                <button type="button" className="app-button app-secondary" onClick={() => file.current?.click()}>Upload</button>
                <button type="button" className="app-button app-secondary" onClick={() => openLibraryPicker({ kind: 'reference', id })}>Library</button>
            </div>
            {imageUrl && isPartShown(false) && <button type="button" className="app-button app-secondary w-full" onClick={() => openRelightForReference(id)}>Relight…</button>}
            <label className="pk-field">
                <span>Name</span>
                <DraftInput value={name} onCommit={(text) => patchReference(id, { name: text })} className="app-input" />
            </label>
            <CharacterVoice character={character} />
        </aside>
    );
});

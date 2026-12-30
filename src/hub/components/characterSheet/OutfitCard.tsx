import type { CharacterOutfit, ReferenceItem } from '../../../types';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { imagePriceTitle } from '../../../utils/imagePrices';
import { handleGenerateOutfitAngles } from '../../outfitAngles.ts';
import { appendOutfitReferenceFiles, getOutfitPrice, handleRegenerateOutfitImage, removeOutfit, removeOutfitReference, isOutfitBusy, pickOutfitImage } from '../../outfits.ts';
import { getAnglePrice } from '../../angles.ts';
import { getIsMultiAngleModel } from '../../referenceModels.ts';
import { updateCharacterOutfit } from '../../references.ts';
import { setFullResView } from '../../state.ts';
import { CameraAngleControl } from '../CameraAngleControl.tsx';
import { DraftInput, DraftTextarea } from '../DraftField.tsx';
import { UploadButton } from '../UploadButton.tsx';
import { OutfitPieces } from './OutfitPieces.tsx';

/** One outfit: its picture, its text, its garments. */
export const OutfitCard = observer(function OutfitCard({ outfit, character }: { outfit: CharacterOutfit; character: ReferenceItem }) {
    const { id: characterId } = character;
    const { id, imageUrl, isGenerating, isGeneratingAngles } = outfit;
    const name = outfit.name || 'New outfit';
    const change = (updates: Partial<CharacterOutfit>) => updateCharacterOutfit(characterId, id, updates);
    const view = (url: string, what = '') => setFullResView({ url, title: `${character.name || 'Character'} · ${name}${what}` });
    const garments = (outfit.clothingReferenceUrls || []).filter(Boolean);
    const others = (outfit.multiAngleUrls || []).filter((url) => url && url !== imageUrl);
    const isEmpty = !outfit.prompt?.trim() && garments.length === 0 && !(outfit.garmentPieces || []).some((piece) => piece?.prompt?.trim() || piece?.referenceUrls?.some(Boolean));
    const price = getOutfitPrice(character, outfit);
    const anglePrice = getAnglePrice();
    const cost = (one: typeof price) => (one?.usd ? ` (${one.label})` : '');
    const remove = () => {
        const shots = projectStore.now().shotPrompts.filter(({ outfitSelections }) => outfitSelections?.[characterId] === id).length;
        const used = shots ? ` ${shots} shot${shots === 1 ? ' has' : 's have'} it chosen; their pictures stay and the next ones use another outfit.` : '';
        if (window.confirm(`Remove "${name}"?${used} Undo brings it back.`)) removeOutfit(characterId, id);
    };
    return (
        <article className="outfit-card" aria-label={name}>
            <div className="outfit-card__media">
                {imageUrl ? <button type="button" className="angle-tile__picture" aria-label={`Full view of ${name}`} title="Full view" onClick={() => view(imageUrl)}><img src={imageUrl} alt="" /></button> : <div className="angle-tile__picture"><span>No image yet</span></div>}
                {isGenerating && <div className="ref-card__busy"><span className="pk-spinner" /><span>Generating…</span></div>}
            </div>
            <div className="outfit-card__body char-form">
                <label className="pk-field"><span>Name</span><DraftInput value={outfit.name} onCommit={(text) => change({ name: text })} placeholder="New outfit" className="app-input" /></label>
                <label className="pk-field"><span>What they wear</span><DraftTextarea value={outfit.prompt} onCommit={(text) => change({ prompt: text })} rows={2} placeholder="A yellow raincoat over a dark wool sweater, rubber boots" className="app-textarea" /></label>
                <div className="pk-inline" role="group" aria-label="Pictures of garments">
                    <span>Pictures of garments</span>
                    {garments.map((url, index) => (
                        <span key={url} className="outfit-ref">
                            <button type="button" aria-label={`Full view of garment ${index + 1}`} onClick={() => view(url, ` · Garment ${index + 1}`)}><img src={url} alt="" /></button>
                            <button type="button" className="outfit-ref__remove" aria-label={`Remove garment ${index + 1}`} onClick={() => removeOutfitReference(characterId, outfit, url)}>×</button>
                        </span>
                    ))}
                    <UploadButton multiple label="Add pictures of garments" onFiles={(files) => appendOutfitReferenceFiles(characterId, outfit, files)}>+ Add</UploadButton>
                    <span className="pk-hint">Only the clothes, with nobody in the picture.</span>
                </div>
                <OutfitPieces outfit={outfit} characterId={characterId} />
                {others.length > 0 && (
                    <div className="pk-inline" role="group" aria-label="Other pictures of this outfit">
                        <span>Other pictures</span>
                        {others.map((url, index) => (
                            <span key={url} className="outfit-other">
                                <button type="button" className="angle-tile__picture" aria-label={`Full view of picture ${index + 1}`} title="Full view" onClick={() => view(url, ` · Picture ${index + 1}`)}><img src={url} alt="" /></button>
                                <button type="button" className="edit-text-btn edit-text-btn--outline" aria-label={`Use picture ${index + 1} as the main one`} disabled={isGenerating} onClick={() => pickOutfitImage(character, outfit, url)}>Use</button>
                            </span>
                        ))}
                    </div>
                )}
                {getIsMultiAngleModel() && <CameraAngleControl yaw={outfit.cameraYaw} pitch={outfit.cameraPitch} onChange={change} />}
                <div className="pk-chips">
                    <button type="button" className={`edit-text-btn ${imageUrl ? 'edit-text-btn--outline' : 'edit-text-btn--primary'}`} disabled={isGenerating || isEmpty || !character.imageUrl} title={isEmpty ? 'Write what they wear, or add a picture of a garment' : imagePriceTitle(price)} onClick={() => void handleRegenerateOutfitImage(characterId, id)}>{imageUrl ? 'Generate again' : 'Generate'}{cost(price)}</button>
                    {imageUrl && <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isGeneratingAngles} title={imagePriceTitle(anglePrice)} onClick={() => void handleGenerateOutfitAngles(characterId, id)}>{isGeneratingAngles ? 'Generating…' : `Add an angle${cost(anglePrice)}`}</button>}
                    <button type="button" className="edit-text-btn outfit-card__remove" disabled={isOutfitBusy(outfit)} onClick={remove}>Remove</button>
                </div>
            </div>
        </article>
    );
});

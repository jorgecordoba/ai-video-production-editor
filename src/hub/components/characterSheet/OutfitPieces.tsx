import type { CharacterOutfit, GarmentCategory } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { appendGarmentPieceReferenceFiles, getGarmentPieceSelectedReference, getGarmentPrice, handleGenerateOutfitGarmentPiece, removeGarmentPieceReference, setGarmentPieceSelectedReference, upsertOutfitGarmentPiece } from '../../outfits.ts';
import { imagePriceTitle } from '../../../utils/imagePrices';
import { GARMENT_CATEGORY_OPTIONS } from '../../prompts/presets.ts';
import { DraftInput } from '../DraftField.tsx';
import { UploadButton } from '../UploadButton.tsx';

const pieceOf = (outfit: CharacterOutfit, category: GarmentCategory) => (outfit.garmentPieces || []).find((item) => item.category === category);

/** Folded until it is needed: one piece of clothing at a time, each with its own picture. */
export const OutfitPieces = observer(function OutfitPieces({ outfit, characterId }: { outfit: CharacterOutfit; characterId: string }) {
    const used = GARMENT_CATEGORY_OPTIONS.filter(({ value }) => { const piece = pieceOf(outfit, value); return piece?.prompt?.trim() || piece?.referenceUrls?.some(Boolean); }).length;
    return (
        <details className="pk-details">
            <summary>Try on individual pieces <small>{used}/{GARMENT_CATEGORY_OPTIONS.length}</small></summary>
            <div className="pk-details__body">
                <p className="pk-hint">Each picture shows one piece on a plain background, with nobody in it. The chosen one of each is worn the next time the outfit is generated.</p>
                <div className="outfit-pieces">
                    {GARMENT_CATEGORY_OPTIONS.map(({ value, label, hint }) => {
                        const piece = pieceOf(outfit, value);
                        const urls = (piece?.referenceUrls || []).filter(Boolean);
                        const price = getGarmentPrice(piece);
                        const chosen = getGarmentPieceSelectedReference(piece);
                        return (
                            <div key={value} className="outfit-piece" role="group" aria-label={label}>
                                <div><strong>{label}</strong> <span className="pk-hint">{hint}</span></div>
                                <DraftInput value={piece?.prompt} onCommit={(prompt) => upsertOutfitGarmentPiece(characterId, outfit.id, value, { prompt, name: piece?.name || label })} placeholder="What it is like" aria-label={`${label}: what it is like`} className="app-input" />
                                {urls.length > 0 && (
                                    <div className="pk-chips">
                                        {urls.map((url, index) => (
                                            <span key={url} className={`outfit-ref ${url === chosen ? 'is-chosen' : ''}`}>
                                                <button type="button" aria-pressed={url === chosen} aria-label={`Wear ${label} ${index + 1}`} onClick={() => setGarmentPieceSelectedReference(characterId, outfit, value, index)}><img src={url} alt="" /></button>
                                                <button type="button" className="outfit-ref__remove" aria-label={`Remove ${label} ${index + 1}`} onClick={() => removeGarmentPieceReference(characterId, outfit, value, url)}>×</button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                                <div className="pk-chips">
                                    <UploadButton multiple label={`Upload ${label}`} onFiles={(files) => appendGarmentPieceReferenceFiles(characterId, outfit, value, files)}>Upload</UploadButton>
                                    <button type="button" className="edit-text-btn edit-text-btn--outline" aria-label={`Generate ${label}`} title={imagePriceTitle(price)} disabled={piece?.isGenerating} onClick={() => void handleGenerateOutfitGarmentPiece(characterId, outfit.id, value)}>{piece?.isGenerating ? 'Generating…' : `Generate${price?.usd ? ` (${price.label})` : ''}`}</button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </details>
    );
});

import type { ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { bodyBaseProblem, isLikelyChildReference } from '../../../utils/characterAge';
import { isCreatureReference } from '../../../utils/characterSheet';
import { imagePriceTitle } from '../../../utils/imagePrices';
import { imageDataUrl } from '../../imageFiles.ts';
import { handleGenerateCharacterSwimsuitBase } from '../../outfits.ts';
import { projectImagePrice } from '../../referenceModels.ts';
import { patchReference } from '../../references.ts';
import { hub, openCharacterSheet, setFullResView } from '../../state.ts';
import { UploadButton } from '../UploadButton.tsx';

/** Optional: the body under the clothes, sent with the pictures of garments. Only of adults; nothing about it is shown for the others. */
export const BodyBaseBar = observer(function BodyBaseBar({ character }: { character: ReferenceItem }) {
    const { id, name, imageUrl, swimsuitBaseUrl, isGeneratingSwimsuitBase } = character;
    const problem = bodyBaseProblem(character);
    if (!swimsuitBaseUrl && (!imageUrl || isLikelyChildReference(character) || isCreatureReference(character))) return null;
    const price = projectImagePrice('nano-banana-2-fal', hub.get().referenceAspectRatio, 1);
    return (
        <div className="outfit-base" role="group" aria-label="Body base">
            {swimsuitBaseUrl && <button type="button" className="outfit-ref" aria-label="Full view of the body base" onClick={() => setFullResView({ url: swimsuitBaseUrl, title: `${name || 'Character'} · Body base` })}><img src={swimsuitBaseUrl} alt="" /></button>}
            <strong>Body base</strong>
            <span className="pk-hint">
                {swimsuitBaseUrl
                    ? (problem ? 'Not sent: it needs an age of 18 or more.' : 'Sent with the pictures of garments.')
                    : (problem ? 'Optional. It needs an age of 18 or more; without it outfits use the main image.' : 'Optional: a neutral body in swimwear. It helps to change heavy coats or layers; without it outfits use the main image.')}
            </span>
            <div className="outfit-base__tools">
                {problem
                    ? !isLikelyChildReference(character) && <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => openCharacterSheet(id, 'portrait')}>Set the age</button>
                    : (
                        <>
                            <UploadButton label="Upload a body base" onFiles={async ([file]) => { const url = await imageDataUrl(file); if (url) patchReference(id, { swimsuitBaseUrl: url }); }}>Upload</UploadButton>
                            <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={!imageUrl || isGeneratingSwimsuitBase} title={imagePriceTitle(price)} onClick={() => void handleGenerateCharacterSwimsuitBase(id)}>
                                {isGeneratingSwimsuitBase ? 'Generating…' : `${swimsuitBaseUrl ? 'Make again' : 'Make with AI'}${price?.usd ? ` (${price.label})` : ''}`}
                            </button>
                        </>
                    )}
                {swimsuitBaseUrl && <button type="button" className="edit-text-btn" onClick={() => patchReference(id, { swimsuitBaseUrl: undefined })}>Remove</button>}
            </div>
        </div>
    );
});

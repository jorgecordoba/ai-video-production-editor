import { useState, type ReactNode } from 'react';
import type { ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { getSameAsImageModelLabel } from '../../editModels.ts';
import { addOutfit, getOutfitPrice, handleGenerateCharacterOutfits, isOutfitBusy, setOutfitImageModel } from '../../outfits.ts';
import { hub } from '../../state.ts';
import { OutfitModelSelect } from '../ModelSelects.tsx';
import { PriceTag } from '../PriceTag.tsx';
import { BodyBaseBar } from './BodyBaseBar.tsx';
import { OutfitCard } from './OutfitCard.tsx';

/** With what the outfits are made, and what each one costs. */
export const OutfitModelBar = observer(function OutfitModelBar() {
    return (
        <div className="char-form__bar">
            <p className="pk-hint char-bar__hint">Other clothes on the same person, made from the main image. Write them yourself, or let AI plan them from the script.</p>
            <div className="char-bar__tools">
                <OutfitModelSelect value={hub.get().outfitImageModel} onChange={setOutfitImageModel} sameLabel={getSameAsImageModelLabel()} className="app-input char-bar__model" />
                <PriceTag price={getOutfitPrice()} per="outfit" />
            </div>
        </div>
    );
});

/** The outfits of one character: in the tab Outfits of the cast and in the sheet. */
export const CharacterOutfitsPanel = observer(function CharacterOutfitsPanel({ character, title }: { character: ReferenceItem; title?: ReactNode }) {
    const [count, setCount] = useState(4);
    const { id, imageUrl, isGeneratingOutfits } = character;
    const outfits = character.outfits || [];
    return (
        <>
            <div className="char-form__bar">
                {title}
                <div className="char-bar__tools">
                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => addOutfit(id)}>+ Add outfit</button>
                    <select value={count} onChange={(event) => setCount(Number(event.target.value))} className="app-input outfit-count" aria-label="How many outfits to plan">
                        {[1, 2, 3, 4, 5, 6, 7].map((number) => <option key={number} value={number}>Up to {number}</option>)}
                    </select>
                    <button type="button" className="edit-text-btn edit-text-btn--primary" disabled={!imageUrl || isGeneratingOutfits || outfits.some(isOutfitBusy)} title={outfits.length ? 'The planned outfits replace the ones here. It asks first.' : 'AI plans them from the script. It asks before making the images.'} onClick={() => void handleGenerateCharacterOutfits(id, { count })}>
                        {isGeneratingOutfits ? 'Planning…' : 'Plan & generate'}
                    </button>
                </div>
            </div>
            {!imageUrl && <div className="pk-alert pk-alert--warn">Generate the main image first: the outfits are made from it.</div>}
            <BodyBaseBar character={character} />
            {outfits.map((outfit) => <OutfitCard key={outfit.id} outfit={outfit} character={character} />)}
            {outfits.length === 0 && <p className="pk-hint">No outfits yet.</p>}
        </>
    );
});

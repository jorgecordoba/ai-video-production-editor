import type { ReactNode } from 'react';
import { observer } from '../../../state/observer.ts';
import { getAnglePrice, getAngleSameLabel, setAngleImageModel } from '../../angles.ts';
import { hub } from '../../state.ts';
import { AngleModelSelect } from '../ModelSelects.tsx';
import { PriceTag } from '../PriceTag.tsx';

/** With what the angles are made, and what each one costs. */
export const AngleModelBar = observer(function AngleModelBar({ hint, children }: { hint: string; children?: ReactNode }) {
    return (
        <div className="char-form__bar">
            <p className="pk-hint char-bar__hint">{hint}</p>
            <div className="char-bar__tools">
                <AngleModelSelect value={hub.get().angleImageModel} onChange={setAngleImageModel} sameLabel={getAngleSameLabel()} className="app-input char-bar__model" />
                <PriceTag price={getAnglePrice()} per="angle" />
                {children}
            </div>
        </div>
    );
});

import { useState } from 'react';
import type { ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { imagePriceTitle, imagesTotal } from '../../../utils/imagePrices';
import { getAnglePrice } from '../../angles.ts';
import { repeatableAngles, USUAL_ANGLES, viewsNotMade } from '../../characterAngles.ts';
import { handleGenerateCharacterAngles } from '../../characterSheets.ts';
import type { AnglePreset } from '../../prompts/presets.ts';
import { CHARACTER_ANGLE_PRESETS, getReferenceAngleMeta } from '../../prompts/presets.ts';
import { formatCameraAngleHintFromAngles, getCameraViewLabel } from '../../prompts/references.ts';
import { patchReference } from '../../references.ts';
import { CameraAngleControl } from '../CameraAngleControl.tsx';
import { AngleModelBar } from './AngleModelBar.tsx';
import { AngleTile } from './AngleTile.tsx';

const isPreset = ({ id }: AnglePreset) => CHARACTER_ANGLE_PRESETS.some((preset) => preset.id === id);

/** The views to add: as picked, or the usual four until the user picks. One that is made leaves the list. */
const pickedAngles = (character: ReferenceItem): AnglePreset[] => {
    const { anglePresetIds, customAnglePresets } = character;
    const picked = !anglePresetIds && !customAnglePresets?.length ? USUAL_ANGLES : [...CHARACTER_ANGLE_PRESETS.filter(({ id }) => anglePresetIds?.includes(id)), ...(customAnglePresets || [])];
    return viewsNotMade(character, [...new Map(picked.map((angle) => [angle.id, angle])).values()]);
};

/** The character from other angles: the ones it has, and more. */
export const CharacterAnglesTab = observer(function CharacterAnglesTab({ character }: { character: ReferenceItem }) {
    const [customAngle, setCustomAngle] = useState({ yaw: 0, pitch: 0 });
    const { id, imageUrl, isGeneratingAngles, multiAngleStale } = character;
    const angles = getReferenceAngleMeta(character);
    const again = repeatableAngles(character);
    const picked = pickedAngles(character);
    const others = viewsNotMade(character, CHARACTER_ANGLE_PRESETS);
    const price = getAnglePrice();
    const costOf = (count: number) => { const total = imagesTotal(Array(count).fill(price)); return total ? ` (${total})` : ''; };
    /** Saved in the character, so they are the same the next time. */
    const pick = (next: (now: AnglePreset[]) => AnglePreset[]) => patchReference(id, (now) => {
        const all = next(pickedAngles(now));
        return { anglePresetIds: all.filter(isPreset).map((angle) => angle.id), customAnglePresets: all.filter((angle) => !isPreset(angle)) };
    });
    const toggle = (preset: AnglePreset) => pick((now) => (now.some((angle) => angle.id === preset.id) ? now.filter((angle) => angle.id !== preset.id) : [...now, preset]));
    const addCustom = () => {
        const { yaw, pitch } = customAngle;
        pick((now) => [...now, { id: `custom-angle-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, label: `${getCameraViewLabel(yaw)} (${Math.round(yaw)}°/${Math.round(pitch)}°)`, yaw, pitch }]);
    };
    const rename = (angleId: string, label: string) => patchReference(id, (now) => {
        const next = getReferenceAngleMeta(now).map((angle) => (angle.id === angleId ? { ...angle, label } : angle));
        return { multiAngleMeta: next, multiAngleUrls: next.map(({ url }) => url) };
    });
    return (
        <>
            <AngleModelBar hint="Made from the main image. Click one to see it whole." />
            {!imageUrl && <div className="pk-alert pk-alert--warn">Generate the main image first: the angles are made from it.</div>}
            {multiAngleStale && angles.length > 0 && (
                <div className="pk-alert pk-alert--warn char-bar__alert">
                    <span>These angles were made before the main image changed and show an older look.</span>
                    {again.length > 0 && <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={!imageUrl || isGeneratingAngles} title={imagePriceTitle(price)} onClick={() => void handleGenerateCharacterAngles(id, { angles: again })}>Generate {again.length} again{costOf(again.length)}</button>}
                </div>
            )}
            {angles.length > 0 && <div className="angle-row__tiles">{angles.map((angle) => <AngleTile key={angle.id} character={character} angle={angle} onRename={(label) => rename(angle.id, label)} />)}</div>}
            <section className="pk-card char-form" aria-label="Add views">
                <div className="pk-card__title">Add views</div>
                <div className="pk-chips">
                    {others.map((preset) => <button key={preset.id} type="button" className="pk-chip char-pick" aria-pressed={picked.some((angle) => angle.id === preset.id)} onClick={() => toggle(preset)}>{preset.label}</button>)}
                    {picked.filter((angle) => !isPreset(angle)).map((angle) => <button key={angle.id} type="button" className="pk-chip char-pick" aria-label={`Take out ${angle.label}`} title="Take it out" onClick={() => toggle(angle)}>{angle.label} ×</button>)}
                </div>
                <details className="pk-details">
                    <summary>Another angle</summary>
                    <div className="pk-details__body">
                        <CameraAngleControl yaw={customAngle.yaw} pitch={customAngle.pitch} onChange={(next) => setCustomAngle({ yaw: next.cameraYaw, pitch: next.cameraPitch })} />
                        <div className="char-form__bar">
                            <span className="pk-hint">{formatCameraAngleHintFromAngles(customAngle.yaw, customAngle.pitch)}</span>
                            <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={addCustom}>Add this angle</button>
                        </div>
                    </div>
                </details>
                <div>
                    <button type="button" className="app-button app-primary" disabled={!picked.length || !imageUrl || isGeneratingAngles} title={imagePriceTitle(price)} onClick={() => void handleGenerateCharacterAngles(id, { angles: picked })}>
                        {isGeneratingAngles ? 'Generating…' : picked.length ? `Generate ${picked.length} angle${picked.length === 1 ? '' : 's'}${costOf(picked.length)}` : 'Pick a view to generate'}
                    </button>
                </div>
            </section>
        </>
    );
});

import type { AngleMetadata, ReferenceItem } from '../../../types';
import { observer } from '../../../state/observer.ts';
import { makeMainImage, presetOfAngle } from '../../characterAngles.ts';
import { handleGenerateCharacterAngles } from '../../characterSheets.ts';
import type { AnglePreset } from '../../prompts/presets.ts';
import { setFullResView } from '../../state.ts';
import { DraftInput } from '../DraftField.tsx';

/** One view of a character: click it to see it whole; the main image only changes with its button. */
export const AngleTile = observer(function AngleTile({ character, angle, onRename }: { character: ReferenceItem; angle: AngleMetadata; onRename?: (label: string) => void }) {
    const { id, name, imageUrl, isGeneratingAngles } = character;
    const label = angle.label || 'Angle';
    const title = `${name || 'Character'} · ${label}`;
    const preset = presetOfAngle(angle);
    const isMain = angle.url === imageUrl;
    return (
        <article className="angle-tile" aria-label={label}>
            <button type="button" className="angle-tile__picture" aria-label={`Full view of ${label}`} title="Full view" onClick={() => setFullResView({ url: angle.url, title, referenceId: id })}>
                <img src={angle.url} alt="" />
                {isMain && <span className="fx-tile__badge fx-tile__badge--left">Main</span>}
            </button>
            {onRename ? <DraftInput value={angle.label} onCommit={onRename} placeholder="Angle" aria-label={`Name of ${label}`} className="app-input angle-tile__field" /> : <span className="angle-tile__name" title={label}>{label}</span>}
            <div className="angle-tile__actions">
                <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isMain} onClick={() => makeMainImage(id, angle.url, title)}>{isMain ? 'Is main' : 'Set as main'}</button>
                <button
                    type="button"
                    className="edit-text-btn edit-text-btn--outline"
                    aria-label={`Generate ${label} again`}
                    title={!preset ? 'This view was saved without its angle: add it again from the list of views' : imageUrl ? 'Generate again' : 'Generate the main image first'}
                    disabled={!preset || !imageUrl || isGeneratingAngles}
                    onClick={() => preset && void handleGenerateCharacterAngles(id, { angles: [preset] })}
                >
                    Again
                </button>
            </div>
        </article>
    );
});

/** The place of a view that is not made yet. */
export const MissingAngleTile = observer(function MissingAngleTile({ character, preset }: { character: ReferenceItem; preset: AnglePreset }) {
    return (
        <article className="angle-tile angle-tile--missing" aria-label={preset.label}>
            <div className="angle-tile__picture"><span>Not made yet</span></div>
            <span className="angle-tile__name">{preset.label}</span>
            <div className="angle-tile__actions">
                <button type="button" className="edit-text-btn edit-text-btn--outline" aria-label={`Generate ${preset.label}`} disabled={!character.imageUrl || character.isGeneratingAngles} onClick={() => void handleGenerateCharacterAngles(character.id, { angles: [preset] })}>Generate</button>
            </div>
        </article>
    );
});

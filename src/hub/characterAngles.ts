import type { AngleMetadata, ReferenceItem } from '../types';
import { CHARACTER_ANGLE_PRESETS, DEFAULT_CHARACTER_ANGLE_IDS, getReferenceAngleMeta, type AnglePreset } from './prompts/presets.ts';
import { patchReference } from './references.ts';
import { pushUiStatus } from './status.ts';
import { applyReferenceVersion, getMainImageChange } from './versions.ts';

export const USUAL_ANGLES = CHARACTER_ANGLE_PRESETS.filter(({ id }) => DEFAULT_CHARACTER_ANGLE_IDS.has(id));
const viewOf = (angle: Pick<AngleMetadata, 'id' | 'angleId'>) => angle.angleId || angle.id;

/** What to ask for to make this view again; null when nobody knows what it shows (an old one, saved without its angle). */
export const presetOfAngle = (angle: AngleMetadata): AnglePreset | null => {
    const byId = CHARACTER_ANGLE_PRESETS.find(({ id }) => id === viewOf(angle));
    if (byId) return byId;
    if (Number.isFinite(angle.yaw) && Number.isFinite(angle.pitch)) return { id: viewOf(angle), label: angle.label || 'Angle', yaw: angle.yaw!, pitch: angle.pitch! };
    const byLabel = CHARACTER_ANGLE_PRESETS.find(({ label }) => label.toLowerCase() === angle.label?.toLowerCase());
    return byLabel ? { ...byLabel, id: viewOf(angle) } : null;
};

/** Which of these views the character does not have. */
export const viewsNotMade = (character: ReferenceItem, views: AnglePreset[]): AnglePreset[] => {
    const had = getReferenceAngleMeta(character).flatMap((angle) => presetOfAngle(angle) ?? []);
    const ids = new Set(had.map(({ id }) => id));
    const labels = new Set(had.map(({ label }) => label));
    return views.filter(({ id, label }) => !ids.has(id) && !(labels.has(label) && CHARACTER_ANGLE_PRESETS.some((preset) => preset.id === id)));
};

/** The usual views that the character does not have. */
export const missingAngles = (character: ReferenceItem) => viewsNotMade(character, USUAL_ANGLES);

/** The views it has that can be made again, each once: two with the same id would be paid twice and kept once. */
export const repeatableAngles = (character: ReferenceItem) => [...new Map(getReferenceAngleMeta(character).flatMap((angle) => presetOfAngle(angle) ?? []).map((angle) => [angle.id, angle])).values()];

/** A picture that is already there becomes the main one, and it is said. */
export const makeMainImage = (id: string, url: string, title = 'The picture') => {
    patchReference(id, (now) => getMainImageChange(now, url));
    pushUiStatus(`${title || 'The picture'} is now the main image. The one before is in the history.`);
};

/** Adds the views just made. One made again takes the place of the old one, with its name; the others and the main image stay. */
export const withNewAngles = (character: ReferenceItem, made: AngleMetadata[], modelLabel: string, madeFrom = character.imageUrl): Partial<ReferenceItem> => {
    const before = getReferenceAngleMeta(character);
    const all = [...before];
    for (const angle of made) {
        const index = all.findIndex((item) => viewOf(item) === viewOf(angle));
        if (index < 0) all.push(angle);
        else all[index] = { ...angle, id: all[index].id, angleId: viewOf(angle), label: all[index].label || angle.label };
    }
    const isOld = (angle: AngleMetadata) => before.some(({ url }) => url === angle.url);
    return {
        ...applyReferenceVersion(character, character.imageUrl || made[0]?.url || null, all.map(({ url }) => url), character.imageUrl ? undefined : modelLabel, all),
        // Also when the main image was changed while they were made.
        multiAngleStale: (character.multiAngleStale && all.some(isOld)) || (Boolean(character.imageUrl) && madeFrom !== character.imageUrl) || undefined,
    };
};

import type { ReferenceItem } from '../../types';
import { baseOutfitForMinor, isKnownAdult, isLikelyChildReference } from '../../utils/characterAge';
import { CHARACTER_BACKGROUND, CHARACTER_PERSPECTIVE_OPTIONS, ENVIRONMENT_TIME_OPTIONS, getOptionPrompt } from './presets.ts';

export const normalizeAngle = (degrees: number) => {
    const normalized = degrees % 360;
    return normalized < 0 ? normalized + 360 : normalized;
};

export const getCameraViewLabel = (yawDegrees: number) => {
    const angle = normalizeAngle(yawDegrees);
    if (angle < 22.5 || angle >= 337.5) return 'front view';
    if (angle < 67.5) return 'front-right three-quarter view';
    if (angle < 112.5) return 'right side view';
    if (angle < 157.5) return 'rear-right three-quarter view';
    if (angle < 202.5) return 'back view';
    if (angle < 247.5) return 'rear-left three-quarter view';
    if (angle < 292.5) return 'left side view';
    return 'front-left three-quarter view';
};

export const formatCameraAngleHintFromAngles = (yaw: number, pitch: number) => {
    const viewLabel = getCameraViewLabel(yaw);
    const pitchLabel = pitch === 0
        ? 'level'
        : `tilt ${pitch > 0 ? 'down' : 'up'} ${Math.abs(Math.round(pitch))}°`;
    return `Camera angle: ${viewLabel}, yaw ${Math.round(yaw)}°, ${pitchLabel}`;
};

export const formatCameraAngleHint = (reference: ReferenceItem) => {
    const yaw = reference.cameraYaw ?? 0;
    const pitch = reference.cameraPitch ?? 0;
    return formatCameraAngleHintFromAngles(yaw, pitch);
};

export const composeReferencePrompt = (reference: ReferenceItem, opts?: { includeCamera?: boolean }) => {
    const includeCamera = opts?.includeCamera ?? false;
    const basePrompt = reference.prompt || reference.description || reference.name;
    const extras: string[] = [];
    if (reference.type === 'character') {
        extras.push(CHARACTER_BACKGROUND);
        extras.push(getOptionPrompt(CHARACTER_PERSPECTIVE_OPTIONS, reference.characterPerspective));
        const locks = reference.consistencyLocks || [];
        if (locks.length > 0) {
            extras.push(`Must keep consistent: ${locks.join(', ')}`);
        }
        if (reference.consistencyNotes) {
            extras.push(reference.consistencyNotes);
        }
    }
    if (reference.type === 'environment') {
        extras.push(getOptionPrompt(ENVIRONMENT_TIME_OPTIONS, reference.environmentTimeOfDay));
    }
    if (includeCamera) {
        extras.push(formatCameraAngleHint(reference));
    }
    return [basePrompt, ...extras].filter(Boolean).join('. ');
};

/**
 * Neutral base (form-fitting base layer, T-pose) is right for humans whose wardrobe changes per scene.
 * Creatures, armour, uniforms, mechs and children get their first outfit instead — a neutral base
 * would be meaningless or inappropriate.
 */
export const OUTFIT_BASE_HINT_REGEX = /\b(creature|monster|beast|alien|dragon|robot|android|droid|mech|cyborg|animal|dog|cat|wolf|horse|bird|fish|insect|demon|ghost|zombie|skeleton|golem|elemental|spirit|soldier|trooper|knight|samurai|warrior|armou?r|armored|uniform|police|officer|firefighter|astronaut|spacesuit|space suit|pilot|nurse|doctor|surgeon|priest|monk|nun|mascot|costume|superhero|kreatur|monster|tier|soldat|ritter|rüstung|uniform|polizist|astronaut)\b/i;

export const resolveBaseReferenceMode = (reference: ReferenceItem): 'neutral' | 'outfit' => {
    // Before the user's own choice: the neutral base asks for underwear or swimwear.
    if (!isKnownAdult(reference)) return 'outfit';
    if (reference.baseReferenceMode && reference.baseReferenceMode !== 'auto') return reference.baseReferenceMode;
    if (reference.isCreature) return 'outfit';
    const text = [reference.name, reference.description, reference.prompt, ...(reference.tags || [])].filter(Boolean).join(' ');
    return OUTFIT_BASE_HINT_REGEX.test(text) ? 'outfit' : 'neutral';
};

export const composeCharacterBaseReferencePrompt = (reference: ReferenceItem, opts?: { includeCamera?: boolean }) => {
    const mode = resolveBaseReferenceMode(reference);
    const minor = isLikelyChildReference(reference);
    const firstOutfit = !isKnownAdult(reference) ? baseOutfitForMinor(reference.outfits) : reference.outfits?.[0];
    const outfitLine = firstOutfit
        ? `wearing their first outfit: ${[firstOutfit.name, firstOutfit.description || firstOutfit.prompt].filter(Boolean).join(' — ')}`
        : minor
            ? 'fully dressed in simple age-appropriate everyday clothing'
            : 'wearing their signature outfit exactly as described, complete and consistent';
    const enforcedBase: ReferenceItem = {
        ...reference,
        characterPerspective: reference.characterPerspective && reference.characterPerspective !== 'auto'
            ? reference.characterPerspective
            : 'full_body',
    };
    const basePrompt = composeReferencePrompt(enforcedBase, opts);
    return [
        basePrompt,
        'neutral studio setup, seamless plain white backdrop',
        mode === 'outfit'
            ? [outfitLine, !isKnownAdult(reference) && 'fully dressed'].filter(Boolean).join(', ')
            : 'plain neutral form-fitting base layer (simple solid-color sports underwear or swimsuit), no outerwear, no shoes, no accessories',
        'clean studio reference look, full body visible',
        'straight standing full-body t-pose, arms extended horizontally, neutral expression'
    ].filter(Boolean).join('. ');
};

import type { RelightSettings } from '../../utils/relight';
import type { AspectRatioOption } from '../types.ts';
import { RELIGHT_DIRECTIONS, RELIGHT_PRESETS } from '../../utils/relight';
import { SHOT_TYPE_PRESETS } from '../../data/shotTypeData';
import { LIGHTING_PRESETS } from '../../data/lightingData';

export const CINEMASCOPE_RATIOS: Record<string, number> = {
    '21:9': 21 / 9,
    '2.39:1': 2.39,
    '239:100': 2.39,
    '235:100': 2.35,
};

export const PHOTOREALISM_HINT = 'realistic lighting, natural textures, real-world detail, lifelike skin tones, no illustration, no CGI';

export const DEFAULT_RELIGHT_SETTINGS: RelightSettings = {
    presetId: RELIGHT_PRESETS[0]?.id || 'neutral',
    directionId: RELIGHT_DIRECTIONS[0]?.id || 'front',
    intensity: 0.7,
    softness: 0.6,
    color: '#ffffff',
    environment: '',
    notes: '',
};

export const isPhotorealisticStyle = (style: string) => /photo\s*real|photoreal/i.test(style);

export const isCinemascopeRatio = (ratio: AspectRatioOption) => ratio in CINEMASCOPE_RATIOS;

/** CSS aspect-ratio value for a project aspect option — frames and tiles follow the chosen format instead of a fixed 16:9. */
export const aspectRatioToCss = (ratio: AspectRatioOption | undefined): string => {
    switch (ratio) {
        case '9:16': return '9 / 16';
        case '4:3': return '4 / 3';
        case '3:4': return '3 / 4';
        case '1:1': return '1 / 1';
        case '21:9': return '21 / 9';
        case '2.39:1': return '2.39 / 1';
        case '235:100': return '2.35 / 1';
        case '239:100': return '2.39 / 1';
        default: return '16 / 9';
    }
};

export const isPortraitAspect = (ratio: AspectRatioOption | undefined) => ratio === '9:16' || ratio === '3:4';

export const getCinemascopeRatio = (ratio: AspectRatioOption) => CINEMASCOPE_RATIOS[ratio];

export const formatCinemascopeLabel = (ratio: AspectRatioOption) => {
    if (ratio === '235:100') return '2.35:1';
    if (ratio === '239:100') return '2.39:1';
    return ratio;
};

export const buildCinemascopeHint = (ratio: AspectRatioOption, override?: string) => {
    if (override) return override;
    return `cinemascope ${formatCinemascopeLabel(ratio)}, anamorphic de-squeezed, widescreen framing`;
};

export const buildVerticalCompositionHint = () =>
'native 9:16 vertical composition, subject centered on the X-axis, eyeline near the upper third, minimal headroom, horizon near the lower third, vertical depth layers from bottom to top, favor 40mm-70mm lensing, avoid ultra-wide distortion and rapid horizontal pans, prioritize full-body singles or vertically isolated details, keep critical action inside the centered safe zone for 4:5 previews and mobile UI overlays';

export const buildAspectRatioPromptHint = (ratio: AspectRatioOption, override?: string) => {
    if (ratio === '9:16') {
        return buildVerticalCompositionHint();
    }
    if (isCinemascopeRatio(ratio)) {
        return `${buildCinemascopeHint(ratio, override)}, compose for width, lateral blocking, asymmetrical negative space, layered left-to-right depth, panoramic horizon, and deliberate side-to-side motion`;
    }
    return '';
};

export const buildStylePrompt = (style: string) => {
    const clean = style.trim();
    if (!clean) return '';
    if (isPhotorealisticStyle(clean)) {
        return `${clean}, ${PHOTOREALISM_HINT}`;
    }
    return clean;
};

export const normalizePresetId = (value?: string) =>
value?.trim().toLowerCase().replace(/\s+/g, '_').replace(/-+/g, '_') || '';

export const SHOT_TYPE_ALIASES: Record<string, string> = {
    portrait: 'closeup',
    close_up: 'closeup',
    closeup_shot: 'closeup',
    close_up_shot: 'closeup',
    extreme_close_up: 'extreme_closeup',
    extreme_closeup_shot: 'extreme_closeup',
    extreme_close_up_shot: 'extreme_closeup',
    medium_shot: 'medium',
    wide_shot: 'wide',
    extreme_wide_shot: 'extreme_wide',
    full_body_shot: 'full_body',
    over_the_shoulder: 'ots',
    over_the_shoulder_shot: 'ots',
    broll: 'b_roll',
};

export const LIGHTING_ALIASES: Record<string, string> = {
    golden_hour: 'golden',
    low_key: 'dramatic',
    low_key_shadows: 'dramatic',
    neon_cyberpunk: 'neon',
};

export const resolveShotTypePresetId = (value?: string) => {
    const normalized = normalizePresetId(value);
    if (!normalized) return undefined;
    const aliased = SHOT_TYPE_ALIASES[normalized] || normalized;
    return SHOT_TYPE_PRESETS.some((preset) => preset.id === aliased) ? aliased : undefined;
};

export const resolveLightingPresetId = (value?: string) => {
    const normalized = normalizePresetId(value);
    if (!normalized) return undefined;
    const aliased = LIGHTING_ALIASES[normalized] || normalized;
    return LIGHTING_PRESETS.some((preset) => preset.id === aliased) ? aliased : undefined;
};

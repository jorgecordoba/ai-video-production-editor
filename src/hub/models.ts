import { registerModelList } from '../services/modelToggles';
import type { AnglePresetSelection } from '../types';
import type { RunwayImageModelId } from '../services/runwayImageRequest';
import type { RunwayVideoModelId } from '../services/runwayVideoModels';
import type { AspectRatioOption } from './types.ts';
import { RUNWAY_IMAGE_MODEL_IDS, RUNWAY_IMAGE_SPECS } from '../services/runwayImageRequest';
import logoGemini from '../assets/logos/logo_gemini_1772276093848.png';
import logoNanabanana from '../assets/logos/logo_nanabanana_1772276159682.png';
import logoBytedance from '../assets/logos/logo_bytedance_1772276133419.png';
import logoGrok from '../assets/logos/logo_grok_1772276108537.png';
import logoOpenai from '../assets/logos/logo_openai_1772276078244.png';
import logoSeedream from '../assets/logos/logo_seedream_1772276120681.png';
import { DOP_ENTRY, HIGGSFIELD_IMAGE_MODELS } from '../services/higgsfieldService';
import logoQwen from '../assets/logos/logo_qwen_1772276147335.png';
import { FAL_VIDEO_CATALOG } from '../services/falVideoCatalog';
import { RUNWAY_MODEL_OPTIONS } from '../services/runwayVideoModels';
import { AUTO_IMAGE_FALLBACKS, autoImageModelPool, imageModelBlockReason, isAutoImageCandidate } from '../utils/imageModelHosts';
import { liveImageModelEnv } from '../services/modelAvailability';
import { pickImageModel } from '../utils/modelAutoSelect';
import { isCinemascopeRatio } from './prompts/style.ts';

export const SHEET_MODEL_OPTIONS = [
    { id: 'seedream-v55-edit-fal', label: 'Seedream 5.5 Edit (keeps the base image)' },
    { id: 'nano-banana-2-fal', label: 'Nano Banana 2 Edit (keeps the base image)' },
    { id: 'gpt-image-2-fal', label: 'GPT Image 2 Edit (keeps the base image)' },
    { id: 'project', label: 'Project reference model' },
];

// Settings → Models lists it
export const CLAY_MODEL_OPTIONS = [
    { id: 'seedream-v55-fal', label: 'Seedream 5.5 (anatomy, giants)' },
    { id: 'soul-2-hf', label: 'Soul 2 (when the face matters)' },
    { id: 'project', label: 'Project reference model' },
];

// Settings → Models lists it
export const seedreamVersionOf = (model: string | null | undefined) => (model || '').startsWith('seedream-v55') ? '5.5' as const : '5.0-pro' as const;

export const ASPECT_RATIO_VALUES: AspectRatioOption[] = ['16:9', '9:16', '4:3', '3:4', '1:1', '21:9', '2.39:1', '235:100', '239:100'];

export type ModelAspectRatio = '16:9' | '9:16' | '4:3' | '3:4' | '1:1';

/** Models that can dress a character from reference images (outfits and garment pieces). */
export type OutfitImageModel =
| 'same'
| 'seedream'
| 'nano'
| 'gemini-pro'
| 'nano-banana-2-fal'
| 'nano-21'
| 'nano-3'
| 'nano-banana-21-fal'
| 'seedream-v55-edit-fal'
| 'seedream-v5-pro-edit-fal'
| 'gpt-image-2-fal'
| 'gpt-image-26-flare-fal'
| 'gpt-image-26-sunburst-fal'
| 'gpt-image-25-flare-fal'
| 'gpt-image-25-sunburst-fal'
| 'flux-3-edit-fal'
| 'krea-3-edit-fal'
| 'wan-2.7-image-pro'
| 'wan-2.7-pro-fal'
| 'firered'
| 'qwen-multiangle-fal'
| 'qwen-image-21-fal'
| 'machgen-flux2-dev'
| 'flux-3-klein-local'
| 'qwen-image-21-local'
| 'qwen-image-21-turbo-local'
| 'flux-2-klein-4b-local'
| 'draw-things';

export const OUTFIT_MODEL_OPTIONS: Array<{ id: OutfitImageModel; label: string; group: 'Cloud' | 'Local' | '' }> = [
    { id: 'same', label: 'Same as image model', group: '' },
    { id: 'seedream', label: 'Seedream 4.5 (Replicate)', group: 'Cloud' },
    { id: 'seedream-v55-edit-fal', label: 'Seedream 5.5 Edit', group: 'Cloud' },
    { id: 'seedream-v5-pro-edit-fal', label: 'Seedream 5.0 Pro Edit (FAL)', group: 'Cloud' },
    { id: 'nano-3', label: 'Nano Banana 3 (Gemini, paid key)', group: 'Cloud' },
    { id: 'nano-21', label: 'Nano Banana 2.1 (Gemini)', group: 'Cloud' },
    { id: 'nano-banana-21-fal', label: 'Nano Banana 2.1 Edit (FAL) · up to 14 refs', group: 'Cloud' },
    { id: 'nano', label: 'Nano Banana 2 (Gemini)', group: 'Cloud' },
    { id: 'gemini-pro', label: 'Gemini 3 Pro Image', group: 'Cloud' },
    { id: 'nano-banana-2-fal', label: 'Nano Banana 2 Edit (FAL)', group: 'Cloud' },
    { id: 'gpt-image-2-fal', label: 'GPT Image 2 Edit (FAL)', group: 'Cloud' },
    { id: 'gpt-image-26-flare-fal', label: 'GPT Image 2.6 Flare Edit (FAL)', group: 'Cloud' },
    { id: 'gpt-image-26-sunburst-fal', label: 'GPT Image 2.6 Sunburst Edit (FAL)', group: 'Cloud' },
    { id: 'gpt-image-25-flare-fal', label: 'GPT Image 2.5 Flare Edit (FAL)', group: 'Cloud' },
    { id: 'gpt-image-25-sunburst-fal', label: 'GPT Image 2.5 Sunburst Edit (FAL)', group: 'Cloud' },
    { id: 'flux-3-edit-fal', label: 'FLUX.3 Edit (FAL)', group: 'Cloud' },
    { id: 'krea-3-edit-fal', label: 'Krea 3 Edit (FAL)', group: 'Cloud' },
    { id: 'wan-2.7-image-pro', label: 'WAN 2.7 Image Pro (Replicate)', group: 'Cloud' },
    { id: 'wan-2.7-pro-fal', label: 'WAN 2.7 Pro Edit (FAL)', group: 'Cloud' },
    { id: 'firered', label: 'FireRed Edit (Replicate)', group: 'Cloud' },
    { id: 'qwen-multiangle-fal', label: 'Qwen Image Max Edit (FAL)', group: 'Cloud' },
    { id: 'qwen-image-21-fal', label: 'Qwen Image 2.1 (FAL) · up to 10 refs', group: 'Cloud' },
    { id: 'machgen-flux2-dev', label: 'FLUX.2 dev Edit (MachGen) · up to 4 refs', group: 'Cloud' },
    { id: 'flux-3-klein-local', label: 'FLUX.3 Klein (Local)', group: 'Local' },
    { id: 'qwen-image-21-local', label: 'Qwen Image 2.1 (Local)', group: 'Local' },
    { id: 'qwen-image-21-turbo-local', label: 'Qwen Image 2.1 Turbo (Local)', group: 'Local' },
    { id: 'flux-2-klein-4b-local', label: 'FLUX.2 Klein 4B (Local)', group: 'Local' },
    { id: 'draw-things', label: 'Draw Things (Local, img2img)', group: 'Local' },
];

// Settings → Models lists it
export const OUTFIT_MODEL_STORAGE_KEY = 'outfit_image_model_v1';

/** Text-to-image models whose edit sibling can dress a character from references. */
export const OUTFIT_EDIT_SIBLINGS: Record<string, Exclude<OutfitImageModel, 'same'>> = {
    'seedream-v5-lite-fal': 'seedream-v5-pro-edit-fal',
    'seedream-v5-pro-fal': 'seedream-v5-pro-edit-fal',
    'seedream-v55-fal': 'seedream-v55-edit-fal',
    'flux-3-fal': 'flux-3-edit-fal',
    'krea-3-fal': 'krea-3-edit-fal',
    'gpt-image-2-fal-t2i': 'gpt-image-2-fal',
    'qwen-max-fal': 'qwen-multiangle-fal',
};

export const OUTFIT_FALLBACK_MODEL: Exclude<OutfitImageModel, 'same'> = 'seedream';

/** The reference-capable edit model behind an image model: itself or its edit sibling. */
export const editModelForImageModel = (imageModel: string): Exclude<OutfitImageModel, 'same'> | null => {
    const direct = OUTFIT_MODEL_OPTIONS.find((option) => option.id !== 'same' && option.id === imageModel);
    if (direct) return direct.id as Exclude<OutfitImageModel, 'same'>;
    return OUTFIT_EDIT_SIBLINGS[imageModel] || null;
};

/** The outfit model "Same as image model" stands for: the image model itself, its edit sibling, or Seedream 4.5. */
export const outfitModelForImageModel = (imageModel: string): Exclude<OutfitImageModel, 'same'> =>
editModelForImageModel(imageModel) || OUTFIT_FALLBACK_MODEL;

export const outfitModelLabel = (model: OutfitImageModel) => OUTFIT_MODEL_OPTIONS.find((option) => option.id === model)?.label || model;

/** Models for angles and coverage: the camera-aware Qwen Multi-Angle plus every reference edit model. */
export type AngleImageModel = OutfitImageModel | 'qwen-multiangle';

export const ANGLE_MODEL_OPTIONS: Array<{ id: AngleImageModel; label: string; group: 'Cloud' | 'Local' | '' }> = [
    { id: 'qwen-multiangle', label: 'Qwen Multi-Angle (Replicate) · camera-aware', group: 'Cloud' },
    ...OUTFIT_MODEL_OPTIONS.filter((option) => option.id !== 'same'),
];

// Settings → Models lists it
export const ANGLE_MODEL_STORAGE_KEY = 'angle_image_model_v1';

export const angleModelForImageModel = (imageModel: string): Exclude<AngleImageModel, 'same'> =>
imageModel === 'qwen-multiangle' ? 'qwen-multiangle' : editModelForImageModel(imageModel) || 'qwen-multiangle';

export const angleModelLabel = (model: AngleImageModel) => ANGLE_MODEL_OPTIONS.find((option) => option.id === model)?.label || model;

export const isQwenAngleModel = (model: AngleImageModel) => model === 'qwen-multiangle' || model === 'qwen-multiangle-fal';

/** Prop views for models without a camera parameter: one call per view. */
export const PROP_VIEW_PRESETS: AnglePresetSelection[] = [
    { id: 'prop-front', label: 'Front', yaw: 0, pitch: 0 },
    { id: 'prop-left', label: 'Left Side', yaw: -90, pitch: 0 },
    { id: 'prop-right', label: 'Right Side', yaw: 90, pitch: 0 },
    { id: 'prop-back', label: 'Back', yaw: 180, pitch: 0 },
    { id: 'prop-top', label: 'Top', yaw: 0, pitch: 45 },
];

export const LOCAL_COMFY_IMAGE_MODELS = new Set<string>(['flux-3-klein-local', 'qwen-image-21-local', 'qwen-image-21-turbo-local', 'z-image-turbo-local', 'flux-2-klein-4b-local']);

export const isLocalImageModel = (model: string) => model === 'draw-things' || LOCAL_COMFY_IMAGE_MODELS.has(model);

export type ReferenceImageModel =
| 'auto'
| 'imagen'
| 'nano'
| 'gemini-pro'
| 'grok-image'
| 'grok-image-fal'
| 'wan-2.7-image-pro'
| 'wan-2.7-pro-fal'
| 'nano-banana-2-fal'
| 'nano-21'
| 'nano-3'
| 'nano-banana-21-fal'
| 'firered'
| 'z-image'
| 'z-turbo'
| 'flux'
| 'flux-klein'
| 'flux-2-turbo'
| 'gpt-image-2-fal-t2i'
| 'gpt-image-2-fal'
| 'gpt-image-1.5'
| 'seedream'
| 'seedream-v5-lite-fal'
| 'seedream-v55-fal'
| 'seedream-v55-edit-fal'
| 'seedream-v5-pro-fal'
| 'seedream-v55-edit-fal'
| 'seedream-v5-pro-edit-fal'
| 'krea-2-large-fal'
| 'krea-2-turbo-fal'
| 'ideogram-v4-fal'
| 'krea-3-fal'
| 'krea-3-edit-fal'
| 'flux-3-fal'
| 'flux-3-edit-fal'
| 'qwen'
| 'qwen-2512'
| 'qwen-max-fal'
| 'qwen-multiangle'
| 'qwen-multiangle-fal'
| 'qwen-image-21-fal'
| 'machgen-flux2-dev'
| 'machgen-hidream-o1'
| 'midjourney'
| 'draw-things'
| 'flux-3-klein-local'
| 'qwen-image-21-local'
| 'qwen-image-21-turbo-local'
| 'z-image-turbo-local'
| 'flux-2-klein-4b-local'
| 'soul-standard-hf'
| 'soul-2-hf'
| 'soul-cinema-hf'
| RunwayImageModelId;

export type MarketingImageModel = ReferenceImageModel | 'nano-banana-pro';

export type FilmingVideoModel =
| 'auto'
| 'veo-3.1-fast-generate-preview'
| 'veo-3.1-generate-preview'
| 'gemini-omni-1.2-flash'
| 'seedance-1.5-pro'
| 'seedance-2.0-fal'
| 'seedance-2.0-omni-fal'
| 'seedance-2.5-t2v-fal'
| 'seedance-2.5-i2v-fal'
| 'seedance-2.5-omni-fal'
| 'minimax-h3-reference-fal'
| 'wan-2.2-i2v-fast'
| 'wan-2.7-t2v-fal'
| 'wan-2.7-i2v-fal'
| 'ltx-2-fast'
| 'ltx-2.3-fast'
| 'ltx-2.3-pro'
| 'ltx-audio-to-video'
| 'p-video'
| 'kling-v2.5-turbo-pro'
| 'kling-v2.6-motion-control'
| 'kling-o3-pro-fal'
| 'kling-v3-pro-i2v-fal'
| 'kling-v3-pro-t2v-fal'
| 'pixverse-c1-reference-fal'
| 'grok-imagine-i2v-fal'
| 'aurora-fal'
| 'grok-imagine-video'
| 'kling-v3-std-fal'
| 'kling-v3-4k-fal'
| 'minimax-h3-fal'
| 'hailuo-2.3-fal'
| 'pixverse-v6-fal'
| 'ltx-2.5-pro-fal'
| 'wan-3.0-fal'
| 'wan-3.0-prime-fal'
| 'happy-wan-fal'
| 'happy-wan-prime-fal'
| 'kling-4.5-fal'
| 'higgsfield-dop-lite'
| 'magi-2'
| RunwayVideoModelId;

export type RelightModel = 'gemini' | 'replicate';

export const REFERENCE_MODEL_LABELS: Record<ReferenceImageModel, string> = {
    auto: 'Auto (best for the shot)',
    imagen: 'Imagen 4',
    'gemini-pro': 'Gemini 3 Pro',
    nano: 'Nano Banana 2',
    'grok-image': 'Grok Image',
    'grok-image-fal': 'Grok Imagine (FAL)',
    'wan-2.7-image-pro': 'WAN 2.7 Image Pro',
    'wan-2.7-pro-fal': 'WAN 2.7 Pro (FAL)',
    'nano-banana-2-fal': 'Nano Banana 2 (FAL)',
    'nano-3': 'Nano Banana 3',
    'nano-21': 'Nano Banana 2.1',
    'nano-banana-21-fal': 'Nano Banana 2.1 (FAL)',
    'draw-things': 'Draw Things (Local)',
    'flux-3-klein-local': 'FLUX.3 Klein (Local)',
    'qwen-image-21-local': 'Qwen Image 2.1 (Local)',
    'qwen-image-21-turbo-local': 'Qwen Image 2.1 Turbo (Local)',
    'z-image-turbo-local': 'Z-Image Turbo (Local)',
    'flux-2-klein-4b-local': 'FLUX.2 Klein 4B (Local)',
    firered: 'FireRed Edit',
    'z-image': 'Z-Image',
    'z-turbo': 'Z-Turbo',
    flux: 'Flux 1.1 Pro',
    'flux-klein': 'Flux 2 Klein',
    'flux-2-turbo': 'Flux 2 Turbo',
    'gpt-image-2-fal-t2i': 'GPT Image 2 (FAL)',
    'gpt-image-2-fal': 'GPT Image 2 Edit (FAL)',
    'gpt-image-1.5': 'GPT Image 1.5',
    seedream: 'Seedream 4.5',
    'seedream-v5-lite-fal': 'Seedream v5 Lite (FAL)',
    'seedream-v55-fal': 'Seedream 5.5',
    'seedream-v55-edit-fal': 'Seedream 5.5 Edit',
    'seedream-v5-pro-fal': 'Seedream 5.0 Pro (FAL)',
    'seedream-v5-pro-edit-fal': 'Seedream 5.0 Pro Edit (FAL)',
    'krea-2-large-fal': 'Krea 2 Large (FAL)',
    'krea-2-turbo-fal': 'Krea 2 Turbo (FAL)',
    'ideogram-v4-fal': 'Ideogram 4 (FAL)',
    'krea-3-fal': 'Krea 3 (FAL)',
    'krea-3-edit-fal': 'Krea 3 Edit (FAL)',
    'flux-3-fal': 'FLUX.3 (FAL)',
    'flux-3-edit-fal': 'FLUX.3 Edit (FAL)',
    midjourney: 'Midjourney',
    'soul-standard-hf': 'Higgsfield Soul (Higgsfield)',
    'soul-2-hf': 'Higgsfield Soul 2 (Higgsfield)',
    'soul-cinema-hf': 'Higgsfield Soul Cinema (Higgsfield)',
    qwen: 'Qwen 2511',
    'qwen-2512': 'Qwen 2512',
    'qwen-max-fal': 'Qwen Image Max (FAL)',
    'qwen-multiangle': 'Qwen Multi-Angle',
    'qwen-multiangle-fal': 'Qwen Image Max Edit (FAL)',
    'qwen-image-21-fal': 'Qwen Image 2.1 (FAL)',
    'machgen-flux2-dev': 'FLUX.2 dev (MachGen)',
    'machgen-hidream-o1': 'HiDream O1 (MachGen)',
    ...(Object.fromEntries(RUNWAY_IMAGE_MODEL_IDS.map((id) => [id, RUNWAY_IMAGE_SPECS[id].label])) as Record<RunwayImageModelId, string>),
};

export const MARKETING_MODEL_LABELS: Record<MarketingImageModel, string> = {
    ...REFERENCE_MODEL_LABELS,
    'nano-banana-pro': 'Nano Banana Pro',
};

export const REFERENCE_MODEL_OPTIONS: Array<{ id: ReferenceImageModel; label: string; provider: string; icon?: string; goodFor?: string; badge?: string }> = [
    { id: 'auto', label: 'Auto (best for the shot)', provider: 'Studio', goodFor: 'Picks Nano Banana / GPT Image 2 for people, Krea 2 for creatures and stylised art, Seedream 5 Pro for environments, Ideogram for typography', badge: '✨ Auto' },
    { id: 'imagen', label: 'Imagen 4', provider: 'Google', icon: logoGemini, goodFor: 'Cinematic quality and stylized artistic renders' },
    { id: 'gemini-pro', label: 'Gemini 3 Pro', provider: 'Google', icon: logoGemini, goodFor: 'Prompt adherence and complex reasoning' },
    { id: 'nano-3', label: 'Nano Banana 3', provider: 'Google', icon: logoNanabanana, goodFor: 'Newest Nano Banana: up to 14 references, up to 4K; needs a paid Gemini key', badge: '🆕 New' },
    { id: 'nano-21', label: 'Nano Banana 2.1', provider: 'Google', icon: logoNanabanana, goodFor: 'Newest Nano Banana: conversational editing, up to 14 references, up to 4K', badge: '🆕 New' },
    { id: 'nano', label: 'Nano Banana 2', provider: 'Banana', icon: logoNanabanana, goodFor: 'Speed, photorealism and detailed context', badge: '⭐ Recommended' },
    { id: 'wan-2.7-image-pro', label: 'WAN 2.7 Image Pro', provider: 'Replicate', icon: logoBytedance, goodFor: '4K-capable generation and multi-image editing in one model' },
    { id: 'nano-banana-21-fal', label: 'Nano Banana 2.1 (FAL)', provider: 'FAL', icon: logoNanabanana, goodFor: 'Newest Nano Banana through FAL, up to 14 references and 4K', badge: '🆕 New' },
    { id: 'nano-banana-2-fal', label: 'Nano Banana 2 (FAL)', provider: 'FAL', icon: logoNanabanana, goodFor: 'Fast and photorealistic generation' },
    { id: 'wan-2.7-pro-fal', label: 'WAN 2.7 Pro (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'High-detail cinematic generation with reference-aware editing' },
    { id: 'grok-image', label: 'Grok Image', provider: 'xAI', icon: logoGrok, goodFor: 'Creative and diverse artistic generations' },
    { id: 'grok-image-fal', label: 'Grok Imagine (FAL)', provider: 'FAL', icon: logoGrok, goodFor: 'Creative rendering through FAL' },
    { id: 'z-image', label: 'Z-Image', provider: 'Replicate', goodFor: 'Fast and general-purpose', badge: '⭐ Recommended' },
    { id: 'z-turbo', label: 'Z-Turbo', provider: 'Replicate', goodFor: 'Maximum speed lightweight generation', badge: '⚡ Fastest' },
    { id: 'flux', label: 'Flux 1.1 Pro', provider: 'Replicate', goodFor: 'High fidelity and prompt adherence' },
    { id: 'flux-klein', label: 'Flux 2 Klein', provider: 'Replicate', goodFor: 'Fast and reliable standard generation' },
    { id: 'flux-2-turbo', label: 'Flux 2 Turbo', provider: 'Replicate', goodFor: 'Extremely fast real-time image generation', badge: '⚡ Fast' },
    { id: 'firered', label: 'FireRed Edit', provider: 'Replicate', goodFor: 'Multi-reference contextual editing and continuity-preserving redraws' },
    { id: 'gpt-image-2-fal-t2i', label: 'GPT Image 2 (FAL)', provider: 'FAL', icon: logoOpenai, goodFor: 'High-end text rendering, prompt adherence, and detailed photoreal generation' },
    { id: 'gpt-image-2-fal', label: 'GPT Image 2 Edit (FAL)', provider: 'FAL', icon: logoOpenai, goodFor: 'Reference-aware concept art and storyboard continuity with strong prompt adherence' },
    { id: 'gpt-image-1.5', label: 'GPT Image 1.5', provider: 'OpenAI', icon: logoOpenai, goodFor: 'Versatile and highly detailed artistic styles' },
    { id: 'seedream', label: 'Seedream 4.5', provider: 'Seedream', icon: logoSeedream, goodFor: 'Exceptional cinematic realism and depth' },
    { id: 'seedream-v5-lite-fal', label: 'Seedream v5 Lite (FAL)', provider: 'FAL', icon: logoSeedream, goodFor: 'Fast cinematic realism and detailed environments', badge: '⭐ Recommended' },
    { id: 'seedream-v55-fal', label: 'Seedream 5.5', provider: 'FAL / BytePlus', icon: logoSeedream, goodFor: 'Newest Seedream: complex anatomy, creatures and giants; clay-to-creature combines' },
    { id: 'seedream-v55-edit-fal', label: 'Seedream 5.5 Edit', provider: 'FAL / BytePlus', icon: logoSeedream, goodFor: 'Up to 10 references with a job each (shape, face, materials); keeps identity' },
    { id: 'seedream-v5-pro-fal', label: 'Seedream 5.0 Pro (FAL)', provider: 'FAL', icon: logoSeedream, goodFor: 'Flagship realism, dense layouts and native text', badge: '⭐ Recommended' },
    { id: 'seedream-v5-pro-edit-fal', label: 'Seedream 5.0 Pro Edit (FAL)', provider: 'FAL', icon: logoSeedream, goodFor: 'Reference-aware storyboard continuity, keeps the rest of the frame intact' },
    { id: 'krea-2-large-fal', label: 'Krea 2 Large (FAL)', provider: 'FAL', goodFor: 'Aesthetic-first concept art with film-stock looks' },
    { id: 'krea-2-turbo-fal', label: 'Krea 2 Turbo (FAL)', provider: 'FAL', goodFor: 'Fast Krea look for quick concept passes', badge: '⚡ Fast' },
    { id: 'ideogram-v4-fal', label: 'Ideogram 4 (FAL)', provider: 'FAL', goodFor: 'Typography, posters and title cards with clean text' },
    { id: 'krea-3-fal', label: 'Krea 3 (FAL)', provider: 'FAL', goodFor: 'Krea\'s newest model for polished, art-directed concept frames' },
    { id: 'krea-3-edit-fal', label: 'Krea 3 Edit (FAL)', provider: 'FAL', goodFor: 'Keeps characters and products consistent across shots from your concept refs (up to 8)' },
    { id: 'flux-3-fal', label: 'FLUX.3 (FAL)', provider: 'FAL', goodFor: 'Photoreal detail and prompt adherence, up to 4K' },
    { id: 'flux-3-edit-fal', label: 'FLUX.3 Edit (FAL)', provider: 'FAL', goodFor: 'Multi-reference continuity (up to 10 refs) that leaves the rest of the frame untouched' },
    { id: 'midjourney', label: 'Midjourney', provider: 'Midjourney' }, // removed (#107): a project that chose it is told so
    ...HIGGSFIELD_IMAGE_MODELS.map((model) => ({ id: model.id as ReferenceImageModel, label: model.label, provider: 'Higgsfield', goodFor: model.goodFor, badge: model.badge })),
    { id: 'draw-things', label: 'Draw Things (Local)', provider: 'Local', goodFor: 'Whatever model is loaded in Draw Things on this Mac; turn on its API server (Local AI → Draw Things)' },
    { id: 'flux-3-klein-local', label: 'FLUX.3 Klein (Local)', provider: 'Local', goodFor: 'ComfyUI on this machine; edits from a base image or sketch (download in Local AI)' },
    { id: 'qwen-image-21-local', label: 'Qwen Image 2.1 (Local)', provider: 'Local', goodFor: 'ComfyUI on this machine; text, layouts and reference edits (download in Local AI)' },
    { id: 'qwen-image-21-turbo-local', label: 'Qwen Image 2.1 Turbo (Local)', provider: 'Local', goodFor: 'Fast local Qwen passes through ComfyUI (download in Local AI)' },
    { id: 'z-image-turbo-local', label: 'Z-Image Turbo (Local)', provider: 'Local', goodFor: 'Fast local text-to-image through ComfyUI (download in Local AI)' },
    { id: 'flux-2-klein-4b-local', label: 'FLUX.2 Klein 4B (Local)', provider: 'Local', goodFor: 'Lightweight local FLUX through ComfyUI (download in Local AI)' },
    { id: 'qwen', label: 'Qwen 2511', provider: 'Qwen', icon: logoQwen, goodFor: 'Strong multilingual support and diverse aesthetic styles' },
    { id: 'qwen-2512', label: 'Qwen 2512', provider: 'Qwen', icon: logoQwen, goodFor: 'Improved aesthetic logic and detailed composition' },
    { id: 'qwen-max-fal', label: 'Qwen Image Max (FAL)', provider: 'FAL', icon: logoQwen, goodFor: 'Maximum quality multilingual generation' },
    { id: 'qwen-multiangle', label: 'Qwen Multi-Angle', provider: 'Qwen', icon: logoQwen, goodFor: 'Consistent character generation across angles' },
    { id: 'qwen-multiangle-fal', label: 'Qwen Image Max Edit (FAL)', provider: 'FAL', icon: logoQwen, goodFor: 'High fidelity and detailed image editing workflows' },
    { id: 'qwen-image-21-fal', label: 'Qwen Image 2.1 (FAL)', provider: 'FAL', icon: logoQwen, goodFor: 'Generation and editing in one model: combines up to 10 concept refs, strong text, up to 2K', badge: '🆕 New' },
    { id: 'machgen-flux2-dev', label: 'FLUX.2 dev (MachGen)', provider: 'MachGen', goodFor: 'Open-weights FLUX.2 on your MachGen key; edits from up to 4 concept refs' },
    { id: 'machgen-hidream-o1', label: 'HiDream O1 (MachGen)', provider: 'MachGen', goodFor: 'Open-weights HiDream O1 on your MachGen key; text-to-image only' },
    // Runway's text_to_image models on the Runway key (#34); prices from Runway's list.
    ...RUNWAY_IMAGE_MODEL_IDS.map((id) => ({ id, label: RUNWAY_IMAGE_SPECS[id].label, provider: 'Runway', goodFor: RUNWAY_IMAGE_SPECS[id].goodFor })),
];

export const FILMING_VIDEO_MODELS: FilmingVideoModel[] = [
    'auto',
    'veo-3.1-fast-generate-preview',
    'veo-3.1-generate-preview',
    'gemini-omni-1.2-flash',
    'seedance-1.5-pro',
    'seedance-2.0-fal',
    'seedance-2.0-omni-fal',
    'seedance-2.5-t2v-fal',
    'seedance-2.5-i2v-fal',
    'seedance-2.5-omni-fal',
    'minimax-h3-reference-fal',
    'wan-2.2-i2v-fast',
    'wan-2.7-t2v-fal',
    'wan-2.7-i2v-fal',
    'ltx-2-fast',
    'ltx-2.3-fast',
    'ltx-2.3-pro',
    'ltx-audio-to-video',
    'p-video',
    'kling-v2.5-turbo-pro',
    'kling-v2.6-motion-control',
    'kling-o3-pro-fal',
    'kling-v3-pro-i2v-fal',
    'kling-v3-pro-t2v-fal',
    'pixverse-c1-reference-fal',
    'grok-imagine-i2v-fal',
    'aurora-fal',
    'grok-imagine-video',
    ...(FAL_VIDEO_CATALOG.map((entry) => entry.id) as FilmingVideoModel[]),
    'higgsfield-dop-lite',
    'magi-2',
    ...RUNWAY_MODEL_OPTIONS.map((option) => option.id),
];

/** Auto for reference and storyboard images: picks only among models that can run with the saved keys. */
export const pickAutoReferenceModel = (context: { prompt: string; hasReferences: boolean }): ReferenceImageModel => {
    const { pool, fallback } = autoImageModelPool(
        REFERENCE_MODEL_OPTIONS.map((option) => option.id).filter(isAutoImageCandidate),
        liveImageModelEnv(),
        AUTO_IMAGE_FALLBACKS as readonly ReferenceImageModel[],
    );
    return pickImageModel(context, pool, fallback).model;
};

export const assertImageModelCanRun = (modelId: string, label?: string) => {
    const reason = imageModelBlockReason(modelId, liveImageModelEnv(), REFERENCE_MODEL_OPTIONS.map((option) => option.id));
    if (reason) throw new Error(`${label || modelId} cannot run: ${reason}. Nothing was sent.`);
};

/** Marketing image models, in the order the old chip list used; grouped by host in the picker. */
export const MARKETING_PICKER_OPTIONS = ([
    'nano-banana-pro',
    'nano-3',
    'nano-21',
    'nano-banana-21-fal',
    'imagen',
    'gemini-pro',
    'grok-image',
    'grok-image-fal',
    'nano-banana-2-fal',
    'z-image',
    'qwen-2512',
    'qwen-max-fal',
    'qwen-image-21-fal',
    'qwen-multiangle',
    'qwen-multiangle-fal',
    'qwen',
    'machgen-flux2-dev',
    'machgen-hidream-o1',
    'nano',
    'z-turbo',
    'flux',
    'flux-klein',
    'flux-2-turbo',
    'gpt-image-1.5',
    'seedream-v5-lite-fal',
    'seedream',
] as MarketingImageModel[]).map((id) => ({ id, label: MARKETING_MODEL_LABELS[id], provider: '' }));

// Settings → Models lists it
export const FILMING_VIDEO_MODEL_OPTIONS: Array<{ id: FilmingVideoModel; label: string; provider: string; icon?: string; goodFor?: string; badge?: string }> = [
    { id: 'auto', label: 'Auto (best for the shot)', provider: 'Studio', goodFor: 'Veo for dialogue (when Google models run through Replicate), Kling v3 for human performance, Seedance 2.5 for action, commercial and long takes, Omni engines when references must match', badge: '✨ Auto' },
    { id: 'veo-3.1-fast-generate-preview', label: 'Veo 3.1 Fast', provider: 'Google', icon: logoGemini, goodFor: 'Fast cinematic video with audio. Needs Google models set to run through Replicate: Google shut Veo down in the Gemini API' },
    { id: 'veo-3.1-generate-preview', label: 'Veo 3.1 (High Quality)', provider: 'Google', icon: logoGemini, goodFor: 'Highest quality cinematic video with audio. Needs Google models set to run through Replicate: Google shut Veo down in the Gemini API' },
    { id: 'gemini-omni-1.2-flash', label: 'Gemini Omni Flash 1.2', provider: 'Google', icon: logoGemini, goodFor: 'Google\'s replacement for Veo, on your Gemini key: text, start frame (+ end frame) and reference images (6 images in all), 3–15 s (10 s between two frames), native audio, 360p to 4K' },
    { id: 'grok-imagine-video', label: 'Grok Imagine (Text)', provider: 'xAI', icon: logoGrok, goodFor: 'Creative text-to-video generation' },
    { id: 'seedance-1.5-pro', label: 'Seedance 1.5 Pro', provider: 'Bytedance', icon: logoBytedance, goodFor: 'Fluid motion and dance choreography' },
    { id: 'seedance-2.0-fal', label: 'Seedance 2.0 I2V (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'Image-to-video with optional end frame and synced audio', badge: '⭐ Recommended' },
    { id: 'seedance-2.0-omni-fal', label: 'Seedance 2.0 Omni (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'Native multi-reference video with optional audio/video refs' },
    { id: 'seedance-2.5-i2v-fal', label: 'Seedance 2.5 I2V (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'Newest ByteDance model: 4-30s single shot, synced audio, up to 1080p', badge: '⭐ Recommended' },
    { id: 'seedance-2.5-omni-fal', label: 'Seedance 2.5 Omni (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'Up to 30 image refs plus video and audio cues, 4-30s' },
    { id: 'minimax-h3-reference-fal', label: 'MiniMax H3 Reference (FAL)', provider: 'FAL', goodFor: 'Hailuo 3 from up to 9 reference images (cast, location, props), no start frame needed; 768P native, up to 4K' },
    { id: 'seedance-2.5-t2v-fal', label: 'Seedance 2.5 T2V (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'Text-only shots with native audio, 4-30s' },
    { id: 'wan-2.2-i2v-fast', label: 'Wan 2.2 I2V Fast', provider: 'Bytedance', icon: logoBytedance, goodFor: 'Fast image-to-video at low cost', badge: '💰 Cheapest' },
    { id: 'wan-2.7-t2v-fal', label: 'WAN 2.7 (FAL) T2V', provider: 'FAL', icon: logoBytedance, goodFor: 'Cinematic text-to-video with optional driving audio' },
    { id: 'wan-2.7-i2v-fal', label: 'WAN 2.7 (FAL) I2V', provider: 'FAL', icon: logoBytedance, goodFor: 'High-quality image-to-video with optional end frame and audio', badge: '⭐ Recommended' },
    { id: 'pixverse-c1-reference-fal', label: 'PixVerse C1 Reference (FAL)', provider: 'FAL', goodFor: 'Named subject/background reference video generation' },
    { id: 'grok-imagine-i2v-fal', label: 'Grok Imagine (FAL) I2V', provider: 'FAL', icon: logoGrok, goodFor: 'Creative image-to-video via FAL' },
    { id: 'kling-v2.6-motion-control', label: 'Kling 2.6 Motion Control', provider: 'Bytedance', icon: logoBytedance, goodFor: 'Precise motion control with reference video' },
    { id: 'kling-v2.5-turbo-pro', label: 'Kling 2.6 Turbo Pro', provider: 'Bytedance', icon: logoBytedance, goodFor: 'Fast turbo video generation' },
    { id: 'kling-o3-pro-fal', label: 'Kling O3 Pro (FAL)', provider: 'FAL', icon: logoBytedance, goodFor: 'High quality with optional reference video' },
    { id: 'kling-v3-pro-i2v-fal', label: 'Kling v3 Pro (FAL) I2V', provider: 'FAL', icon: logoBytedance, goodFor: 'Top-tier image-to-video quality', badge: '⭐ Recommended' },
    { id: 'kling-v3-pro-t2v-fal', label: 'Kling v3 Pro (FAL) T2V', provider: 'FAL', icon: logoBytedance, goodFor: 'Top-tier text-to-video quality' },
    { id: 'aurora-fal', label: 'Creatify Aurora (FAL)', provider: 'FAL', goodFor: 'Voice-driven avatar video generation' },
    { id: 'ltx-2-fast', label: 'LTX 2 Fast', provider: 'Replicate', goodFor: 'Ultra-fast experimental video generation', badge: '⚡ Fast' },
    { id: 'ltx-2.3-fast', label: 'LTX 2.3 Fast', provider: 'Replicate', goodFor: 'Fast 2.3 generation with end-frame guidance', badge: '⚡ Fast' },
    { id: 'ltx-2.3-pro', label: 'LTX 2.3 Pro', provider: 'Replicate', goodFor: 'Higher quality multimodal generation with optional audio', badge: '⭐ Recommended' },
    { id: 'ltx-audio-to-video', label: 'LTX Audio-to-Video', provider: 'Replicate', goodFor: 'Drive shots from audio and optional key art' },
    { id: 'p-video', label: 'P-Video', provider: 'Replicate', goodFor: 'Flexible text/image/audio video generation with draft mode' },
    ...FAL_VIDEO_CATALOG.map((entry) => ({ id: entry.id as FilmingVideoModel, label: entry.label, provider: 'FAL', goodFor: entry.goodFor, badge: entry.badge })),
    { id: 'higgsfield-dop-lite' as FilmingVideoModel, label: DOP_ENTRY.label, provider: 'Higgsfield', goodFor: DOP_ENTRY.goodFor },
    { id: 'magi-2', label: 'MAGI-2 1080p · $0.08/s (Sand AI / WaveSpeed)', provider: 'Sand AI', goodFor: 'Start frame (+ end frame) or the shot\'s motion reference (e.g. a clay or previs render); 4–30 s with audio; $0.08 per second' },
    ...RUNWAY_MODEL_OPTIONS.map((option) => ({ id: option.id as FilmingVideoModel, label: option.label, provider: 'Runway', goodFor: `Your Runway key; ${option.hint}` })),
];

// Settings → Models lists it
/** Filming models with their own branch in renderVideoAttempt (checked before the FAL catalog). */
export const FILMING_MODELS_WITH_OWN_REQUEST = new Set<string>([
    'grok-imagine-video', 'grok-imagine-i2v-fal', 'ltx-audio-to-video', 'wan-2.7-t2v-fal', 'kling-v3-pro-t2v-fal', 'seedance-1.5-pro', 'seedance-2.0-fal',
    'seedance-2.0-omni-fal', 'seedance-2.5-i2v-fal', 'minimax-h3-reference-fal', 'seedance-2.5-omni-fal', 'seedance-2.5-t2v-fal',
    'pixverse-c1-reference-fal', 'wan-2.2-i2v-fast', 'wan-2.7-i2v-fal', 'ltx-2.3-fast', 'ltx-2.3-pro', 'p-video',
    'kling-v2.6-motion-control', 'kling-v2.5-turbo-pro', 'kling-o3-pro-fal', 'kling-v3-pro-i2v-fal', 'magi-2', 'aurora-fal',
    'gemini-omni-1.2-flash',
]);

export const STORYBOARD_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS = 3;

export const FILMING_CONTINUITY_AUTO_REFINE_MAX_ATTEMPTS = 3;

export const resolveModelAspectRatio = (ratio: AspectRatioOption): ModelAspectRatio => (
    isCinemascopeRatio(ratio) ? '16:9' : (ratio as ModelAspectRatio)
);

// Settings → Models lists them.
registerModelList('Character sheet', 'image', SHEET_MODEL_OPTIONS);
registerModelList('Clay figures', 'image', CLAY_MODEL_OPTIONS);
registerModelList('Outfits', 'image', OUTFIT_MODEL_OPTIONS);
registerModelList('Angles', 'image', ANGLE_MODEL_OPTIONS);
registerModelList('Concept & Storyboard', 'image', REFERENCE_MODEL_OPTIONS);
registerModelList('Marketing', 'image', MARKETING_PICKER_OPTIONS);
registerModelList('Filming', 'video', FILMING_VIDEO_MODEL_OPTIONS);

import type { AngleMetadata, AnglePresetSelection, GarmentCategory, ReferenceItem } from '../../types';
import type { AspectRatioOption, CameraPreset, LensPreset } from '../types.ts';
import camArriAlexa35 from '../../assets/cameras/arri-alexa35.png';
import camRedVraptor from '../../assets/cameras/red-vraptor.png';
import camSonyVenice2 from '../../assets/cameras/sony-venice2.png';
import camBlackmagic6k from '../../assets/cameras/blackmagic-6k.png';
import camFilm35mm from '../../assets/cameras/film-35mm.png';
import camFilm16mm from '../../assets/cameras/film-16mm.png';
import camImax70mm from '../../assets/cameras/imax-70mm.png';
import camIphone15 from '../../assets/cameras/iphone-15.png';
import lens14mm from '../../assets/lenses/14mm.png';
import lens24mm from '../../assets/lenses/24mm.png';
import lens35mm from '../../assets/lenses/35mm.png';
import lens50mm from '../../assets/lenses/50mm.png';
import lens85mm from '../../assets/lenses/85mm.png';
import lens135mm from '../../assets/lenses/135mm.png';
import lensAnamorphic40 from '../../assets/lenses/anamorphic-40.png';
import lensTiltShift45 from '../../assets/lenses/tilt-shift-45.png';
import lensProbe24 from '../../assets/lenses/probe-24.png';
import lensVintage58 from '../../assets/lenses/vintage-58.png';

export const CAMERA_PRESETS: CameraPreset[] = [
    { id: 'auto', label: 'Auto (No Camera Hint)', prompt: '' },
    { id: 'arri-alexa35', label: 'ARRI Alexa 35', prompt: 'shot on ARRI Alexa 35, cinematic digital, high dynamic range', image: camArriAlexa35 },
    { id: 'red-vraptor', label: 'RED V-Raptor 8K', prompt: 'shot on RED V-Raptor 8K, ultra-detailed, crisp', image: camRedVraptor },
    { id: 'sony-venice2', label: 'Sony Venice 2', prompt: 'shot on Sony Venice 2, rich cinematic color', image: camSonyVenice2 },
    { id: 'blackmagic-6k', label: 'Blackmagic 6K', prompt: 'shot on Blackmagic 6K, filmic, Super 35', image: camBlackmagic6k },
    { id: 'film-35mm', label: '35mm Film', prompt: 'shot on 35mm film, subtle grain, halation', image: camFilm35mm },
    { id: 'film-16mm', label: '16mm Film', prompt: 'shot on 16mm film, visible grain, organic texture', image: camFilm16mm },
    { id: 'imax-70mm', label: 'IMAX 70mm', prompt: 'shot on IMAX 70mm, large format, ultra clean detail', image: camImax70mm },
    { id: 'iphone-15', label: 'iPhone 15 Pro', prompt: 'shot on iPhone 15 Pro, handheld, modern mobile look', image: camIphone15 },
];

export const LENS_PRESETS: LensPreset[] = [
    { id: 'auto', label: 'Auto (No Lens Hint)', prompt: '' },
    { id: '14mm', label: '14mm Ultra Wide', prompt: '14mm ultra-wide lens, dramatic perspective', image: lens14mm },
    { id: '24mm', label: '24mm Wide', prompt: '24mm wide lens, expansive field of view', image: lens24mm },
    { id: '35mm', label: '35mm', prompt: '35mm lens, natural perspective', image: lens35mm },
    { id: '50mm', label: '50mm', prompt: '50mm standard lens, balanced framing', image: lens50mm },
    { id: '85mm', label: '85mm Portrait', prompt: '85mm portrait lens, soft background separation', image: lens85mm },
    { id: '135mm', label: '135mm Telephoto', prompt: '135mm telephoto lens, compressed perspective', image: lens135mm },
    {
        id: 'anamorphic-40',
        label: '40mm Anamorphic 2x',
        prompt: '40mm anamorphic lens, oval bokeh, cinematic flares',
        aspectRatioOverride: '2.39:1',
        aspectRatioHint: 'cinemascope 2.39:1, anamorphic de-squeezed, widescreen framing',
        image: lensAnamorphic40
    },
    { id: 'tilt-shift-45', label: '45mm Tilt-Shift', prompt: '45mm tilt-shift lens, selective focus', image: lensTiltShift45 },
    { id: 'probe-24', label: '24mm Probe Macro', prompt: '24mm probe lens, macro close-up, deep focus', image: lensProbe24 },
    { id: 'vintage-58', label: '58mm Vintage', prompt: '58mm vintage lens, swirly bokeh, dreamy highlights', image: lensVintage58 },
];

export type AnglePreset = AnglePresetSelection;

export const STORYBOARD_ANGLE_PRESETS: AnglePreset[] = [
    { id: 'front', label: 'Front', yaw: 0, pitch: 0 },
    { id: 'side', label: 'Side', yaw: 90, pitch: 0 },
    { id: 'back', label: 'Back', yaw: 180, pitch: 0 },
    { id: 'top', label: 'Top', yaw: 0, pitch: 45 },
];

export const CHARACTER_ANGLE_PRESETS: AnglePreset[] = [
    { id: 'front', label: 'Front', yaw: 0, pitch: 0 },
    { id: 'three-quarter-left', label: '3/4 Left', yaw: -45, pitch: 0 },
    { id: 'three-quarter-right', label: '3/4 Right', yaw: 45, pitch: 0 },
    { id: 'left', label: 'Left Side', yaw: -90, pitch: 0 },
    { id: 'right', label: 'Right Side', yaw: 90, pitch: 0 },
    { id: 'back', label: 'Back', yaw: 180, pitch: 0 },
    { id: 'face-closeup', label: 'Face Close-Up', yaw: 0, pitch: 5 },
    { id: 'top', label: 'Top', yaw: 0, pitch: 45 },
    { id: 'low', label: 'Low Angle', yaw: 0, pitch: -20 },
];

export const DEFAULT_CHARACTER_ANGLE_IDS = new Set(['left', 'right', 'back', 'face-closeup']);

export const ENVIRONMENT_COVERAGE_PRESETS: Array<{
id: string;
label: string;
yaw?: number;
pitch?: number;
prompt: string;
}> = [
    { id: 'env-master-wide', label: 'Master Wide', yaw: 0, pitch: 0, prompt: 'master wide overview of the full environment layout' },
    { id: 'env-left-wide', label: 'Left Wide', yaw: -90, pitch: 0, prompt: 'left-side wide view, show left zone architecture and circulation' },
    { id: 'env-right-wide', label: 'Right Wide', yaw: 90, pitch: 0, prompt: 'right-side wide view, show right zone architecture and circulation' },
    { id: 'env-reverse-wide', label: 'Reverse Wide', yaw: 180, pitch: 0, prompt: 'reverse wide view from opposite direction, reveal depth and rear zones' },
    { id: 'env-top-overview', label: 'Top Overview', yaw: 0, pitch: 40, prompt: 'high angle top overview to read spatial organization and pathways' },
];

export const ENVIRONMENT_ZONE_SUGGESTIONS = [
    'bar counter',
    'seating area',
    'window area',
    'entrance area',
    'service counter',
    'back room',
    'stage area',
    'stair or hallway',
];

export const buildAngleMetaFromUrls = (urls: string[]): AngleMetadata[] =>
urls.filter(Boolean).map((url, index) => ({
    id: `angle-${index}`,
    url,
    label: `Angle ${index + 1}`,
}));

export const buildAngleMetaFromPresets = (angles: AnglePreset[], urls: string[]): AngleMetadata[] =>
angles.flatMap((angle, index) => {
    const url = urls[index];
    if (!url) return [];
    return [{
        id: angle.id,
        angleId: angle.id,
        label: angle.label,
        yaw: angle.yaw,
        pitch: angle.pitch,
        url,
    }];
});

export const getReferenceAngleMeta = (reference: ReferenceItem): AngleMetadata[] => {
    if (reference.multiAngleMeta && reference.multiAngleMeta.length > 0) {
        return reference.multiAngleMeta.filter((meta) => Boolean(meta.url));
    }
    const urls = (reference.multiAngleUrls || []).filter(Boolean);
    if (urls.length === 0) return [];
    return buildAngleMetaFromUrls(urls);
};

export const CAMERA_MOVEMENT_PRESETS = [
    { id: 'none', label: 'No Movement', prompt: '' },
    { id: 'zoom-in', label: 'Zoom In', prompt: 'slow zoom in' },
    { id: 'zoom-out', label: 'Zoom Out', prompt: 'slow zoom out' },
    { id: 'pan-left', label: 'Pan Left', prompt: 'smooth pan left' },
    { id: 'pan-right', label: 'Pan Right', prompt: 'smooth pan right' },
    { id: 'pan-up', label: 'Pan Up', prompt: 'smooth pan up' },
    { id: 'pan-down', label: 'Pan Down', prompt: 'smooth pan down' },
    { id: 'tilt-up', label: 'Tilt Up', prompt: 'gentle tilt up' },
    { id: 'tilt-down', label: 'Tilt Down', prompt: 'gentle tilt down' },
    { id: 'dolly-in', label: 'Dolly In', prompt: 'slow dolly in' },
    { id: 'dolly-out', label: 'Dolly Out', prompt: 'slow dolly out' },
    { id: 'truck-left', label: 'Truck Left', prompt: 'camera truck left' },
    { id: 'truck-right', label: 'Truck Right', prompt: 'camera truck right' },
    { id: 'orbit', label: 'Orbit', prompt: 'slow orbital move around subject' },
    { id: 'handheld', label: 'Handheld', prompt: 'handheld camera, subtle micro jitters' },
    { id: 'camera-shake', label: 'Camera Shake', prompt: 'noticeable camera shake, impact vibration' },
];

export type PosePreset = {
    id: string;
    label: string;
    joints: Record<string, { x: number; y: number }>;
    links: Array<[string, string]>;
};

export const POSE_PRESETS: PosePreset[] = [
    {
        id: 'hero-stand',
        label: 'Hero Stand',
        joints: {
            head: { x: 0.5, y: 0.16 },
            neck: { x: 0.5, y: 0.26 },
            hip: { x: 0.5, y: 0.52 },
            lShoulder: { x: 0.42, y: 0.3 },
            rShoulder: { x: 0.58, y: 0.3 },
            lElbow: { x: 0.36, y: 0.42 },
            rElbow: { x: 0.64, y: 0.42 },
            lWrist: { x: 0.32, y: 0.55 },
            rWrist: { x: 0.68, y: 0.55 },
            lKnee: { x: 0.45, y: 0.72 },
            rKnee: { x: 0.55, y: 0.72 },
            lAnkle: { x: 0.43, y: 0.92 },
            rAnkle: { x: 0.57, y: 0.92 },
        },
        links: [
            ['head', 'neck'],
            ['neck', 'lShoulder'],
            ['neck', 'rShoulder'],
            ['lShoulder', 'lElbow'],
            ['lElbow', 'lWrist'],
            ['rShoulder', 'rElbow'],
            ['rElbow', 'rWrist'],
            ['neck', 'hip'],
            ['hip', 'lKnee'],
            ['hip', 'rKnee'],
            ['lKnee', 'lAnkle'],
            ['rKnee', 'rAnkle'],
        ],
    },
    {
        id: 'walk-cycle',
        label: 'Walk Cycle',
        joints: {
            head: { x: 0.5, y: 0.18 },
            neck: { x: 0.5, y: 0.28 },
            hip: { x: 0.5, y: 0.54 },
            lShoulder: { x: 0.42, y: 0.32 },
            rShoulder: { x: 0.58, y: 0.32 },
            lElbow: { x: 0.36, y: 0.46 },
            rElbow: { x: 0.66, y: 0.42 },
            lWrist: { x: 0.32, y: 0.6 },
            rWrist: { x: 0.7, y: 0.52 },
            lKnee: { x: 0.42, y: 0.7 },
            rKnee: { x: 0.6, y: 0.64 },
            lAnkle: { x: 0.34, y: 0.9 },
            rAnkle: { x: 0.66, y: 0.85 },
        },
        links: [
            ['head', 'neck'],
            ['neck', 'lShoulder'],
            ['neck', 'rShoulder'],
            ['lShoulder', 'lElbow'],
            ['lElbow', 'lWrist'],
            ['rShoulder', 'rElbow'],
            ['rElbow', 'rWrist'],
            ['neck', 'hip'],
            ['hip', 'lKnee'],
            ['hip', 'rKnee'],
            ['lKnee', 'lAnkle'],
            ['rKnee', 'rAnkle'],
        ],
    },
    {
        id: 'seated',
        label: 'Seated',
        joints: {
            head: { x: 0.5, y: 0.22 },
            neck: { x: 0.5, y: 0.32 },
            hip: { x: 0.5, y: 0.6 },
            lShoulder: { x: 0.42, y: 0.36 },
            rShoulder: { x: 0.58, y: 0.36 },
            lElbow: { x: 0.36, y: 0.5 },
            rElbow: { x: 0.64, y: 0.5 },
            lWrist: { x: 0.34, y: 0.64 },
            rWrist: { x: 0.66, y: 0.64 },
            lKnee: { x: 0.42, y: 0.72 },
            rKnee: { x: 0.58, y: 0.72 },
            lAnkle: { x: 0.52, y: 0.86 },
            rAnkle: { x: 0.66, y: 0.86 },
        },
        links: [
            ['head', 'neck'],
            ['neck', 'lShoulder'],
            ['neck', 'rShoulder'],
            ['lShoulder', 'lElbow'],
            ['lElbow', 'lWrist'],
            ['rShoulder', 'rElbow'],
            ['rElbow', 'rWrist'],
            ['neck', 'hip'],
            ['hip', 'lKnee'],
            ['hip', 'rKnee'],
            ['lKnee', 'lAnkle'],
            ['rKnee', 'rAnkle'],
        ],
    },
];

export const CHARACTER_BACKGROUND_OPTIONS = [
    { value: 'auto', label: 'Auto', prompt: '' },
    { value: 'white', label: 'White Studio', prompt: 'clean white studio background, seamless backdrop' },
    { value: 'black', label: 'Black Studio', prompt: 'deep black studio background, low spill' },
    { value: 'green', label: 'Green Screen', prompt: 'green screen background, chroma key' },
    { value: 'natural', label: 'Natural Environment', prompt: 'natural background that matches the scene environment' },
];

export const CHARACTER_PERSPECTIVE_OPTIONS = [
    { value: 'auto', label: 'Auto', prompt: '' },
    { value: 'close_up', label: 'Close-up (Face)', prompt: 'tight close-up portrait of face' },
    { value: 'full_body', label: 'Full Body', prompt: 'full body shot, head to toe framing' },
    { value: 'side', label: 'Side Shot', prompt: 'side angle view, 3/4 profile' },
    { value: 'profile_full', label: 'Profile Full Body', prompt: 'full body profile shot' },
    { value: 'back', label: 'Back Shot', prompt: 'back view, rear angle' },
];

export const ENVIRONMENT_TIME_OPTIONS = [
    { value: 'auto', label: 'Auto', prompt: '' },
    { value: 'day', label: 'Day', prompt: 'daytime lighting, sun overhead' },
    { value: 'night', label: 'Night', prompt: 'nighttime lighting, moody shadows' },
    { value: 'sunset', label: 'Sunset', prompt: 'golden hour sunset light' },
    { value: 'sunrise', label: 'Sunrise', prompt: 'soft sunrise light' },
];

export const ASPECT_RATIO_OPTIONS: Array<{ value: AspectRatioOption; label: string; icon: { w: number; h: number } }> = [
    { value: '16:9', label: '16:9', icon: { w: 22, h: 12 } },
    { value: '9:16', label: '9:16', icon: { w: 10, h: 18 } },
    { value: '4:3', label: '4:3', icon: { w: 18, h: 14 } },
    { value: '3:4', label: '3:4', icon: { w: 14, h: 18 } },
    { value: '1:1', label: '1:1', icon: { w: 14, h: 14 } },
    { value: '21:9', label: '21:9', icon: { w: 24, h: 10 } },
    { value: '2.39:1', label: '2.39', icon: { w: 24, h: 10 } },
    { value: '235:100', label: '235:100', icon: { w: 24, h: 10 } },
    { value: '239:100', label: '239:100', icon: { w: 24, h: 10 } },
];

export const CONTEXT_TAG_OPTIONS = [
    { value: 'lighting', label: 'Lighting' },
    { value: 'wardrobe', label: 'Wardrobe' },
    { value: 'props', label: 'Props' },
    { value: 'other', label: 'Other' },
];

export const GARMENT_CATEGORY_OPTIONS: Array<{ value: GarmentCategory; label: string; hint: string }> = [
    { value: 'top', label: 'Top', hint: 'shirt, blouse, hoodie, sweater' },
    { value: 'bottom', label: 'Bottom', hint: 'pants, skirt, shorts' },
    { value: 'shoes', label: 'Shoes', hint: 'sneakers, boots, heels' },
    { value: 'outerwear', label: 'Outerwear', hint: 'jacket, coat, blazer' },
    { value: 'accessory', label: 'Accessory', hint: 'bag, belt, jewelry' },
    { value: 'headwear', label: 'Headwear', hint: 'hat, cap, scarf' },
];

export const getGarmentCategoryLabel = (category: GarmentCategory) =>
GARMENT_CATEGORY_OPTIONS.find((option) => option.value === category)?.label || category;

export const getOptionPrompt = (options: { value: string; prompt: string }[], value?: string) => {
    return options.find(option => option.value === value)?.prompt || '';
};

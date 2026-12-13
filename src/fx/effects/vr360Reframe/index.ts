import type { FxDefinition, FxParamValues } from '../../types.ts';
import { vrUniforms } from '../../../vr/glsl.ts';
import {
  DEFAULT_REFRAME,
  VR_EYES,
  VR_OUTPUT_ASPECTS,
  VR_PROJECTIONS,
  VR_STEREO_LAYOUTS,
  type VrEye,
  type VrProjection,
  type VrReframeSettings,
  type VrStereoLayout,
} from '../../../vr/sphere.ts';
import { VR360_REFRAME_FRAGMENT } from './shader.ts';

export const VR360_REFRAME_ID = 'avpe.vr360-reframe';

const num = (values: FxParamValues, id: keyof VrReframeSettings) => {
  const v = Number(values[id]);
  return Number.isFinite(v) ? v : (DEFAULT_REFRAME[id] as number);
};
const pick = <T extends number>(values: FxParamValues, id: keyof VrReframeSettings, count: number) =>
  Math.min(count - 1, Math.max(0, Math.round(num(values, id)))) as T;

/** Effect params → reframe settings (shared with the viewer and the MCP tools). */
export function reframeSettings(values: FxParamValues): VrReframeSettings {
  return {
    yaw: num(values, 'yaw'),
    pitch: num(values, 'pitch'),
    roll: num(values, 'roll'),
    fov: num(values, 'fov'),
    projection: pick<VrProjection>(values, 'projection', VR_PROJECTIONS.length),
    stereoLayout: pick<VrStereoLayout>(values, 'stereoLayout', VR_STEREO_LAYOUTS.length),
    eye: pick<VrEye>(values, 'eye', VR_EYES.length),
    outputAspect: pick<number>(values, 'outputAspect', VR_OUTPUT_ASPECTS.length),
    horizonTilt: num(values, 'horizonTilt'),
    horizonRoll: num(values, 'horizonRoll'),
  };
}

export const VR360_REFRAME: FxDefinition = {
  id: VR360_REFRAME_ID,
  name: '360° Reframe',
  vendor: 'AI Video Production Editor',
  version: '1.0.0',
  category: 'vr',
  description:
    'Virtual camera inside 360° equirectangular footage: yaw, pitch, roll and field of view (all keyframeable) give a flat 16:9 / 21:9 shot; also fisheye, little planet and sphere rotation, stereo top/bottom or side-by-side eye selection and horizon correction for tilted 360° cameras. Open the 360° viewer to aim with the mouse.',
  groups: [
    { id: 'view', label: 'View direction' },
    { id: 'lens', label: 'Projection' },
    { id: 'source', label: 'Source', collapsed: true },
  ],
  params: [
    { id: 'yaw', label: 'Yaw (left/right)', type: 'float', default: 0, min: -720, max: 720, displayMin: -180, displayMax: 180, step: 0.1, unit: '°', group: 'view', hint: 'Turns the view to the right (positive) or left.' },
    { id: 'pitch', label: 'Pitch (up/down)', type: 'float', default: 0, min: -90, max: 90, step: 0.1, unit: '°', group: 'view', hint: 'Looks up (positive) or down.' },
    { id: 'roll', label: 'Roll', type: 'float', default: 0, min: -180, max: 180, step: 0.1, unit: '°', group: 'view', hint: 'Tilts the camera around the view axis.' },
    { id: 'fov', label: 'Field of view (FOV)', type: 'float', default: 90, min: 1, max: 360, displayMin: 20, displayMax: 170, step: 0.1, unit: '°', group: 'view', hint: 'Horizontal field of view. Little planet and fisheye take up to 360°.' },
    { id: 'projection', label: 'Projection', type: 'choice', default: 0, options: [...VR_PROJECTIONS], group: 'lens', hint: 'Rectilinear = normal lens. Equirectangular only rotates the sphere (for 360° export).' },
    { id: 'outputAspect', label: 'Output format', type: 'choice', default: 0, options: [...VR_OUTPUT_ASPECTS], group: 'lens', hint: 'Frame fills the whole image. A fixed format adds black bars.' },
    { id: 'stereoLayout', label: 'Stereo-Layout', type: 'choice', default: 0, options: [...VR_STEREO_LAYOUTS], group: 'source', hint: 'Top/bottom: left eye on top.' },
    { id: 'eye', label: 'Eye', type: 'choice', default: 0, options: [...VR_EYES], group: 'source' },
    { id: 'horizonTilt', label: 'Horizon tilt', type: 'float', default: 0, min: -90, max: 90, step: 0.1, unit: '°', group: 'source', hint: 'Corrects a 360° camera tilted forward or backward.' },
    { id: 'horizonRoll', label: 'Horizon roll', type: 'float', default: 0, min: -90, max: 90, step: 0.1, unit: '°', group: 'source', hint: 'Corrects a 360° camera tilted sideways.' },
  ],
  presets: [
    { id: 'flat-16x9', name: 'Flat 16:9, 90°', values: { projection: 0, fov: 90, outputAspect: 0 } },
    { id: 'scope-239', name: 'Scope 2.39:1, 100°', values: { projection: 0, fov: 100, outputAspect: 3 } },
    { id: 'vertical-9x16', name: 'Vertical 9:16, 70°', values: { projection: 0, fov: 70, outputAspect: 4 } },
    { id: 'little-planet', name: 'Little Planet', values: { projection: 2, pitch: -90, fov: 300 } },
    { id: 'fisheye-180', name: 'Fisheye 180°', values: { projection: 1, fov: 180, outputAspect: 5 } },
    { id: 'rotate-sphere', name: 'Rotate sphere (stays 360°)', values: { projection: 3 } },
  ],
  passes: [
    {
      id: 'reframe',
      fragment: VR360_REFRAME_FRAGMENT,
      uniforms: (values, frame) => {
        const settings = reframeSettings(values);
        return { ...vrUniforms(settings, frame.width, frame.height), c_layout: settings.stereoLayout, c_eye: settings.eye };
      },
    },
  ],
};

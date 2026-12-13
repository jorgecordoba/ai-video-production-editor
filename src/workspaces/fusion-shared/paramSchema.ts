/**
 * Inspector schema for the built-in node params (compModel NODE_DEFAULTS).
 * Fusion inspector and Nuke properties bin render the same controls from it.
 * Labels are UI text; keys are the stored param ids.
 */
import type { CompNodeType } from './compModel.ts';

export type ParamControl =
  | { key: string; label: string; kind: 'number'; min: number; max: number; step: number; keyframable: boolean; unit?: string }
  | { key: string; label: string; kind: 'color' }
  | { key: string; label: string; kind: 'text'; multiline?: boolean }
  | { key: string; label: string; kind: 'select'; options: { value: string; label: string }[] }
  | { key: string; label: string; kind: 'bool' };

const n = (key: string, label: string, min: number, max: number, step: number, unit?: string): ParamControl => ({ key, label, kind: 'number', min, max, step, keyframable: true, unit });

export const BLEND_OPTIONS = [
  { value: 'normal', label: 'Normal' },
  { value: 'screen', label: 'Screen' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'soft-light', label: 'Soft light' },
  { value: 'add', label: 'Add' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'darken', label: 'Darken' },
  { value: 'difference', label: 'Difference' },
];

export const FONT_OPTIONS = ['Inter', 'Helvetica', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'IBM Plex Mono'].map((font) => ({ value: font, label: font }));

export const FONT3D_OPTIONS = [
  { value: 'helvetiker_bold', label: 'Helvetiker Bold' },
  { value: 'helvetiker_regular', label: 'Helvetiker' },
  { value: 'optimer_bold', label: 'Optimer Bold' },
  { value: 'optimer_regular', label: 'Optimer' },
  { value: 'gentilis_bold', label: 'Gentilis Bold' },
  { value: 'gentilis_regular', label: 'Gentilis' },
];

const TRANSFORM3D: ParamControl[] = [
  n('px', 'Position X', -1000, 1000, 0.01),
  n('py', 'Position Y', -1000, 1000, 0.01),
  n('pz', 'Position Z', -1000, 1000, 0.01),
  n('rx', 'Rotation X', -720, 720, 0.1, '°'),
  n('ry', 'Rotation Y', -720, 720, 0.1, '°'),
  n('rz', 'Rotation Z', -720, 720, 0.1, '°'),
  n('scale', 'Scale', 0, 100, 0.01),
];

export const PARAM_SCHEMA: Record<CompNodeType, ParamControl[]> = {
  media: [n('opacity', 'Opacity', 0, 1, 0.01)],
  solid: [{ key: 'color', label: 'Color', kind: 'color' }, n('opacity', 'Opacity', 0, 1, 0.01)],
  text: [
    { key: 'text', label: 'Text', kind: 'text', multiline: true },
    { key: 'font', label: 'Font', kind: 'select', options: FONT_OPTIONS },
    n('size', 'Size', 4, 600, 1, 'px'),
    { key: 'color', label: 'Color', kind: 'color' },
    n('opacity', 'Opacity', 0, 1, 0.01),
  ],
  transform: [
    n('x', 'Position X', -4000, 4000, 1, 'px'),
    n('y', 'Position Y', -4000, 4000, 1, 'px'),
    n('scale', 'Size', 0, 10, 0.01),
    n('rotation', 'Rotation', -720, 720, 0.1, '°'),
    n('anchorX', 'Anchor point X', -4000, 4000, 1, 'px'),
    n('anchorY', 'Anchor point Y', -4000, 4000, 1, 'px'),
    n('opacity', 'Opacity', 0, 1, 0.01),
  ],
  merge: [{ key: 'blend', label: 'Blend mode', kind: 'select', options: BLEND_OPTIONS }, n('opacity', 'Opacity (mix)', 0, 1, 0.01)],
  fx: [],
  mask: [
    {
      key: 'shape',
      label: 'Shape',
      kind: 'select',
      options: [
        { value: 'ellipse', label: 'Ellipse' },
        { value: 'rectangle', label: 'Rectangle' },
      ],
    },
    n('cx', 'Center X', -1, 2, 0.001),
    n('cy', 'Center Y', -1, 2, 0.001),
    n('w', 'Width', 0, 3, 0.001),
    n('h', 'Height', 0, 3, 0.001),
    n('feather', 'Feather', 0, 0.5, 0.001),
    { key: 'invert', label: 'Invert', kind: 'bool' },
  ],
  output: [],
  text3d: [
    { key: 'text', label: 'Text', kind: 'text', multiline: true },
    { key: 'font', label: 'Font (built-in)', kind: 'select', options: FONT3D_OPTIONS },
    { key: 'fontFile', label: 'Font file (.ttf/.otf, path)', kind: 'text' },
    n('size', 'Size', 0.01, 20, 0.01),
    n('extrude', 'Extrusion (depth)', 0, 5, 0.005),
    n('bevel', 'Bevel', 0, 0.5, 0.001),
    n('bevelSegments', 'Bevel segments', 1, 12, 1),
    n('curveSegments', 'Curve segments', 1, 48, 1),
    n('letterSpacing', 'Letter spacing', -0.5, 2, 0.005),
    { key: 'color', label: 'Color', kind: 'color' },
    n('metalness', 'Metalness', 0, 1, 0.01),
    n('roughness', 'Roughness', 0, 1, 0.01),
    { key: 'emissive', label: 'Emissive color', kind: 'color' },
    n('emissiveIntensity', 'Emissive intensity', 0, 20, 0.01),
    ...TRANSFORM3D,
    n('opacity', 'Opacity', 0, 1, 0.01),
  ],
  card3d: [n('width', 'Width (units)', 0.01, 100, 0.01), ...TRANSFORM3D, n('opacity', 'Opacity', 0, 1, 0.01), { key: 'unlit', label: 'Unlit (image 1:1)', kind: 'bool' }],
  camera3d: [
    n('px', 'Position X', -1000, 1000, 0.01),
    n('py', 'Position Y', -1000, 1000, 0.01),
    n('pz', 'Position Z', -1000, 1000, 0.01),
    n('rx', 'Tilt', -180, 180, 0.1, '°'),
    n('ry', 'Pan', -180, 180, 0.1, '°'),
    n('rz', 'Roll', -180, 180, 0.1, '°'),
    n('fov', 'Vertical field of view', 1, 170, 0.1, '°'),
    n('near', 'Near Clip', 0.001, 100, 0.001),
    n('far', 'Far Clip', 1, 100000, 1),
  ],
  depth: [
    {
      key: 'engine',
      label: 'Method',
      kind: 'select',
      options: [
        { value: 'depth-anything-v2-small', label: 'Depth Anything V2 Small (local)' },
        { value: 'gradient', label: 'Gradient (no model)' },
      ],
    },
    {
      key: 'mode',
      label: 'Computation',
      kind: 'select',
      options: [
        { value: 'frame', label: 'Every frame' },
        { value: 'still', label: 'Once (static camera)' },
      ],
    },
    { key: 'resolution', label: 'Resolution', kind: 'select', options: [{ value: '364', label: '364' }, { value: '518', label: '518 (default)' }, { value: '756', label: '756' }, { value: '1036', label: '1036' }] },
    { key: 'invert', label: 'Invert', kind: 'bool' },
    n('blur', 'Blur', 0, 50, 0.1, 'px'),
  ],
  render3d: [
    {
      key: 'output',
      label: 'Output',
      kind: 'select',
      options: [
        { value: 'comp', label: 'Composite (plate + 3D)' },
        { value: 'objects', label: '3D objects only (with holdout)' },
        { value: 'depth', label: 'Depth (check)' },
        { value: 'plate', label: 'Plate only' },
      ],
    },
    {
      key: 'plateMode',
      label: 'Plate',
      kind: 'select',
      options: [
        { value: 'screen', label: 'Screen (fixed)' },
        { value: 'displaced', label: 'Depth displacement (parallax)' },
        { value: 'points', label: 'Point cloud' },
      ],
    },
    { key: 'occlusion', label: 'Depth occlusion', kind: 'bool' },
    {
      key: 'depthEncoding',
      label: 'Depth encoding',
      kind: 'select',
      options: [
        { value: 'disparity', label: 'Disparity (Depth Anything, white = near)' },
        { value: 'linear', label: 'Linear (Z pass, white = near)' },
      ],
    },
    n('depthNear', 'Depth near (units)', 0.01, 1000, 0.01),
    n('depthFar', 'Depth far (units)', 0.1, 100000, 0.1),
    n('softness', 'Edge softness', 0, 10, 0.01),
    n('meshDetail', 'Mesh resolution', 16, 1024, 1),
    n('pointSize', 'Point size', 0.5, 32, 0.1, 'px'),
    n('keyIntensity', 'Key light', 0, 20, 0.01),
    n('keyAzimuth', 'Light direction', -180, 180, 0.5, '°'),
    n('keyElevation', 'Light elevation', -90, 90, 0.5, '°'),
    { key: 'keyColor', label: 'Light color', kind: 'color' },
    n('ambient', 'Ambient light', 0, 5, 0.01),
    n('rimIntensity', 'Rim light', 0, 20, 0.01),
  ],
  // nk nodes render their knobs from the op registry (nk/registry.ts).
  nk: [],
};

export const clampNumber = (value: number, min: number, max: number) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min);

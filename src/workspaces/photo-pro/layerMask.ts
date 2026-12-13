/**
 * Layer masks (non-destructive, as in Photoshop): canvas operations.
 *
 * A layer mask is a canvas at layer size (layer-local, the layer's x/y),
 * white on transparent like the selection masks: alpha = visibility. The
 * selection is in document coordinates; here it is moved into layer space.
 * All functions return new canvases (copy-on-write).
 */
import { ctx2d, featherMask, fullMask, invertMask, makeCanvas } from './canvasOps.ts';
import { morphMask } from './selectionOps.ts';

/** Layer mask commands (Layers panel, menu, MCP photo_layer_mask). */
export const LAYER_MASK_ACTIONS = [
  'add', 'from_selection', 'add_selection', 'subtract_selection', 'intersect_selection',
  'reveal_all', 'hide_all', 'invert', 'grow', 'feather', 'enable', 'disable', 'toggle', 'apply', 'delete',
  'describe',
] as const;
export type LayerMaskAction = typeof LAYER_MASK_ACTIONS[number];

/** History label of a mask command. */
export function layerMaskLabel(action: LayerMaskAction, amount = 0) {
  switch (action) {
    case 'add': return 'Add layer mask';
    case 'from_selection': return 'Layer mask from selection';
    case 'add_selection': return 'Add selection to layer mask';
    case 'subtract_selection': return 'Subtract selection from layer mask';
    case 'intersect_selection': return 'Intersect layer mask with selection';
    case 'reveal_all': return 'Layer mask: reveal all';
    case 'hide_all': return 'Layer mask: hide all';
    case 'invert': return 'Invert layer mask';
    case 'grow': return amount < 0 ? 'Shrink layer mask' : 'Grow layer mask';
    case 'feather': return 'Feather layer mask';
    case 'enable': return 'Enable layer mask';
    case 'disable': return 'Disable layer mask';
    case 'toggle': return 'Toggle layer mask';
    case 'apply': return 'Apply layer mask';
    case 'delete': return 'Delete layer mask';
    case 'describe': return 'Check layer mask';
    default: return 'Layer mask';
  }
}

/** Which selection combine a command needs (null = none). */
export const selectionCombineFor = (action: LayerMaskAction): MaskCombine | null =>
  action === 'from_selection' ? 'replace'
    : action === 'add_selection' ? 'add'
      : action === 'subtract_selection' ? 'subtract'
        : action === 'intersect_selection' ? 'intersect'
          : null;

/**
 * Grow (> 0) or shrink (< 0) the mask by `amount` px – shows a fill larger or
 * smaller after the fact.
 */
export function growLayerMask(mask: HTMLCanvasElement, amount: number) {
  const r = Math.max(-200, Math.min(200, Math.round(amount)));
  if (!r) return cloneSized(mask, mask.width, mask.height);
  const data = ctx2d(mask, true).getImageData(0, 0, mask.width, mask.height);
  const alpha = new Uint8ClampedArray(mask.width * mask.height);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = data.data[i * 4 + 3];
  const next = morphMask(alpha, mask.width, mask.height, r);
  for (let i = 0; i < next.length; i += 1) {
    data.data[i * 4] = 255; data.data[i * 4 + 1] = 255; data.data[i * 4 + 2] = 255; data.data[i * 4 + 3] = next[i];
  }
  const out = makeCanvas(mask.width, mask.height);
  ctx2d(out).putImageData(data, 0, 0);
  return out;
}

/** Position and size of a pixel layer in the document. */
export type LayerBox = { x: number; y: number; width: number; height: number };

/**
 * How a selection is combined with an existing mask:
 * - replace: mask = selection
 * - add: reveal the selection (union)
 * - subtract: hide the selection
 * - intersect: only the intersection stays visible
 */
export type MaskCombine = 'replace' | 'add' | 'subtract' | 'intersect';

export const MASK_COMBINES: MaskCombine[] = ['replace', 'add', 'subtract', 'intersect'];

/** Mask that shows the whole layer ("Reveal all"). */
export const revealAllMask = (width: number, height: number) => fullMask(width, height);

/** Mask that hides the whole layer ("Hide all"). */
export const hideAllMask = (width: number, height: number) => makeCanvas(width, height);

/**
 * Selection (document space) → mask in layer space. Without a selection: all visible.
 * `feather` softens the edge in pixels.
 */
export function selectionToLayerMask(selection: HTMLCanvasElement | null | undefined, layer: LayerBox, feather = 0) {
  if (!selection) return revealAllMask(layer.width, layer.height);
  const mask = makeCanvas(layer.width, layer.height);
  const ctx = ctx2d(mask);
  if (feather > 0) ctx.filter = `blur(${feather}px)`;
  ctx.drawImage(selection, -Math.round(layer.x), -Math.round(layer.y));
  return mask;
}

/**
 * Combines the selection with the mask `current`. Without a previous mask the
 * layer counts as fully visible; only `add` then starts empty, so that "Add
 * selection to mask" on a layer without a mask reveals exactly the selection.
 */
export function combineLayerMask(
  current: HTMLCanvasElement | null | undefined,
  selection: HTMLCanvasElement | null | undefined,
  layer: LayerBox,
  mode: MaskCombine,
  feather = 0,
) {
  const shaped = selectionToLayerMask(selection, layer, feather);
  if (mode === 'replace' || (mode === 'add' && !current)) return shaped;
  const out = current ? cloneSized(current, layer.width, layer.height) : revealAllMask(layer.width, layer.height);
  const ctx = ctx2d(out);
  ctx.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'subtract' ? 'destination-out' : 'destination-in';
  ctx.drawImage(shaped, 0, 0);
  return out;
}

/** Copy of `source` at exactly `width`×`height` (scaled if needed). */
export function cloneSized(source: HTMLCanvasElement, width: number, height: number) {
  const out = makeCanvas(width, height);
  const ctx = ctx2d(out);
  if (source.width === out.width && source.height === out.height) ctx.drawImage(source, 0, 0);
  else ctx.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

/** Invert the mask (visible ↔ hidden). */
export const invertLayerMask = (mask: HTMLCanvasElement) => invertMask(mask);

/** Feather the mask. */
export const featherLayerMask = (mask: HTMLCanvasElement, radius: number) => (radius > 0 ? featherMask(mask, radius) : cloneSized(mask, mask.width, mask.height));

/**
 * "Apply mask": burns the mask into the layer pixels (hidden pixels become
 * transparent). Afterwards the layer has no mask.
 */
export function applyMaskToPixels(source: CanvasImageSource & { width: number; height: number }, mask: HTMLCanvasElement) {
  const out = makeCanvas(source.width, source.height);
  const ctx = ctx2d(out);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0, out.width, out.height);
  return out;
}

/**
 * Draws `source` with the mask into `target` (set to `width`×`height`)
 * – for the compositor. `target` is reused so that no new canvas is created
 * per frame.
 */
export function drawMasked(
  target: HTMLCanvasElement,
  source: CanvasImageSource,
  mask: CanvasImageSource,
  width: number,
  height: number,
  smoothing: ImageSmoothingQuality = 'high',
) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (target.width !== w) target.width = w;
  if (target.height !== h) target.height = h;
  const ctx = ctx2d(target);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'copy';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = smoothing;
  ctx.drawImage(source, 0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0, w, h);
  ctx.restore();
  return target;
}

/**
 * Share of visible area (0…1, mean of the alpha values), measured downscaled
 * to at most `maxSide` px – feedback for MCP commands.
 */
export function maskCoverage(mask: HTMLCanvasElement, maxSide = 256) {
  const scale = Math.min(1, maxSide / Math.max(mask.width, mask.height));
  const w = Math.max(1, Math.round(mask.width * scale));
  const h = Math.max(1, Math.round(mask.height * scale));
  const small = makeCanvas(w, h);
  const ctx = ctx2d(small, true);
  ctx.drawImage(mask, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  let sum = 0;
  for (let i = 3; i < data.length; i += 4) sum += data[i];
  return sum / (255 * w * h);
}

/** Mask thumbnail: black = hidden, white = visible (like Photoshop). */
export function drawMaskThumb(target: HTMLCanvasElement, mask: CanvasImageSource & { width: number; height: number }, size: number) {
  const scale = Math.min(size / mask.width, size / mask.height);
  target.width = Math.max(1, Math.round(mask.width * scale));
  target.height = Math.max(1, Math.round(mask.height * scale));
  const ctx = ctx2d(target);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(mask, 0, 0, target.width, target.height);
  return target;
}

/**
 * Brush mode on the mask from the foreground color: light paints in
 * (white = add), dark paints out (black = remove). The eraser reverses this.
 */
export function maskPaintMode(foreground: string, eraser = false): 'add' | 'erase' {
  const hex = foreground.trim().replace(/^#/, '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6);
  const n = Number.parseInt(full, 16);
  const luma = Number.isFinite(n) ? (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) : 255;
  const add = luma >= 127.5;
  return add !== eraser ? 'add' : 'erase';
}

/**
 * Diagnostics: how much of the layer is visible and whether its hidden part
 * differs from the image below at all. If `hiddenChangedShare` is near 0,
 * revealing shows nothing new – the generation only reproduced the original
 * there. Measured at most `maxSide` px.
 */
export function maskStats(
  layerPixels: CanvasImageSource & { width: number; height: number },
  below: (CanvasImageSource & { width: number; height: number }) | null,
  layer: LayerBox,
  mask: CanvasImageSource,
  maxSide = 256,
  threshold = 24,
) {
  const scale = Math.min(1, maxSide / Math.max(layer.width, layer.height));
  const w = Math.max(1, Math.round(layer.width * scale));
  const h = Math.max(1, Math.round(layer.height * scale));
  const read = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const c = makeCanvas(w, h);
    const ctx = ctx2d(c, true);
    draw(ctx);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const px = read((ctx) => ctx.drawImage(layerPixels, 0, 0, w, h));
  const m = read((ctx) => ctx.drawImage(mask, 0, 0, w, h));
  // `below` is document-sized; shift it into layer space.
  const bg = below ? read((ctx) => ctx.drawImage(below, -layer.x * scale, -layer.y * scale, below.width * scale, below.height * scale)) : null;
  let visible = 0;
  let hidden = 0;
  let hiddenChanged = 0;
  let hiddenEmpty = 0;
  for (let i = 0; i < w * h; i += 1) {
    const a = m[i * 4 + 3] / 255;
    visible += a;
    if (a >= 0.5) continue;
    hidden += 1;
    const pa = px[i * 4 + 3];
    if (pa < 8) { hiddenEmpty += 1; continue; }
    if (!bg) { hiddenChanged += 1; continue; }
    const d = Math.max(Math.abs(px[i * 4] - bg[i * 4]), Math.abs(px[i * 4 + 1] - bg[i * 4 + 1]), Math.abs(px[i * 4 + 2] - bg[i * 4 + 2]));
    if (d > threshold || bg[i * 4 + 3] < 8) hiddenChanged += 1;
  }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    coverage: round(visible / (w * h)),
    hiddenShare: round(hidden / (w * h)),
    /** Share of the hidden area where the layer would look visibly different. */
    hiddenChangedShare: hidden ? round(hiddenChanged / hidden) : 0,
    /** Share of the hidden area without layer pixels (transparent). */
    hiddenEmptyShare: hidden ? round(hiddenEmpty / hidden) : 0,
  };
}

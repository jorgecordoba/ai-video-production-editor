/**
 * Reference images for generative fill: a character sheet or a
 * product shot the model reproduces in the selected area. Loaded from a file, the media
 * library, a drop or an MCP call, re-encoded to at most 2048 px per side so the request
 * stays small, and sent after the photo (see photoInpaintService.runMaskedInpaint).
 */
import { parseDataUrl, urlToPayload } from '../../mcp/mediaInput';
import { canvasPayload, ctx2d, loadImage, makeCanvas } from './canvasOps.ts';

export type InpaintReference = {
  id: string;
  /** Shown under the thumbnail and quoted in the prompt. */
  name: string;
  /** Data URL of the re-encoded image (thumbnail and request). */
  url: string;
  base64: string;
  mimeType: string;
  source: 'file' | 'library' | 'mcp';
};

export const INPAINT_REFERENCE_MAX_SIDE = 2048;

let counter = 0;
const nextId = () => `ref-${Date.now().toString(36)}-${(counter += 1)}`;

/** File name without folder and extension ("Rolando_Sheet.png" → "Rolando_Sheet"). */
export const referenceNameFromPath = (value: string): string => {
  const base = value.split(/[\\/]/).pop() || value;
  const clean = decodeURIComponent(base.split(/[?#]/)[0] || base);
  return clean.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Reference';
};

/** Re-encodes an image (data URL) to JPEG on white, longest side ≤ 2048 px. */
const reencode = async (dataUrl: string) => {
  const img = await loadImage(dataUrl);
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  if (!w0 || !h0) throw new Error('Reference image is empty.');
  const scale = Math.min(1, INPAINT_REFERENCE_MAX_SIDE / Math.max(w0, h0));
  const c = makeCanvas(Math.max(1, Math.round(w0 * scale)), Math.max(1, Math.round(h0 * scale)));
  const x = ctx2d(c);
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  const payload = canvasPayload(c, 'image/jpeg');
  if (!payload) throw new Error('Could not encode the reference image.');
  return payload;
};

/** Loads a reference from a data, blob, file or https URL. */
export const loadInpaintReferenceFromUrl = async (url: string, name: string | undefined, source: InpaintReference['source']): Promise<InpaintReference> => {
  const raw = parseDataUrl(url) ?? (await urlToPayload(url, 'image/png'));
  if (!raw.mimeType.startsWith('image/') && raw.mimeType !== 'application/octet-stream') throw new Error(`${name || url} is not an image.`);
  const payload = await reencode(`data:${raw.mimeType.startsWith('image/') ? raw.mimeType : 'image/png'};base64,${raw.base64}`);
  return { id: nextId(), name: name?.trim() || referenceNameFromPath(url), url: payload.dataUrl, base64: payload.base64, mimeType: payload.mimeType, source };
};

export const loadInpaintReferenceFromFile = async (file: File): Promise<InpaintReference> => {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} is not an image.`);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
  const payload = await reencode(dataUrl);
  return { id: nextId(), name: referenceNameFromPath(file.name), url: payload.dataUrl, base64: payload.base64, mimeType: payload.mimeType, source: 'file' };
};

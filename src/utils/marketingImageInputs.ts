/**
 * What a Marketing image sends (#38): which of the asset's own image and the project's references
 * each model takes, and the text for them. The review
 * shows it and hub/marketing.ts sends it.
 */
import { conceptInputProblem } from './conceptImageInputs.ts';

export type MarketingReference = { role: 'character' | 'environment' | 'shot'; url: string; name: string };
type MarketingImage = { url: string; label: string; purpose: string; source: string; fixed?: boolean };

/** Models that take the project's references, and how many. */
const REFERENCE_LIMITS: Record<string, number> = {
  'nano-banana-pro': 14, 'gemini-pro': 14, nano: 14, 'nano-21': 14, 'nano-3': 14, 'nano-banana-2-fal': 14, 'nano-banana-21-fal': 14,
  'wan-2.7-image-pro': 9, 'wan-2.7-pro-fal': 4, 'qwen-image-21-fal': 10, 'machgen-flux2-dev': 4, 'muse-image-2-hf': 10, seedream: 14, firered: 5,
  'gpt-image-2-fal': 4, 'seedream-v5-pro-edit-fal': 10, 'seedream-v55-edit-fal': 10, 'krea-2-large-fal': 3, 'krea-3-edit-fal': 8, 'flux-3-edit-fal': 10,
};
/** Models that start from the asset's own image; the first group cannot work without it. */
const NEEDS_BASE = new Set(['qwen', 'qwen-multiangle', 'qwen-multiangle-fal']);
const TAKES_BASE = new Set([...NEEDS_BASE, 'qwen-2512', 'flux-klein', 'flux-2-turbo', 'firered']);

/** Nano Banana Pro is always asked for 1K here; Seedream 4.5 has no 1K. */
export const marketingImageSize = (model: string, imageSize: '1K' | '2K' | '4K'): '1K' | '2K' | '4K' => {
  if (model === 'nano-banana-pro') return '1K';
  if (model === 'muse-image-2-hf' && imageSize === '4K') return '2K'; // the largest it makes
  if (model === 'seedream') return imageSize === '4K' ? '4K' : '2K';
  return imageSize;
};

/** Models that are not told a resolution here. */
const NO_RESOLUTION = new Set([
  'imagen', 'grok-image', 'grok-image-fal', 'z-image', 'z-turbo', 'flux', 'flux-klein', 'flux-2-turbo', 'qwen', 'qwen-2512', 'qwen-max-fal',
  'gpt-image-1.5', 'gpt-image-2-fal', 'gpt-image-2-fal-t2i', 'seedream-v5-lite-fal', 'firered', 'wan-2.7-pro-fal', 'krea-2-large-fal', 'krea-2-turbo-fal',
]);
export const marketingSizeLabel = (model: string, size: string): string => (NO_RESOLUTION.has(model) ? "the model's default size (no size is sent)" : size);

/** Google's image models make these themselves. */
const GOOGLE_RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1', '2:3', '3:2', '4:5', '5:4', '21:9'];
const EVERY_MODEL_RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1'];
const ratioValue = (ratio: string) => {
  const [width, height] = ratio.split(':').map(Number);
  return width > 0 && height > 0 ? width / height : 0;
};

/**
 * The format to ask the model for, and the one the asset wants. A format the model does not have is
 * made in the nearest one and cropped. `saved`: a ratio, or a preset id ("square-1x1") in older projects.
 */
export const marketingAspect = (model: string, saved: string | undefined): { wanted: string; sent: string; crop: number | null } => {
  const text = saved || '16:9';
  const wanted = /^\d+:\d+$/.test(text) ? text : (text.match(/(\d+x\d+)$/)?.[1].replace('x', ':') ?? '16:9');
  const target = ratioValue(wanted);
  if (!target) return { wanted: '16:9', sent: '16:9', crop: null };
  if (model === 'grok-image') return { wanted, sent: wanted, crop: target }; // reads only the text
  const available = ['nano-banana-pro', 'gemini-pro', 'nano', 'nano-21', 'nano-3'].includes(model) ? GOOGLE_RATIOS : EVERY_MODEL_RATIOS;
  if (available.includes(wanted)) return { wanted, sent: wanted, crop: null };
  const distance = (ratio: string) => Math.abs(Math.log(ratioValue(ratio) / target));
  return { wanted, sent: [...available].sort((a, b) => distance(a) - distance(b))[0], crop: target };
};

export const marketingInputs = (
  model: string,
  baseUrl: string | undefined,
  references: readonly MarketingReference[],
  options: { localCanEdit?: boolean } = {},
) => {
  const base = baseUrl && (TAKES_BASE.has(model) || options.localCanEdit) ? baseUrl : undefined;
  const fixed = NEEDS_BASE.has(model);
  const limit = REFERENCE_LIMITS[model] ?? 0;
  // The same image twice (a shot used as the asset's image) goes once.
  const unique = references.filter((ref, index) => ref.url !== base && references.findIndex((entry) => entry.url === ref.url) === index);
  const pick = (excluded: readonly string[]) => {
    const keptBase = base && (fixed || !excluded.includes(base)) ? base : undefined;
    return {
      base: keptBase,
      refs: unique.filter((ref) => !excluded.includes(ref.url)).slice(0, Math.max(0, limit)),
    };
  };
  const sentFor = (excluded: readonly string[]) => {
    const { base: keptBase, refs } = pick(excluded);
    return [...(keptBase ? [keptBase] : []), ...refs.map((ref) => ref.url)];
  };
  const PURPOSE = { character: 'Identity', environment: 'Place', shot: 'Mood' } as const;
  const SOURCE = { character: 'Character', environment: 'Location', shot: 'Storyboard' } as const;
  const images: MarketingImage[] = [
    ...(base ? [{ url: base, label: 'Current image', purpose: 'Image to edit', source: 'This asset', fixed }] : []),
    ...(limit > 0 ? unique.map((ref) => ({ url: ref.url, label: ref.name, purpose: PURPOSE[ref.role], source: SOURCE[ref.role] })) : []),
  ];
  return {
    images,
    pick,
    sentFor,
    textFor: (prompt: string, excluded: readonly string[]) => {
      // The angle models read only the asset's text.
      if (model === 'qwen-multiangle' || model === 'qwen-multiangle-fal') return prompt;
      // A model that takes images: only the ones it gets (some take three or four).
      const sent = sentFor(excluded);
      const named = references.filter((ref) => (limit > 0 ? sent.includes(ref.url) : !excluded.includes(ref.url)));
      const names = (role: MarketingReference['role']) => named.filter((ref) => ref.role === role).map((ref) => ref.name);
      const lines = [
        names('character').length ? `Primary characters: ${names('character').join(', ')}` : '',
        names('environment').length ? `Primary environment: ${names('environment').join(', ')}` : '',
        names('shot').length ? `Storyboard reference: ${names('shot').join(' | ')}` : '',
      ].filter(Boolean);
      if (lines.length === 0) return prompt;
      return `${prompt}\n\nContext:\n${lines.map((line) => `- ${line}`).join('\n')}`
        // Only when it receives them.
        + (pick(excluded).refs.length > 0 ? '\n\nUse the reference images to match characters, wardrobe, environment, and mood.' : '');
    },
    problemFor: (excluded: readonly string[]): string | null => {
      if (fixed && !base) return 'This model edits an existing image: upload one to this asset first, or pick another model.';
      if (model === 'firered' && sentFor(excluded).length === 0) return 'This model needs at least one image: tick one, or pick another model.';
      if (/-edit-fal$/.test(model) && sentFor(excluded).length === 0) return 'This model edits images: tick at least one, or pick the model without "Edit".';
      if (model === 'gpt-image-2-fal') return null; // here it also works from the text alone
      return conceptInputProblem(model as Parameters<typeof conceptInputProblem>[0], sentFor(excluded));
    },
  };
};

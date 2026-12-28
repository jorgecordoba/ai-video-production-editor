import type { CostRate, CostSettings, UsageLedger } from '../types';
import { withProviderPrices } from '../utils/generationPricing';
import { runwayCreditCostRates, runwayVideoCostRates } from '../services/runwayVideoPricing';
import { GEMINI_OMNI_RESOLUTIONS, geminiOmniDefaultUsdPerSecond, geminiOmniRateModel } from '../services/geminiOmniVideo';
import { FAL_VIDEO_CATALOG } from '../services/falVideoCatalog';
import { derived } from '../state/store.ts';
import { app } from './appState.ts';

/**
 * Default cost rates are the providers' own prices, with nothing added (review 6, L10).
 */
export const withMargin = (providerCost: number) =>
Number(providerCost.toFixed(6));

export const DEFAULT_COST_RATES: CostRate[] = [
    { id: 'gemini-image', provider: 'gemini', kind: 'image', unitCost: withMargin(0.065), unitLabel: 'image', label: 'Gemini Image (avg)' },
    { id: 'gemini-video', provider: 'gemini', kind: 'video', unitCost: withMargin(0.275), unitLabel: 'second', label: 'Veo Video (avg/sec)' },
    { id: 'replicate-image', provider: 'replicate', kind: 'image', unitCost: withMargin(0.055), unitLabel: 'image', label: 'Replicate Image (avg)' },
    { id: 'replicate-video', provider: 'replicate', kind: 'video', unitCost: withMargin(0.115), unitLabel: 'second', label: 'Replicate Video (avg/sec)' },
    { id: 'replicate-edit', provider: 'replicate', kind: 'edit', unitCost: withMargin(0.042), unitLabel: 'image', label: 'Replicate Edit (avg)' },
    { id: 'fal-edit', provider: 'fal', kind: 'edit', unitCost: withMargin(0.075), unitLabel: 'request', label: 'FAL Edit (avg/request)' },
    { id: 'elevenlabs-audio', provider: 'elevenlabs', kind: 'audio', unitCost: withMargin(0.12), unitLabel: 'minute', label: 'ElevenLabs Audio (~1k chars)' },
    { id: 'xai-image', provider: 'xai', kind: 'image', unitCost: withMargin(0.07), unitLabel: 'image', label: 'xAI Grok Image (avg)' },
    { id: 'xai-video', provider: 'xai', kind: 'video', unitCost: withMargin(0.05), unitLabel: 'second', label: 'xAI Grok Video (avg/sec)' },
    // Runway video models, one rate per model and resolution (prices in services/runwayVideoPricing.ts).
    ...runwayVideoCostRates(withMargin),
    ...runwayCreditCostRates(withMargin),
];

export const DEFAULT_MODEL_RATES: CostRate[] = [
    // Gemini
    { id: 'gemini-flash-image', provider: 'gemini', model: 'gemini-3.1-flash-image', kind: 'image', unitCost: withMargin(0.039), unitLabel: 'image', label: 'Nano Banana 2 (Gemini API)' },
    { id: 'gemini-nano-banana-21', provider: 'gemini', model: 'gemini-nano-banana-2.1', kind: 'image', unitCost: withMargin(0.059), unitLabel: 'image', label: 'Nano Banana 2.1 (Gemini API)' },
    { id: 'gemini-nano-banana-3', provider: 'gemini', model: 'gemini-nano-banana-3', kind: 'image', unitCost: withMargin(0.0336), unitLabel: 'image', label: 'Nano Banana 3 (Gemini API, 1K)' },
    { id: 'gemini-pro-image', provider: 'gemini', model: 'gemini-3-pro-image', kind: 'image', unitCost: withMargin(0.134), unitLabel: 'image', label: 'Gemini 3 Pro Image Preview' },
    { id: 'gemini-imagen', provider: 'gemini', model: 'imagen-4.0-generate-001', kind: 'image', unitCost: withMargin(0.04), unitLabel: 'image', label: 'Imagen 4' },
    { id: 'gemini-veo-fast', provider: 'gemini', model: 'veo-3.1-fast-generate-preview', kind: 'video', unitCost: withMargin(0.15), unitLabel: 'second', label: 'Veo 3.1 Fast' },
    { id: 'gemini-veo-hq', provider: 'gemini', model: 'veo-3.1-generate-preview', kind: 'video', unitCost: withMargin(0.4), unitLabel: 'second', label: 'Veo 3.1 HQ' },
    // Gemini Omni Flash 1.2 (#22): Google bills video output tokens, so the price per second depends on the resolution.
    ...GEMINI_OMNI_RESOLUTIONS.map((resolution) => ({ id: `gemini-omni-flash-${resolution}`, provider: 'gemini' as const, model: geminiOmniRateModel(resolution), kind: 'video' as const, unitCost: withMargin(geminiOmniDefaultUsdPerSecond(resolution)), unitLabel: 'second' as const, label: `Gemini Omni Flash 1.2 (${resolution === '4k' ? '4K' : resolution})` })),
    { id: 'gemini-tts', provider: 'gemini', model: 'gemini-2.5-flash-preview-tts', kind: 'audio', unitCost: withMargin(0.02), unitLabel: 'minute', label: 'Gemini TTS (estimated/min)' },

    // xAI
    { id: 'xai-grok-image', provider: 'xai', model: 'grok-2-image', kind: 'image', unitCost: withMargin(0.07), unitLabel: 'image', label: 'Grok 2 Image' },
    { id: 'xai-grok-video', provider: 'xai', model: 'grok-imagine-video', kind: 'video', unitCost: withMargin(0.05), unitLabel: 'second', label: 'Grok Imagine Video (estimated/sec)' },

    // FAL
    { id: 'fal-qwen-max-t2i', provider: 'fal', model: 'fal-ai/qwen-image-max/text-to-image', kind: 'image', unitCost: withMargin(0.075), unitLabel: 'image', label: 'FAL Qwen Image Max T2I' },
    { id: 'fal-qwen-multi', provider: 'fal', model: 'fal-ai/qwen-image-max/edit', kind: 'edit', unitCost: withMargin(0.075), unitLabel: 'request', label: 'FAL Qwen Image Max Edit' },
    // Qwen Image 2.1 bills $0.02 per output megapixel, rounded up (Oct 2026); usage records one unit per billed MP.
    { id: 'fal-qwen-21-t2i', provider: 'fal', model: 'fal-ai/qwen-image-2.1', kind: 'image', unitCost: withMargin(0.02), unitLabel: 'image', label: 'FAL Qwen Image 2.1 T2I ($0.02/MP)' },
    { id: 'fal-qwen-21-edit', provider: 'fal', model: 'fal-ai/qwen-image-2.1/edit', kind: 'edit', unitCost: withMargin(0.02), unitLabel: 'request', label: 'FAL Qwen Image 2.1 Edit ($0.02/MP)' },
    { id: 'fal-gpt-image-2', provider: 'fal', model: 'openai/gpt-image-2', kind: 'image', unitCost: withMargin(0.15), unitLabel: 'image', label: 'FAL GPT Image 2 T2I' },
    { id: 'fal-gpt-image-26-flare', provider: 'fal', model: 'openai/gpt-image-2.6/flare/text-to-image', kind: 'image', unitCost: withMargin(0.08), unitLabel: 'image', label: 'FAL GPT Image 2.6 Flare T2I' },
    { id: 'fal-gpt-image-26-flare-edit', provider: 'fal', model: 'openai/gpt-image-2.6/flare/edit', kind: 'edit', unitCost: withMargin(0.08), unitLabel: 'request', label: 'FAL GPT Image 2.6 Flare Edit' },
    { id: 'fal-gpt-image-26-sunburst', provider: 'fal', model: 'openai/gpt-image-2.6/sunburst/text-to-image', kind: 'image', unitCost: withMargin(0.15), unitLabel: 'image', label: 'FAL GPT Image 2.6 Sunburst T2I' },
    { id: 'fal-gpt-image-26-sunburst-edit', provider: 'fal', model: 'openai/gpt-image-2.6/sunburst/edit', kind: 'edit', unitCost: withMargin(0.15), unitLabel: 'request', label: 'FAL GPT Image 2.6 Sunburst Edit' },
    { id: 'fal-gpt-image-25-flare', provider: 'fal', model: 'openai/gpt-image-2.5/flare/text-to-image', kind: 'image', unitCost: withMargin(0.08), unitLabel: 'image', label: 'FAL GPT Image 2.5 Flare T2I' },
    { id: 'fal-gpt-image-25-flare-edit', provider: 'fal', model: 'openai/gpt-image-2.5/flare/edit', kind: 'edit', unitCost: withMargin(0.08), unitLabel: 'request', label: 'FAL GPT Image 2.5 Flare Edit' },
    { id: 'fal-gpt-image-25-sunburst', provider: 'fal', model: 'openai/gpt-image-2.5/sunburst/text-to-image', kind: 'image', unitCost: withMargin(0.15), unitLabel: 'image', label: 'FAL GPT Image 2.5 Sunburst T2I' },
    { id: 'fal-gpt-image-25-sunburst-edit', provider: 'fal', model: 'openai/gpt-image-2.5/sunburst/edit', kind: 'edit', unitCost: withMargin(0.15), unitLabel: 'request', label: 'FAL GPT Image 2.5 Sunburst Edit' },
    { id: 'fal-gpt-image-2-edit', provider: 'fal', model: 'openai/gpt-image-2/edit', kind: 'edit', unitCost: withMargin(0.15), unitLabel: 'request', label: 'FAL GPT Image 2 Edit' },
    { id: 'fal-nano-banana-2-t2i', provider: 'fal', model: 'fal-ai/nano-banana-2', kind: 'image', unitCost: withMargin(0.08), unitLabel: 'image', label: 'FAL Nano Banana 2 T2I' },
    // Nano Banana 2.1 is billed per token; these are fal's 2K reference prices (Oct 2026).
    { id: 'fal-nano-banana-21-t2i', provider: 'fal', model: 'google/nano-banana-2.1', kind: 'image', unitCost: withMargin(0.059), unitLabel: 'image', label: 'FAL Nano Banana 2.1 T2I' },
    { id: 'fal-nano-banana-21-edit', provider: 'fal', model: 'google/nano-banana-2.1/edit', kind: 'edit', unitCost: withMargin(0.063), unitLabel: 'request', label: 'FAL Nano Banana 2.1 Edit' },
    { id: 'fal-nano-banana-2-edit', provider: 'fal', model: 'fal-ai/nano-banana-2/edit', kind: 'edit', unitCost: withMargin(0.08), unitLabel: 'request', label: 'FAL Nano Banana 2 Edit' },
    { id: 'fal-seedream-v5-lite-t2i', provider: 'fal', model: 'fal-ai/bytedance/seedream/v5/lite/text-to-image', kind: 'image', unitCost: withMargin(0.035), unitLabel: 'image', label: 'FAL Seedream v5 Lite T2I' },
    { id: 'fal-wan-v27-pro-t2i', provider: 'fal', model: 'fal-ai/wan/v2.7/pro/text-to-image', kind: 'image', unitCost: withMargin(0.075), unitLabel: 'image', label: 'FAL WAN 2.7 Pro T2I' },
    { id: 'fal-wan-v27-pro-edit', provider: 'fal', model: 'fal-ai/wan/v2.7/pro/edit', kind: 'edit', unitCost: withMargin(0.075), unitLabel: 'request', label: 'FAL WAN 2.7 Pro Edit' },
    { id: 'fal-wan-v27-t2v', provider: 'fal', model: 'fal-ai/wan/v2.7/text-to-video', kind: 'video', unitCost: withMargin(0.1), unitLabel: 'second', label: 'FAL WAN 2.7 T2V' },
    { id: 'fal-wan-v27-i2v', provider: 'fal', model: 'fal-ai/wan/v2.7/image-to-video', kind: 'video', unitCost: withMargin(0.1), unitLabel: 'second', label: 'FAL WAN 2.7 I2V' },
    { id: 'fal-wan-30-t2v', provider: 'fal', model: 'alibaba/wan-3.0/text-to-video', kind: 'video', unitCost: withMargin(0.2), unitLabel: 'second', label: 'FAL Wan 3.0 T2V (1080p)' },
    { id: 'fal-wan-30-i2v', provider: 'fal', model: 'alibaba/wan-3.0/image-to-video', kind: 'video', unitCost: withMargin(0.2), unitLabel: 'second', label: 'FAL Wan 3.0 I2V (1080p)' },
    ...FAL_VIDEO_CATALOG.flatMap((entry) => [entry.paths.text, entry.paths.image].filter((path): path is string => Boolean(path)).map((path) => ({ id: `fal-catalog-${entry.id}-${path.split('/').pop()}`, provider: 'fal' as const, model: path, kind: 'video' as const, unitCost: withMargin(entry.costPerSecond), unitLabel: 'second' as const, label: entry.label }))),
    { id: 'fal-happy-horse-t2v', provider: 'fal', model: 'alibaba/happy-horse/text-to-video', kind: 'video', unitCost: withMargin(0.28), unitLabel: 'second', label: 'FAL Happy Horse 1.0 T2V (1080p)' },
    { id: 'fal-happy-horse-i2v', provider: 'fal', model: 'alibaba/happy-horse/image-to-video', kind: 'video', unitCost: withMargin(0.28), unitLabel: 'second', label: 'FAL Happy Horse 1.0 I2V (1080p)' },
    { id: 'fal-seedance-2-i2v', provider: 'fal', model: 'bytedance/seedance-2.0/image-to-video', kind: 'video', unitCost: withMargin(0.3024), unitLabel: 'second', label: 'FAL Seedance 2.0 I2V (720p)' },
    { id: 'fal-seedance-2-ref', provider: 'fal', model: 'bytedance/seedance-2.0/reference-to-video', kind: 'video', unitCost: withMargin(0.3024), unitLabel: 'second', label: 'FAL Seedance 2.0 Reference-to-Video (720p)' },
    { id: 'fal-seedance-25-t2v', provider: 'fal', model: 'bytedance/seedance-2.5/text-to-video', kind: 'video', unitCost: withMargin(0.473), unitLabel: 'second', label: 'FAL Seedance 2.5 T2V (720p)' },
    { id: 'fal-seedance-25-i2v', provider: 'fal', model: 'bytedance/seedance-2.5/image-to-video', kind: 'video', unitCost: withMargin(0.473), unitLabel: 'second', label: 'FAL Seedance 2.5 I2V (720p)' },
    { id: 'fal-seedance-25-ref', provider: 'fal', model: 'bytedance/seedance-2.5/reference-to-video', kind: 'video', unitCost: withMargin(0.473), unitLabel: 'second', label: 'FAL Seedance 2.5 Reference-to-Video (720p)' },
    { id: 'byteplus-seedream-55', provider: 'byteplus', model: 'dola-seedream-5-5-261028', kind: 'image', unitCost: withMargin(0.035), unitLabel: 'image', label: 'BytePlus Seedream 5.5' },
    { id: 'byteplus-seedream-55-edit', provider: 'byteplus', model: 'dola-seedream-5-5-261028', kind: 'edit', unitCost: withMargin(0.045), unitLabel: 'image', label: 'BytePlus Seedream 5.5 Edit' },
    { id: 'byteplus-seedream-50-pro', provider: 'byteplus', model: 'dola-seedream-5-0-pro-260628', kind: 'image', unitCost: withMargin(0.09), unitLabel: 'image', label: 'BytePlus Seedream 5.0 Pro' },
    { id: 'byteplus-seedream-50-pro-edit', provider: 'byteplus', model: 'dola-seedream-5-0-pro-260628', kind: 'edit', unitCost: withMargin(0.09), unitLabel: 'image', label: 'BytePlus Seedream 5.0 Pro Edit' },
    { id: 'byteplus-seedance-25', provider: 'byteplus', model: 'dreamina-seedance-2-5-260628', kind: 'video', unitCost: withMargin(0.23), unitLabel: 'second', label: 'BytePlus Seedance 2.5 (720p; 4K ≈ $0.91/s)' },
    { id: 'fal-seedream-v55-t2i', provider: 'fal', model: 'bytedance/seedream/v5.5/text-to-image', kind: 'image', unitCost: withMargin(0.0675), unitLabel: 'image', label: 'FAL Seedream 5.5 T2I' },
    { id: 'fal-seedream-v55-edit', provider: 'fal', model: 'bytedance/seedream/v5.5/edit', kind: 'edit', unitCost: withMargin(0.0675), unitLabel: 'request', label: 'FAL Seedream 5.5 Edit' },
    { id: 'fal-seedream-v5-pro-t2i', provider: 'fal', model: 'bytedance/seedream/v5/pro/text-to-image', kind: 'image', unitCost: withMargin(0.0675), unitLabel: 'image', label: 'FAL Seedream 5.0 Pro T2I' },
    { id: 'fal-seedream-v5-pro-edit', provider: 'fal', model: 'bytedance/seedream/v5/pro/edit', kind: 'edit', unitCost: withMargin(0.0675), unitLabel: 'request', label: 'FAL Seedream 5.0 Pro Edit' },
    { id: 'fal-krea-2-large', provider: 'fal', model: 'krea/v2/large/text-to-image', kind: 'image', unitCost: withMargin(0.05), unitLabel: 'image', label: 'FAL Krea 2 Large T2I' },
    { id: 'fal-krea-2-turbo', provider: 'fal', model: 'fal-ai/krea-2/turbo', kind: 'image', unitCost: withMargin(0.02), unitLabel: 'image', label: 'FAL Krea 2 Turbo T2I' },
    { id: 'fal-ideogram-v4', provider: 'fal', model: 'ideogram/v4', kind: 'image', unitCost: withMargin(0.06), unitLabel: 'image', label: 'FAL Ideogram 4 T2I' },
    // Krea 3 bills $0.025 per megapixel; auto size is about 4 MP, and an edit also pays for its references.
    { id: 'fal-krea-3-t2i', provider: 'fal', model: 'krea/v3/text-to-image', kind: 'image', unitCost: withMargin(0.1), unitLabel: 'image', label: 'FAL Krea 3 T2I (~4 MP)' },
    { id: 'fal-krea-3-edit', provider: 'fal', model: 'krea/v3/edit', kind: 'edit', unitCost: withMargin(0.2), unitLabel: 'request', label: 'FAL Krea 3 Edit (~4 MP + 1 ref)' },
    // FLUX.3 bills per image by resolution tier; these are the 1K prices.
    { id: 'fal-flux-3-t2i', provider: 'fal', model: 'blackforestlabs/flux-3/text-to-image', kind: 'image', unitCost: withMargin(0.048), unitLabel: 'image', label: 'FAL FLUX.3 T2I (1K)' },
    { id: 'fal-flux-3-edit', provider: 'fal', model: 'blackforestlabs/flux-3/edit-image', kind: 'edit', unitCost: withMargin(0.048), unitLabel: 'request', label: 'FAL FLUX.3 Edit (1K)' },
    { id: 'fal-flux-3-klein-t2i', provider: 'fal', model: 'blackforestlabs/flux-3/klein/text-to-image', kind: 'image', unitCost: withMargin(0.009), unitLabel: 'image', label: 'FAL FLUX.3 Klein T2I (1K)' },
    { id: 'fal-flux-3-klein-edit', provider: 'fal', model: 'blackforestlabs/flux-3/klein/edit-image', kind: 'edit', unitCost: withMargin(0.009), unitLabel: 'request', label: 'FAL FLUX.3 Klein Edit (1K)' },
    { id: 'fal-flux-3-t2v', provider: 'fal', model: 'blackforestlabs/flux-3/text-to-video', kind: 'video', unitCost: withMargin(0.29), unitLabel: 'second', label: 'FAL FLUX.3 Video T2V (1080p)' },
    { id: 'fal-flux-3-i2v', provider: 'fal', model: 'blackforestlabs/flux-3/image-to-video', kind: 'video', unitCost: withMargin(0.29), unitLabel: 'second', label: 'FAL FLUX.3 Video I2V (1080p)' },
    // MachGen (machgen.ai) pricebook, October 2026. Images bill per megapixel; these are ~1 MP prices.
    { id: 'machgen-minimax-h3-turbo', provider: 'machgen', model: 'MiniMax-H3-Turbo', kind: 'video', unitCost: withMargin(0.02), unitLabel: 'second', label: 'MachGen MiniMax H3 Turbo (480/768p; $0.01/s promo until Nov 1)' },
    { id: 'machgen-minimax-h3', provider: 'machgen', model: 'MiniMax-H3', kind: 'video', unitCost: withMargin(0.04), unitLabel: 'second', label: 'MachGen MiniMax H3 (768p, 1-15 s)' },
    { id: 'machgen-ltx-23-pro', provider: 'machgen', model: 'LTX-2.3-Pro', kind: 'video', unitCost: withMargin(0.03), unitLabel: 'second', label: 'MachGen LTX-2.3 Pro (1080p)' },
    { id: 'machgen-vidu-q3-turbo', provider: 'machgen', model: 'Vidu-Q3-Turbo', kind: 'video', unitCost: withMargin(0.04), unitLabel: 'second', label: 'MachGen Vidu Q3 Turbo (720p, 6-10 s)' },
    { id: 'machgen-wan22-a14b', provider: 'machgen', model: 'Wan2.2-A14B', kind: 'video', unitCost: withMargin(0.036), unitLabel: 'second', label: 'MachGen Wan 2.2 A14B (720p)' },
    { id: 'machgen-flux2-dev', provider: 'machgen', model: 'FLUX.2-dev', kind: 'image', unitCost: withMargin(0.004), unitLabel: 'image', label: 'MachGen FLUX.2 dev ($0.004/MP)' },
    { id: 'machgen-flux2-dev-edit', provider: 'machgen', model: 'FLUX.2-dev', kind: 'edit', unitCost: withMargin(0.004), unitLabel: 'image', label: 'MachGen FLUX.2 dev edit ($0.004/MP)' },
    // MAGI-2 (Sand AI), December 2026: $0.08 per output second on both hosts.
    { id: 'magi-2-sandai', provider: 'sandai', model: 'magi-2', kind: 'video', unitCost: withMargin(0.08), unitLabel: 'second', label: 'MAGI-2 via Sand AI (1080p, 4-30 s)' },
    { id: 'magi-2-wavespeed', provider: 'wavespeed', model: 'magi-2', kind: 'video', unitCost: withMargin(0.08), unitLabel: 'second', label: 'MAGI-2 Preview via WaveSpeedAI (1080p, 4-30 s)' },
    { id: 'machgen-hidream-o1', provider: 'machgen', model: 'HiDream-O1-Image', kind: 'image', unitCost: withMargin(0.003), unitLabel: 'image', label: 'MachGen HiDream O1 ($0.003/MP)' },
    { id: 'runway-ruby', provider: 'runway', model: 'ruby', kind: 'edit', unitCost: withMargin(0.5), unitLabel: 'clip', label: 'Runway Ruby SDR to HDR' },
    { id: 'fal-kling-o3', provider: 'fal', model: 'fal-ai/kling-video/o3/pro/image-to-video', kind: 'video', unitCost: withMargin(0.28), unitLabel: 'second', label: 'FAL Kling O3 Pro I2V' },
    { id: 'fal-kling-o3-ref', provider: 'fal', model: 'fal-ai/kling-video/o3/pro/reference-to-video', kind: 'video', unitCost: withMargin(0.28), unitLabel: 'second', label: 'FAL Kling O3 Pro Reference-to-Video' },
    { id: 'fal-kling-v3-i2v', provider: 'fal', model: 'fal-ai/kling-video/v3/pro/image-to-video', kind: 'video', unitCost: withMargin(0.336), unitLabel: 'second', label: 'FAL Kling v3 Pro I2V' },
    { id: 'fal-kling-v3-t2v', provider: 'fal', model: 'fal-ai/kling-video/v3/pro/text-to-video', kind: 'video', unitCost: withMargin(0.336), unitLabel: 'second', label: 'FAL Kling v3 Pro T2V' },
    { id: 'fal-pixverse-c1-ref', provider: 'fal', model: 'fal-ai/pixverse/c1/reference-to-video', kind: 'video', unitCost: withMargin(0.05), unitLabel: 'second', label: 'FAL PixVerse C1 Reference-to-Video (720p base)' },
    { id: 'fal-aurora', provider: 'fal', model: 'fal-ai/creatify/aurora', kind: 'video', unitCost: withMargin(0.14), unitLabel: 'second', label: 'FAL Creatify Aurora (720p)' },
    { id: 'fal-grok-i2v', provider: 'fal', model: 'xai/grok-imagine-video/image-to-video', kind: 'video', unitCost: withMargin(0.05), unitLabel: 'second', label: 'FAL Grok Imagine I2V' },

    // Replicate image generation
    { id: 'replicate-z-image', provider: 'replicate', model: 'prunaai/z-image-turbo', kind: 'image', unitCost: withMargin(0.004), unitLabel: 'image', label: 'Z-Image Turbo' },
    { id: 'replicate-z-image-base', provider: 'replicate', model: 'prunaai/z-image', kind: 'image', unitCost: withMargin(0.006), unitLabel: 'image', label: 'Z-Image' },
    { id: 'replicate-z-image-versioned', provider: 'replicate', model: 'prunaai/z-image:eb865cc448032613678cd0e4e99548671cdff1286bc04f0f605b3fc10fffe3aa', kind: 'image', unitCost: withMargin(0.006), unitLabel: 'image', label: 'Z-Image (versioned)' },
    { id: 'replicate-z-img2img', provider: 'replicate', model: 'prunaai/z-image-turbo-img2img', kind: 'image', unitCost: withMargin(0.005), unitLabel: 'image', label: 'Z-Image Turbo Img2Img' },
    { id: 'replicate-flux', provider: 'replicate', model: 'black-forest-labs/flux-1.1-pro', kind: 'image', unitCost: withMargin(0.04), unitLabel: 'image', label: 'Flux 1.1 Pro' },
    { id: 'replicate-flux-klein', provider: 'replicate', model: 'black-forest-labs/flux-2-klein-9b-base', kind: 'image', unitCost: withMargin(0.015), unitLabel: 'image', label: 'Flux 2 Klein 9B Base' },
    { id: 'replicate-flux-2-turbo', provider: 'replicate', model: 'prunaai/flux-2-turbo', kind: 'image', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Flux 2 Turbo (estimated)' },
    { id: 'replicate-flux-schnell', provider: 'replicate', model: 'black-forest-labs/flux-schnell', kind: 'image', unitCost: withMargin(0.003), unitLabel: 'image', label: 'Flux Schnell' },
    { id: 'replicate-seedream', provider: 'replicate', model: 'bytedance/seedream-4.5', kind: 'image', unitCost: withMargin(0.04), unitLabel: 'image', label: 'Seedream 4.5' },
    { id: 'replicate-wan27-image-pro', provider: 'replicate', model: 'wan-video/wan-2.7-image-pro', kind: 'image', unitCost: withMargin(0.06), unitLabel: 'image', label: 'WAN 2.7 Image Pro (estimated)' },
    { id: 'replicate-qwen-image', provider: 'replicate', model: 'qwen/qwen-image-2512', kind: 'image', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Qwen Image 2512' },
    { id: 'replicate-gpt-image', provider: 'replicate', model: 'openai/gpt-image-1.5', kind: 'image', unitCost: withMargin(0.042), unitLabel: 'image', label: 'GPT Image 1.5' },
    { id: 'replicate-gemini3pro', provider: 'replicate', model: 'google/gemini-3-pro', kind: 'image', unitCost: withMargin(0.134), unitLabel: 'image', label: 'Gemini 3 Pro (Replicate)' },
    { id: 'replicate-nano-banana-image', provider: 'replicate', model: 'google/nano-banana-pro', kind: 'image', unitCost: withMargin(0.15), unitLabel: 'image', label: 'Nano Banana Pro (image)' },
    { id: 'replicate-openpose', provider: 'replicate', model: 'aiunivers/openpose', kind: 'image', unitCost: withMargin(0.009), unitLabel: 'image', label: 'OpenPose' },
    { id: 'replicate-runway-gen4', provider: 'replicate', model: 'runwayml/gen4-image-turbo', kind: 'image', unitCost: withMargin(0.05), unitLabel: 'image', label: 'Runway Gen-4 Image Turbo' },

    // Replicate edit / upscaling
    { id: 'replicate-nano-banana-edit', provider: 'replicate', model: 'google/nano-banana-pro', kind: 'edit', unitCost: withMargin(0.15), unitLabel: 'image', label: 'Nano Banana Pro (edit)' },
    { id: 'replicate-flux-edit', provider: 'replicate', model: 'black-forest-labs/flux-fill-dev', kind: 'edit', unitCost: withMargin(0.05), unitLabel: 'image', label: 'Flux Fill' },
    { id: 'replicate-flux-2-pro', provider: 'replicate', model: 'black-forest-labs/flux-2-pro', kind: 'edit', unitCost: withMargin(0.045), unitLabel: 'image', label: 'Flux 2 Pro (edit)' },
    { id: 'replicate-z-turbo-inpaint', provider: 'replicate', model: 'prunaai/z-image-turbo-inpaint', kind: 'edit', unitCost: withMargin(0.005), unitLabel: 'image', label: 'Z-Image Turbo Inpaint' },
    { id: 'replicate-firered-edit', provider: 'replicate', model: 'prunaai/firered-image-edit', kind: 'edit', unitCost: withMargin(0.016), unitLabel: 'image', label: 'FireRed Image Edit' },
    { id: 'replicate-qwen-edit', provider: 'replicate', model: 'qwen/qwen-image-edit-2511', kind: 'edit', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Qwen Image Edit 2511' },
    { id: 'replicate-qwen-multi', provider: 'replicate', model: 'qwen/qwen-edit-multiangle', kind: 'edit', unitCost: withMargin(0.035), unitLabel: 'image', label: 'Qwen Multi-Angle Edit' },
    { id: 'replicate-upscale-real', provider: 'replicate', model: 'nightmareai/real-esrgan', kind: 'edit', unitCost: withMargin(0.015), unitLabel: 'image', label: 'Real-ESRGAN Upscale' },
    { id: 'replicate-upscale-crystal', provider: 'replicate', model: 'philz1337x/crystal-upscaler', kind: 'edit', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Crystal Upscaler (up to 4 MP)' },
    { id: 'replicate-upscale-clarity', provider: 'replicate', model: 'philz1337x/clarity-upscaler', kind: 'edit', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Clarity Upscaler' },
    { id: 'replicate-upscale-topaz', provider: 'replicate', model: 'topazlabs/image-upscale', kind: 'edit', unitCost: withMargin(0.06), unitLabel: 'image', label: 'Topaz Image Upscale (up to 24 MP)' },
    { id: 'replicate-video-upscale-crystal', provider: 'replicate', model: 'philz1337x/crystal-video-upscaler', kind: 'edit', unitCost: withMargin(0.03), unitLabel: 'second', label: 'Crystal Video Upscale (1080p, 30 fps)' },
    { id: 'replicate-video-upscale-topaz', provider: 'replicate', model: 'topazlabs/video-upscale', kind: 'edit', unitCost: withMargin(0.08), unitLabel: 'second', label: 'Topaz Video Upscale (1080p, 30 fps)' },
    { id: 'ltx-video-to-video-hdr', provider: 'ltx', model: 'video-to-video-hdr', kind: 'edit', unitCost: withMargin(0.2), unitLabel: 'clip', label: 'LTX Color Science Upscale (ACES HDR)' },

    // Replicate video generation
    { id: 'replicate-veo-fast', provider: 'replicate', model: 'google/veo-3.1-fast', kind: 'video', unitCost: withMargin(0.15), unitLabel: 'second', label: 'Veo 3.1 Fast (Replicate)' },
    { id: 'replicate-veo-hq', provider: 'replicate', model: 'google/veo-3.1', kind: 'video', unitCost: withMargin(0.4), unitLabel: 'second', label: 'Veo 3.1 HQ (Replicate)' },
    { id: 'replicate-seedance', provider: 'replicate', model: 'bytedance/seedance-1.5-pro', kind: 'video', unitCost: withMargin(0.052), unitLabel: 'second', label: 'Seedance 1.5 Pro' },
    { id: 'replicate-wan-i2v', provider: 'replicate', model: 'wan-video/wan-2.2-i2v-fast', kind: 'video', unitCost: withMargin(0.05), unitLabel: 'second', label: 'Wan I2V' },
    { id: 'replicate-kling-26', provider: 'replicate', model: 'kwaivgi/kling-v2.6', kind: 'video', unitCost: withMargin(0.14), unitLabel: 'second', label: 'Kling 2.6 Pro' },
    { id: 'replicate-kling-turbo', provider: 'replicate', model: 'kwaivgi/kling-v2.5-turbo-pro', kind: 'video', unitCost: withMargin(0.07), unitLabel: 'second', label: 'Kling 2.5 Turbo Pro' },
    { id: 'replicate-kling-motion', provider: 'replicate', model: 'kwaivgi/kling-v2.6-motion-control', kind: 'video', unitCost: withMargin(0.18), unitLabel: 'second', label: 'Kling Motion Control' },
    { id: 'replicate-ltx', provider: 'replicate', model: 'lightricks/ltx-2-fast', kind: 'video', unitCost: withMargin(0.04), unitLabel: 'second', label: 'LTX 2 Fast' },
    { id: 'replicate-ltx-23-fast', provider: 'replicate', model: 'lightricks/ltx-2.3-fast', kind: 'video', unitCost: withMargin(0.05), unitLabel: 'second', label: 'LTX 2.3 Fast (estimated)' },
    { id: 'replicate-ltx-23-pro', provider: 'replicate', model: 'lightricks/ltx-2.3-pro', kind: 'video', unitCost: withMargin(0.08), unitLabel: 'second', label: 'LTX 2.3 Pro (estimated)' },
    { id: 'replicate-ltx-audio', provider: 'replicate', model: 'lightricks/audio-to-video', kind: 'video', unitCost: withMargin(0.08), unitLabel: 'second', label: 'LTX Audio-to-Video (estimated)' },
    { id: 'replicate-p-video', provider: 'replicate', model: 'prunaai/p-video', kind: 'video', unitCost: withMargin(0.02), unitLabel: 'second', label: 'P-Video 720p' },
    { id: 'replicate-rife', provider: 'replicate', model: 'sczhou/rife', kind: 'video', unitCost: withMargin(0.04), unitLabel: 'clip', label: 'RIFE Frame Interpolation' },
    { id: 'replicate-rife-interpolation', provider: 'replicate', model: 'pollinations/rife-video-interpolation', kind: 'video', unitCost: withMargin(0.037), unitLabel: 'clip', label: 'RIFE Frame Interpolation' },

    // Replicate audio
    { id: 'replicate-lyria', provider: 'replicate', model: 'google/lyria-2', kind: 'audio', unitCost: withMargin(0.03), unitLabel: 'clip', label: 'Google Lyria 2 (clip)' },

    // ElevenLabs (kept for manual estimates and invoice parity)
    { id: 'elevenlabs-tts-v4', provider: 'elevenlabs', model: 'eleven_v4', kind: 'audio', unitCost: withMargin(0.12), unitLabel: 'minute', label: 'ElevenLabs v4' },
    { id: 'elevenlabs-tts', provider: 'elevenlabs', model: 'eleven_multilingual_v2', kind: 'audio', unitCost: withMargin(0.12), unitLabel: 'minute', label: 'ElevenLabs Multilingual v2' },
    { id: 'elevenlabs-turbo', provider: 'elevenlabs', model: 'turbo_v2.5', kind: 'audio', unitCost: withMargin(0.06), unitLabel: 'minute', label: 'ElevenLabs Turbo v2.5' },

];

export const INITIAL_USAGE_LEDGER: UsageLedger = {
    entries: [],
};

export const DEFAULT_COST_SETTINGS: CostSettings = {
    currency: 'USD',
    usdToEurRate: 0.92,
    visibility: {
        artist: true,
        director: true,
    },
    includeSoftwareFee: true,
    softwareFee: 10,
    softwareLabel: 'AI Video Studio License',
    rates: [...DEFAULT_MODEL_RATES, ...DEFAULT_COST_RATES],
    extraLineItems: [],
    invoiceNotes: '',
};

// The provider's price read last, except where the project has its own rate (#73).
export const getEffectiveCostRates = derived(() => {
    const { costSettings, currentPrices } = app.get();
    return withProviderPrices(
    costSettings.rates && costSettings.rates.length > 0 ? costSettings.rates : DEFAULT_COST_SETTINGS.rates,
    DEFAULT_COST_SETTINGS.rates,
);
});

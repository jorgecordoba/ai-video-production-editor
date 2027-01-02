import type { CostRate, CostSettings, UsageLedger } from '../types.ts';
import { runwayCreditCostRates, runwayVideoCostRates } from '../services/runwayVideoPricing.ts';
import { GEMINI_OMNI_RESOLUTIONS, geminiOmniDefaultUsdPerSecond, geminiOmniRateModel } from '../services/geminiOmniVideo.ts';
import { VIDEO_MODELS, videoModelRates } from '../services/videoModels.ts';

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
    // Gemini Omni Flash 1.2 (#22): Google bills video output tokens, so the price per second depends on the resolution.
    ...GEMINI_OMNI_RESOLUTIONS.map((resolution) => ({ id: `gemini-omni-flash-${resolution}`, provider: 'gemini' as const, model: geminiOmniRateModel(resolution), kind: 'video' as const, unitCost: withMargin(geminiOmniDefaultUsdPerSecond(resolution)), unitLabel: 'second' as const, label: `Gemini Omni Flash 1.2 (${resolution === '4k' ? '4K' : resolution})` })),
    { id: 'gemini-tts', provider: 'gemini', model: 'gemini-2.5-flash-preview-tts', kind: 'audio', unitCost: withMargin(0.02), unitLabel: 'minute', label: 'Gemini TTS (estimated/min)' },

    // xAI
    { id: 'xai-grok-image', provider: 'xai', model: 'grok-2-image', kind: 'image', unitCost: withMargin(0.07), unitLabel: 'image', label: 'Grok 2 Image' },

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
    // Video: from each model's entry.
    ...VIDEO_MODELS.flatMap(videoModelRates).map((rate) => ({ ...rate, unitCost: withMargin(rate.unitCost) })),
    { id: 'byteplus-seedream-55', provider: 'byteplus', model: 'dola-seedream-5-5-261028', kind: 'image', unitCost: withMargin(0.035), unitLabel: 'image', label: 'BytePlus Seedream 5.5' },
    { id: 'byteplus-seedream-55-edit', provider: 'byteplus', model: 'dola-seedream-5-5-261028', kind: 'edit', unitCost: withMargin(0.045), unitLabel: 'image', label: 'BytePlus Seedream 5.5 Edit' },
    { id: 'byteplus-seedream-50-pro', provider: 'byteplus', model: 'dola-seedream-5-0-pro-260628', kind: 'image', unitCost: withMargin(0.09), unitLabel: 'image', label: 'BytePlus Seedream 5.0 Pro' },
    { id: 'byteplus-seedream-50-pro-edit', provider: 'byteplus', model: 'dola-seedream-5-0-pro-260628', kind: 'edit', unitCost: withMargin(0.09), unitLabel: 'image', label: 'BytePlus Seedream 5.0 Pro Edit' },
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
    // MachGen (machgen.ai) pricebook, October 2026. Images bill per megapixel; these are ~1 MP prices.
    { id: 'machgen-flux2-dev', provider: 'machgen', model: 'FLUX.2-dev', kind: 'image', unitCost: withMargin(0.004), unitLabel: 'image', label: 'MachGen FLUX.2 dev ($0.004/MP)' },
    { id: 'machgen-flux2-dev-edit', provider: 'machgen', model: 'FLUX.2-dev', kind: 'edit', unitCost: withMargin(0.004), unitLabel: 'image', label: 'MachGen FLUX.2 dev edit ($0.004/MP)' },
    { id: 'machgen-hidream-o1', provider: 'machgen', model: 'HiDream-O1-Image', kind: 'image', unitCost: withMargin(0.003), unitLabel: 'image', label: 'MachGen HiDream O1 ($0.003/MP)' },
    { id: 'higgsfield-soul-standard', provider: 'higgsfield', model: 'higgsfield-ai/soul/standard', kind: 'image', unitCost: withMargin(0.1875), unitLabel: 'image', label: 'Higgsfield Soul (1080p)' },
    { id: 'higgsfield-soul-2', provider: 'higgsfield', model: 'higgsfield-ai/soul/v2/standard', kind: 'image', unitCost: withMargin(0.0057), unitLabel: 'image', label: 'Higgsfield Soul 2 (1080p)' },
    { id: 'higgsfield-muse-image-2', provider: 'higgsfield', model: 'meta/muse-image-2.0/text-to-image', kind: 'image', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Muse Image 2.0 on Higgsfield' },
    { id: 'higgsfield-muse-image-2-edit', provider: 'higgsfield', model: 'meta/muse-image-2.0/edit', kind: 'image', unitCost: withMargin(0.02), unitLabel: 'image', label: 'Muse Image 2.0 Edit on Higgsfield' },
    { id: 'runway-ruby', provider: 'runway', model: 'ruby', kind: 'edit', unitCost: withMargin(0.5), unitLabel: 'second', label: 'Runway Ruby SDR to HDR' },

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
    includeSoftwareFee: false,
    softwareFee: 0,
    softwareLabel: 'Software',
    rates: [...DEFAULT_MODEL_RATES, ...DEFAULT_COST_RATES],
    extraLineItems: [],
    invoiceNotes: '',
};

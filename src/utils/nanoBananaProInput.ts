/** Most images Nano Banana Pro takes as references (Replicate and Google both cap at 14). */
export const NANO_BANANA_PRO_MAX_REFERENCES = 14;

/**
 * The one input sent to google/nano-banana-pro on Replicate (#32): no retries with fewer references,
 * without the size or with only the prompt, and never a fallback to the google/gemini-3-pro text model.
 * `aspectRatio` is already normalized by the caller.
 */
export const buildNanoBananaProReplicateInput = (
    prompt: string,
    aspectRatio: string,
    imageSize: string,
    referenceImages?: { base64: string; mimeType: string }[],
): Record<string, unknown> => {
    const refs = referenceImages || [];
    if (refs.length > NANO_BANANA_PRO_MAX_REFERENCES) {
        throw new Error(`Nano Banana Pro takes at most ${NANO_BANANA_PRO_MAX_REFERENCES} reference images; ${refs.length} were selected. Nothing was sent: untick some references.`);
    }
    return {
        prompt,
        aspect_ratio: aspectRatio,
        resolution: imageSize === '4K' ? '4K' : imageSize === '2K' ? '2K' : '1K',
        ...(refs.length ? { image_input: refs.map((img) => `data:${img.mimeType};base64,${img.base64}`) } : {}),
    };
};

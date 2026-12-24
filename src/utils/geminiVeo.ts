/**
 * Veo through the Gemini API (review 4, L9). Google shut down Veo 3.1 Preview there on
 * October 22, 2026; Veo 3.0 and 2.0 were shut down earlier. The same model ids still work when
 * Google models run through Replicate (Settings > API keys > "Run Google models via"), which maps
 * them to google/veo-3.1 and google/veo-3.1-fast. Google's replacement in the Gemini API, Gemini
 * Omni Flash 1.2, runs through the Interactions API (services/geminiOmniVideo.ts, #22).
 */
export const GEMINI_VEO_SHUTDOWN_DATE = 'October 22, 2026';

/** A Veo model id as the Gemini API names it (veo-3.1-generate-preview, veo-3.0-generate-001…). */
export const isGeminiVeoModel = (id: string | null | undefined): boolean => typeof id === 'string' && /^veo-\d/.test(id);

export const geminiVeoShutdownMessage = (model: string) =>
    `Google shut down ${model} in the Gemini API on ${GEMINI_VEO_SHUTDOWN_DATE}, so it no longer makes videos with a Gemini key. Nothing was sent or charged. To keep using Veo 3.1, set "Run Google models via" to Replicate in Settings > API keys, or pick Gemini Omni Flash 1.2 (Google's replacement, on your Gemini key) or another video model.`;

/** Whether a Veo model can run with the current Google route. */
export const geminiVeoAvailable = (googleProvider: string) => googleProvider === 'replicate';

/** Model ids without the Gemini API Veo models, unless Google models run through Replicate. */
export const withoutShutDownVeo = <T extends string>(ids: readonly T[], googleProvider: string): T[] =>
    geminiVeoAvailable(googleProvider) ? [...ids] : ids.filter((id) => !isGeminiVeoModel(id));

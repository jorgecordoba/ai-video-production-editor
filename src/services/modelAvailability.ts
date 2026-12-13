/**
 * Live `ModelEnv` for the model pickers (utils/modelHosts.ts and its resolvers): reads key
 * presence and provider preferences each time it is asked, so a key added in Settings shows its
 * models on the next render.
 */
import { hasLocalProviderKey, shouldUseByokProxy } from './byokProxyClient';
import { hasBytePlusApiKey, shouldUseBytePlus } from './byteplusService';
import { isFalCatalogVideoModel } from './falVideoCatalog';
import { getGoogleModelProvider } from './googleModelProvider';
import { hasHiggsfieldApiKey } from './higgsfieldService';
import { getMagi2HostPreference, SANDAI_API_KEY_STORAGE_KEY, WAVESPEED_API_KEY_STORAGE_KEY } from './magi2Service';
import { hasRunwayApiKey } from './runwayService';
import { MACHGEN_API_KEY_STORAGE_KEY } from './machgenService';
import { isRunwayVideoModel } from './runwayVideoOptions';
import { resolveCatalogProvider } from './videoCatalogRouter';
import type { KeyedHost, ModelEnv } from '../utils/modelHosts';
import type { ImageHostEnv } from '../utils/imageModelHosts';
import { isMidjourneyAgentAvailable } from './midjourneyAgentService';
import { loadModelToggles } from './modelToggles';

/** Own key, or the hosted BYOK proxy (browser build only) for the providers it serves. */
const keyOrProxy = (provider: 'replicate' | 'fal' | 'xai' | 'gemini' | 'ltx') => hasLocalProviderKey(provider) || shouldUseByokProxy(provider);

/** Presence only: the key value never leaves this check. */
const hasStoredValue = (storageKey: string) => Boolean((localStorage.getItem(storageKey) || '').trim());

/** Blocked storage (SecurityError) counts as "no key" instead of breaking the Filming render. */
const safely = <T,>(read: () => T, fallback: T): T => {
    try { return read(); } catch { return fallback; }
};

const hasKeyUnsafe = (host: KeyedHost): boolean => {
    switch (host) {
        case 'runway': return hasRunwayApiKey();
        case 'fal': return keyOrProxy('fal');
        case 'replicate': return keyOrProxy('replicate');
        case 'xai': return keyOrProxy('xai');
        // Gemini image calls go straight to the SDK: no hosted proxy path.
        case 'gemini': return hasLocalProviderKey('gemini');
        case 'ltx': return keyOrProxy('ltx');
        case 'byteplus': return hasBytePlusApiKey();
        case 'higgsfield': return hasHiggsfieldApiKey();
        case 'sandai': return hasStoredValue(SANDAI_API_KEY_STORAGE_KEY);
        case 'wavespeed': return hasStoredValue(WAVESPEED_API_KEY_STORAGE_KEY);
        case 'machgen': return hasStoredValue(MACHGEN_API_KEY_STORAGE_KEY);
        default: return false;
    }
};

const hasKey = (host: KeyedHost): boolean => safely(() => hasKeyUnsafe(host), false);

export const liveModelEnv = (): ModelEnv => ({
    hasKey,
    googleProvider: safely(getGoogleModelProvider, 'gemini'),
    catalogHost: (modelId) => safely(() => resolveCatalogProvider(modelId), 'fal'),
    byteDanceOnBytePlus: () => safely(() => shouldUseBytePlus(), false),
    magi2Preference: safely(getMagi2HostPreference, 'auto'),
    isRunwayModel: isRunwayVideoModel,
    isCatalogModel: isFalCatalogVideoModel,
    toggles: loadModelToggles(),
});

/** Same env; the name the Filming code uses. */
export const liveVideoHostEnv = liveModelEnv;

/** Image pickers also need to know whether the desktop Midjourney agent exists. */
export const liveImageModelEnv = (options: { geminiReplicateFallback?: boolean } = {}): ImageHostEnv => ({
    ...liveModelEnv(),
    midjourneyAvailable: safely(isMidjourneyAgentAvailable, false),
    geminiReplicateFallback: Boolean(options.geminiReplicateFallback),
});

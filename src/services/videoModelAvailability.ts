/**
 * Live `VideoHostEnv` for utils/videoModelHosts.ts: reads the saved API keys and the provider
 * preferences each time it is asked, so a key added in Settings shows its models the next time
 * a picker opens.
 */
import { hasLocalProviderKey, shouldUseByokProxy } from './byokProxyClient';
import { hasBytePlusApiKey, shouldUseBytePlus } from './byteplusService';
import { isFalCatalogVideoModel } from './falVideoCatalog';
import { getGoogleModelProvider } from './googleModelProvider';
import { hasHiggsfieldApiKey } from './higgsfieldService';
import { getMagi2HostPreference, SANDAI_API_KEY_STORAGE_KEY, WAVESPEED_API_KEY_STORAGE_KEY } from './magi2Service';
import { hasRunwayApiKey } from './runwayService';
import { isRunwayVideoModel } from './runwayVideoOptions';
import { resolveCatalogProvider } from './videoCatalogRouter';
import type { KeyedHost, VideoHostEnv } from '../utils/videoModelHosts';

/** Own key, or the hosted BYOK proxy (browser build only) for the providers it serves. */
const keyOrProxy = (provider: 'replicate' | 'fal' | 'xai') => hasLocalProviderKey(provider) || shouldUseByokProxy(provider);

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
        case 'byteplus': return hasBytePlusApiKey();
        case 'higgsfield': return hasHiggsfieldApiKey();
        case 'sandai': return hasStoredValue(SANDAI_API_KEY_STORAGE_KEY);
        case 'wavespeed': return hasStoredValue(WAVESPEED_API_KEY_STORAGE_KEY);
        default: return false;
    }
};

const hasKey = (host: KeyedHost): boolean => safely(() => hasKeyUnsafe(host), false);

export const liveVideoHostEnv = (): VideoHostEnv => ({
    hasKey,
    googleProvider: safely(getGoogleModelProvider, 'gemini'),
    catalogHost: (modelId) => safely(() => resolveCatalogProvider(modelId), 'fal'),
    seedance25OnBytePlus: () => safely(() => shouldUseBytePlus(), false),
    magi2Preference: safely(getMagi2HostPreference, 'auto'),
    isRunwayModel: isRunwayVideoModel,
    isCatalogModel: isFalCatalogVideoModel,
});

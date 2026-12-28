import { fileAddress } from './fileUrl.ts';
import { MOCK_HOST } from './providerMode.ts';
import { isPublicHttpsUrl } from './publicUrl.ts';

/** Is it the address of a file at a provider? Also one of the mock mode, which the browser version plays from its own server (#127). */
export const isProviderMedia = (url: string) => isPublicHttpsUrl(url) || fileAddress(url).startsWith(`https://${MOCK_HOST}/`);

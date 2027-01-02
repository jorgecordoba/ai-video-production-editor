import { fileAddress } from './fileUrl.ts';
import { MOCK_HOST } from './providerMode.ts';
import { isPublicHttpsUrl } from './publicUrl.ts';

/** Is it the address of a file at a provider? Also one of the mock mode, which the browser version plays from its own server (#127). */
export const isProviderMedia = (url: string) => isPublicHttpsUrl(url) || fileAddress(url).startsWith(`https://${MOCK_HOST}/`);

/** A result of a provider that the app may keep: a file at a provider, or the media itself in the answer. */
export const isProviderResult = (url: unknown): url is string => typeof url === 'string' && (/^data:(image|video|audio)\//i.test(url) || isProviderMedia(url));

/** The address in the answer of a provider. Another one could name a file or a program of this computer, and the next save would copy it into the project (#270). */
export const providerResult = (url: string, provider: string): string => {
  if (!isProviderResult(url)) throw new Error(`${provider} returned an address the app does not open. The result is in your ${provider} account.`);
  return url;
};

/**
 * Where a provider tells the app to put a file, and with which headers (#270): a PUT (Runway: a POST of a form) to a store of the internet, never to a provider,
 * which would get a key of the user, and only with the headers that a store asks for.
 */
export const uploadPlace = ({ url, method = 'PUT', headers = {} }: { url: string; method?: string; headers?: Record<string, string> }, provider: string, expected: 'PUT' | 'POST' = 'PUT') => {
  if (!isProviderMedia(url) || PROVIDER_API_HOST.test(new URL(fileAddress(url)).hostname.replace(/\.+$/, '')) || String(method).toUpperCase() !== expected) throw new Error(`${provider} asked for an upload that the app does not make. Nothing was sent.`);
  return { url, headers: Object.fromEntries(Object.entries(headers ?? {}).filter(([name]) => /^(content-(type|disposition|encoding|md5)|cache-control|x-amz-[\w-]+|x-oss-[\w-]+|x-goog-(?!api-key|user-project)[\w-]+|x-ms-[\w-]+)$/i.test(name))) };
};

/** The computers that take the keys of the user. No answer may choose one of them as the place for an upload. */
export const PROVIDER_API_HOST = /^(api\..+|generativelanguage\.googleapis\.com|queue\.fal\.run|huggingface\.co|ark\..+\.bytepluses\.com)$/;

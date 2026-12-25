/**
 * Calls to a provider with the user's key. The browser build used to send them through corsproxy.io, a
 * third party that could read the key; now every call goes straight to the provider, and one the browser
 * refuses (CORS) says what to do instead. It stays a TypeError, so status checks still count it as a
 * network failure and keep the paid job.
 */
export const providerFetch = async (url: string, init?: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, init);
  } catch (error) {
    const inApp = typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes(' electron/');
    if (inApp || !(error instanceof TypeError)) throw error;
    let host = 'The provider';
    try { host = new URL(url).host; } catch { /* keep the general name */ }
    throw new TypeError(`${host} could not be reached from the browser. Some providers only take calls from the desktop app: use it for this one, or check your connection. (${error.message})`);
  }
};

/**
 * Which pages may use the app's bridge (files, agents, exports). The preload runs again on every page the
 * main window goes to (a dropped link, a sign-in page), and those must not get it (#20).
 */
const decodedPath = (url) => {
  let text = url.pathname;
  try { text = decodeURIComponent(text); } catch { /* compared as it is */ }
  return /^\/[a-z]:/i.test(text) ? text.toLowerCase() : text; // Windows drives ignore case
};

/** `bases`: the app's page (file:///…/dist/studio.html) or the dev server's addresses; one ending in "/" covers what is below it. */
const isAppPage = (href, bases) => {
  let page;
  try { page = new URL(href); } catch { return false; }
  // new URL has already resolved "..", and an encoded slash cannot stand for one.
  if (page.username || page.password || /%2f|%5c/i.test(page.pathname)) return false;
  return (Array.isArray(bases) ? bases : []).some((entry) => {
    let base;
    try { base = new URL(entry); } catch { return false; }
    return /^(file|https?):$/.test(base.protocol) && page.protocol === base.protocol && page.host === base.host
      && (decodedPath(page) === decodedPath(base) || (base.pathname.endsWith('/') && decodedPath(page).startsWith(decodedPath(base))));
  });
};

const ARGUMENT = '--app-pages=';
const appPagesArgument = (bases) => `${ARGUMENT}${encodeURIComponent(JSON.stringify(bases))}`;
const appPagesFromArgv = (argv) => {
  // The last one: Electron adds its own after anything given on the command line.
  const found = (argv || []).filter((entry) => String(entry).startsWith(ARGUMENT)).pop();
  try { return found ? JSON.parse(decodeURIComponent(found.slice(ARGUMENT.length))) : []; } catch { return []; }
};

/**
 * What a new window or a page change gets: 'app' (allowed), 'browser' (opened in the user's browser) or
 * 'no'. `signIn`: in development the cloud sign-in leaves the page and comes back to it.
 */
const SIGN_IN_HOSTS = ['accounts.google.com', 'www.dropbox.com'];
const navigationFor = (href, bases, { signIn = false } = {}) => {
  if (isAppPage(href, bases)) return 'app';
  let url;
  try { url = new URL(href); } catch { return 'no'; }
  if (signIn && url.protocol === 'https:' && SIGN_IN_HOSTS.includes(url.host)) return 'app';
  return /^(https?|mailto):$/.test(url.protocol) ? 'browser' : 'no';
};
/** New windows: links go to the browser; the app's print windows (about:blank) and files stay. */
const popupFor = (href) => {
  let url;
  try { url = new URL(href || 'about:blank'); } catch { return 'no'; }
  if (/^(https?|mailto):$/.test(url.protocol)) return 'browser';
  return url.href === 'about:blank' || url.protocol === 'blob:' || (url.protocol === 'file:' && !url.host) ? 'app' : 'no';
};

module.exports = { navigationFor, popupFor, isAppPage, appPagesArgument, appPagesFromArgv };

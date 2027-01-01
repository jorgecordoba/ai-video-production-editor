/** The storyboard PDF (#116), printed by a Chrome, Edge or Chromium of this computer: no scripts, and no requests except files the app may read. */
import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { filePathOfUrl } from './services/file-access.js';
import { readWhole, TYPES } from './media.ts';

const WHERE = process.platform === 'win32'
  ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].flatMap((folder) => (folder ? [join(folder, 'Google/Chrome/Application/chrome.exe'), join(folder, 'Microsoft/Edge/Application/msedge.exe')] : []))
  : process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((name) => ['/usr/bin', '/usr/local/bin', '/snap/bin'].map((folder) => join(folder, name)));
export const findBrowser = () => [process.env.STUDIO_BROWSER, ...WHERE].find((path) => path && existsSync(path));

/** No site has this name (RFC 2606). */
const HERE = 'http://storyboard.invalid/';

export const createPdfPrinter = (options: { assertReadable: (path: string) => void; browserPath?: () => string | undefined; hasSandbox?: boolean }) => {
  let last: Promise<unknown> = Promise.resolve();
  /** One browser at a time. */
  return (html: string): Promise<Buffer> => {
    const printed = last.then(() => print(html, options));
    last = printed.catch(() => undefined);
    return printed;
  };
};

const print = async (html: string, { assertReadable, browserPath = findBrowser, hasSandbox = process.env.STUDIO_BROWSER_SANDBOX !== 'off' }: Parameters<typeof createPdfPrinter>[0]): Promise<Buffer> => {
  const executablePath = browserPath();
  if (!executablePath) throw new Error('The PDF is printed by Chrome, Edge or Chromium, and none was found on this computer. Install one, or set STUDIO_BROWSER to its program.');
  // Chrome is started by a script on Linux, which needs the programs of the system also when this server was given no PATH.
  // On Linux and macOS it gets nothing else of the server's environment.
  const env = process.platform === 'win32' ? undefined : { ...Object.fromEntries(['HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR'].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))), PATH: [process.env.PATH, '/usr/bin', '/bin'].filter(Boolean).join(':') } as Record<string, string>;
  const browser = await chromium.launch({ executablePath, chromiumSandbox: hasSandbox, ...(env ? { env } : {}), args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', ...(hasSandbox ? [] : ['--disable-dev-shm-usage'])] }) // a container has little of that memory
    .catch((error) => { throw new Error(`The PDF could not be made: ${executablePath} did not start${hasSandbox ? ' with its sandbox' : ''}. ${String(error.message).split('\n')[0]}`); });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block', offline: false });
    const page = await context.newPage();
    // A page of the web may not load files, so theirs are answered here.
    // The policy that the page brings is for a file opened by hand, and would leave out the pictures answered here: ours is in the header.
    const withFiles = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, '').replace(/(?<=")file:\/\/[^"]*(?=")|file:\/\/[^"'\s<>)]*/gi, (address) => `${HERE}file?${encodeURIComponent(address.replaceAll('&#39;', "'").replaceAll('&amp;', '&'))}`);
    // Without its sandbox the browser gets no SVG (#279). What is written in the page does not pass through here by itself, so the
    // photos are answered like the files, and the page may show no other "data:".
    const photos: { contentType: string; body: Buffer }[] = [];
    const body = hasSandbox ? withFiles : withFiles.replace(/data:(image\/(?:png|jpeg|jpg|webp|gif|avif));base64,([a-z0-9+/=]*)/gi, (_whole, contentType: string, text: string) => `${HERE}photo?${photos.push({ contentType: contentType.toLowerCase(), body: Buffer.from(text, 'base64') }) - 1}`);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.href === HERE) return route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'Content-Security-Policy': `default-src 'none'; img-src ${HERE}${hasSandbox ? ' data:' : ''}; style-src 'unsafe-inline'` }, body });
      if (url.href.startsWith(`${HERE}photo?`)) { const photo = photos[Number(url.search.slice(1))]; return photo ? route.fulfill(photo) : route.abort(); }
      if (url.href.startsWith(`${HERE}file?`) && route.request().resourceType() === 'image') {
        try {
          const path = filePathOfUrl(decodeURIComponent(url.search.slice(1)));
          assertReadable(path as string);
          const real = await realpath(path as string);
          const contentType = TYPES[extname(real).slice(1).toLowerCase()];
          if (contentType?.startsWith('image/') && (hasSandbox || !contentType.includes('svg'))) return await route.fulfill({ contentType, body: await readWhole(real, assertReadable) });
        } catch { /* a missing picture */ }
      }
      return route.abort();
    });
    await page.goto(HERE, { waitUntil: 'load', timeout: 60_000 });
    // One that never ends would keep all the next ones waiting.
    let late: NodeJS.Timeout | undefined;
    const tooLong = new Promise<never>((_resolve, reject) => { late = setTimeout(() => reject(new Error('The PDF took more than five minutes, so it was stopped.')), 300_000); });
    const printed = page.pdf({ landscape: true, printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 }, preferCSSPageSize: true });
    printed.catch(() => undefined); // when it is stopped
    try { return await Promise.race([printed, tooLong]); } finally { clearTimeout(late); }
  } finally {
    await browser.close();
  }
};

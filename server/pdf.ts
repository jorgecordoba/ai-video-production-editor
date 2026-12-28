/** The storyboard PDF (#116), printed by a Chrome, Edge or Chromium of this computer: no scripts, and no requests except files the app may read. */
import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { filePathOfUrl } from '../electron/file-access.js';
import { readWhole, TYPES } from './media.ts';

const WHERE = process.platform === 'win32'
  ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].flatMap((folder) => (folder ? [join(folder, 'Google/Chrome/Application/chrome.exe'), join(folder, 'Microsoft/Edge/Application/msedge.exe')] : []))
  : process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((name) => ['/usr/bin', '/usr/local/bin', '/snap/bin'].map((folder) => join(folder, name)));
export const findBrowser = () => [process.env.STUDIO_BROWSER, ...WHERE].find((path) => path && existsSync(path));

/** No site has this name (RFC 2606). */
const HERE = 'http://storyboard.invalid/';

export const createPdfPrinter = (options: { assertReadable: (path: string) => void; browserPath?: () => string | undefined }) => {
  let last: Promise<unknown> = Promise.resolve();
  /** One browser at a time. */
  return (html: string): Promise<Buffer> => {
    const printed = last.then(() => print(html, options));
    last = printed.catch(() => undefined);
    return printed;
  };
};

const print = async (html: string, { assertReadable, browserPath = findBrowser }: Parameters<typeof createPdfPrinter>[0]): Promise<Buffer> => {
  const executablePath = browserPath();
  if (!executablePath) throw new Error('The PDF is printed by Chrome, Edge or Chromium, and none was found on this computer. Install one, or set STUDIO_BROWSER to its program.');
  // Chrome is started by a script on Linux, which needs the programs of the system also when this server was given no PATH.
  const env = process.platform === 'win32' ? undefined : { ...process.env, PATH: [process.env.PATH, '/usr/bin', '/bin'].filter(Boolean).join(':') } as Record<string, string>;
  const browser = await chromium.launch({ executablePath, chromiumSandbox: true, ...(env ? { env } : {}), args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'] })
    .catch((error) => { throw new Error(`The PDF could not be made: ${executablePath} did not start with its sandbox. ${String(error.message).split('\n')[0]}`); });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block', offline: false });
    const page = await context.newPage();
    // A page of the web may not load files, so theirs are answered here.
    const body = html.replace(/(?<=")file:\/\/[^"]*(?=")|file:\/\/[^"'\s<>)]*/gi, (address) => `${HERE}file?${encodeURIComponent(address.replaceAll('&#39;', "'").replaceAll('&amp;', '&'))}`);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.href === HERE) return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
      if (url.href.startsWith(`${HERE}file?`) && route.request().resourceType() === 'image') {
        try {
          const path = filePathOfUrl(decodeURIComponent(url.search.slice(1)));
          assertReadable(path as string);
          const real = await realpath(path as string);
          const contentType = TYPES[extname(real).slice(1).toLowerCase()];
          if (contentType?.startsWith('image/')) return await route.fulfill({ contentType, body: await readWhole(real, assertReadable) });
        } catch { /* a missing picture */ }
      }
      return route.abort();
    });
    await page.goto(HERE, { waitUntil: 'load', timeout: 60_000 });
    return await page.pdf({ landscape: true, printBackground: true, format: 'A4', margin: { top: 0, right: 0, bottom: 0, left: 0 }, preferCSSPageSize: true });
  } finally {
    await browser.close();
  }
};

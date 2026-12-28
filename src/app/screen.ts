/** What is on the screen, for the agents that look at it (server/services/studio-mcp-server.js asks). */
export type Box = { x: number; y: number; width: number; height: number };
export type Drawing = { image: string; width: number; height: number; shownWidth: number; shownHeight: number; x: number; y: number };

const boxOf = (element: Element) => element.getBoundingClientRect();
const isOnScreen = (element: Element, smallest = 2) => {
  const { width, height, top, bottom, left, right } = boxOf(element);
  const { visibility, display } = getComputedStyle(element);
  return width >= smallest && height >= smallest && visibility !== 'hidden' && display !== 'none' && bottom > 0 && right > 0 && top < innerHeight && left < innerWidth;
};
const wordsOf = (element: Element) => (element as HTMLElement).innerText || element.getAttribute('aria-label') || element.getAttribute('title') || '';

/** The files and addresses that the page is showing, also those a list keeps out of sight: it can be scrolled. */
export const addressesShown = (): string[] => {
  if (typeof document === 'undefined') return [];
  const found = new Set<string>();
  for (const element of document.querySelectorAll('img, video, audio, source, image')) {
    for (const name of ['src', 'poster', 'href']) { const address = element.getAttribute(name); if (address) found.add(address); }
    const { currentSrc } = element as HTMLImageElement;
    if (currentSrc) found.add(currentSrc);
  }
  for (const element of document.querySelectorAll('[style*="url("]')) for (const [, address] of (element as HTMLElement).style.backgroundImage.matchAll(/url\("([^"]*)"\)/g)) found.add(address);
  return [...found];
};

/** By its data-automation-id, a selector, or the smallest one with a text. It is brought into view. */
export const findOnScreen = ({ target, text }: { target?: string | null; text?: string | null }): (Box & { id: string | null; tag: string }) | null => {
  let element: Element | null | undefined = null;
  if (target) {
    let named = [...document.querySelectorAll('[data-automation-id]')].filter((entry) => entry.getAttribute('data-automation-id') === target);
    // Not by what a field holds: a guess would tell a key that is being typed.
    if (!named.length && !/value|\\|\/\*/i.test(target)) try { named = [...document.querySelectorAll(target)]; } catch { /* not a selector */ }
    element = named.find((entry) => isOnScreen(entry)) ?? named[0];
  } else if (text) {
    const area = (entry: Element) => boxOf(entry).width * boxOf(entry).height;
    for (const entry of document.querySelectorAll('body *')) {
      if (isOnScreen(entry) && wordsOf(entry).toLowerCase().includes(text.toLowerCase()) && (!element || area(entry) < area(element))) element = entry;
    }
  }
  if (!element) return null;
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const { left, top, width, height } = boxOf(element);
  return { x: left, y: top, width, height, id: element.getAttribute('data-automation-id'), tag: element.tagName.toLowerCase() };
};

/** The elements with a name for agents that are on the screen. */
export const listOnScreen = ({ filter = '', limit = 150 }: { filter?: string; limit?: number }) => {
  const wanted = filter.toLowerCase();
  const elements: Array<Box & { id: string; tag: string; text: string }> = [];
  for (const element of document.querySelectorAll('[data-automation-id]')) {
    if (elements.length >= limit) break;
    if (!isOnScreen(element)) continue;
    const id = element.getAttribute('data-automation-id')!;
    const text = wordsOf(element).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!id.toLowerCase().includes(wanted) && !text.toLowerCase().includes(wanted)) continue;
    const { left, top, width, height } = boxOf(element);
    elements.push({ id, tag: element.tagName.toLowerCase(), text, x: Math.round(left), y: Math.round(top), width: Math.round(width), height: Math.round(height) });
  }
  return { viewport: { width: innerWidth, height: innerHeight }, count: elements.length, elements };
};

const canvasOf = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
const NO_PICTURE = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"%3E%3Crect width="100%25" height="100%25" fill="%23777"/%3E%3C/svg%3E';
/** What an element shows now, as an address that a drawing may hold. One from another site cannot be read: it is grey. */
const pictureOf = (source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement, width: number, height: number) => {
  if (!width || !height) return NO_PICTURE;
  const [ownWidth, ownHeight] = source instanceof HTMLImageElement ? [source.naturalWidth, source.naturalHeight] : source instanceof HTMLVideoElement ? [source.videoWidth, source.videoHeight] : [source.width, source.height];
  if (!ownWidth || !ownHeight) return NO_PICTURE;
  const scale = Math.min(1, Math.max(width / ownWidth, height / ownHeight));
  const canvas = canvasOf(ownWidth * scale, ownHeight * scale);
  try {
    canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
  } catch { return NO_PICTURE; }
};
const loaded = (address: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('The page could not be drawn.'));
  image.src = address;
});

/** The fonts and pictures that the rules name: a drawing loads nothing. By their address. */
const ownFiles = new Map<string, Promise<string>>();
const asData = async (address: string) => {
  const blob = await (await fetch(address)).blob();
  return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
};
/** The rules of the page. In the drawing `html` is not the root. */
const rulesOf = async () => {
  const rules = [...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules].map((rule) => ({ text: rule.cssText, from: sheet.href ?? document.baseURI })); } catch { return []; } });
  return (await Promise.all(rules.map(async ({ text, from }) => {
    let own = text;
    for (const [whole, name] of text.matchAll(/url\("([^"]+)"\)/g)) {
      const address = URL.canParse(name, from) ? new URL(name, from) : null;
      if (!address || address.protocol === 'data:' || address.origin !== window.location.origin) continue;
      if (!ownFiles.has(address.href)) ownFiles.set(address.href, asData(address.href).catch(() => { ownFiles.delete(address.href); return NO_PICTURE; }));
      own = own.replaceAll(whole, `url("${await ownFiles.get(address.href)}")`);
    }
    return own;
  }))).join('\n').replace(/:root\b/g, ':is(:root, html)');
};

/**
 * Draws the page again, as an image: a browser lets no page take a picture of itself without asking each time. `rect` in
 * CSS px of the window. The styles, the texts, the pictures and the frame of each player are those of the screen.
 */
export const drawScreen = async ({ rect, maxWidth = 1600, format = 'jpeg' }: { rect?: Box | null; maxWidth?: number; format?: 'png' | 'jpeg' }): Promise<Drawing> => {
  const left = Math.max(0, Math.floor(rect?.x ?? 0));
  const top = Math.max(0, Math.floor(rect?.y ?? 0));
  const width = Math.min(innerWidth, Math.ceil(rect ? rect.x + rect.width : innerWidth)) - left;
  const height = Math.min(innerHeight, Math.ceil(rect ? rect.y + rect.height : innerHeight)) - top;
  if (!(width >= 2 && height >= 2)) throw new Error('The requested area is outside the window.');

  const rules = await rulesOf(); // before the page is copied, which has to be as it is in one moment
  const root = document.documentElement;
  const copy = root.cloneNode(true) as HTMLElement;
  const copies = [copy, ...copy.querySelectorAll('*')];
  const gone: Element[] = [];
  const backgrounds: Array<Promise<void>> = [];
  [root, ...root.querySelectorAll('*')].forEach((element, index) => {
    const twin = copies[index] as HTMLElement;
    if (/^(script|link|style|noscript|iframe|audio|meta|title|template)$/i.test(element.tagName)) { gone.push(twin); return; }
    if (element instanceof HTMLImageElement || element instanceof HTMLVideoElement || element instanceof HTMLCanvasElement) {
      const { offsetWidth, offsetHeight } = element;
      const style = getComputedStyle(element);
      const image = document.createElement('img');
      for (const { name, value } of [...twin.attributes]) if (!/^(src|srcset|poster|width|height|loading|crossorigin|autoplay|controls|on.*)$/i.test(name)) image.setAttribute(name, value);
      image.src = isOnScreen(element, 1) ? pictureOf(element, offsetWidth, offsetHeight) : NO_PICTURE;
      // Its rules may be for "video" or "canvas".
      Object.assign(image.style, { width: `${offsetWidth}px`, height: `${offsetHeight}px`, objectFit: style.objectFit, display: style.display, position: style.position, boxSizing: 'border-box' });
      twin.replaceWith(image);
      return;
    }
    if (element instanceof HTMLInputElement) {
      // What was typed is not in the attributes, and a password is shown as on the screen.
      if (element.type === 'password') twin.setAttribute('value', '•'.repeat(Math.min(16, element.value.length))); else twin.setAttribute('value', element.value);
      twin.toggleAttribute('checked', element.checked);
    }
    if (element instanceof HTMLTextAreaElement) twin.textContent = element.value;
    if (element instanceof HTMLOptionElement) twin.toggleAttribute('selected', element.selected);
    if ((element.scrollTop || element.scrollLeft) && element !== root) for (const child of twin.children) (child as HTMLElement).style.translate = `${-element.scrollLeft}px ${-element.scrollTop}px`;
    const [, address] = /url\("([^"]+)"\)/.exec((element as HTMLElement).style?.backgroundImage ?? '') ?? [];
    if (address && !address.startsWith('data:')) backgrounds.push(loaded(address).then((image) => pictureOf(image, (element as HTMLElement).offsetWidth, (element as HTMLElement).offsetHeight), () => NO_PICTURE)
      .then((picture) => { twin.style.backgroundImage = twin.style.backgroundImage.replaceAll(address, picture); }));
  });
  await Promise.all(backgrounds);
  gone.forEach((element) => element.remove());
  const style = document.createElement('style');
  // Nothing moves in a drawing, and an entrance would stay at its first moment.
  style.textContent = `${rules}\n*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; }`;
  copy.querySelector('head')?.append(style);
  copy.style.width = `${innerWidth}px`;
  copy.style.height = `${innerHeight}px`;
  copy.style.display = 'block';
  copy.style.overflow = 'hidden';

  // eslint-disable-next-line no-control-regex
  const page = new XMLSerializer().serializeToString(copy).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, '');
  const drawing = await loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${innerWidth}" height="${innerHeight}" style="font-size: ${getComputedStyle(root).fontSize}"><foreignObject width="100%" height="100%">${page}</foreignObject></svg>`)}`);
  await drawing.decode().catch(() => undefined);
  const scale = Math.min(1, maxWidth / width);
  const canvas = canvasOf(width * scale, height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = [getComputedStyle(document.body).backgroundColor, getComputedStyle(root).backgroundColor].find((color) => !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(color)) ?? '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(drawing, -left * scale, -top * scale, innerWidth * scale, innerHeight * scale);
  return { image: canvas.toDataURL(`image/${format}`, 0.85), width, height, shownWidth: canvas.width, shownHeight: canvas.height, x: left, y: top };
};

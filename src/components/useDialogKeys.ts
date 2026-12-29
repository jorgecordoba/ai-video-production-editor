import { useEffect, useRef } from 'react';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

/** A window over the page is open: what is behind it leaves Escape to it. */
export const isWindowOpen = () => Boolean(document.querySelector('[aria-modal="true"]'));

/** How high a window is painted: the z-index of its outermost layer. */
const heightOf = (element: Element) => {
  let height = 0;
  for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) height = Number.parseInt(getComputedStyle(node).zIndex, 10) || height;
  return height;
};

/** The window in front: the highest one, or the last of the page between equals. */
const frontWindow = () => [...document.querySelectorAll('[aria-modal="true"]')]
  .reduce<Element | null>((front, next) => (front && heightOf(front) > heightOf(next) ? front : next), null);

/** A question of the server or about money is above every window, and keeps the focus. */
const isAsked = () => Boolean(document.querySelector('[data-testid="backend-question"]'));

/**
 * The keys of a window over the page (#198): it takes the focus and gives it back, Tab stays inside, and Escape
 * closes it unless something inside, or a window in front of it, has used the key. The focus goes to the first
 * control, or to the window itself if it has `data-first-focus`: a key still held down then presses nothing.
 */
export const useDialogKeys = <T extends HTMLElement>(onClose?: () => void) => {
  const box = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    const parts = () => [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((part) => part.offsetParent !== null);
    let held = false;
    if (!isAsked() && frontWindow() === box.current && !box.current?.contains(document.activeElement)) (box.current?.hasAttribute('data-first-focus') ? box.current : parts()[0])?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.key !== 'Escape' && event.key !== 'Tab') || frontWindow() !== box.current) return;
      if (event.key === 'Escape' && close.current) {
        event.preventDefault();
        close.current();
      } else if (event.key === 'Tab') {
        const all = parts();
        const isInside = box.current!.contains(document.activeElement);
        if (isInside && document.activeElement !== (event.shiftKey ? all[0] : all.at(-1)) && !(event.shiftKey && document.activeElement === box.current)) return;
        event.preventDefault();
        (event.shiftKey ? all.at(-1) : all[0])?.focus();
      }
    };
    const onAnyKey = (event: KeyboardEvent) => { held = event.type === 'keydown'; };
    const onBlur = () => { held = false; }; // a question of the browser keeps the keyup
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onAnyKey, true);
    window.addEventListener('keyup', onAnyKey, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onAnyKey, true);
      window.removeEventListener('keyup', onAnyKey, true);
      window.removeEventListener('keydown', onKeyDown);
      const giveBack = () => {
        const isTaken = document.activeElement && document.activeElement !== document.body; // by a click since
        if (isTaken || isAsked() || !(before instanceof HTMLElement) || !before.isConnected) return;
        if (!isWindowOpen() || frontWindow()?.contains(before)) before.focus();
      };
      // A key that is still down would press what gets the focus.
      if (held) window.addEventListener('keyup', giveBack, { once: true });
      else setTimeout(giveBack); // once this window is gone
    };
  }, []);
  return box;
};

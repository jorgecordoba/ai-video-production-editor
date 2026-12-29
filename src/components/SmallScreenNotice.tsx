import { useEffect, useState, type ReactNode } from 'react';
import { AppLogoIcon } from './icons';
import { useDialogKeys } from './useDialogKeys';

/** A phone, upright or on its side. */
const SMALL = '(max-width: 767px), (max-height: 500px) and (pointer: coarse)';

const Notice = ({ onContinue }: { onContinue: () => void }) => {
  const box = useDialogKeys<HTMLDivElement>();
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-labelledby="small-screen-title" className="fixed inset-0 z-[500] flex items-center justify-center overflow-y-auto bg-[var(--app-bg)] p-6 text-[var(--app-text)]">
      <div className="my-auto flex max-w-sm flex-col items-center gap-4 text-center">
        <AppLogoIcon className="h-14 w-14" />
        <h1 id="small-screen-title" className="text-xl font-semibold">Made for bigger screens</h1>
        <p className="text-sm leading-relaxed text-[var(--app-muted)]">AI Video Studio is built for desktop and tablet screens. The timeline, the storyboard and the library do not fit on a phone.</p>
        <button type="button" className="app-button small-screen-notice__btn mt-2" onClick={onContinue}>Continue anyway</button>
      </div>
    </div>
  );
};

/**
 * Says on a phone that the app needs a bigger screen (#214). Only when the page was loaded on one:
 * a window of a computer that is made narrow keeps its work in view.
 * `children` is the start window: it holds the keyboard, so it waits for the answer.
 */
export const SmallScreenNotice = ({ children }: { children: ReactNode }) => {
  const [shown, setShown] = useState(() => window.matchMedia(SMALL).matches);
  useEffect(() => {
    const query = window.matchMedia(SMALL);
    const onChange = () => { if (!query.matches) setShown(false); };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return shown ? <Notice onContinue={() => setShown(false)} /> : <>{children}</>;
};

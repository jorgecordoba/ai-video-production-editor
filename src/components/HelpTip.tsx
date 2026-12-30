import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const EDGE = 8;

/** The browser paints it over everything: a question about money or files closes it. An older browser has no help, and rejects the selector. */
export const closeHelp = (): void => {
  if ('popover' in HTMLElement.prototype) document.querySelectorAll<HTMLElement>('.help-tip__box:popover-open').forEach((tip) => tip.hidePopover());
};

/**
 * "?" beside one control: what it does, where it is used, what it replaces (#239). At most two in a screen, and
 * never a price in it: what costs money is said beside the button that spends it.
 *
 * The browser's own popover: over every window, one at a time, closed by a click outside. On a narrow screen
 * it covers the page and the text is at the bottom (index.css): a tap to close it presses nothing behind.
 */
export const HelpTip = ({ about, title = about, children }: { about: string; title?: string; children: ReactNode }) => {
    const id = useId();
    const button = useRef<HTMLButtonElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const [isOpen, setIsOpen] = useState(false);
    useEffect(() => {
        const tip = box.current!;
        // Before it is painted: under the button, or over it when there is no room.
        const place = (event: Event) => {
            if ((event as ToggleEvent).newState !== 'open') return;
            const at = button.current!.getBoundingClientRect();
            const width = Math.min(19 * parseFloat(getComputedStyle(document.documentElement).fontSize), innerWidth - 2 * EDGE);
            const isLow = at.bottom > innerHeight * 0.6;
            // Inside of the window or the bar it is in.
            const around = button.current!.closest('[role="dialog"], .phase-bar')?.getBoundingClientRect();
            const [from, to] = [Math.max(0, around?.left ?? 0) + EDGE, Math.min(innerWidth, around?.right ?? innerWidth) - EDGE];
            tip.style.left = `${Math.max(from, Math.min(at.left + width > to ? at.right - width : at.left, to - width))}px`;
            tip.style.top = isLow ? 'auto' : `${at.bottom + 6}px`;
            tip.style.bottom = isLow ? `${innerHeight - at.top + 6}px` : 'auto';
        };
        const follow = (event: Event) => setIsOpen((event as ToggleEvent).newState === 'open');
        tip.addEventListener('beforetoggle', place);
        tip.addEventListener('toggle', follow);
        return () => { tip.removeEventListener('beforetoggle', place); tip.removeEventListener('toggle', follow); };
    }, []);
    useEffect(() => {
        if (!isOpen) return;
        const close = () => box.current?.hidePopover();
        // Before the window it is in, which Escape would close too.
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !box.current?.matches(':popover-open')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
            button.current?.focus();
        };
        // It would stay where the button was.
        const onScroll = (event: Event) => { if (!box.current?.contains(event.target as Node)) close(); };
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', close);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', close);
        };
    }, [isOpen]);
    return (
        <span className="help-tip">
            <button ref={button} type="button" className="help-tip__button" aria-label={`Help: ${about}`} aria-expanded={isOpen} aria-controls={id} {...{ popovertarget: id }}>?</button>
            <div ref={box} id={id} className="help-tip__box" {...{ popover: 'auto' }} onClick={(event) => { if (event.target === event.currentTarget) box.current?.hidePopover(); }}>
                <div className="help-tip__card" role="region" aria-label={`Help: ${about}`}>
                    <div className="help-tip__head">
                        <strong>{title}</strong>
                        <button type="button" className="edit-icon-btn" aria-label="Close help" onClick={() => { box.current?.hidePopover(); button.current?.focus(); }}>×</button>
                    </div>
                    {children}
                </div>
            </div>
        </span>
    );
};

/** What a whole tab makes, in one sentence, and where it is used afterwards. */
export const HelpLead = ({ usedIn, children }: { usedIn?: readonly string[]; children: ReactNode }) => (
    <div className="help-lead">
        <p className="help-lead__text">{children}</p>
        {usedIn && <p className="help-lead__used"><span>Used in</span>{usedIn.map((place) => <span key={place} className="pk-chip">{place}</span>)}</p>}
    </div>
);

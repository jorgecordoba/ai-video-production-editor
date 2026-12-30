import { useEffect, useRef, type ReactNode } from 'react';

/** The "⋯" of a card. Escape and a click elsewhere close it. */
export const CardMenu = ({ children }: { children: ReactNode }) => {
    const box = useRef<HTMLDetailsElement>(null);
    useEffect(() => {
        const onPointer = (event: PointerEvent) => { if (box.current?.open && !box.current.contains(event.target as Node)) box.current.open = false; };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !box.current?.open) return;
            box.current.open = false;
            box.current.querySelector('summary')?.focus();
        };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
    }, []);
    return (
        <details ref={box} className="ref-card__menu">
            <summary className="edit-icon-btn" aria-label="More actions" title="More">⋯</summary>
            <div className="app-menu ref-card__menu-panel" role="menu">{children}</div>
        </details>
    );
};

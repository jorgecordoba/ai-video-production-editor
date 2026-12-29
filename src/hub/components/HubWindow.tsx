import React from 'react';
import { useDialogKeys } from '../../components/useDialogKeys.ts';

type Props = {
    label: string;
    /** Width and layout of the window; its colours are those of `app-modal`. */
    className?: string;
    /** Escape. Without it the key does nothing: for a window with work that would be lost. */
    onEscape?: () => void;
    /** A click outside the window. */
    onClickOutside?: () => void;
    children: React.ReactNode;
};

/**
 * A window over Project Hub. Not made with `bg-gray-900 border-gray-700`: inside `.project-hub`
 * that pair is a field or a small box, almost transparent (#226).
 */
export const HubWindow = ({ label, className = 'max-w-6xl', onEscape, onClickOutside, children }: Props) => {
    const box = useDialogKeys<HTMLDivElement>(onEscape);
    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClickOutside && ((event) => { if (event.target === event.currentTarget) onClickOutside(); })}>
            <div ref={box} tabIndex={-1} data-first-focus role="dialog" aria-modal="true" aria-label={label} className={`app-modal outline-none w-full max-h-[90vh] overflow-hidden flex flex-col ${className}`}>
                {children}
            </div>
        </div>
    );
};

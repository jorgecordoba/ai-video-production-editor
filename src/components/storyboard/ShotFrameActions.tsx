import { fileDownload } from '../../utils/imageLink';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

export type ShotMenuItem = {
    id: string;
    label: string;
    icon?: React.ReactNode;
    onSelect?: () => void;
    /** Rendered as a download link instead of a button. */
    href?: string;
    disabled?: boolean;
    hint?: string;
    /** Red, for destructive actions. */
    danger?: boolean;
    /** Draw a divider above this item. */
    separatorBefore?: boolean;
    /** Opens a second list in place of the menu (e.g. "Move to scene"). */
    submenu?: { title: string; items: ShotMenuItem[] };
};

type Props = {
    shotLabel: string;
    hasImage: boolean;
    busy?: boolean;
    /** Omitted when the storyboard cannot generate (no key / no permission). */
    onGenerate?: () => void;
    onUpload: () => void;
    onLibrary: () => void;
    icons: { generate: React.ReactNode; upload: React.ReactNode; library: React.ReactNode };
    menuItems: ShotMenuItem[];
};

const pill = 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

/** The always-visible action bar under a storyboard shot frame: main actions plus a "⋯" menu. */
export const ShotFrameActions: React.FC<Props> = ({ shotLabel, hasImage, busy, onGenerate, onUpload, onLibrary, icons, menuItems }) => {
    const [open, setOpen] = useState(false);
    const [submenu, setSubmenu] = useState<ShotMenuItem['submenu'] | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const menuId = useId();
    const close = useCallback(() => {
        setOpen(false);
        setSubmenu(null);
    }, []);

    useEffect(() => {
        if (!open) return;
        const onPointer = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) close();
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') close();
        };
        document.addEventListener('mousedown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [open, close]);

    return (
        <div ref={rootRef} className="relative flex flex-wrap items-center gap-1.5 border-b border-gray-700 px-3 py-2">
            {onGenerate && (
                <button type="button" onClick={onGenerate} disabled={busy} className={`${pill} bg-indigo-600 text-white hover:bg-indigo-500`}>
                    {icons.generate}
                    {hasImage ? 'Regenerate' : 'Generate shot'}
                </button>
            )}
            <button type="button" onClick={onUpload} disabled={busy} className={`${pill} bg-gray-700 text-gray-100 hover:bg-gray-600`}>
                {icons.upload}
                Upload frame
            </button>
            <button type="button" onClick={onLibrary} disabled={busy} className={`${pill} bg-gray-700 text-gray-100 hover:bg-gray-600`}>
                {icons.library}
                Library
            </button>
            <button
                type="button"
                onClick={() => (open ? close() : setOpen(true))}
                disabled={busy}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                aria-label={`More actions for shot ${shotLabel}`}
                title="More actions"
                className={`${pill} ml-auto px-2 ${open ? 'bg-gray-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
            >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                    <circle cx="4" cy="10" r="1.6" />
                    <circle cx="10" cy="10" r="1.6" />
                    <circle cx="16" cy="10" r="1.6" />
                </svg>
            </button>
            {open && (
                <div
                    id={menuId}
                    role="menu"
                    className="absolute right-3 top-full z-40 mt-1 min-w-[11rem] overflow-hidden rounded-lg border border-gray-600 py-1 shadow-xl"
                    // Inside .project-hub the gray-900 utility turns translucent; keep the menu opaque.
                    style={{ background: '#111827' }}
                >
                    {submenu && (
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => setSubmenu(null)}
                            className="flex w-full items-center gap-2 border-b border-gray-700 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-400 hover:bg-gray-700"
                        >
                            <span aria-hidden="true">‹</span>
                            {submenu.title}
                        </button>
                    )}
                    <div className="max-h-72 overflow-y-auto">
                    {(submenu ? submenu.items : menuItems).map((item) => {
                        const content = (
                            <>
                                <span className="flex h-3.5 w-3.5 items-center justify-center">{item.icon}</span>
                                <span>{item.label}</span>
                            </>
                        );
                        const className = `flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${item.danger ? 'text-red-300 hover:text-red-200' : 'text-gray-200'} ${item.separatorBefore ? 'mt-1 border-t border-gray-700 pt-2' : ''}`;
                        if (fileDownload(item.href) && !item.disabled) {
                            return (
                                <a key={item.id} role="menuitem" {...fileDownload(item.href)} className={className} onClick={close} title={item.hint}>
                                    {content}
                                </a>
                            );
                        }
                        return (
                            <button
                                key={item.id}
                                type="button"
                                role="menuitem"
                                disabled={item.disabled}
                                title={item.hint}
                                className={className}
                                aria-haspopup={item.submenu ? 'menu' : undefined}
                                onClick={() => {
                                    if (item.submenu) {
                                        setSubmenu(item.submenu);
                                        return;
                                    }
                                    close();
                                    item.onSelect?.();
                                }}
                            >
                                {content}
                                {item.submenu && <span aria-hidden="true" className="ml-auto text-gray-500">›</span>}
                            </button>
                        );
                    })}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ShotFrameActions;
